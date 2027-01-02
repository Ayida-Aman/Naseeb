import { NextRequest, NextResponse } from "next/server";
import { evaluateCandidateMatch } from "@/lib/matching";
import {
  apiError,
  computePayloadFingerprint,
  extractIdempotencyKey,
  resolveActorContext,
  toSafeProposalProjection,
} from "@/lib/server/contracts";
import {
  isPairBlockedByDoNotMatch,
  loadActiveProposalSeekerIds,
  loadVerifiedWaliIds,
  rowToMatchableProfile,
  sendSafeNotification,
} from "@/lib/server/notify";
import { SupabaseNaseebStore, type SupabaseLikeClient } from "@/lib/server/store";
import { checkDbIdempotency, saveDbIdempotency } from "@/lib/server/supabase-queries";
import {
  createSupabaseServerClient,
  createSupabaseServiceClient,
  resolveSupabaseSessionActor,
} from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const PROPOSAL_TTL_MS = 72 * 60 * 60 * 1000;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const actorRes = await resolveActorContext(request.headers, {
    getSessionActor: resolveSupabaseSessionActor,
  });
  if (!actorRes.ok) {
    return NextResponse.json(actorRes.response.body, { status: actorRes.response.status });
  }
  if (actorRes.actor.role !== "ustadh" && actorRes.actor.role !== "ustadhah") {
    const err = apiError(403, "FORBIDDEN", "Only an assigned scholar can decide on recommendations.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const idemRes = extractIdempotencyKey(request.headers);
  if (!idemRes.ok) {
    return NextResponse.json(idemRes.response.body, { status: idemRes.response.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    const err = apiError(400, "BAD_REQUEST", "Request body must be valid JSON.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const { id } = await params;
  const client = await createSupabaseServerClient();
  const service = createSupabaseServiceClient();
  if (!client || !service) {
    const err = apiError(503, "INTERNAL_ERROR", "Supabase is not configured.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const fingerprint = computePayloadFingerprint(body);
  const idemCheck = await checkDbIdempotency(service, idemRes.key, fingerprint);
  if (idemCheck.hit) {
    if (idemCheck.conflict) {
      const err = apiError(409, "CONFLICT_IDEMPOTENCY_MISMATCH", "Idempotency-Key payload mismatch.");
      return NextResponse.json(err.body, { status: err.status });
    }
    return NextResponse.json(idemCheck.body, {
      status: idemCheck.status,
      headers: { "Cache-Control": "no-store", "X-Idempotency-Replayed": "true" },
    });
  }

  const payload = (body ?? {}) as {
    decision?: unknown;
    scholarNote?: unknown;
  };
  const decision = payload.decision;
  if (decision !== "dismiss" && decision !== "needs_review" && decision !== "select") {
    const err = apiError(400, "BAD_REQUEST", "Decision must be dismiss, needs_review, or select.");
    return NextResponse.json(err.body, { status: err.status });
  }
  const scholarNote =
    typeof payload.scholarNote === "string" ? payload.scholarNote.trim().slice(0, 1000) : null;

  const { data: rec } = await service
    .from("match_recommendations")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!rec) {
    const err = apiError(404, "NOT_FOUND", "Recommendation not found.");
    return NextResponse.json(err.body, { status: err.status });
  }

  // Enforce assigned same-gender scholar owns the target seeker
  const { data: assign } = await service
    .from("scholar_assignments")
    .select("id")
    .eq("seeker_id", String(rec.for_seeker_id))
    .eq("scholar_id", actorRes.actor.id)
    .eq("is_active", true)
    .maybeSingle();

  if (!assign) {
    const err = apiError(403, "FORBIDDEN", "Only the assigned scholar for this seeker can act on this recommendation.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const nowIso = new Date().toISOString();
  const adapter = new SupabaseNaseebStore(
    client as unknown as SupabaseLikeClient,
    service as unknown as SupabaseLikeClient,
  );

  if (decision === "dismiss" || decision === "needs_review") {
    const nextStatus = decision === "dismiss" ? "dismissed" : "needs_review";
    await service
      .from("match_recommendations")
      .update({
        status: nextStatus,
        scholar_note: scholarNote,
        decided_by: actorRes.actor.id,
        decided_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", id);

    const auditRes = await adapter.appendAuditEvent({
      actorId: actorRes.actor.id,
      actorRole: actorRes.actor.role,
      eventType: "MATCH_RECOMMENDATION_UPDATED",
      entityId: id,
      reasonCode: nextStatus.toUpperCase(),
      metadata: {
        status: nextStatus,
        forSeekerId: String(rec.for_seeker_id),
        // Never log private scholar_note text into audit metadata.
      },
      createdAt: nowIso,
    });

    const responseBody = {
      recommendationId: id,
      status: nextStatus,
      auditEventHash: auditRes.ok ? auditRes.event.eventHash : null,
    };
    await saveDbIdempotency(service, {
      idempotencyKey: idemRes.key,
      actorId: actorRes.actor.id,
      actionType: `rec_decide:${id}`,
      fingerprint,
      statusCode: 200,
      responseBody,
      entityId: id,
    });
    return NextResponse.json(responseBody, { status: 200, headers: { "Cache-Control": "no-store" } });
  }

  // decision === "select": re-verify ALL eligibility gates, do_not_match, and active proposals!
  const [
    { data: seekerRow },
    { data: candRow },
    verifiedWaliIds,
    activeProposalSeekerIds,
    dnmBlocked,
  ] = await Promise.all([
    service.from("profiles").select("*").eq("id", String(rec.for_seeker_id)).maybeSingle(),
    service.from("profiles").select("*").eq("id", String(rec.candidate_id)).maybeSingle(),
    loadVerifiedWaliIds(service),
    loadActiveProposalSeekerIds(service),
    isPairBlockedByDoNotMatch(service, String(rec.for_seeker_id), String(rec.candidate_id)),
  ]);

  if (!seekerRow || !candRow) {
    const err = apiError(404, "NOT_FOUND", "One of the seekers is no longer available.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const seekerProfile = rowToMatchableProfile(
    seekerRow as Record<string, unknown>,
    verifiedWaliIds,
    activeProposalSeekerIds,
  );
  const candProfile = rowToMatchableProfile(
    candRow as Record<string, unknown>,
    verifiedWaliIds,
    activeProposalSeekerIds,
  );

  const recheck = evaluateCandidateMatch(seekerProfile, candProfile, {
    blockedByDoNotMatch: dnmBlocked,
  });
  if (!recheck.eligible) {
    const err = apiError(
      409,
      "CONFLICT_INVALID_TRANSITION",
      `Proposal cannot be initiated: ${recheck.blockedReasons.join(" ")}`,
    );
    return NextResponse.json(err.body, { status: err.status });
  }

  const expiresAt = new Date(Date.now() + PROPOSAL_TTL_MS).toISOString();
  const { data: proposalRow, error: propErr } = await service
    .from("proposals")
    .insert({
      proposer_id: seekerProfile.id,
      recipient_id: candProfile.id,
      status: "pending_pair",
      expires_at: expiresAt,
      pair_ustadh_approved: false,
      pair_ustadhah_approved: false,
      recommendation_id: id,
      proposed_by_scholar_id: actorRes.actor.id,
      scholar_rationale: scholarNote || "Selected from explainable shortlist pending dual-scholar approval.",
    })
    .select(
      "id, proposer_id, recipient_id, status, expires_at, pair_ustadh_approved, pair_ustadhah_approved, proposer_accepted_at, recipient_accepted_at, created_at",
    )
    .single();

  if (propErr || !proposalRow) {
    const err = apiError(
      propErr?.code === "23505" ? 409 : 400,
      propErr?.code === "23505" ? "CONFLICT_ACTIVE_PROPOSAL" : "CONFLICT_INVALID_TRANSITION",
      propErr?.message ?? "Failed to initiate proposal.",
    );
    return NextResponse.json(err.body, { status: err.status });
  }

  await service
    .from("match_recommendations")
    .update({
      status: "selected",
      scholar_note: scholarNote,
      decided_by: actorRes.actor.id,
      decided_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", id);

  const auditRes = await adapter.appendAuditEvent({
    actorId: actorRes.actor.id,
    actorRole: actorRes.actor.role,
    eventType: "PROPOSAL_CREATED",
    entityId: String(proposalRow.id),
    reasonCode: "SELECTED_FROM_SHORTLIST",
    metadata: {
      recommendationId: id,
      proposerId: seekerProfile.id,
      recipientId: candProfile.id,
      expiresAt,
    },
    createdAt: nowIso,
  });

  // Notify counterpart scholar role peers for dual approval (NOT seekers until both approve!)
  const otherScholarRole = actorRes.actor.role === "ustadh" ? "ustadhah" : "ustadh";
  const { data: peerScholars } = await service
    .from("profiles")
    .select("id")
    .eq("role", otherScholarRole);
  for (const peer of peerScholars ?? []) {
    await sendSafeNotification(service, {
      recipientId: String(peer.id),
      category: "proposal",
      title: "Proposal awaiting pair approval",
      bodySafe: "A new scholar-initiated proposal is ready for independent dual-scholar review.",
      entityType: "proposal",
      entityId: String(proposalRow.id),
    });
  }

  const responseBody = {
    recommendationId: id,
    status: "selected",
    proposal: toSafeProposalProjection({
      id: String(proposalRow.id),
      proposerId: String(proposalRow.proposer_id),
      recipientId: String(proposalRow.recipient_id),
      status: "pending_pair",
      expiresAt: String(proposalRow.expires_at),
      pairUstadhApproved: false,
      pairUstadhahApproved: false,
      proposerAcceptedAt: null,
      recipientAcceptedAt: null,
      privateDeclineReason: null,
      createdAt: String(proposalRow.created_at),
    }),
    auditEventHash: auditRes.ok ? auditRes.event.eventHash : null,
  };
  await saveDbIdempotency(service, {
    idempotencyKey: idemRes.key,
    actorId: actorRes.actor.id,
    actionType: `rec_decide:${id}`,
    fingerprint,
    statusCode: 201,
    responseBody,
    entityId: String(proposalRow.id),
  });

  return NextResponse.json(responseBody, { status: 201, headers: { "Cache-Control": "no-store" } });
}
