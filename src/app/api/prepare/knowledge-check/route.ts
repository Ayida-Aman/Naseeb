import { NextRequest, NextResponse } from "next/server";
import {
  findAvailableSameGenderScholars,
  getExpectedScholarRole,
  type KnowledgeCheckModality,
  type ScholarDirectoryEntry,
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

export async function POST(request: NextRequest) {
  const actorRes = await resolveActorContext(request.headers, {
    getSessionActor: resolveSupabaseSessionActor,
  });
  if (!actorRes.ok) {
    return NextResponse.json(actorRes.response.body, { status: actorRes.response.status });
  }
  if (actorRes.actor.role !== "seeker") {
    const err = apiError(403, "FORBIDDEN", "Only seekers may request a knowledge check.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const idemRes = extractIdempotencyKey(request.headers);
  if (!idemRes.ok) {
    return NextResponse.json(idemRes.response.body, { status: idemRes.response.status });
  }

  let body: {
    selectionMode?: string;
    preferredScholarId?: string | null;
    modality?: string;
    seekerNote?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    const err = apiError(400, "BAD_REQUEST", "Invalid JSON body.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const selectionMode =
    body.selectionMode === "selected" || body.selectionMode === "assign_for_me"
      ? body.selectionMode
      : "nearest";
  const modality: KnowledgeCheckModality =
    body.modality === "online" || body.modality === "phone" ? body.modality : "in_person";
  const seekerNote = typeof body.seekerNote === "string" ? body.seekerNote.trim().slice(0, 500) || null : null;

  const client = await createSupabaseServerClient();
  const service = createSupabaseServiceClient();
  if (!client || !service) {
    const err = apiError(503, "INTERNAL_ERROR", "Supabase is not configured.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const { data: seekerRow } = await client
    .from("profiles")
    .select("gender, neighborhood")
    .eq("id", actorRes.actor.id)
    .maybeSingle();

  const gender =
    seekerRow?.gender === "male" || seekerRow?.gender === "female"
      ? seekerRow.gender
      : null;
  if (!gender) {
    const err = apiError(
      400,
      "BAD_REQUEST",
      "Set your gender in onboarding before requesting a same-gender scholar assessment.",
    );
    return NextResponse.json(err.body, { status: err.status });
  }

  const neighborhood = seekerRow?.neighborhood ? String(seekerRow.neighborhood) : null;
  const expectedRole = getExpectedScholarRole(gender)!;
  let preferredScholarId: string | null = null;

  if (selectionMode === "selected") {
    const candidateId =
      typeof body.preferredScholarId === "string" ? body.preferredScholarId.trim() : "";
    if (!candidateId) {
      const err = apiError(400, "BAD_REQUEST", "Select a registered same-gender scholar.");
      return NextResponse.json(err.body, { status: err.status });
    }
    const { data: scholar } = await service
      .from("profiles")
      .select("id, role, verification_status")
      .eq("id", candidateId)
      .maybeSingle();

    if (!scholar || scholar.role !== expectedRole || scholar.verification_status !== "verified") {
      const err = apiError(
        400,
        "BAD_REQUEST",
        `Please select a verified ${expectedRole}.`,
      );
      return NextResponse.json(err.body, { status: err.status });
    }
    preferredScholarId = String(scholar.id);
  } else if (selectionMode === "nearest") {
    const { data: scholarRows } = await service
      .from("profiles")
      .select("id, role, display_alias, neighborhood, service_areas, city, accepting_knowledge_checks")
      .eq("role", expectedRole)
      .eq("verification_status", "verified")
      .eq("accepting_knowledge_checks", true);

    const dir: ScholarDirectoryEntry[] = (scholarRows ?? []).map((s) => ({
      id: String(s.id),
      role: s.role === "ustadhah" ? "ustadhah" : "ustadh",
      displayAlias: String(s.display_alias),
      neighborhood: s.neighborhood ? String(s.neighborhood) : null,
      serviceAreas: Array.isArray(s.service_areas) ? s.service_areas.map(String) : [],
      city: s.city ? String(s.city) : "Addis Ababa",
      acceptingKnowledgeChecks: Boolean(s.accepting_knowledge_checks),
    }));
    const nearest = findAvailableSameGenderScholars(dir, gender, neighborhood);
    preferredScholarId = nearest[0]?.id ?? null;
  }

  // Insert via user client (RLS keeps status='requested' & prevents self-passing/self-assigning)
  const { data: inserted, error } = await client
    .from("knowledge_check_requests")
    .insert({
      seeker_id: actorRes.actor.id,
      selection_mode: selectionMode,
      preferred_scholar_id: preferredScholarId,
      seeker_neighborhood: neighborhood,
      seeker_note: seekerNote,
      modality,
      status: "requested",
    })
    .select("id, selection_mode, preferred_scholar_id, modality, status, created_at")
    .single();

  if (error || !inserted) {
    const status = error?.code === "23505" ? 409 : 400;
    const err = apiError(
      status,
      status === 409 ? "CONFLICT_ACTIVE_PROPOSAL" : "BAD_REQUEST",
      error?.code === "23505"
        ? "You already have an active knowledge check request."
        : (error?.message ?? "Could not create knowledge check request."),
    );
    return NextResponse.json(err.body, { status: err.status });
  }

  const adapter = new SupabaseNaseebStore(
    client as unknown as SupabaseLikeClient,
    service as unknown as SupabaseLikeClient,
  );
  await adapter.appendAuditEvent({
    actorId: actorRes.actor.id,
    actorRole: "seeker",
    eventType: "KNOWLEDGE_CHECK_REQUESTED",
    entityId: String(inserted.id),
    reasonCode: selectionMode.toUpperCase(),
    metadata: { modality, selectionMode, preferredScholarId },
    createdAt: new Date().toISOString(),
  });

  return NextResponse.json(
    { knowledgeCheck: inserted },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}
