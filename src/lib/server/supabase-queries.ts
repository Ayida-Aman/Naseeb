import type { SupabaseClient } from "@supabase/supabase-js";
import { verifyAuditChain, type AuditEventRecord } from "@/lib/audit";
import type {
  ActorContext,
  FullOnboardingPatch,
  FullOnboardingProfile,
  ProposalRecord,
  ProposalStatus,
  SafeProposalProjection,
} from "@/lib/server/contracts";
import type { JourneyStage } from "@/lib/state-machine";
import { NASEEB_STATUS, type NaseebStatus } from "@/lib/states";

export function mapFullProfileRow(row: Record<string, unknown>): FullOnboardingProfile {
  return {
    id: String(row.id),
    role: String(row.role) as FullOnboardingProfile["role"],
    displayAlias: String(row.display_alias ?? ""),
    gender: row.gender === "male" || row.gender === "female" ? row.gender : null,
    dateOfBirth: row.date_of_birth ? String(row.date_of_birth) : null,
    contactPhone: row.contact_phone ? String(row.contact_phone) : null,
    country: row.country ? String(row.country) : "Ethiopia",
    city: row.city ? String(row.city) : "Addis Ababa",
    neighborhood: row.neighborhood ? String(row.neighborhood) : null,
    relocationOpen: Boolean(row.relocation_open),
    education: row.education ? String(row.education) : null,
    occupation: row.occupation ? String(row.occupation) : null,
    languages: Array.isArray(row.languages) ? row.languages.map(String) : [],
    maritalStatus:
      row.marital_status === "never_married" ||
      row.marital_status === "divorced" ||
      row.marital_status === "widowed"
        ? row.marital_status
        : null,
    hasChildren: Boolean(row.has_children),
    childrenCount: Number(row.children_count ?? 0),
    preferredAgeMin: row.preferred_age_min != null ? Number(row.preferred_age_min) : null,
    preferredAgeMax: row.preferred_age_max != null ? Number(row.preferred_age_max) : null,
    preferredEducation: row.preferred_education ? String(row.preferred_education) : null,
    preferredLocations: Array.isArray(row.preferred_locations)
      ? row.preferred_locations.map(String)
      : [],
    religiousOutlook: row.religious_outlook ? String(row.religious_outlook) : null,
    livingPlan: row.living_plan ? String(row.living_plan) : null,
    maritalStatusPreferences: Array.isArray(row.marital_status_preferences)
      ? row.marital_status_preferences.map(String)
      : [],
    childrenPreference:
      row.children_preference === "open" ||
      row.children_preference === "yes" ||
      row.children_preference === "no" ||
      row.children_preference === "discuss"
        ? row.children_preference
        : null,
    lifestylePreferences:
      typeof row.lifestyle_preferences === "object" &&
      row.lifestyle_preferences !== null &&
      !Array.isArray(row.lifestyle_preferences)
        ? (row.lifestyle_preferences as Record<string, string>)
        : {},
    dealBreakers: Array.isArray(row.deal_breakers)
      ? row.deal_breakers.map(String)
      : [],
    verificationStatus: String(
      row.verification_status ?? "unverified",
    ) as FullOnboardingProfile["verificationStatus"],
    identityVerificationStatus: String(
      row.identity_verification_status ?? "unverified",
    ) as FullOnboardingProfile["identityVerificationStatus"],
    photoApproved: Boolean(row.photo_approved),
    waliId: row.wali_id ? String(row.wali_id) : null,
    waliRelationship: row.wali_relationship ? String(row.wali_relationship) : null,
    waliVerifiedAt: row.wali_verified_at ? String(row.wali_verified_at) : null,
    assignedScholarId: row.assigned_scholar_id ? String(row.assigned_scholar_id) : null,
    courseCompletedAt: row.course_completed_at ? String(row.course_completed_at) : null,
    pledgeAcceptedAt: row.pledge_accepted_at ? String(row.pledge_accepted_at) : null,
    interviewStatus: row.interview_status ? String(row.interview_status) : "not_scheduled",
    interviewCompletedAt: row.interview_completed_at
      ? String(row.interview_completed_at)
      : null,
    readyForMatchAt: row.ready_for_match_at ? String(row.ready_for_match_at) : null,
  };
}

