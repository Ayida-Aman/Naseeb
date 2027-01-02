import { NextRequest, NextResponse } from "next/server";
import {
  validateInterviewScheduleInput,
  type InterviewModality,
  type InterviewOutcome,
} from "@/lib/matching";
import { formatEatDateTime } from "@/lib/prepare";
import {
  apiError,
  computePayloadFingerprint,
  extractIdempotencyKey,
  resolveActorContext,
} from "@/lib/server/contracts";
import { sendSafeNotification } from "@/lib/server/notify";
import { SupabaseNaseebStore, type SupabaseLikeClient } from "@/lib/server/store";
import { checkDbIdempotency, saveDbIdempotency } from "@/lib/server/supabase-queries";
import {
  createSupabaseServerClient,
  createSupabaseServiceClient,
  resolveSupabaseSessionActor,
} from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type InterviewAction =
  | "confirm"
  | "request_reschedule"
  | "reschedule"
  | "cancel"
  | "complete";

const VALID_ACTIONS = new Set<InterviewAction>([
  "confirm",
  "request_reschedule",
  "reschedule",
  "cancel",
  "complete",
]);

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
    action?: InterviewAction;
    note?: unknown;
    scheduledAt?: unknown;
    modality?: unknown;
    venueName?: unknown;
    venueAddress?: unknown;
    meetingInstructions?: unknown;
    outcome?: unknown;
    scholarNotes?: unknown;
    rubricResponses?: unknown;
  };

  if (!payload.action || !VALID_ACTIONS.has(payload.action)) {
    const err = apiError(400, "BAD_REQUEST", "Valid interview action is required.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const { data: row } = await service
    .from("interviews")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!row) {
    const err = apiError(404, "NOT_FOUND", "Interview not found.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const isSeekerOwner = actorRes.actor.id === String(row.seeker_id);
  const isAssignedScholar = actorRes.actor.id === String(row.scholar_id);
  const note = typeof payload.note === "string" ? payload.note.trim().slice(0, 500) : null;
  const nowIso = new Date().toISOString();

  const patch: Record<string, unknown> = {};
  const profilePatch: Record<string, unknown> = {};
  let eventType = "INTERVIEW_UPDATED";
  let notifyRecipientId: string | null = null;
  let notifyTitle = "";
  let notifyBody = "";

  if (payload.action === "confirm") {
    if (!isSeekerOwner) {
      const err = apiError(403, "FORBIDDEN", "Only the seeker can confirm their interview attendance.");
      return NextResponse.json(err.body, { status: err.status });
    }
    if (String(row.status) !== "scheduled") {
      const err = apiError(409, "CONFLICT_INVALID_TRANSITION", "Only scheduled interviews can be confirmed.");
      return NextResponse.json(err.body, { status: err.status });
    }
    patch.seeker_confirmed_at = nowIso;
    if (note) patch.seeker_note = note;
    eventType = "INTERVIEW_CONFIRMED_BY_SEEKER";
    notifyRecipientId = String(row.scholar_id);
    notifyTitle = "Interview confirmed";
    notifyBody = `A seeker confirmed attendance for ${formatEatDateTime(String(row.scheduled_at))}.`;
  } else if (payload.action === "request_reschedule") {
    if (!isSeekerOwner) {
      const err = apiError(403, "FORBIDDEN", "Only the seeker can request rescheduling.");
      return NextResponse.json(err.body, { status: err.status });
    }
    if (!["scheduled", "reschedule_requested"].includes(String(row.status))) {
      const err = apiError(409, "CONFLICT_INVALID_TRANSITION", "This interview cannot be rescheduled.");
      return NextResponse.json(err.body, { status: err.status });
    }
    patch.status = "reschedule_requested";
    patch.reschedule_requested_at = nowIso;
    patch.reschedule_note = note || "Seeker requested a different time.";
    eventType = "INTERVIEW_RESCHEDULE_REQUESTED";
    notifyRecipientId = String(row.scholar_id);
    notifyTitle = "Reschedule requested";
    notifyBody = `A seeker requested to reschedule the interview on ${formatEatDateTime(String(row.scheduled_at))}.`;
  } else if (payload.action === "cancel") {
    if (!isSeekerOwner && !isAssignedScholar) {
      const err = apiError(403, "FORBIDDEN", "Not authorized to cancel this interview.");
      return NextResponse.json(err.body, { status: err.status });
    }
    if (["completed", "cancelled"].includes(String(row.status))) {
      const err = apiError(409, "CONFLICT_INVALID_TRANSITION", "Interview is already closed.");
      return NextResponse.json(err.body, { status: err.status });
    }
    patch.status = "cancelled";
    patch.cancelled_by = actorRes.actor.id;
    patch.cancel_reason = note || null;
    profilePatch.interview_status = "not_scheduled";
    eventType = "INTERVIEW_CANCELLED";
    notifyRecipientId = isSeekerOwner ? String(row.scholar_id) : String(row.seeker_id);
    notifyTitle = "Interview cancelled";
    notifyBody = `The interview scheduled for ${formatEatDateTime(String(row.scheduled_at))} has been cancelled.`;
  } else if (payload.action === "reschedule") {
    if (!isAssignedScholar) {
      const err = apiError(403, "FORBIDDEN", "Only the assigned scholar can set a new interview time.");
      return NextResponse.json(err.body, { status: err.status });
    }
    const modality: InterviewModality =
      payload.modality === "online" || payload.modality === "phone" || payload.modality === "in_person"
        ? payload.modality
        : (String(row.modality) as InterviewModality);
    const scheduledAt = typeof payload.scheduledAt === "string" ? payload.scheduledAt.trim() : "";
    const venueName =
      typeof payload.venueName === "string"
        ? payload.venueName.trim()
        : (row.venue_name ? String(row.venue_name) : null);
    const venueAddress =
      typeof payload.venueAddress === "string"
        ? payload.venueAddress.trim()
        : (row.venue_address ? String(row.venue_address) : null);

    const valid = validateInterviewScheduleInput({
      modality,
      scheduledAt,
      venueName,
      venueAddress,
    });
    if (!valid.ok) {
      const err = apiError(400, "BAD_REQUEST", valid.message);
      return NextResponse.json(err.body, { status: err.status });
    }
    patch.scheduled_at = new Date(scheduledAt).toISOString();
    patch.modality = modality;
    patch.venue_name = venueName;
    patch.venue_address = venueAddress;
    patch.location_label = venueName || modality;
    if (typeof payload.meetingInstructions === "string") {
      patch.meeting_instructions = payload.meetingInstructions.trim().slice(0, 500) || null;
    }
    patch.status = "scheduled";
    patch.seeker_confirmed_at = null;
    profilePatch.interview_status = "scheduled";
    eventType = "INTERVIEW_RESCHEDULED";
    notifyRecipientId = String(row.seeker_id);
    notifyTitle = "Interview rescheduled";
    notifyBody = `Your interview has been updated to ${formatEatDateTime(String(patch.scheduled_at))}${venueName ? ` at ${venueName}` : ""}.`;
  } else if (payload.action === "complete") {
    if (!isAssignedScholar) {
      const err = apiError(403, "FORBIDDEN", "Only the assigned scholar can record interview outcomes.");
      return NextResponse.json(err.body, { status: err.status });
    }
    const outcome = payload.outcome as InterviewOutcome | undefined;
    if (!outcome || !["ready_for_match", "needs_followup", "deferred"].includes(outcome)) {
      const err = apiError(400, "BAD_REQUEST", "Valid outcome (ready_for_match, needs_followup, or deferred) is required.");
      return NextResponse.json(err.body, { status: err.status });
    }
    patch.status = outcome === "needs_followup" ? "needs_followup" : "completed";
    patch.outcome = outcome;
    patch.completed_at = nowIso;
    if (typeof payload.scholarNotes === "string") {
      patch.scholar_notes = payload.scholarNotes.trim().slice(0, 3000) || null;
    }
    if (payload.rubricResponses && typeof payload.rubricResponses === "object" && !Array.isArray(payload.rubricResponses)) {
      patch.rubric_responses = payload.rubricResponses;
    }

    profilePatch.interview_completed_at = nowIso;
    profilePatch.interview_status = outcome === "ready_for_match"
      ? "ready_for_match"
      : outcome === "needs_followup"
        ? "needs_followup"
        : "completed";
    if (outcome === "ready_for_match") {
      profilePatch.ready_for_match_at = nowIso;
    }

    eventType = outcome === "ready_for_match"
      ? "INTERVIEW_MARKED_READY"
      : "INTERVIEW_COMPLETED";
    notifyRecipientId = String(row.seeker_id);
    notifyTitle = outcome === "ready_for_match"
      ? "Ready for scholar matching"
      : outcome === "needs_followup"
        ? "Follow-up interview requested"
        : "Interview recorded";
    notifyBody = outcome === "ready_for_match"
      ? "Your interview is complete and your scholar marked your profile ready for matching review."
      : outcome === "needs_followup"
        ? "Your scholar completed the meeting and would like a short follow-up conversation."
        : "Your interview outcome has been recorded. Your scholar will guide your next step.";
  }

  const { data: updated, error: updErr } = await service
    .from("interviews")
    .update(patch)
    .eq("id", id)
    .select("id, status, outcome, scheduled_at, completed_at")
    .single();

  if (updErr || !updated) {
    const err = apiError(400, "BAD_REQUEST", updErr?.message ?? "Failed to update interview.");
    return NextResponse.json(err.body, { status: err.status });
  }

  if (Object.keys(profilePatch).length > 0) {
    await service.from("profiles").update(profilePatch).eq("id", String(row.seeker_id));
  }

  const adapter = new SupabaseNaseebStore(
    client as unknown as SupabaseLikeClient,
    service as unknown as SupabaseLikeClient,
  );
  const auditRes = await adapter.appendAuditEvent({
    actorId: actorRes.actor.id,
    actorRole: actorRes.actor.role,
    eventType,
    entityId: id,
    reasonCode: payload.action.toUpperCase(),
    metadata: {
      action: payload.action,
      status: String(updated.status),
      outcome: String(updated.outcome),
      // Never put private scholar_notes into audit metadata.
    },
    createdAt: nowIso,
  });

  if (notifyRecipientId && notifyTitle) {
    await sendSafeNotification(service, {
      recipientId: notifyRecipientId,
      category: "interview",
      title: notifyTitle,
      bodySafe: notifyBody,
      entityType: "interview",
      entityId: id,
    });
  }

  const responseBody = {
    interview: {
      id: String(updated.id),
      status: String(updated.status),
      outcome: String(updated.outcome),
      scheduledAt: String(updated.scheduled_at),
      completedAt: updated.completed_at ? String(updated.completed_at) : null,
    },
    auditEventHash: auditRes.ok ? auditRes.event.eventHash : null,
  };
  await saveDbIdempotency(service, {
    idempotencyKey: idemRes.key,
    actorId: actorRes.actor.id,
    actionType: `interview_update:${id}`,
    fingerprint,
    statusCode: 200,
    responseBody,
    entityId: id,
  });

  return NextResponse.json(responseBody, { status: 200, headers: { "Cache-Control": "no-store" } });
}
