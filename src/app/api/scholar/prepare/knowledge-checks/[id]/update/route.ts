import { NextRequest, NextResponse } from "next/server";
import {
  validateKnowledgeCheckSchedule,
  type KnowledgeCheckModality,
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
    const err = apiError(403, "FORBIDDEN", "Only authorized scholars or admins may manage knowledge checks.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const idemRes = extractIdempotencyKey(request.headers);
  if (!idemRes.ok) {
    return NextResponse.json(idemRes.response.body, { status: idemRes.response.status });
  }

  let body: {
    action?: "schedule" | "pass" | "fail" | "cancel";
    modality?: KnowledgeCheckModality;
    scheduledAt?: string;
    venueName?: string;
    venueAddress?: string;
    meetingInstructions?: string;
    feedback?: string;
    scholarPrivateNotes?: string;
    reassessmentAllowedAfter?: string | null;
    cancellationReason?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    const err = apiError(400, "BAD_REQUEST", "Invalid JSON body.");
    return NextResponse.json(err.body, { status: err.status });
  }

  if (!body.action || !["schedule", "pass", "fail", "cancel"].includes(body.action)) {
    const err = apiError(400, "BAD_REQUEST", "Action must be schedule, pass, fail, or cancel.");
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
    .from("knowledge_check_requests")
    .select("id, seeker_id, status, modality, assigned_scholar_id")
    .eq("id", id)
    .maybeSingle();

  if (!existing) {
    const err = apiError(404, "NOT_FOUND", "Knowledge check request not found.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const { data: seeker } = await service
    .from("profiles")
    .select("gender")
    .eq("id", String(existing.seeker_id))
    .maybeSingle();

  // Enforce same-gender scholar boundary for ustadh / ustadhah
  if (actorRes.actor.role === "ustadh" && seeker?.gender !== "male") {
    const err = apiError(403, "FORBIDDEN", "Ustadh accounts manage knowledge checks for male seekers only.");
    return NextResponse.json(err.body, { status: err.status });
  }
  if (actorRes.actor.role === "ustadhah" && seeker?.gender !== "female") {
    const err = apiError(403, "FORBIDDEN", "Ustadhah accounts manage knowledge checks for female seekers only.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = {};
  let eventType = "KNOWLEDGE_CHECK_UPDATED";

  if (body.action === "schedule") {
    const modality: KnowledgeCheckModality =
      body.modality === "online" || body.modality === "phone" ? body.modality : "in_person";
    const schedCheck = validateKnowledgeCheckSchedule({
      modality,
      scheduledAt: body.scheduledAt ?? "",
      venueName: body.venueName,
      venueAddress: body.venueAddress,
    });
    if (!schedCheck.ok) {
      const err = apiError(400, "BAD_REQUEST", schedCheck.message);
      return NextResponse.json(err.body, { status: err.status });
    }
    patch.status = "scheduled";
    patch.modality = modality;
    patch.scheduled_at = new Date(body.scheduledAt!).toISOString();
    patch.venue_name = modality === "in_person" ? body.venueName!.trim() : null;
    patch.venue_address = modality === "in_person" ? body.venueAddress!.trim() : null;
    patch.meeting_instructions = body.meetingInstructions?.trim().slice(0, 600) || null;
    patch.reschedule_reason = null;
    if (actorRes.actor.role !== "admin") {
      patch.assigned_scholar_id = actorRes.actor.id;
    }
    eventType = "KNOWLEDGE_CHECK_SCHEDULED";
  } else if (body.action === "pass" || body.action === "fail") {
    if (!["requested", "scheduled", "reschedule_requested"].includes(String(existing.status))) {
      const err = apiError(409, "CONFLICT_INVALID_TRANSITION", "Outcome has already been recorded for this request.");
      return NextResponse.json(err.body, { status: err.status });
    }
    const feedback = body.feedback?.trim() || null;
    if (body.action === "fail" && (!feedback || feedback.length < 3)) {
      const err = apiError(400, "BAD_REQUEST", "Provide brief guidance/feedback when recording a fail outcome.");
      return NextResponse.json(err.body, { status: err.status });
    }
    patch.status = body.action === "pass" ? "passed" : "failed";
    patch.feedback = feedback;
    patch.scholar_private_notes = body.scholarPrivateNotes?.trim().slice(0, 1500) || null;
    patch.assessed_by = actorRes.actor.id;
    patch.assessed_at = nowIso;
    if (actorRes.actor.role !== "admin" && !existing.assigned_scholar_id) {
      patch.assigned_scholar_id = actorRes.actor.id;
    }
    if (body.action === "fail" && body.reassessmentAllowedAfter) {
      const parsed = new Date(body.reassessmentAllowedAfter);
      if (!Number.isNaN(parsed.getTime())) {
        patch.reassessment_allowed_after = parsed.toISOString();
      }
    }
    eventType = body.action === "pass" ? "KNOWLEDGE_CHECK_PASSED" : "KNOWLEDGE_CHECK_FAILED";
  } else if (body.action === "cancel") {
    patch.status = "cancelled";
    patch.cancellation_reason = body.cancellationReason?.trim().slice(0, 400) || null;
    patch.cancelled_by = actorRes.actor.id;
    patch.cancelled_at = nowIso;
    eventType = "KNOWLEDGE_CHECK_CANCELLED_BY_SCHOLAR";
  }

  const { data: updated, error } = await service
    .from("knowledge_check_requests")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();

  if (error || !updated) {
    const err = apiError(
      error?.code === "23514" ? 400 : 500,
      error?.code === "23514" ? "BAD_REQUEST" : "INTERNAL_ERROR",
      error?.message ?? "Failed to update knowledge check.",
    );
    return NextResponse.json(err.body, { status: err.status });
  }

  if (body.action === "pass") {
    await service
      .from("profiles")
      .update({
        preparation_method: "knowledge_check",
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
    eventType,
    entityId: id,
    reasonCode: body.action.toUpperCase(),
    metadata: {
      seekerId: String(existing.seeker_id),
      outcome: String(updated.status),
      modality: String(updated.modality),
      reassessmentAllowedAfter: updated.reassessment_allowed_after ?? null,
    },
    createdAt: nowIso,
  });

  return NextResponse.json({ knowledgeCheck: updated }, { status: 200 });
}
