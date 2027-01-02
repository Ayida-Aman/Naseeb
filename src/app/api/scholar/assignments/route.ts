import { NextRequest, NextResponse } from "next/server";
import { selectNearestAvailableScholar, type ScholarWorkloadEntry } from "@/lib/matching";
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
  if (role !== "admin" && role !== "board" && role !== "ustadh" && role !== "ustadhah") {
    const err = apiError(403, "FORBIDDEN", "Scholar or admin access required.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const service = createSupabaseServiceClient();
  if (!service) {
    const err = apiError(503, "INTERNAL_ERROR", "Supabase service client is not configured.");
    return NextResponse.json(err.body, { status: err.status });
  }

  // Scholars receive their own profile settings only.
  if (role === "ustadh" || role === "ustadhah") {
    const { data: selfRow } = await service
      .from("profiles")
      .select("id, display_alias, role, neighborhood, service_areas, city, scholar_bio, scholar_credentials, accepting_assignments, accepting_knowledge_checks")
      .eq("id", actorRes.actor.id)
      .maybeSingle();

    return NextResponse.json(
      {
        self: selfRow
          ? {
              id: String(selfRow.id),
              displayAlias: String(selfRow.display_alias),
              role: String(selfRow.role),
              neighborhood: selfRow.neighborhood ? String(selfRow.neighborhood) : null,
              serviceAreas: Array.isArray(selfRow.service_areas) ? selfRow.service_areas.map(String) : [],
              city: selfRow.city ? String(selfRow.city) : "Addis Ababa",
              scholarBio: selfRow.scholar_bio ? String(selfRow.scholar_bio) : "",
              scholarCredentials: selfRow.scholar_credentials ? String(selfRow.scholar_credentials) : "",
              acceptingAssignments: Boolean(selfRow.accepting_assignments ?? true),
              acceptingKnowledgeChecks: Boolean(selfRow.accepting_knowledge_checks ?? true),
            }
          : null,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  const [{ data: scholarsRaw }, { data: seekersRaw }, { data: activeAssigns }] = await Promise.all([
    service
      .from("profiles")
      .select("id, display_alias, role, neighborhood, service_areas, city, scholar_bio, scholar_credentials, accepting_assignments, verification_status")
      .in("role", ["ustadh", "ustadhah"])
      .order("display_alias", { ascending: true }),
    service
      .from("profiles")
      .select("id, display_alias, gender, neighborhood, city, verification_status, preparation_verified_at, interview_status, ready_for_match_at, assigned_scholar_id")
      .eq("role", "seeker")
      .order("display_alias", { ascending: true }),
    service
      .from("scholar_assignments")
      .select("id, seeker_id, scholar_id, assigned_by, handover_reason, assigned_at")
      .eq("is_active", true)
      .order("assigned_at", { ascending: false }),
  ]);

  const loadMap = new Map<string, number>();
  const assignBySeeker = new Map<string, Record<string, unknown>>();
  for (const a of activeAssigns ?? []) {
    const sid = String(a.scholar_id);
    loadMap.set(sid, (loadMap.get(sid) ?? 0) + 1);
    assignBySeeker.set(String(a.seeker_id), a as Record<string, unknown>);
  }

  const scholars: ScholarWorkloadEntry[] = (scholarsRaw ?? []).map((s) => ({
    id: String(s.id),
    role: String(s.role) as "ustadh" | "ustadhah",
    displayAlias: String(s.display_alias),
    neighborhood: s.neighborhood ? String(s.neighborhood) : null,
    serviceAreas: Array.isArray(s.service_areas) ? s.service_areas.map(String) : [],
    city: s.city ? String(s.city) : "Addis Ababa",
    acceptingAssignments: Boolean(s.accepting_assignments ?? true),
    activeAssignedCount: loadMap.get(String(s.id)) ?? 0,
  }));

  const scholarAliasMap = new Map(scholars.map((s) => [s.id, s.displayAlias]));

  const seekers = (seekersRaw ?? []).map((s) => {
    const assign = assignBySeeker.get(String(s.id));
    const gender = s.gender === "male" || s.gender === "female" ? s.gender : null;
    const suggested = !assign
      ? selectNearestAvailableScholar(scholars, gender, s.neighborhood ? String(s.neighborhood) : null)
      : null;

    return {
      id: String(s.id),
      displayAlias: String(s.display_alias),
      gender,
      neighborhood: s.neighborhood ? String(s.neighborhood) : null,
      city: s.city ? String(s.city) : "Addis Ababa",
      verificationStatus: String(s.verification_status),
      preparationVerifiedAt: s.preparation_verified_at ? String(s.preparation_verified_at) : null,
      interviewStatus: String(s.interview_status ?? "not_scheduled"),
      readyForMatchAt: s.ready_for_match_at ? String(s.ready_for_match_at) : null,
      assignedScholarId: assign ? String(assign.scholar_id) : (s.assigned_scholar_id ? String(s.assigned_scholar_id) : null),
      assignedScholarAlias: assign
        ? (scholarAliasMap.get(String(assign.scholar_id)) ?? "Scholar")
        : (s.assigned_scholar_id ? (scholarAliasMap.get(String(s.assigned_scholar_id)) ?? "Scholar") : null),
      assignedAt: assign ? String(assign.assigned_at) : null,
      suggestedScholarId: suggested?.id ?? null,
      suggestedScholarAlias: suggested?.displayAlias ?? null,
    };
  });

  return NextResponse.json(
    {
      scholars: (scholarsRaw ?? []).map((s) => ({
        id: String(s.id),
        role: String(s.role),
        displayAlias: String(s.display_alias),
        neighborhood: s.neighborhood ? String(s.neighborhood) : null,
        serviceAreas: Array.isArray(s.service_areas) ? s.service_areas.map(String) : [],
        city: s.city ? String(s.city) : "Addis Ababa",
        scholarBio: s.scholar_bio ? String(s.scholar_bio) : "",
        scholarCredentials: s.scholar_credentials ? String(s.scholar_credentials) : "",
        acceptingAssignments: Boolean(s.accepting_assignments ?? true),
        activeAssignedCount: loadMap.get(String(s.id)) ?? 0,
      })),
      seekers,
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
  if (actorRes.actor.role !== "admin") {
    const err = apiError(403, "FORBIDDEN", "Only admins can assign or reassign scholars.");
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
    scholarId?: unknown;
    reason?: unknown;
  };
  const seekerId = typeof payload.seekerId === "string" ? payload.seekerId.trim() : "";
  const scholarId = typeof payload.scholarId === "string" ? payload.scholarId.trim() : "";
  const reason = typeof payload.reason === "string" ? payload.reason.trim().slice(0, 300) : null;

  if (!seekerId || !scholarId) {
    const err = apiError(400, "BAD_REQUEST", "Both seekerId and scholarId are required.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const [{ data: seeker }, { data: scholar }, { data: prevAssign }] = await Promise.all([
    service.from("profiles").select("id, role, gender, display_alias").eq("id", seekerId).maybeSingle(),
    service
      .from("profiles")
      .select("id, role, display_alias, accepting_assignments")
      .eq("id", scholarId)
      .maybeSingle(),
    service
      .from("scholar_assignments")
      .select("id, scholar_id")
      .eq("seeker_id", seekerId)
      .eq("is_active", true)
      .maybeSingle(),
  ]);

  if (!seeker || seeker.role !== "seeker") {
    const err = apiError(404, "NOT_FOUND", "Target seeker not found.");
    return NextResponse.json(err.body, { status: err.status });
  }
  if (!scholar || (scholar.role !== "ustadh" && scholar.role !== "ustadhah")) {
    const err = apiError(404, "NOT_FOUND", "Target scholar not found.");
    return NextResponse.json(err.body, { status: err.status });
  }
  if (!seeker.gender) {
    const err = apiError(409, "CONFLICT_INVALID_TRANSITION", "Seeker gender must be set before assigning a scholar.");
    return NextResponse.json(err.body, { status: err.status });
  }
  const expectedRole = seeker.gender === "male" ? "ustadh" : "ustadhah";
  if (scholar.role !== expectedRole) {
    const err = apiError(
      400,
      "BAD_REQUEST",
      `Same-gender rule: ${seeker.gender} seekers must be assigned to an ${expectedRole}.`,
    );
    return NextResponse.json(err.body, { status: err.status });
  }
  if (prevAssign && String(prevAssign.scholar_id) === scholarId) {
    const err = apiError(409, "CONFLICT_ACTIVE_ASSIGNMENT", "Seeker is already actively assigned to this scholar.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const nowIso = new Date().toISOString();
  if (prevAssign) {
    await service
      .from("scholar_assignments")
      .update({
        is_active: false,
        ended_at: nowIso,
        handover_reason: reason || "Admin reassignment",
      })
      .eq("id", String(prevAssign.id));
  }

  const { data: created, error: insErr } = await service
    .from("scholar_assignments")
    .insert({
      seeker_id: seekerId,
      scholar_id: scholarId,
      assigned_by: actorRes.actor.id,
      is_active: true,
      handover_reason: prevAssign ? (reason || "Admin reassignment") : null,
      assigned_at: nowIso,
    })
    .select("id, seeker_id, scholar_id, assigned_at")
    .single();

  if (insErr || !created) {
    const err = apiError(
      insErr?.code === "23505" ? 409 : 400,
      insErr?.code === "23505" ? "CONFLICT_ACTIVE_ASSIGNMENT" : "BAD_REQUEST",
      insErr?.message ?? "Failed to create scholar assignment.",
    );
    return NextResponse.json(err.body, { status: err.status });
  }

  await service
    .from("profiles")
    .update({ assigned_scholar_id: scholarId })
    .eq("id", seekerId);

  const adapter = new SupabaseNaseebStore(
    client as unknown as SupabaseLikeClient,
    service as unknown as SupabaseLikeClient,
  );
  const auditRes = await adapter.appendAuditEvent({
    actorId: actorRes.actor.id,
    actorRole: actorRes.actor.role,
    eventType: prevAssign ? "SCHOLAR_REASSIGNED" : "SCHOLAR_ASSIGNED",
    entityId: String(created.id),
    reasonCode: prevAssign ? "ADMIN_REASSIGNMENT" : "ADMIN_ASSIGNMENT",
    metadata: {
      seekerId,
      scholarId,
      previousScholarId: prevAssign ? String(prevAssign.scholar_id) : null,
      reason: reason || null,
    },
    createdAt: nowIso,
  });

  await Promise.all([
    sendSafeNotification(service, {
      recipientId: seekerId,
      category: "assignment",
      title: prevAssign ? "Assigned scholar updated" : "Scholar assigned",
      bodySafe: `${String(scholar.display_alias)} is now assigned to guide your preparation and interview.`,
      entityType: "scholar_assignment",
      entityId: String(created.id),
    }),
    sendSafeNotification(service, {
      recipientId: scholarId,
      category: "assignment",
      title: "New seeker assigned",
      bodySafe: `${String(seeker.display_alias)} has been assigned to your desk.`,
      entityType: "scholar_assignment",
      entityId: String(created.id),
    }),
  ]);

  const responseBody = {
    assignment: {
      id: String(created.id),
      seekerId,
      scholarId,
      scholarAlias: String(scholar.display_alias),
      assignedAt: String(created.assigned_at),
    },
    auditEventHash: auditRes.ok ? auditRes.event.eventHash : null,
  };
  await saveDbIdempotency(service, {
    idempotencyKey: idemRes.key,
    actorId: actorRes.actor.id,
    actionType: "assign_scholar",
    fingerprint,
    statusCode: 201,
    responseBody,
    entityId: String(created.id),
  });

  return NextResponse.json(responseBody, { status: 201, headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: NextRequest) {
  const actorRes = await resolveActorContext(request.headers, {
    getSessionActor: resolveSupabaseSessionActor,
  });
  if (!actorRes.ok) {
    return NextResponse.json(actorRes.response.body, { status: actorRes.response.status });
  }
  if (actorRes.actor.role !== "ustadh" && actorRes.actor.role !== "ustadhah") {
    const err = apiError(403, "FORBIDDEN", "Only scholars can update their desk profile settings.");
    return NextResponse.json(err.body, { status: err.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    const err = apiError(400, "BAD_REQUEST", "Request body must be valid JSON.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const service = createSupabaseServiceClient();
  if (!service) {
    const err = apiError(503, "INTERNAL_ERROR", "Supabase is not configured.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const payload = (body ?? {}) as {
    scholarBio?: unknown;
    scholarCredentials?: unknown;
    acceptingAssignments?: unknown;
    serviceAreas?: unknown;
  };
  const patch: Record<string, unknown> = {};
  if (typeof payload.scholarBio === "string") {
    patch.scholar_bio = payload.scholarBio.trim().slice(0, 600) || null;
  }
  if (typeof payload.scholarCredentials === "string") {
    patch.scholar_credentials = payload.scholarCredentials.trim().slice(0, 240) || null;
  }
  if (typeof payload.acceptingAssignments === "boolean") {
    patch.accepting_assignments = payload.acceptingAssignments;
  }
  if (Array.isArray(payload.serviceAreas)) {
    patch.service_areas = payload.serviceAreas
      .filter((x): x is string => typeof x === "string")
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, 12);
  }

  if (Object.keys(patch).length === 0) {
    const err = apiError(400, "BAD_REQUEST", "No valid scholar profile fields provided.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const { error } = await service
    .from("profiles")
    .update(patch)
    .eq("id", actorRes.actor.id);

  if (error) {
    const err = apiError(500, "INTERNAL_ERROR", error.message);
    return NextResponse.json(err.body, { status: err.status });
  }

  return NextResponse.json({ ok: true }, { status: 200, headers: { "Cache-Control": "no-store" } });
}
