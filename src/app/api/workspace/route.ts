import { NextResponse, type NextRequest } from "next/server";
import { verifyAuditChain, type AuditEventRecord } from "@/lib/audit";
import { getRoleDisplayLabel, getRoleHomePath } from "@/lib/ethiopia";
import { resolveActorContext } from "@/lib/server/contracts";
import {
  computeOnboardingProgress,
  fetchAuthorizedSnapshot,
  mapFullProfileRow,
} from "@/lib/server/supabase-queries";
import { NASEEB_STATUS } from "@/lib/states";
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
  if (!client || actorRes.source !== "supabase") {
    return NextResponse.json(
      {
        error: {
          code: "UNAUTHORIZED",
          message: "Sign in with a verified account to view live workspace data.",
        },
      },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { data: ownRow } = await client
    .from("profiles")
    .select("*")
    .eq("id", actorRes.actor.id)
    .maybeSingle();

  if (!ownRow) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Profile not found." } },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  const ownProfile = mapFullProfileRow(ownRow as Record<string, unknown>);
  const base = {
    actor: actorRes.actor,
    roleLabel: getRoleDisplayLabel(ownProfile.role, ownProfile.gender),
    homePath: getRoleHomePath(ownProfile.role),
    profile: {
      id: ownProfile.id,
      role: ownProfile.role,
      displayAlias: ownProfile.displayAlias,
      gender: ownProfile.gender,
      neighborhood: ownProfile.neighborhood,
      city: ownProfile.city,
      verificationStatus: ownProfile.verificationStatus,
      identityVerificationStatus: ownProfile.identityVerificationStatus,
      waliId: ownProfile.waliId,
      courseCompletedAt: ownProfile.courseCompletedAt,
      pledgeAcceptedAt: ownProfile.pledgeAcceptedAt,
      preparationMethod: ownRow.preparation_method ? String(ownRow.preparation_method) : null,
      preparationVerifiedAt: ownRow.preparation_verified_at
        ? String(ownRow.preparation_verified_at)
        : null,
      interviewStatus: ownProfile.interviewStatus,
      readyForMatchAt: ownProfile.readyForMatchAt,
    },
  };

  if (ownProfile.role === "seeker") {
    const [{ data: waliLinkRow }, snapshot] = await Promise.all([
      client
        .from("wali_links")
        .select("id, wali_id, relationship, status, confirmed_at, verified_at")
        .eq("seeker_id", ownProfile.id)
        .in("status", ["pending_wali", "confirmed_by_wali", "verified_by_scholar"])
        .maybeSingle(),
      fetchAuthorizedSnapshot(client, service, actorRes.actor),
    ]);

    let hasVerifiedWali = false;
    if (ownProfile.waliId && service) {
      const { data: waliP } = await service
        .from("profiles")
        .select("role, verification_status")
        .eq("id", ownProfile.waliId)
        .maybeSingle();
      hasVerifiedWali =
        waliP?.role === "wali" && waliP?.verification_status === "verified";
    }

    let assignedScholar: {
      id: string;
      displayAlias: string;
      role: string;
      bio: string | null;
      credentials: string | null;
      neighborhood: string | null;
      assignedAt: string | null;
    } | null = null;
    if (ownProfile.assignedScholarId && service) {
      const [{ data: scholarP }, { data: assignRow }] = await Promise.all([
        service
          .from("profiles")
          .select("id, display_alias, role, scholar_bio, scholar_credentials, neighborhood")
          .eq("id", ownProfile.assignedScholarId)
          .maybeSingle(),
        service
          .from("scholar_assignments")
          .select("assigned_at")
          .eq("seeker_id", ownProfile.id)
          .eq("is_active", true)
          .maybeSingle(),
      ]);
      if (scholarP) {
        assignedScholar = {
          id: String(scholarP.id),
          displayAlias: String(scholarP.display_alias),
          role: String(scholarP.role),
          bio: scholarP.scholar_bio ? String(scholarP.scholar_bio) : null,
          credentials: scholarP.scholar_credentials ? String(scholarP.scholar_credentials) : null,
          neighborhood: scholarP.neighborhood ? String(scholarP.neighborhood) : null,
          assignedAt: assignRow?.assigned_at ? String(assignRow.assigned_at) : null,
        };
      }
    }

    let latestInterview: {
      id: string;
      scheduledAt: string;
      modality: string;
      venueName: string | null;
      venueAddress: string | null;
      meetingInstructions: string | null;
      status: string;
      outcome: string;
      seekerConfirmedAt: string | null;
      rescheduleRequestedAt: string | null;
    } | null = null;
    let notifications: Array<{ id: string; title: string; bodySafe: string; category: string; readAt: string | null; createdAt: string }> = [];
    if (service) {
      const [{ data: ivRow }, { data: notifRows }] = await Promise.all([
        service
          .from("interviews")
          .select("id, scheduled_at, modality, location_label, venue_name, venue_address, meeting_instructions, status, outcome, seeker_confirmed_at, reschedule_requested_at")
          .eq("seeker_id", ownProfile.id)
          .order("scheduled_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        service
          .from("notifications")
          .select("id, title, body_safe, category, read_at, created_at")
          .eq("recipient_id", ownProfile.id)
          .order("created_at", { ascending: false })
          .limit(5),
      ]);
      if (ivRow) {
        latestInterview = {
          id: String(ivRow.id),
          scheduledAt: String(ivRow.scheduled_at),
          modality: String(ivRow.modality),
          venueName: ivRow.venue_name ? String(ivRow.venue_name) : (ivRow.location_label ? String(ivRow.location_label) : null),
          venueAddress: ivRow.venue_address ? String(ivRow.venue_address) : null,
          meetingInstructions: ivRow.meeting_instructions ? String(ivRow.meeting_instructions) : null,
          status: String(ivRow.status),
          outcome: String(ivRow.outcome),
          seekerConfirmedAt: ivRow.seeker_confirmed_at ? String(ivRow.seeker_confirmed_at) : null,
          rescheduleRequestedAt: ivRow.reschedule_requested_at ? String(ivRow.reschedule_requested_at) : null,
        };
      }
      notifications = (notifRows ?? []).map((n) => ({
        id: String(n.id),
        title: String(n.title),
        bodySafe: String(n.body_safe),
        category: String(n.category),
        readAt: n.read_at ? String(n.read_at) : null,
        createdAt: String(n.created_at),
      }));
    }

    const prepVerified = Boolean(ownRow.preparation_verified_at);
    const activeProposal = snapshot.proposals[0];
    const matchingState =
      activeProposal?.status === "active"
        ? "in_guided_talk"
        : activeProposal?.status === "awaiting_response"
          ? "proposal_pending"
          : !prepVerified
            ? "awaiting_prep"
            : !ownProfile.readyForMatchAt
              ? "awaiting_interview"
              : "ready_for_matching";

    return NextResponse.json(
      {
        ...base,
        expectedScholarRole: ownProfile.gender === "female" ? "ustadhah" : "ustadh",
        assignedScholarAlias: assignedScholar?.displayAlias ?? null,
        assignedScholar,
        latestInterview,
        notifications,
        matchingState,
        hasVerifiedWali,
        gatedStatus: hasVerifiedWali
          ? NASEEB_STATUS.PENDING_PAIR_APPROVAL
          : NASEEB_STATUS.LOCKED_NO_WALI,
        waliLink: waliLinkRow ?? null,
        onboarding: computeOnboardingProgress(ownProfile, Boolean(waliLinkRow)),
        ...snapshot,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (ownProfile.role === "wali") {
    const [{ data: wards }, { data: pendingLinks }] = await Promise.all([
      client.from("v_wali_ward_overview").select("*"),
      client
        .from("wali_links")
        .select("id, seeker_id, relationship, status, created_at")
        .eq("wali_id", ownProfile.id)
        .order("created_at", { ascending: false }),
    ]);

    // Fetch safe display aliases for pending link seekers
    const seekerIds = Array.from(
      new Set((pendingLinks ?? []).map((l) => String(l.seeker_id))),
    );
    const aliasMap = new Map<string, string>();
    if (seekerIds.length > 0 && service) {
      const { data: seekerRows } = await service
        .from("profiles")
        .select("id, display_alias")
        .in("id", seekerIds);
      for (const s of seekerRows ?? []) {
        aliasMap.set(String(s.id), String(s.display_alias));
      }
    }

    return NextResponse.json(
      {
        ...base,
        wards: wards ?? [],
        waliLinks: (pendingLinks ?? []).map((l) => ({
          id: String(l.id),
          seekerId: String(l.seeker_id),
          seekerAlias: aliasMap.get(String(l.seeker_id)) ?? "Seeker",
          relationship: String(l.relationship),
          status: String(l.status),
          createdAt: String(l.created_at),
        })),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (ownProfile.role === "ustadh" || ownProfile.role === "ustadhah") {
    const [snapshot, { data: assignments }, { count: heldCount }, { count: upcomingIvCount }] =
      await Promise.all([
        fetchAuthorizedSnapshot(client, service, actorRes.actor),
        client
          .from("scholar_assignments")
          .select("id, seeker_id, is_active, assigned_at")
          .eq("scholar_id", ownProfile.id)
          .eq("is_active", true),
        client
          .from("messages")
          .select("id", { count: "exact", head: true })
          .eq("moderation_status", "held_for_review"),
        client
          .from("interviews")
          .select("id", { count: "exact", head: true })
          .eq("scholar_id", ownProfile.id)
          .in("status", ["scheduled", "reschedule_requested"]),
      ]);

    const assignedSeekerIds = (assignments ?? []).map((a) => String(a.seeker_id));
    let assignedSeekers: Array<{
      id: string;
      displayAlias: string;
      gender: string | null;
      neighborhood: string | null;
      verificationStatus: string;
      preparationVerifiedAt: string | null;
      interviewStatus: string;
      readyForMatchAt: string | null;
      hasVerifiedWali: boolean;
    }> = [];
    let recommendationsPendingCount = 0;

    if (assignedSeekerIds.length > 0) {
      const [{ data: sRows }, { count: recCount }] = await Promise.all([
        client
          .from("profiles")
          .select("id, display_alias, gender, neighborhood, verification_status, preparation_verified_at, interview_status, ready_for_match_at, wali_id, wali_verified_at")
          .in("id", assignedSeekerIds),
        client
          .from("match_recommendations")
          .select("id", { count: "exact", head: true })
          .in("for_seeker_id", assignedSeekerIds)
          .in("status", ["shortlisted", "needs_review"]),
      ]);
      recommendationsPendingCount = recCount ?? 0;
      assignedSeekers = (sRows ?? []).map((s) => ({
        id: String(s.id),
        displayAlias: String(s.display_alias),
        gender: s.gender ? String(s.gender) : null,
        neighborhood: s.neighborhood ? String(s.neighborhood) : null,
        verificationStatus: String(s.verification_status),
        preparationVerifiedAt: s.preparation_verified_at ? String(s.preparation_verified_at) : null,
        interviewStatus: String(s.interview_status),
        readyForMatchAt: s.ready_for_match_at ? String(s.ready_for_match_at) : null,
        hasVerifiedWali: Boolean(s.wali_id && s.wali_verified_at),
      }));
    }

    return NextResponse.json(
      {
        ...base,
        deskGenderScope: ownProfile.role === "ustadh" ? "male" : "female",
        assignedSeekers,
        heldMessagesCount: heldCount ?? 0,
        upcomingInterviewsCount: upcomingIvCount ?? 0,
        recommendationsPendingCount,
        readyForMatchCount: assignedSeekers.filter((s) => Boolean(s.readyForMatchAt)).length,
        ...snapshot,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  // admin | board oversight summary
  if (!service) {
    return NextResponse.json(
      {
        ...base,
        roleCounts: {},
        pendingVerifications: 0,
        openReports: 0,
        audit: { count: 0, latestHash: null, valid: true, recent: [] },
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  const [
    { data: allRoles },
    { count: pendingVerifications },
    { count: openReports },
    { count: pendingCertificates },
    { count: pendingKnowledgeChecks },
    { count: activeAssignmentsCount },
    { count: scheduledInterviewsCount },
    { count: shortlistedRecommendationsCount },
    { data: auditRows },
  ] = await Promise.all([
    service.from("profiles").select("role"),
    service
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .in("verification_status", ["unverified", "pending"]),
    service
      .from("reports")
      .select("id", { count: "exact", head: true })
      .in("status", ["open", "under_review"]),
    service
      .from("preparation_submissions")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending_review"),
    service
      .from("knowledge_check_requests")
      .select("id", { count: "exact", head: true })
      .in("status", ["requested", "scheduled", "reschedule_requested"]),
    service
      .from("scholar_assignments")
      .select("id", { count: "exact", head: true })
      .eq("is_active", true),
    service
      .from("interviews")
      .select("id", { count: "exact", head: true })
      .in("status", ["scheduled", "reschedule_requested"]),
    service
      .from("match_recommendations")
      .select("id", { count: "exact", head: true })
      .in("status", ["shortlisted", "needs_review"]),
    service
      .from("audit_events")
      .select("id, actor_id, actor_role, event_type, entity_id, reason_code, metadata, prev_hash, event_hash, created_at")
      .order("id", { ascending: true })
      .limit(200),
  ]);

  const roleCounts: Record<string, number> = {};
  for (const r of allRoles ?? []) {
    const key = String(r.role);
    roleCounts[key] = (roleCounts[key] ?? 0) + 1;
  }

  const parsedAudit: AuditEventRecord[] = (auditRows ?? []).map((a) => ({
    actorId: a.actor_id ? String(a.actor_id) : null,
    actorRole: String(a.actor_role) as AuditEventRecord["actorRole"],
    eventType: String(a.event_type),
    entityId: String(a.entity_id),
    reasonCode: a.reason_code ? String(a.reason_code) : null,
    metadata: (a.metadata as Record<string, unknown>) ?? {},
    prevHash: String(a.prev_hash),
    eventHash: String(a.event_hash),
    createdAt: new Date(String(a.created_at)).toISOString(),
  }));
  const chainCheck = verifyAuditChain(parsedAudit);

  return NextResponse.json(
    {
      ...base,
      roleCounts,
      totalProfiles: (allRoles ?? []).length,
      pendingVerifications: pendingVerifications ?? 0,
      openReports: openReports ?? 0,
      pendingCertificates: pendingCertificates ?? 0,
      pendingKnowledgeChecks: pendingKnowledgeChecks ?? 0,
      activeAssignmentsCount: activeAssignmentsCount ?? 0,
      scheduledInterviewsCount: scheduledInterviewsCount ?? 0,
      shortlistedRecommendationsCount: shortlistedRecommendationsCount ?? 0,
      audit: {
        count: parsedAudit.length,
        latestHash: parsedAudit.length > 0 ? parsedAudit[parsedAudit.length - 1].eventHash : null,
        valid: chainCheck.valid,
        recent: parsedAudit.slice(-10).reverse().map((e) => ({
          eventType: e.eventType,
          actorRole: e.actorRole,
          reasonCode: e.reasonCode,
          eventHash: e.eventHash,
          createdAt: e.createdAt,
        })),
      },
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
