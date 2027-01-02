import { NextRequest, NextResponse } from "next/server";
import { validateInterviewScheduleInput, type InterviewModality } from "@/lib/matching";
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

export async function GET(request: NextRequest) {
  const actorRes = await resolveActorContext(request.headers, {
    getSessionActor: resolveSupabaseSessionActor,
  });
  if (!actorRes.ok) {
    return NextResponse.json(actorRes.response.body, { status: actorRes.response.status });
  }

  const role = actorRes.actor.role;
  if (role === "wali") {
    const err = apiError(403, "FORBIDDEN", "Walis do not have access to private interview records.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const service = createSupabaseServiceClient();
  if (!service) {
    const err = apiError(503, "INTERNAL_ERROR", "Supabase is not configured.");
    return NextResponse.json(err.body, { status: err.status });
  }

  // Seeker: strictly safe projection — NEVER scholar_notes or rubric_responses.
  if (role === "seeker") {
    const { data: rows } = await service
      .from("interviews")
      .select(
        "id, scholar_id, scheduled_at, modality, location_label, venue_name, venue_address, meeting_instructions, status, outcome, seeker_confirmed_at, seeker_note, reschedule_requested_at, reschedule_note, follow_up_of, completed_at, created_at",
      )
      .eq("seeker_id", actorRes.actor.id)
      .order("scheduled_at", { ascending: false })
      .limit(20);

    const scholarIds = Array.from(new Set((rows ?? []).map((r) => String(r.scholar_id))));
    const scholarMap = new Map<string, string>();
    if (scholarIds.length > 0) {
      const { data: sRows } = await service
        .from("profiles")
        .select("id, display_alias")
        .in("id", scholarIds);
      for (const s of sRows ?? []) scholarMap.set(String(s.id), String(s.display_alias));
    }

    return NextResponse.json(
      {
        interviews: (rows ?? []).map((r) => ({
          id: String(r.id),
          scholarId: String(r.scholar_id),
          scholarAlias: scholarMap.get(String(r.scholar_id)) ?? "Assigned Scholar",
          scheduledAt: String(r.scheduled_at),
          modality: String(r.modality),
          venueName: r.venue_name ? String(r.venue_name) : (r.location_label ? String(r.location_label) : null),
          venueAddress: r.venue_address ? String(r.venue_address) : null,
          meetingInstructions: r.meeting_instructions ? String(r.meeting_instructions) : null,
          status: String(r.status),
          outcome: String(r.outcome),
          seekerConfirmedAt: r.seeker_confirmed_at ? String(r.seeker_confirmed_at) : null,
          seekerNote: r.seeker_note ? String(r.seeker_note) : null,
          rescheduleRequestedAt: r.reschedule_requested_at ? String(r.reschedule_requested_at) : null,
          rescheduleNote: r.reschedule_note ? String(r.reschedule_note) : null,
          followUpOf: r.follow_up_of ? String(r.follow_up_of) : null,
          completedAt: r.completed_at ? String(r.completed_at) : null,
          createdAt: String(r.created_at),
        })),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  // Admin/Board: operational oversight ONLY — NEVER scholar_notes or rubric_responses.
  if (role === "admin" || role === "board") {
    const { data: rows } = await service
      .from("interviews")
      .select("id, seeker_id, scholar_id, scheduled_at, modality, venue_name, status, outcome, follow_up_of, completed_at, created_at")
      .order("scheduled_at", { ascending: false })
      .limit(100);

    const ids = Array.from(
      new Set((rows ?? []).flatMap((r) => [String(r.seeker_id), String(r.scholar_id)])),
    );
    const aliasMap = new Map<string, string>();
    if (ids.length > 0) {
      const { data: pRows } = await service.from("profiles").select("id, display_alias").in("id", ids);
      for (const p of pRows ?? []) aliasMap.set(String(p.id), String(p.display_alias));
    }

    return NextResponse.json(
      {
        oversightOnly: true,
        interviews: (rows ?? []).map((r) => ({
          id: String(r.id),
          seekerAlias: aliasMap.get(String(r.seeker_id)) ?? "Seeker",
          scholarAlias: aliasMap.get(String(r.scholar_id)) ?? "Scholar",
          scheduledAt: String(r.scheduled_at),
          modality: String(r.modality),
          venueName: r.venue_name ? String(r.venue_name) : null,
          status: String(r.status),
          outcome: String(r.outcome),
          completedAt: r.completed_at ? String(r.completed_at) : null,
          createdAt: String(r.created_at),
        })),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  // Scholar (ustadh / ustadhah): own desk interviews only, with private notes & rubric config.
  const [{ data: rows }, { data: rubricTemplates }] = await Promise.all([
    service
      .from("interviews")
      .select("*")
      .eq("scholar_id", actorRes.actor.id)
      .order("scheduled_at", { ascending: false })
      .limit(100),
    service
      .from("interview_rubric_templates")
      .select("id, title, description, prompts, review_status")
      .eq("is_active", true)
      .eq("review_status", "approved")
      .limit(5),
  ]);

  const seekerIds = Array.from(new Set((rows ?? []).map((r) => String(r.seeker_id))));
  const seekerMap = new Map<string, { alias: string; neighborhood: string | null }>();
  if (seekerIds.length > 0) {
    const { data: sRows } = await service
      .from("profiles")
      .select("id, display_alias, neighborhood")
      .in("id", seekerIds);
    for (const s of sRows ?? []) {
      seekerMap.set(String(s.id), {
        alias: String(s.display_alias),
        neighborhood: s.neighborhood ? String(s.neighborhood) : null,
      });
    }
  }

  return NextResponse.json(
    {
      rubricTemplates: rubricTemplates ?? [],
      interviews: (rows ?? []).map((r) => {
        const s = seekerMap.get(String(r.seeker_id));
        return {
          id: String(r.id),
          seekerId: String(r.seeker_id),
          seekerAlias: s?.alias ?? "Seeker",
          seekerNeighborhood: s?.neighborhood ?? null,
          scheduledAt: String(r.scheduled_at),
          modality: String(r.modality),
          venueName: r.venue_name ? String(r.venue_name) : (r.location_label ? String(r.location_label) : null),
          venueAddress: r.venue_address ? String(r.venue_address) : null,
          meetingInstructions: r.meeting_instructions ? String(r.meeting_instructions) : null,
          status: String(r.status),
          outcome: String(r.outcome),
          scholarNotes: r.scholar_notes ? String(r.scholar_notes) : "",
          rubricResponses: (r.rubric_responses as Record<string, string>) ?? {},
          seekerConfirmedAt: r.seeker_confirmed_at ? String(r.seeker_confirmed_at) : null,
          rescheduleRequestedAt: r.reschedule_requested_at ? String(r.reschedule_requested_at) : null,
          rescheduleNote: r.reschedule_note ? String(r.reschedule_note) : null,
          followUpOf: r.follow_up_of ? String(r.follow_up_of) : null,
          completedAt: r.completed_at ? String(r.completed_at) : null,
          createdAt: String(r.created_at),
        };
      }),
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: NextRequest) {
  const actorRes = await resolveActorContext(request.headers, {
    getSessionActor: resolveSupabaseSessionActor,
  });
  if (!actorRes.ok) {
    return NextResponse.json(actorRes.response.body, { status: actorRes.response.status });
  }
  if (actorRes.actor.role !== "ustadh" && actorRes.actor.role !== "ustadhah") {
    const err = apiError(403, "FORBIDDEN", "Only an assigned ustadh or ustadhah can schedule interviews.");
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
    seekerId?: unknown;
    scheduledAt?: unknown;
    modality?: unknown;
    venueName?: unknown;
    venueAddress?: unknown;
    meetingInstructions?: unknown;
    followUpOf?: unknown;
  };
  const seekerId = typeof payload.seekerId === "string" ? payload.seekerId.trim() : "";
  const scheduledAt = typeof payload.scheduledAt === "string" ? payload.scheduledAt.trim() : "";
  const modality: InterviewModality =
    payload.modality === "online" || payload.modality === "phone"
      ? payload.modality
      : "in_person";
  const venueName = typeof payload.venueName === "string" ? payload.venueName.trim() : null;
  const venueAddress = typeof payload.venueAddress === "string" ? payload.venueAddress.trim() : null;
  const meetingInstructions =
    typeof payload.meetingInstructions === "string" ? payload.meetingInstructions.trim().slice(0, 500) : null;
  const followUpOf = typeof payload.followUpOf === "string" && payload.followUpOf.trim()
    ? payload.followUpOf.trim()
    : null;

  if (!seekerId) {
    const err = apiError(400, "BAD_REQUEST", "seekerId is required.");
    return NextResponse.json(err.body, { status: err.status });
  }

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

  // Enforce active assignment & same-gender rule
  const [{ data: assignment }, { data: seeker }] = await Promise.all([
    service
      .from("scholar_assignments")
      .select("id")
      .eq("seeker_id", seekerId)
      .eq("scholar_id", actorRes.actor.id)
      .eq("is_active", true)
      .maybeSingle(),
    service
      .from("profiles")
      .select("id, role, gender, display_alias")
      .eq("id", seekerId)
      .maybeSingle(),
  ]);

  if (!seeker || seeker.role !== "seeker") {
    const err = apiError(404, "NOT_FOUND", "Seeker not found.");
    return NextResponse.json(err.body, { status: err.status });
  }
  const expectedGender = actorRes.actor.role === "ustadh" ? "male" : "female";
  if (seeker.gender !== expectedGender) {
    const err = apiError(403, "FORBIDDEN", "Cross-gender interview scheduling is not permitted.");
    return NextResponse.json(err.body, { status: err.status });
  }
  if (!assignment) {
    const err = apiError(403, "FORBIDDEN", "You can only schedule interviews for seekers assigned to your desk.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const nowIso = new Date().toISOString();
  const { data: created, error: insErr } = await service
    .from("interviews")
    .insert({
      seeker_id: seekerId,
      scholar_id: actorRes.actor.id,
      assignment_id: String(assignment.id),
      scheduled_at: new Date(scheduledAt).toISOString(),
      modality,
      location_label: venueName || (modality === "online" ? "Online session" : "Phone call"),
      venue_name: modality === "in_person" ? venueName : (venueName || null),
      venue_address: modality === "in_person" ? venueAddress : (venueAddress || null),
      meeting_instructions: meetingInstructions,
      status: "scheduled",
      outcome: "pending",
      follow_up_of: followUpOf,
    })
    .select("id, seeker_id, scheduled_at, modality, venue_name, venue_address, status")
    .single();

  if (insErr || !created) {
    const err = apiError(400, "BAD_REQUEST", insErr?.message ?? "Could not schedule interview.");
    return NextResponse.json(err.body, { status: err.status });
  }

  await service
    .from("profiles")
    .update({ interview_status: "scheduled" })
    .eq("id", seekerId);

  const adapter = new SupabaseNaseebStore(
    client as unknown as SupabaseLikeClient,
    service as unknown as SupabaseLikeClient,
  );
  const auditRes = await adapter.appendAuditEvent({
    actorId: actorRes.actor.id,
    actorRole: actorRes.actor.role,
    eventType: followUpOf ? "INTERVIEW_FOLLOWUP_SCHEDULED" : "INTERVIEW_SCHEDULED",
    entityId: String(created.id),
    reasonCode: modality.toUpperCase(),
    metadata: {
      seekerId,
      scheduledAt: String(created.scheduled_at),
      modality,
      venueName: created.venue_name ? String(created.venue_name) : null,
    },
    createdAt: nowIso,
  });

  await sendSafeNotification(service, {
    recipientId: seekerId,
    category: "interview",
    title: followUpOf ? "Follow-up interview scheduled" : "Interview scheduled",
    bodySafe: `Your ${modality.replace("_", " ")} interview is scheduled for ${formatEatDateTime(String(created.scheduled_at))}${created.venue_name ? ` at ${String(created.venue_name)}` : ""}.`,
    entityType: "interview",
    entityId: String(created.id),
  });

  const responseBody = {
    interview: {
      id: String(created.id),
      seekerId: String(created.seeker_id),
      scheduledAt: String(created.scheduled_at),
      modality: String(created.modality),
      venueName: created.venue_name ? String(created.venue_name) : null,
      venueAddress: created.venue_address ? String(created.venue_address) : null,
      status: String(created.status),
    },
    auditEventHash: auditRes.ok ? auditRes.event.eventHash : null,
  };
  await saveDbIdempotency(service, {
    idempotencyKey: idemRes.key,
    actorId: actorRes.actor.id,
    actionType: "schedule_interview",
    fingerprint,
    statusCode: 201,
    responseBody,
    entityId: String(created.id),
  });

  return NextResponse.json(responseBody, { status: 201, headers: { "Cache-Control": "no-store" } });
}
