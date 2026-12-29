import { NextRequest, NextResponse } from "next/server";
import {
  EXTERNAL_PREPARATION_COURSES,
  findAvailableSameGenderScholars,
  getExpectedScholarRole,
  type ScholarDirectoryEntry,
} from "@/lib/prepare";
import { apiError, resolveActorContext } from "@/lib/server/contracts";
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
    return NextResponse.json(actorRes.response.body, {
      status: actorRes.response.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const client = await createSupabaseServerClient();
  const service = createSupabaseServiceClient();
  if (!client || !service || actorRes.source !== "supabase") {
    const err = apiError(401, "UNAUTHORIZED", "Sign in to access Stage 2 preparation.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const { data: profileRow } = await client
    .from("profiles")
    .select(
      "id, role, display_alias, gender, neighborhood, city, preparation_method, preparation_verified_at, course_completed_at, pledge_accepted_at",
    )
    .eq("id", actorRes.actor.id)
    .maybeSingle();

  if (!profileRow) {
    const err = apiError(404, "NOT_FOUND", "Profile not found.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const gender =
    profileRow.gender === "male" || profileRow.gender === "female"
      ? profileRow.gender
      : null;
  const neighborhood = profileRow.neighborhood ? String(profileRow.neighborhood) : null;

  const [{ data: submissions }, { data: checks }, { data: scholarRows }] =
    await Promise.all([
      client
        .from("preparation_submissions")
        .select(
          "id, institution_name, course_name, certificate_number, issued_date, mime_type, file_size_bytes, status, reviewed_at, review_reason, created_at",
        )
        .eq("seeker_id", actorRes.actor.id)
        .order("created_at", { ascending: false }),
      client
        .from("v_knowledge_checks_safe")
        .select("*")
        .eq("seeker_id", actorRes.actor.id)
        .order("created_at", { ascending: false }),
      service
        .from("profiles")
        .select("id, role, display_alias, neighborhood, service_areas, city, accepting_knowledge_checks")
        .in("role", ["ustadh", "ustadhah"])
        .eq("verification_status", "verified")
        .eq("accepting_knowledge_checks", true),
    ]);

  const directory: ScholarDirectoryEntry[] = (scholarRows ?? []).map((s) => ({
    id: String(s.id),
    role: s.role === "ustadhah" ? "ustadhah" : "ustadh",
    displayAlias: String(s.display_alias),
    neighborhood: s.neighborhood ? String(s.neighborhood) : null,
    serviceAreas: Array.isArray(s.service_areas) ? s.service_areas.map(String) : [],
    city: s.city ? String(s.city) : "Addis Ababa",
    acceptingKnowledgeChecks: Boolean(s.accepting_knowledge_checks),
  }));

  const aliasById = new Map(directory.map((s) => [s.id, s.displayAlias]));
  const availableScholars = findAvailableSameGenderScholars(
    directory,
    gender,
    neighborhood,
  );

  return NextResponse.json(
    {
      profile: {
        id: String(profileRow.id),
        role: String(profileRow.role),
        displayAlias: String(profileRow.display_alias),
        gender,
        neighborhood,
        expectedScholarRole: getExpectedScholarRole(gender),
        preparationMethod: profileRow.preparation_method
          ? String(profileRow.preparation_method)
          : null,
        preparationVerifiedAt: profileRow.preparation_verified_at
          ? String(profileRow.preparation_verified_at)
          : null,
        isPreparationVerified: Boolean(profileRow.preparation_verified_at),
      },
      submissions: (submissions ?? []).map((r) => ({
        id: String(r.id),
        institutionName: String(r.institution_name),
        courseName: String(r.course_name),
        certificateNumber: r.certificate_number ? String(r.certificate_number) : null,
        issuedDate: String(r.issued_date),
        mimeType: String(r.mime_type),
        fileSizeBytes: Number(r.file_size_bytes),
        status: String(r.status),
        reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
        reviewReason: r.review_reason ? String(r.review_reason) : null,
        createdAt: String(r.created_at),
      })),
      knowledgeChecks: (checks ?? []).map((k) => ({
        id: String(k.id),
        selectionMode: String(k.selection_mode),
        preferredScholarId: k.preferred_scholar_id ? String(k.preferred_scholar_id) : null,
        preferredScholarAlias: k.preferred_scholar_id
          ? (aliasById.get(String(k.preferred_scholar_id)) ?? "Assigned scholar")
          : null,
        assignedScholarId: k.assigned_scholar_id ? String(k.assigned_scholar_id) : null,
        assignedScholarAlias: k.assigned_scholar_id
          ? (aliasById.get(String(k.assigned_scholar_id)) ?? "Assigned scholar")
          : null,
        modality: String(k.modality),
        scheduledAt: k.scheduled_at ? String(k.scheduled_at) : null,
        venueName: k.venue_name ? String(k.venue_name) : null,
        venueAddress: k.venue_address ? String(k.venue_address) : null,
        meetingInstructions: k.meeting_instructions ? String(k.meeting_instructions) : null,
        status: String(k.status),
        seekerNote: k.seeker_note ? String(k.seeker_note) : null,
        rescheduleReason: k.reschedule_reason ? String(k.reschedule_reason) : null,
        cancellationReason: k.cancellation_reason ? String(k.cancellation_reason) : null,
        feedback: k.feedback ? String(k.feedback) : null,
        assessedAt: k.assessed_at ? String(k.assessed_at) : null,
        reassessmentAllowedAfter: k.reassessment_allowed_after
          ? String(k.reassessment_allowed_after)
          : null,
        createdAt: String(k.created_at),
      })),
      availableScholars,
      externalCourses: EXTERNAL_PREPARATION_COURSES,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
