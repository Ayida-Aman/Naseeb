import { NextRequest, NextResponse } from "next/server";
import {
  apiError,
  canDecideProposal,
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

    const client = await createSupabaseServerClient();
    const service = createSupabaseServiceClient();
    if (client) {
      const adapter = new SupabaseNaseebStore(
        client as unknown as SupabaseLikeClient,
        service as unknown as SupabaseLikeClient | null,
      );
      const proposal = await adapter.getProposalById(id);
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

      const patch: Parameters<typeof adapter.updateProposal>[1] = {};
      if (payload.action === "approve_ustadh") {
        patch.pairUstadhApproved = true;
        if (proposal.pairUstadhahApproved) patch.status = "awaiting_response";
      } else if (payload.action === "approve_ustadhah") {
        patch.pairUstadhahApproved = true;
        if (proposal.pairUstadhApproved) patch.status = "awaiting_response";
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
        patch.status = "active";
        if (!thread) {
          const createdThread = await adapter.createThread({
            proposalId: proposal.id,
            stage: 6,
            status: NASEEB_STATUS.PENDING_PAIR_APPROVAL,
          });
          if (!createdThread.ok) {
            const err = apiError(
              createdThread.status,
              createdThread.code,
              createdThread.message,
            );
            return NextResponse.json(err.body, {
              status: err.status,
              headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
            });
          }
          thread = createdThread.thread;
        }
      } else if (payload.action === "decline") {
        patch.status = "declined";
        patch.privateDeclineReason =
          typeof payload.privateDeclineReason === "string"
            ? payload.privateDeclineReason.trim() || null
            : null;
      } else if (payload.action === "cooling_off") {
        const until =
          typeof payload.coolingOffUntil === "string"
            ? payload.coolingOffUntil.trim()
            : "";
        if (!until || Number.isNaN(new Date(until).getTime())) {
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
          const updT = await adapter.updateThread(thread.id, {
            status: NASEEB_STATUS.COOLING_OFF_7D,
            coolingOffUntil: until,
          });
          if (updT.ok) thread = updT.thread;
        }
      } else if (payload.action === "close_respectful") {
        patch.status = "closed_respectful";
        if (thread) {
          const updT = await adapter.updateThread(thread.id, {
            status: NASEEB_STATUS.CLOSED_RESPECTFUL,
            stage: 8,
          });
          if (updT.ok) thread = updT.thread;
        }
      }

      const updated = await adapter.updateProposal(proposal.id, patch);
      if (!updated.ok) {
        const err = apiError(updated.status, updated.code, updated.message);
        return NextResponse.json(err.body, {
          status: err.status,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        });
      }

      const auditRes = await adapter.appendAuditEvent({
        actorId: actorRes.actor.id,
        actorRole: actorRes.actor.role,
        eventType: "PROPOSAL_DECISION",
        entityId: updated.proposal.id,
        reasonCode: payload.action.toUpperCase(),
        metadata: { action: payload.action, status: updated.proposal.status },
        createdAt: new Date().toISOString(),
      });

      return NextResponse.json(
        {
          persistence: "supabase",
          proposal: toSafeProposalProjection(updated.proposal),
          thread,
          auditEventHash: auditRes.ok ? auditRes.event.eventHash : null,
        },
        {
          status: 200,
          headers: {
            "Cache-Control": "no-store",
            "X-Auth-Source": actorRes.source,
            "X-Store-Mode": mode,
          },
        },
      );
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