export function onboardingPatchToRow(patch: FullOnboardingPatch): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (patch.displayAlias !== undefined) row.display_alias = patch.displayAlias;
  if ("gender" in patch) row.gender = patch.gender;
  if ("dateOfBirth" in patch) row.date_of_birth = patch.dateOfBirth;
  if ("contactPhone" in patch) row.contact_phone = patch.contactPhone;
  if (patch.country !== undefined) row.country = patch.country;
  if (patch.city !== undefined) row.city = patch.city;
  if ("neighborhood" in patch) row.neighborhood = patch.neighborhood;
  if (patch.relocationOpen !== undefined) row.relocation_open = patch.relocationOpen;
  if ("education" in patch) row.education = patch.education;
  if ("occupation" in patch) row.occupation = patch.occupation;
  if (patch.languages !== undefined) row.languages = patch.languages;
  if ("maritalStatus" in patch) row.marital_status = patch.maritalStatus;
  if (patch.hasChildren !== undefined) row.has_children = patch.hasChildren;
  if (patch.childrenCount !== undefined) row.children_count = patch.childrenCount;
  if ("preferredAgeMin" in patch) row.preferred_age_min = patch.preferredAgeMin;
  if ("preferredAgeMax" in patch) row.preferred_age_max = patch.preferredAgeMax;
  if ("preferredEducation" in patch) row.preferred_education = patch.preferredEducation;
  if (patch.preferredLocations !== undefined) row.preferred_locations = patch.preferredLocations;
  if ("religiousOutlook" in patch) row.religious_outlook = patch.religiousOutlook;
  if ("livingPlan" in patch) row.living_plan = patch.livingPlan;
  if (patch.maritalStatusPreferences !== undefined)
    row.marital_status_preferences = patch.maritalStatusPreferences;
  if ("childrenPreference" in patch) row.children_preference = patch.childrenPreference;
  if (patch.lifestylePreferences !== undefined)
    row.lifestyle_preferences = patch.lifestylePreferences;
  if (patch.dealBreakers !== undefined) row.deal_breakers = patch.dealBreakers;
  if ("waliRelationship" in patch) row.wali_relationship = patch.waliRelationship;
  if (patch.prepPledgeAccepted === true) {
    row.pledge_accepted_at = new Date().toISOString();
  }
  return row;
}

export interface OnboardingProgressSummary {
  completedSteps: number;
  totalSteps: number;
  steps: {
    basics: boolean;
    background: boolean;
    preferences: boolean;
    pledge: boolean;
    wali: boolean;
  };
}

export function computeOnboardingProgress(
  profile: FullOnboardingProfile,
  hasActiveWaliLink: boolean,
): OnboardingProgressSummary {
  const basics = Boolean(
    profile.displayAlias.trim().length >= 2 &&
      profile.gender &&
      profile.dateOfBirth &&
      profile.contactPhone &&
      profile.neighborhood,
  );
  const background = Boolean(
    profile.education &&
      profile.occupation &&
      profile.languages.length > 0 &&
      profile.maritalStatus,
  );
  const preferences = Boolean(
    profile.preferredAgeMin &&
      profile.preferredAgeMax &&
      profile.religiousOutlook &&
      profile.childrenPreference,
  );
  const pledge = Boolean(profile.pledgeAcceptedAt);
  const wali = Boolean(profile.waliId || hasActiveWaliLink);
  const completedSteps = [basics, background, preferences, pledge, wali].filter(Boolean).length;
  return {
    completedSteps,
    totalSteps: 5,
    steps: { basics, background, preferences, pledge, wali },
  };
}

