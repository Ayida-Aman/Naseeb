import { NextRequest, NextResponse } from "next/server";
import {
  apiError,
  canCreateProposal,
  computePayloadFingerprint,
  extractIdempotencyKey,
  resolveActorContext,
  toSafeProposalProjection,
} from "@/lib/server/contracts";
import {
  SupabaseNaseebStore,
  getDefaultStore,
  getWorkspaceSnapshot,
  handleCreateProposal,
  resolvePersistenceMode,
  type SupabaseLikeClient,
} from "@/lib/server/store";
import {
  isPairBlockedByDoNotMatch,
  loadActiveProposalSeekerIds,
  loadVerifiedWaliIds,
  rowToMatchableProfile,
} from "@/lib/server/notify";
import { getPoolEligibilityIssues } from "@/lib/matching";
import {
  checkDbIdempotency,
  fetchAuthorizedSnapshot,
  saveDbIdempotency,
} from "@/lib/server/supabase-queries";
import {
  createSupabaseServerClient,
  createSupabaseServiceClient,
  resolveSupabaseSessionActor,
} from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const PROPOSAL_TTL_MS = 72 * 60 * 60 * 1000;

export async function GET(request: NextRequest) {
  const actorRes = await resolveActorContext(request.headers, {
    getSessionActor: resolveSupabaseSessionActor,
  });
  if (!actorRes.ok) {
    return NextResponse.json(actorRes.response.body, {
      status: actorRes.response.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const mode = resolvePersistenceMode(actorRes.source);
  if (mode === "supabase") {
    const client = await createSupabaseServerClient();
    const service = createSupabaseServiceClient();
    if (client) {
      const snapshot = await fetchAuthorizedSnapshot(client, service, actorRes.actor);
      return NextResponse.json(
        {
          source: actorRes.source,
          persistence: "supabase",
          actor: actorRes.actor,
          ...snapshot,
        },
        {
          status: 200,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        },
      );
    }
  }

  const snapshot = getWorkspaceSnapshot(getDefaultStore(), actorRes.actor.role);
  return NextResponse.json(
    {
      source: actorRes.source,
      persistence: "non-persistent-demo",
      actor: actorRes.actor,
      ...snapshot,
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store", "X-Store-Mode": "memory-demo" },
    },
  );
}

export async function POST(request: NextRequest) {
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

    if (!canCreateProposal(actorRes.actor)) {
      const err = apiError(
        403,
        "FORBIDDEN",
        "Only scholars or admins may initiate a proposal.",
      );
      return NextResponse.json(err.body, {
        status: err.status,
        headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
      });
    }

    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      const err = apiError(400, "BAD_REQUEST", "Request body must be a JSON object.");
      return NextResponse.json(err.body, {
        status: err.status,
        headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
      });
    }

    const payload = body as { proposerId?: unknown; recipientId?: unknown };
    const proposerId =
      typeof payload.proposerId === "string" ? payload.proposerId.trim() : "";
    const recipientId =
      typeof payload.recipientId === "string" ? payload.recipientId.trim() : "";

    if (!proposerId || !recipientId || proposerId === recipientId) {
      const err = apiError(
        400,
        "BAD_REQUEST",
        "Distinct proposerId and recipientId are required.",
      );
      return NextResponse.json(err.body, {
        status: err.status,
        headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
      });
    }

    if (client && service) {
      // Enforce full Chunk 5 eligibility gates before initiating a live proposal.
      const [{ data: propRow }, { data: recRow }, verifiedWaliIds, activeSeekerIds, dnmBlocked] =
        await Promise.all([
          service.from("profiles").select("*").eq("id", proposerId).maybeSingle(),
          service.from("profiles").select("*").eq("id", recipientId).maybeSingle(),
          loadVerifiedWaliIds(service),
          loadActiveProposalSeekerIds(service),
          isPairBlockedByDoNotMatch(service, proposerId, recipientId),
        ]);

      if (!propRow || !recRow) {
        const err = apiError(404, "NOT_FOUND", "One or both seekers were not found.");
        return NextResponse.json(err.body, { status: err.status, headers: { "Cache-Control": "no-store", "X-Store-Mode": mode } });
      }
      if (dnmBlocked) {
        const err = apiError(409, "CONFLICT_INVALID_TRANSITION", "Pairing is blocked by do_not_match policy.");
        return NextResponse.json(err.body, { status: err.status, headers: { "Cache-Control": "no-store", "X-Store-Mode": mode } });
      }
      const pProfile = rowToMatchableProfile(propRow as Record<string, unknown>, verifiedWaliIds, activeSeekerIds);
      const rProfile = rowToMatchableProfile(recRow as Record<string, unknown>, verifiedWaliIds, activeSeekerIds);
      if (pProfile.gender && rProfile.gender && pProfile.gender === rProfile.gender) {
        const err = apiError(400, "BAD_REQUEST", "Proposals must be between opposite-gender seekers.");
        return NextResponse.json(err.body, { status: err.status, headers: { "Cache-Control": "no-store", "X-Store-Mode": mode } });
      }
      const pIssues = getPoolEligibilityIssues(pProfile);
      const rIssues = getPoolEligibilityIssues(rProfile);
      if (pIssues.length > 0 || rIssues.length > 0) {
        const err = apiError(
          409,
          "CONFLICT_INVALID_TRANSITION",
          `Eligibility check failed: ${[...pIssues.map((i) => `Proposer: ${i}`), ...rIssues.map((i) => `Recipient: ${i}`)].join(" ")}`,
        );
        return NextResponse.json(err.body, { status: err.status, headers: { "Cache-Control": "no-store", "X-Store-Mode": mode } });
      }

      const adapter = new SupabaseNaseebStore(
        client as unknown as SupabaseLikeClient,
        service as unknown as SupabaseLikeClient | null,
      );
      const createdAt = new Date();
      const expiresAt = new Date(
        createdAt.getTime() + PROPOSAL_TTL_MS,
      ).toISOString();
      const created = await adapter.createProposal({
        proposerId,
        recipientId,
        expiresAt,
      });
      if (!created.ok) {
        const err = apiError(created.status, created.code, created.message);
        await saveDbIdempotency(service, {
          idempotencyKey: idemRes.key,
          actorId: actorRes.actor.id,
          actionType: "create_proposal",
          fingerprint,
          statusCode: err.status,
          responseBody: err.body as unknown as Record<string, unknown>,
        });
        return NextResponse.json(err.body, {
          status: err.status,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        });
      }

      const auditRes = await adapter.appendAuditEvent({
        actorId: actorRes.actor.id,
        actorRole: actorRes.actor.role,
        eventType: "PROPOSAL_CREATED",
        entityId: created.proposal.id,
        reasonCode: "SCHOLAR_PROPOSED",
        metadata: { proposerId, recipientId, expiresAt },
        createdAt: createdAt.toISOString(),
      });

      const responseBody = {
        persistence: "supabase",
        proposal: toSafeProposalProjection(created.proposal),
        auditEventHash: auditRes.ok ? auditRes.event.eventHash : null,
      };
      await saveDbIdempotency(service, {
        idempotencyKey: idemRes.key,
        actorId: actorRes.actor.id,
        actionType: "create_proposal",
        fingerprint,
        statusCode: 201,
        responseBody,
        entityId: created.proposal.id,
      });

      return NextResponse.json(responseBody, {
        status: 201,
        headers: {
          "Cache-Control": "no-store",
          "X-Auth-Source": actorRes.source,
          "X-Store-Mode": mode,
          "X-Idempotency-Replayed": "false",
        },
      });
    }
  }

  const result = handleCreateProposal(
    getDefaultStore(),
    actorRes.actor,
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
