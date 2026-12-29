import { NextRequest, NextResponse } from "next/server";
import {
  validateCertificateReview,
  type PreparationSubmissionStatus,
} from "@/lib/prepare";
import {
  apiError,
  extractIdempotencyKey,
  resolveActorContext,
} from "@/lib/server/contracts";
import {
  SupabaseNaseebStore,
  type SupabaseLikeClient,
} from "@/lib/server/store";
import {
  createSupabaseServerClient,
  createSupabaseServiceClient,
  resolveSupabaseSessionActor,
} from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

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

  if (
    actorRes.actor.role !== "ustadh" &&
    actorRes.actor.role !== "ustadhah" &&
    actorRes.actor.role !== "admin"
  ) {
    const err = apiError(403, "FORBIDDEN", "Only authorized scholars or admins may review certificates.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const idemRes = extractIdempotencyKey(request.headers);
  if (!idemRes.ok) {
    return NextResponse.json(idemRes.response.body, { status: idemRes.response.status });
  }

  let body: { decision?: "approve" | "reject"; reason?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    const err = apiError(400, "BAD_REQUEST", "Invalid JSON body.");
    return NextResponse.json(err.body, { status: err.status });
  }

  if (body.decision !== "approve" && body.decision !== "reject") {
    const err = apiError(400, "BAD_REQUEST", "Decision must be approve or reject.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const { id } = await params;
  const client = await createSupabaseServerClient();
  const service = createSupabaseServiceClient();
  if (!client || !service) {
    const err = apiError(503, "INTERNAL_ERROR", "Supabase is not configured.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const { data: existing } = await service
    .from("preparation_submissions")
    .select("id, seeker_id, status")
    .eq("id", id)
    .maybeSingle();

  if (!existing) {
    const err = apiError(404, "NOT_FOUND", "Certificate submission not found.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const check = validateCertificateReview({
    currentStatus: String(existing.status) as PreparationSubmissionStatus,
    decision: body.decision,
    reason: body.reason,
  });
  if (!check.ok) {
    const err = apiError(check.status, check.status === 409 ? "CONFLICT_INVALID_TRANSITION" : "BAD_REQUEST", check.message);
    return NextResponse.json(err.body, { status: err.status });
  }

  const nowIso = new Date().toISOString();
  const { data: updated, error } = await service
    .from("preparation_submissions")
    .update({
      status: check.nextStatus,
      reviewed_by: actorRes.actor.id,
      reviewed_at: nowIso,
      review_reason: check.reason,
    })
    .eq("id", id)
    .select("id, seeker_id, status, reviewed_at, review_reason")
    .single();

  if (error || !updated) {
    const err = apiError(500, "INTERNAL_ERROR", error?.message ?? "Failed to save review.");
    return NextResponse.json(err.body, { status: err.status });
  }

  if (check.nextStatus === "approved") {
    await service
      .from("profiles")
      .update({
        preparation_method: "certificate",
        preparation_verified_at: nowIso,
        course_completed_at: nowIso,
      })
      .eq("id", String(existing.seeker_id));
  }

  const adapter = new SupabaseNaseebStore(
    client as unknown as SupabaseLikeClient,
    service as unknown as SupabaseLikeClient,
  );
  await adapter.appendAuditEvent({
    actorId: actorRes.actor.id,
    actorRole: actorRes.actor.role,
    eventType: check.nextStatus === "approved" ? "CERT_APPROVED" : "CERT_REJECTED",
    entityId: id,
    reasonCode: check.nextStatus === "approved" ? "MANUAL_APPROVAL" : "MANUAL_REJECTION",
    metadata: {
      seekerId: String(existing.seeker_id),
      outcome: check.nextStatus,
      reason: check.reason,
    },
    createdAt: nowIso,
  });

  return NextResponse.json({ submission: updated }, { status: 200 });
}