// Persistent idempotency helpers (server-only service client)
export async function checkDbIdempotency(
  serviceClient: SupabaseClient | null,
  idempotencyKey: string,
  fingerprint: string,
): Promise<
  | { hit: false }
  | { hit: true; conflict: true }
  | { hit: true; conflict: false; status: number; body: Record<string, unknown> }
> {
  if (!serviceClient) return { hit: false };
  const { data } = await serviceClient
    .from("idempotency_keys")
    .select("request_fingerprint, status_code, response_body, expires_at")
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();

  if (!data) return { hit: false };
  if (data.expires_at && new Date(String(data.expires_at)).getTime() < Date.now()) {
    return { hit: false };
  }
  if (String(data.request_fingerprint) !== fingerprint) {
    return { hit: true, conflict: true };
  }
  return {
    hit: true,
    conflict: false,
    status: Number(data.status_code),
    body: (data.response_body as Record<string, unknown>) ?? {},
  };
}

export async function saveDbIdempotency(
  serviceClient: SupabaseClient | null,
  input: {
    idempotencyKey: string;
    actorId: string;
    actionType: string;
    fingerprint: string;
    statusCode: number;
    responseBody: Record<string, unknown>;
    entityId?: string | null;
  },
): Promise<void> {
  if (!serviceClient) return;
  await serviceClient.from("idempotency_keys").upsert(
    {
      idempotency_key: input.idempotencyKey,
      actor_id: input.actorId,
      action_type: input.actionType,
      request_fingerprint: input.fingerprint,
      status_code: input.statusCode,
      response_body: input.responseBody,
      entity_id: input.entityId ?? null,
    },
    { onConflict: "idempotency_key" },
  );
}

