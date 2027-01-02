import { NextRequest, NextResponse } from "next/server";
import {
  apiError,
  canDecideProposal,
  computePayloadFingerprint,
  extractIdempotencyKey,
  resolveActorContext,
  toSafeProposalProjection,
  type ProposalDecisionAction,
} from "@/lib/server/contracts";
import {
  SupabaseNaseebStore,
  getDefaultStore,
  handleProposalDecision,
  resolvePersistenceMode,
  type SupabaseLikeClient,
} from "@/lib/server/store";
import {
  checkDbIdempotency,
  fetchLiveProposalById,
  saveDbIdempotency,
} from "@/lib/server/supabase-queries";
import { sendSafeNotification } from "@/lib/server/notify";
import { canTransitionStatus } from "@/lib/state-machine";
import { NASEEB_STATUS } from "@/lib/states";
import {
  createSupabaseServerClient,
  createSupabaseServiceClient,
  resolveSupabaseSessionActor,
} from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const VALID_ACTIONS = new Set<ProposalDecisionAction>([
  "approve_ustadh",
  "approve_ustadhah",
  "accept",
  "decline",
  "hold_for_review",
  "cooling_off",
  "close_respectful",
]);

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const actorRes = await resolveActorContext(request.headers, {
    getSessionActor: resolveSupabaseSessionActor,
  });
  if (!actorRes.ok) {
    return NextResponse.json(actorRes.response.body, {
      status: actorRes.response.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const idemRes = extractIdempotencyKey(request.headers);
  if (!idemRes.ok) {
    return NextResponse.json(idemRes.response.body, {
      status: idemRes.response.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    const err = apiError(400, "BAD_REQUEST", "Request body must be valid JSON.");
    return NextResponse.json(err.body, {
      status: err.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const { id } = await params;
  const mode = resolvePersistenceMode(actorRes.source);

  if (mode === "supabase") {
    const service = createSupabaseServiceClient();
    const client = await createSupabaseServerClient();
    const fingerprint = computePayloadFingerprint(body);

    const idemCheck = await checkDbIdempotency(service, idemRes.key, fingerprint);
    if (idemCheck.hit) {
      if (idemCheck.conflict) {
        const err = apiError(
          409,
          "CONFLICT_IDEMPOTENCY_MISMATCH",
          "Idempotency-Key was already used with a different request payload.",
        );
        return NextResponse.json(err.body, {
          status: err.status,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        });
      }
      return NextResponse.json(idemCheck.body, {
        status: idemCheck.status,
        headers: {
          "Cache-Control": "no-store",
          "X-Store-Mode": mode,
          "X-Idempotency-Replayed": "true",
        },
      });
    }

    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      const err = apiError(400, "BAD_REQUEST", "Request body must be a JSON object.");
      return NextResponse.json(err.body, {
        status: err.status,
        headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
      });
    }

    const payload = body as {
      action?: ProposalDecisionAction;
      privateDeclineReason?: string;
      coolingOffUntil?: string;
    };
    if (!payload.action || !VALID_ACTIONS.has(payload.action)) {
      const err = apiError(400, "BAD_REQUEST", "Valid decision action is required.");
      return NextResponse.json(err.body, {
        status: err.status,
        headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
      });
    }

    if (client && service) {
      const adapter = new SupabaseNaseebStore(
        client as unknown as SupabaseLikeClient,
        service as unknown as SupabaseLikeClient,
      );
      const proposal = await fetchLiveProposalById(client, id);
      if (!proposal) {
        const err = apiError(404, "NOT_FOUND", "Proposal not found.");
        return NextResponse.json(err.body, {
          status: err.status,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        });
      }

      const [propProfile, recProfile] = await Promise.all([
        adapter.getProfile(proposal.proposerId),
        adapter.getProfile(proposal.recipientId),
      ]);
      const isLinkedWali =
        propProfile?.waliId === actorRes.actor.id ||
        recProfile?.waliId === actorRes.actor.id;

      if (!canDecideProposal(actorRes.actor, payload.action, proposal, isLinkedWali)) {
        const err = apiError(
          403,
          "FORBIDDEN",
          "Your role is not authorized to perform this proposal action.",
        );
        return NextResponse.json(err.body, {
          status: err.status,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        });
      }

      const nowIso = new Date().toISOString();
      const walisVerified = await adapter.hasVerifiedWaliBothParties(
        proposal.proposerId,
        proposal.recipientId,
      );
      let thread = await adapter.getThreadByProposalId(proposal.id);
      const currentStatus = thread
        ? thread.status
        : walisVerified
          ? NASEEB_STATUS.PENDING_PAIR_APPROVAL
          : NASEEB_STATUS.LOCKED_NO_WALI;

      const proposalPatch: Record<string, unknown> = {};
      let eventType = "PROPOSAL_DECISION";

      if (payload.action === "approve_ustadh") {
        proposalPatch.pair_ustadh_approved = true;
        proposalPatch.pair_ustadh_id = actorRes.actor.id;
        proposalPatch.pair_ustadh_approved_at = nowIso;
        if (proposal.pairUstadhahApproved && proposal.status === "pending_pair") {
          proposalPatch.status = "awaiting_response";
        }
        eventType = "PAIR_APPROVED_USTADH";
      } else if (payload.action === "approve_ustadhah") {
        proposalPatch.pair_ustadhah_approved = true;
        proposalPatch.pair_ustadhah_id = actorRes.actor.id;
        proposalPatch.pair_ustadhah_approved_at = nowIso;
        if (proposal.pairUstadhApproved && proposal.status === "pending_pair") {
          proposalPatch.status = "awaiting_response";
        }
        eventType = "PAIR_APPROVED_USTADHAH";
      } else if (payload.action === "accept") {
        if (!(proposal.pairUstadhApproved && proposal.pairUstadhahApproved)) {
          const err = apiError(
            409,
            "MISSING_PAIR_SCHOLAR_APPROVAL",
            "Both ustadh and ustadhah must approve before accepting.",
          );
          return NextResponse.json(err.body, {
            status: err.status,
            headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
          });
        }
        if (!walisVerified) {
          const err = apiError(
            409,
            "MISSING_VERIFIED_WALI",
            "Both parties must have a verified wali before a match thread can open.",
          );
          return NextResponse.json(err.body, {
            status: err.status,
            headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
          });
        }
        if (proposal.status !== "awaiting_response") {
          const err = apiError(
            409,
            "CONFLICT_INVALID_TRANSITION",
            "Proposal is not awaiting seeker consent.",
          );
          return NextResponse.json(err.body, {
            status: err.status,
            headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
          });
        }

        const isProposer = actorRes.actor.id === proposal.proposerId;
        const proposerAcceptedAt = isProposer
          ? nowIso
          : (proposal.proposerAcceptedAt ?? null);
        const recipientAcceptedAt = !isProposer
          ? nowIso
          : (proposal.recipientAcceptedAt ?? null);

        if (isProposer) proposalPatch.proposer_accepted_at = nowIso;
        else proposalPatch.recipient_accepted_at = nowIso;

        if (proposerAcceptedAt && recipientAcceptedAt) {
          proposalPatch.status = "active";
          if (!thread) {
            const { data: newThread, error: threadErr } = await service
              .from("match_threads")
              .insert({
                proposal_id: proposal.id,
                stage: 6,
                status: NASEEB_STATUS.PENDING_PAIR_APPROVAL,
              })
              .select("id, proposal_id, stage, status, cooling_off_until, created_at")
              .single();
            if (threadErr || !newThread) {
              const err = apiError(
                409,
                "MISSING_VERIFIED_WALI",
                threadErr?.message ?? "Failed to open match thread.",
              );
              return NextResponse.json(err.body, {
                status: err.status,
                headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
              });
            }
            thread = {
              id: String(newThread.id),
              proposalId: String(newThread.proposal_id),
              stage: Number(newThread.stage) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8,
              status: String(newThread.status) as typeof NASEEB_STATUS.PENDING_PAIR_APPROVAL,
              coolingOffUntil: newThread.cooling_off_until
                ? String(newThread.cooling_off_until)
                : null,
              createdAt: String(newThread.created_at),
            };
          }
          eventType = "PROPOSAL_ACCEPTED_BOTH";
        } else {
          eventType = "PROPOSAL_CONSENT_RECORDED";
        }
      } else if (payload.action === "decline") {
        proposalPatch.status = "declined";
        proposalPatch.declined_by_id = actorRes.actor.id;
        proposalPatch.declined_at = nowIso;
        proposalPatch.closed_at = nowIso;
        proposalPatch.private_decline_reason =
          typeof payload.privateDeclineReason === "string"
            ? payload.privateDeclineReason.trim() || null
            : null;
        if (thread && thread.status !== NASEEB_STATUS.CLOSED_RESPECTFUL) {
          await service
            .from("match_threads")
            .update({ status: NASEEB_STATUS.CLOSED_RESPECTFUL, stage: 8, closed_at: nowIso })
            .eq("id", thread.id);
        }
        eventType = "PROPOSAL_DECLINED";
      } else if (payload.action === "hold_for_review") {
        const check = canTransitionStatus(
          currentStatus,
          NASEEB_STATUS.HELD_FOR_REVIEW,
          { hasVerifiedWaliBothParties: walisVerified },
        );
        if (!check.allowed) {
          const err = apiError(409, "CONFLICT_INVALID_TRANSITION", check.message);
          return NextResponse.json(err.body, {
            status: err.status,
            headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
          });
        }
        if (thread) {
          const { data: updT } = await service
            .from("match_threads")
            .update({ status: NASEEB_STATUS.HELD_FOR_REVIEW })
            .eq("id", thread.id)
            .select("id, proposal_id, stage, status, cooling_off_until, created_at")
            .single();
          if (updT) {
            thread = {
              id: String(updT.id),
              proposalId: String(updT.proposal_id),
              stage: Number(updT.stage) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8,
              status: String(updT.status) as typeof NASEEB_STATUS.HELD_FOR_REVIEW,
              coolingOffUntil: updT.cooling_off_until ? String(updT.cooling_off_until) : null,
              createdAt: String(updT.created_at),
            };
          }
        }
        proposalPatch.status = "pending_pair";
        eventType = "PROPOSAL_HELD_FOR_REVIEW";
      } else if (payload.action === "cooling_off") {
        const until =
          typeof payload.coolingOffUntil === "string"
            ? payload.coolingOffUntil.trim()
            : "";
        const untilMs = until ? new Date(until).getTime() : Number.NaN;
        if (!until || Number.isNaN(untilMs) || untilMs <= Date.now()) {
          const err = apiError(
            400,
            "COOLING_OFF_REQUIRED",
            "A future ISO coolingOffUntil timestamp is required for COOLING_OFF_7D.",
          );
          return NextResponse.json(err.body, {
            status: err.status,
            headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
          });
        }
        const check = canTransitionStatus(
          currentStatus,
          NASEEB_STATUS.COOLING_OFF_7D,
          { coolingOffUntil: until },
        );
        if (!check.allowed) {
          const err = apiError(409, "CONFLICT_INVALID_TRANSITION", check.message);
          return NextResponse.json(err.body, {
            status: err.status,
            headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
          });
        }
        if (thread) {
          const { data: updT } = await service
            .from("match_threads")
            .update({ status: NASEEB_STATUS.COOLING_OFF_7D, cooling_off_until: until })
            .eq("id", thread.id)
            .select("id, proposal_id, stage, status, cooling_off_until, created_at")
            .single();
          if (updT) {
            thread = {
              id: String(updT.id),
              proposalId: String(updT.proposal_id),
              stage: Number(updT.stage) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8,
              status: String(updT.status) as typeof NASEEB_STATUS.COOLING_OFF_7D,
              coolingOffUntil: updT.cooling_off_until ? String(updT.cooling_off_until) : null,
              createdAt: String(updT.created_at),
            };
          }
        } else {
          // No thread yet: safely pause proposal status so cooling-off takes effect immediately.
          proposalPatch.status = "pending_pair";
          proposalPatch.scholar_rationale = `Cooling-off requested until ${until}`;
        }
        eventType = "COOLING_OFF_STARTED";
      } else if (payload.action === "close_respectful") {
        const check = canTransitionStatus(
          currentStatus,
          NASEEB_STATUS.CLOSED_RESPECTFUL,
        );
        if (!check.allowed) {
          const err = apiError(409, "CONFLICT_INVALID_TRANSITION", check.message);
          return NextResponse.json(err.body, {
            status: err.status,
            headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
          });
        }
        proposalPatch.status = "closed_respectful";
        proposalPatch.closed_at = nowIso;
        if (thread) {
          const { data: updT } = await service
            .from("match_threads")
            .update({ status: NASEEB_STATUS.CLOSED_RESPECTFUL, stage: 8, closed_at: nowIso })
            .eq("id", thread.id)
            .select("id, proposal_id, stage, status, cooling_off_until, created_at")
            .single();
          if (updT) {
            thread = {
              id: String(updT.id),
              proposalId: String(updT.proposal_id),
              stage: Number(updT.stage) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8,
              status: String(updT.status) as typeof NASEEB_STATUS.CLOSED_RESPECTFUL,
              coolingOffUntil: updT.cooling_off_until ? String(updT.cooling_off_until) : null,
              createdAt: String(updT.created_at),
            };
          }
        }
        eventType = "PROPOSAL_CLOSED_RESPECTFUL";
      }

      let updatedProposal = proposal;
      if (Object.keys(proposalPatch).length > 0) {
        const { data: updP, error: updErr } = await service
          .from("proposals")
          .update(proposalPatch)
          .eq("id", proposal.id)
          .select(
            "id, proposer_id, recipient_id, status, expires_at, pair_ustadh_approved, pair_ustadhah_approved, proposer_accepted_at, recipient_accepted_at, created_at",
          )
          .single();

        if (updErr || !updP) {
          const err = apiError(
            updErr?.code === "23514" ? 409 : 500,
            updErr?.code === "23514" ? "CONFLICT_INVALID_TRANSITION" : "INTERNAL_ERROR",
            updErr?.message ?? "Failed to update proposal decision.",
          );
          return NextResponse.json(err.body, {
            status: err.status,
            headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
          });
        }

        updatedProposal = {
          id: String(updP.id),
          proposerId: String(updP.proposer_id),
          recipientId: String(updP.recipient_id),
          status: String(updP.status) as typeof proposal.status,
          expiresAt: String(updP.expires_at),
          pairUstadhApproved: Boolean(updP.pair_ustadh_approved),
          pairUstadhahApproved: Boolean(updP.pair_ustadhah_approved),
          proposerAcceptedAt: updP.proposer_accepted_at ? String(updP.proposer_accepted_at) : null,
          recipientAcceptedAt: updP.recipient_accepted_at ? String(updP.recipient_accepted_at) : null,
          privateDeclineReason: null,
          createdAt: String(updP.created_at),
        };
      }

      const auditRes = await adapter.appendAuditEvent({
        actorId: actorRes.actor.id,
        actorRole: actorRes.actor.role,
        eventType,
        entityId: updatedProposal.id,
        reasonCode: payload.action.toUpperCase(),
        metadata: {
          action: payload.action,
          status: updatedProposal.status,
          threadId: thread?.id ?? null,
          threadStatus: thread?.status ?? null,
        },
        createdAt: nowIso,
      });

      if (payload.action === "approve_ustadh" && proposalPatch.status === "awaiting_response") {
        await Promise.all([
          sendSafeNotification(service, {
            recipientId: proposal.proposerId,
            category: "proposal",
            title: "A proposal is ready for your decision",
            bodySafe: "Both scholars have approved an introduction. Review it privately in Proposals.",
            entityType: "proposal",
            entityId: proposal.id,
          }),
          sendSafeNotification(service, {
            recipientId: proposal.recipientId,
            category: "proposal",
            title: "A proposal is ready for your decision",
            bodySafe: "Both scholars have approved an introduction. Review it privately in Proposals.",
            entityType: "proposal",
            entityId: proposal.id,
          }),
        ]);
      } else if (payload.action === "approve_ustadhah" && proposalPatch.status === "awaiting_response") {
        await Promise.all([
          sendSafeNotification(service, {
            recipientId: proposal.proposerId,
            category: "proposal",
            title: "A proposal is ready for your decision",
            bodySafe: "Both scholars have approved an introduction. Review it privately in Proposals.",
            entityType: "proposal",
            entityId: proposal.id,
          }),
          sendSafeNotification(service, {
            recipientId: proposal.recipientId,
            category: "proposal",
            title: "A proposal is ready for your decision",
            bodySafe: "Both scholars have approved an introduction. Review it privately in Proposals.",
            entityType: "proposal",
            entityId: proposal.id,
          }),
        ]);
      }

      const responseBody = {
        persistence: "supabase",
        proposal: toSafeProposalProjection(updatedProposal),
        thread,
        auditEventHash: auditRes.ok ? auditRes.event.eventHash : null,
      };
      await saveDbIdempotency(service, {
        idempotencyKey: idemRes.key,
        actorId: actorRes.actor.id,
        actionType: `proposal_decision:${proposal.id}`,
        fingerprint,
        statusCode: 200,
        responseBody,
        entityId: updatedProposal.id,
      });

      return NextResponse.json(responseBody, {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          "X-Auth-Source": actorRes.source,
          "X-Store-Mode": mode,
          "X-Idempotency-Replayed": "false",
        },
      });
    }
  }

  const result = handleProposalDecision(
    getDefaultStore(),
    actorRes.actor,
    id,
    idemRes.key,
    body,
  );

  return NextResponse.json(
    result.status >= 200 && result.status < 300
      ? { persistence: "non-persistent-demo", ...result.body }
      : result.body,
    {
      status: result.status,
      headers: {
        "Cache-Control": "no-store",
        "X-Auth-Source": actorRes.source,
        "X-Store-Mode": "memory-demo",
        "X-Idempotency-Replayed": result.replayed ? "true" : "false",
      },
    },
  );
}
