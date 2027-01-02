import { NextRequest, NextResponse } from "next/server";
import {
  calculateAgeYears,
  evaluateCandidateMatch,
  getPoolEligibilityIssues,
} from "@/lib/matching";
import {
  apiError,
  computePayloadFingerprint,
  extractIdempotencyKey,
  resolveActorContext,
} from "@/lib/server/contracts";
import {
  isPairBlockedByDoNotMatch,
  loadActiveProposalSeekerIds,
  loadVerifiedWaliIds,
  rowToMatchableProfile,
} from "@/lib/server/notify";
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
  if (role !== "ustadh" && role !== "ustadhah" && role !== "admin" && role !== "board") {
    const err = apiError(403, "FORBIDDEN", "Scholar or oversight access required.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const service = createSupabaseServiceClient();
  if (!service) {
    const err = apiError(503, "INTERNAL_ERROR", "Supabase is not configured.");
    return NextResponse.json(err.body, { status: err.status });
  }

  if (role === "admin" || role === "board") {
    const [{ count: shortlisted }, { count: needsReview }, { count: selected }, { count: dismissed }, { count: dnmCount }] =
      await Promise.all([
        service.from("match_recommendations").select("id", { count: "exact", head: true }).eq("status", "shortlisted"),
        service.from("match_recommendations").select("id", { count: "exact", head: true }).eq("status", "needs_review"),
        service.from("match_recommendations").select("id", { count: "exact", head: true }).eq("status", "selected"),
        service.from("match_recommendations").select("id", { count: "exact", head: true }).eq("status", "dismissed"),
        service.from("do_not_match").select("id", { count: "exact", head: true }),
      ]);

    return NextResponse.json(
      {
        oversightOnly: true,
        counts: {
          shortlisted: shortlisted ?? 0,
          needsReview: needsReview ?? 0,
          selected: selected ?? 0,
          dismissed: dismissed ?? 0,
          doNotMatchActive: dnmCount ?? 0,
        },
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  // Scholar desk: assigned same-gender seekers + recommendations generated for them.
  const [{ data: assigns }, verifiedWaliIds, activeProposalSeekerIds] = await Promise.all([
    service
      .from("scholar_assignments")
      .select("seeker_id")
      .eq("scholar_id", actorRes.actor.id)
      .eq("is_active", true),
    loadVerifiedWaliIds(service),
    loadActiveProposalSeekerIds(service),
  ]);

  const assignedIds = (assigns ?? []).map((a) => String(a.seeker_id));
  if (assignedIds.length === 0) {
    return NextResponse.json(
      { assignedSeekers: [], recommendations: [] },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  const [{ data: seekerRows }, { data: recRows }] = await Promise.all([
    service.from("profiles").select("*").in("id", assignedIds),
    service
      .from("match_recommendations")
      .select("*")
      .in("for_seeker_id", assignedIds)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const candidateIds = Array.from(
    new Set((recRows ?? []).map((r) => String(r.candidate_id))),
  );
  const candidateMap = new Map<string, Record<string, unknown>>();
  if (candidateIds.length > 0) {
    // Non-PII summary fields ONLY (never contact_email, contact_phone, legal_name, photo_url).
    const { data: candRows } = await service
      .from("profiles")
      .select(
        "id, display_alias, gender, date_of_birth, city, neighborhood, relocation_open, education, occupation, languages, marital_status, has_children, children_count, preferred_locations, living_plan, religious_outlook, children_preference",
      )
      .in("id", candidateIds);
    for (const c of candRows ?? []) {
      candidateMap.set(String(c.id), c as Record<string, unknown>);
    }
  }

  const seekerAliasMap = new Map(
    (seekerRows ?? []).map((s) => [String(s.id), String(s.display_alias)]),
  );

  return NextResponse.json(
    {
      assignedSeekers: (seekerRows ?? []).map((row) => {
        const mp = rowToMatchableProfile(
          row as Record<string, unknown>,
          verifiedWaliIds,
          activeProposalSeekerIds,
        );
        const eligibilityIssues = getPoolEligibilityIssues(mp);
        return {
          id: mp.id,
          displayAlias: mp.displayAlias,
          gender: mp.gender,
          age: calculateAgeYears(mp.dateOfBirth),
          city: mp.city,
          neighborhood: mp.neighborhood,
          education: mp.education,
          languages: mp.languages,
          maritalStatus: mp.maritalStatus,
          eligibleForPool: eligibilityIssues.length === 0,
          eligibilityIssues,
        };
      }),
      recommendations: (recRows ?? []).map((r) => {
        const cand = candidateMap.get(String(r.candidate_id));
        return {
          id: String(r.id),
          forSeekerId: String(r.for_seeker_id),
          forSeekerAlias: seekerAliasMap.get(String(r.for_seeker_id)) ?? "Seeker",
          candidateId: String(r.candidate_id),
          candidateSummary: cand
            ? {
                displayAlias: String(cand.display_alias),
                age: calculateAgeYears(cand.date_of_birth ? String(cand.date_of_birth) : null),
                city: cand.city ? String(cand.city) : "Addis Ababa",
                neighborhood: cand.neighborhood ? String(cand.neighborhood) : null,
                education: cand.education ? String(cand.education) : null,
                occupation: cand.occupation ? String(cand.occupation) : null,
                languages: Array.isArray(cand.languages) ? cand.languages.map(String) : [],
                maritalStatus: cand.marital_status ? String(cand.marital_status) : null,
                hasChildren: Boolean(cand.has_children),
                childrenPreference: cand.children_preference ? String(cand.children_preference) : null,
                livingPlan: cand.living_plan ? String(cand.living_plan) : null,
              }
            : null,
          strongSignals: Array.isArray(r.strong_signals) ? r.strong_signals.map(String) : [],
          discussionPoints: Array.isArray(r.discussion_points) ? r.discussion_points.map(String) : [],
          attentionFlags: Array.isArray(r.attention_flags) ? r.attention_flags.map(String) : [],
          missingInfo: Array.isArray(r.missing_info) ? r.missing_info.map(String) : [],
          status: String(r.status),
          scholarNote: r.scholar_note ? String(r.scholar_note) : "",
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
    const err = apiError(403, "FORBIDDEN", "Only an assigned scholar can generate matching shortlists.");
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

  const forSeekerId =
    typeof (body as { forSeekerId?: unknown })?.forSeekerId === "string"
      ? ((body as { forSeekerId: string }).forSeekerId).trim()
      : "";
  if (!forSeekerId) {
    const err = apiError(400, "BAD_REQUEST", "forSeekerId is required.");
    return NextResponse.json(err.body, { status: err.status });
  }

  // Enforce assigned same-gender desk ownership
  const [{ data: assign }, { data: seekerRow }] = await Promise.all([
    service
      .from("scholar_assignments")
      .select("id")
      .eq("seeker_id", forSeekerId)
      .eq("scholar_id", actorRes.actor.id)
      .eq("is_active", true)
      .maybeSingle(),
    service.from("profiles").select("*").eq("id", forSeekerId).maybeSingle(),
  ]);

  if (!assign || !seekerRow) {
    const err = apiError(403, "FORBIDDEN", "You can only generate recommendations for seekers assigned to your desk.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const expectedGender = actorRes.actor.role === "ustadh" ? "male" : "female";
  if (seekerRow.gender !== expectedGender) {
    const err = apiError(403, "FORBIDDEN", "Cross-gender recommendation generation is not permitted.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const [verifiedWaliIds, activeProposalSeekerIds] = await Promise.all([
    loadVerifiedWaliIds(service),
    loadActiveProposalSeekerIds(service),
  ]);

  const seekerProfile = rowToMatchableProfile(
    seekerRow as Record<string, unknown>,
    verifiedWaliIds,
    activeProposalSeekerIds,
  );
  const seekerIssues = getPoolEligibilityIssues(seekerProfile);
  if (seekerIssues.length > 0) {
    const err = apiError(
      409,
      "CONFLICT_INVALID_TRANSITION",
      `Seeker is not eligible for matching yet: ${seekerIssues.join(" ")}`,
    );
    return NextResponse.json(err.body, { status: err.status });
  }

  const oppositeGender = expectedGender === "male" ? "female" : "male";
  const { data: poolRows } = await service
    .from("profiles")
    .select("*")
    .eq("role", "seeker")
    .eq("gender", oppositeGender)
    .eq("verification_status", "verified")
    .not("preparation_verified_at", "is", null)
    .not("ready_for_match_at", "is", null)
    .is("paused_at", null);

  let createdCount = 0;
  let skippedBlocked = 0;

  for (const candRow of poolRows ?? []) {
    const candProfile = rowToMatchableProfile(
      candRow as Record<string, unknown>,
      verifiedWaliIds,
      activeProposalSeekerIds,
    );
    const dnmBlocked = await isPairBlockedByDoNotMatch(
      service,
      seekerProfile.id,
      candProfile.id,
    );
    const evalRes = evaluateCandidateMatch(seekerProfile, candProfile, {
      blockedByDoNotMatch: dnmBlocked,
    });

    if (!evalRes.eligible) {
      skippedBlocked += 1;
      continue;
    }

    const { data: existingActive } = await service
      .from("match_recommendations")
      .select("id")
      .eq("for_seeker_id", seekerProfile.id)
      .eq("candidate_id", candProfile.id)
      .in("status", ["shortlisted", "needs_review", "selected"])
      .maybeSingle();

    if (existingActive) {
      await service
        .from("match_recommendations")
        .update({
          strong_signals: evalRes.strongSignals,
          discussion_points: evalRes.discussionPoints,
          attention_flags: evalRes.attentionFlags,
          missing_info: evalRes.missingInfo,
          updated_at: new Date().toISOString(),
        })
        .eq("id", String(existingActive.id));
    } else {
      await service.from("match_recommendations").insert({
        for_seeker_id: seekerProfile.id,
        candidate_id: candProfile.id,
        generated_by: actorRes.actor.id,
        strong_signals: evalRes.strongSignals,
        discussion_points: evalRes.discussionPoints,
        attention_flags: evalRes.attentionFlags,
        missing_info: evalRes.missingInfo,
        status: "shortlisted",
      });
      createdCount += 1;
    }
  }

  const adapter = new SupabaseNaseebStore(
    client as unknown as SupabaseLikeClient,
    service as unknown as SupabaseLikeClient,
  );
  const auditRes = await adapter.appendAuditEvent({
    actorId: actorRes.actor.id,
    actorRole: actorRes.actor.role,
    eventType: "MATCH_SHORTLIST_GENERATED",
    entityId: seekerProfile.id,
    reasonCode: "EXPLAINABLE_FILTER",
    metadata: {
      forSeekerId: seekerProfile.id,
      candidatesEvaluated: (poolRows ?? []).length,
      shortlistedNew: createdCount,
      filteredOut: skippedBlocked,
    },
    createdAt: new Date().toISOString(),
  });

  const responseBody = {
    forSeekerId: seekerProfile.id,
    candidatesEvaluated: (poolRows ?? []).length,
    shortlistedNew: createdCount,
    filteredOut: skippedBlocked,
    auditEventHash: auditRes.ok ? auditRes.event.eventHash : null,
  };
  await saveDbIdempotency(service, {
    idempotencyKey: idemRes.key,
    actorId: actorRes.actor.id,
    actionType: `generate_shortlist:${seekerProfile.id}`,
    fingerprint,
    statusCode: 200,
    responseBody,
    entityId: seekerProfile.id,
  });

  return NextResponse.json(responseBody, { status: 200, headers: { "Cache-Control": "no-store" } });
}
