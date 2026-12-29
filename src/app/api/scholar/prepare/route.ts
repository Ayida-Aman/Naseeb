import { NextRequest, NextResponse } from "next/server";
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
    return NextResponse.json(actorRes.response.body, { status: actorRes.response.status });
  }

  const role = actorRes.actor.role;
  if (role !== "ustadh" && role !== "ustadhah" && role !== "admin" && role !== "board") {
    const err = apiError(403, "FORBIDDEN", "Scholar or admin access required.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const client = await createSupabaseServerClient();
  const service = createSupabaseServiceClient();
  if (!client || !service) {
    const err = apiError(503, "INTERNAL_ERROR", "Supabase is not configured.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const [{ data: subRows }, { data: kcRows }] = await Promise.all([
    service
      .from("preparation_submissions")
      .select(
        "id, seeker_id, institution_name, course_name, certificate_number, issued_date, mime_type, file_size_bytes, status, reviewed_at, review_reason, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(100),
    service
      .from("knowledge_check_requests")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const seekerIds = Array.from(
    new Set([
      ...(subRows ?? []).map((s) => String(s.seeker_id)),
      ...(kcRows ?? []).map((k) => String(k.seeker_id)),
    ]),
  );

  const profileMap = new Map<string, { displayAlias: string; gender: string | null; neighborhood: string | null }>();
  if (seekerIds.length > 0) {
    const { data: profiles } = await service
      .from("profiles")
      .select("id, display_alias, gender, neighborhood")
      .in("id", seekerIds);
    for (const p of profiles ?? []) {
      profileMap.set(String(p.id), {
        displayAlias: String(p.display_alias),
        gender: p.gender ? String(p.gender) : null,
        neighborhood: p.neighborhood ? String(p.neighborhood) : null,
      });
    }
  }

  const deskGender = role === "ustadh" ? "male" : role === "ustadhah" ? "female" : null;

  const filteredSubs = (subRows ?? []).filter((s) => {
    if (!deskGender) return true;
    const p = profileMap.get(String(s.seeker_id));
    return !p?.gender || p.gender === deskGender;
  });

  const filteredKcs = (kcRows ?? []).filter((k) => {
    if (!deskGender) return true;
    const p = profileMap.get(String(k.seeker_id));
    return p?.gender === deskGender;
  });

  return NextResponse.json(
    {
      submissions: filteredSubs.map((s) => {
        const seeker = profileMap.get(String(s.seeker_id));
        return {
          id: String(s.id),
          seekerId: String(s.seeker_id),
          seekerAlias: seeker?.displayAlias ?? "Seeker",
          seekerGender: seeker?.gender ?? null,
          institutionName: String(s.institution_name),
          courseName: String(s.course_name),
          certificateNumber: s.certificate_number ? String(s.certificate_number) : null,
          issuedDate: String(s.issued_date),
          mimeType: String(s.mime_type),
          status: String(s.status),
          reviewReason: s.review_reason ? String(s.review_reason) : null,
          createdAt: String(s.created_at),
        };
      }),
      knowledgeChecks: filteredKcs.map((k) => {
        const seeker = profileMap.get(String(k.seeker_id));
        return {
          id: String(k.id),
          seekerId: String(k.seeker_id),
          seekerAlias: seeker?.displayAlias ?? "Seeker",
          seekerGender: seeker?.gender ?? null,
          seekerNeighborhood: k.seeker_neighborhood
            ? String(k.seeker_neighborhood)
            : (seeker?.neighborhood ?? null),
          selectionMode: String(k.selection_mode),
          preferredScholarId: k.preferred_scholar_id ? String(k.preferred_scholar_id) : null,
          assignedScholarId: k.assigned_scholar_id ? String(k.assigned_scholar_id) : null,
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
          scholarPrivateNotes: k.scholar_private_notes ? String(k.scholar_private_notes) : null,
          reassessmentAllowedAfter: k.reassessment_allowed_after
            ? String(k.reassessment_allowed_after)
            : null,
          createdAt: String(k.created_at),
        };
      }),
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