export async function fetchAuthorizedSnapshot(
  userClient: SupabaseClient,
  serviceClient: SupabaseClient | null,
  actor: ActorContext,
): Promise<{
  proposals: SafeProposalProjection[];
  threads: Array<{
    id: string;
    proposalId: string;
    stage: JourneyStage;
    status: NaseebStatus;
    coolingOffUntil: string | null;
    answeredQuestionsCount: number;
    createdAt: string;
  }>;
  messages: Array<{
    id: string;
    threadId: string;
    senderId: string;
    visibleBody: string | null;
    moderationStatus: string;
    dailySeq: number;
    createdAt: string;
  }>;
  audit: { count: number; latestHash: string | null; valid: boolean };
}> {
  const { data: propRows } = await userClient
    .from("v_proposal_safe")
    .select(
      "id, proposer_id, recipient_id, status, expires_at, pair_ustadh_approved, pair_ustadhah_approved, proposer_accepted_at, recipient_accepted_at, created_at",
    )
    .order("created_at", { ascending: false })
    .limit(50);

  const proposals: SafeProposalProjection[] = (propRows ?? []).map((r) => ({
    id: String(r.id),
    proposerId: String(r.proposer_id),
    recipientId: String(r.recipient_id),
    status: String(r.status) as ProposalStatus,
    expiresAt: String(r.expires_at),
    pairUstadhApproved: Boolean(r.pair_ustadh_approved),
    pairUstadhahApproved: Boolean(r.pair_ustadhah_approved),
    proposerAcceptedAt: r.proposer_accepted_at ? String(r.proposer_accepted_at) : null,
    recipientAcceptedAt: r.recipient_accepted_at ? String(r.recipient_accepted_at) : null,
    createdAt: String(r.created_at),
  }));

  const proposalIds = proposals.map((p) => p.id);
  let threads: Array<{
    id: string;
    proposalId: string;
    stage: JourneyStage;
    status: NaseebStatus;
    coolingOffUntil: string | null;
    answeredQuestionsCount: number;
    createdAt: string;
  }> = [];

  if (proposalIds.length > 0) {
    const { data: threadRows } = await userClient
      .from("match_threads")
      .select(
        "id, proposal_id, stage, status, cooling_off_until, answered_questions_count, created_at",
      )
      .in("proposal_id", proposalIds);

    threads = (threadRows ?? []).map((t) => ({
      id: String(t.id),
      proposalId: String(t.proposal_id),
      stage: Number(t.stage) as JourneyStage,
      status: String(t.status) as NaseebStatus,
      coolingOffUntil: t.cooling_off_until ? String(t.cooling_off_until) : null,
      answeredQuestionsCount: Number(t.answered_questions_count ?? 0),
      createdAt: String(t.created_at),
    }));
  }

  const threadIds = threads.map((t) => t.id);
  let messages: Array<{
    id: string;
    threadId: string;
    senderId: string;
    visibleBody: string | null;
    moderationStatus: string;
    dailySeq: number;
    createdAt: string;
  }> = [];

  if (threadIds.length > 0) {
    const { data: msgRows } = await userClient
      .from("v_messages_safe")
      .select(
        "id, thread_id, sender_id, visible_body, moderation_status, daily_seq, created_at",
      )
      .in("thread_id", threadIds)
      .order("created_at", { ascending: true });

    const isReviewer =
      actor.role === "ustadh" ||
      actor.role === "ustadhah" ||
      actor.role === "board" ||
      actor.role === "admin";

    messages = (msgRows ?? []).map((m) => {
      const modStatus = String(m.moderation_status);
      return {
        id: String(m.id),
        threadId: String(m.thread_id),
        senderId: String(m.sender_id),
        visibleBody:
          modStatus === "allowed" || isReviewer
            ? m.visible_body == null
              ? null
              : String(m.visible_body)
            : null,
        moderationStatus: modStatus,
        dailySeq: Number(m.daily_seq),
        createdAt: String(m.created_at),
      };
    });
  }

  let audit = { count: 0, latestHash: null as string | null, valid: true };
  if (
    (actor.role === "board" || actor.role === "admin") &&
    serviceClient
  ) {
    const { data: auditRows } = await serviceClient
      .from("audit_events")
      .select(
        "id, actor_id, actor_role, event_type, entity_id, reason_code, metadata, prev_hash, event_hash, created_at",
      )
      .order("id", { ascending: true })
      .limit(200);

    const parsed: AuditEventRecord[] = (auditRows ?? []).map((a) => ({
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

    const check = verifyAuditChain(parsed);
    audit = {
      count: parsed.length,
      latestHash: parsed.length > 0 ? parsed[parsed.length - 1].eventHash : null,
      valid: check.valid,
    };
  }

  return { proposals, threads, messages, audit };
}

export async function fetchLiveProposalById(
  userClient: SupabaseClient,
  id: string,
): Promise<ProposalRecord | null> {
  const { data, error } = await userClient
    .from("proposals")
    .select(
      "id, proposer_id, recipient_id, status, expires_at, pair_ustadh_approved, pair_ustadhah_approved, proposer_accepted_at, recipient_accepted_at, created_at",
    )
    .eq("id", id)
    .maybeSingle();

  if (error || !data) return null;
  return {
    id: String(data.id),
    proposerId: String(data.proposer_id),
    recipientId: String(data.recipient_id),
    status: String(data.status) as ProposalStatus,
    expiresAt: String(data.expires_at),
    pairUstadhApproved: Boolean(data.pair_ustadh_approved),
    pairUstadhahApproved: Boolean(data.pair_ustadhah_approved),
    proposerAcceptedAt: data.proposer_accepted_at
      ? String(data.proposer_accepted_at)
      : null,
    recipientAcceptedAt: data.recipient_accepted_at
      ? String(data.recipient_accepted_at)
      : null,
    privateDeclineReason: null,
    createdAt: String(data.created_at),
  };
}

export function getLockedWaliStatus(hasVerifiedWali: boolean): NaseebStatus {
  return hasVerifiedWali
    ? NASEEB_STATUS.PENDING_PAIR_APPROVAL
    : NASEEB_STATUS.LOCKED_NO_WALI;
}
