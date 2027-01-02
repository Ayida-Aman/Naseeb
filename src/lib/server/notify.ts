import type { SupabaseClient } from "@supabase/supabase-js";
import type { MatchableProfile } from "@/lib/matching";

export async function sendSafeNotification(
  service: SupabaseClient | null,
  input: {
    recipientId: string;
    category: string;
    title: string;
    bodySafe: string;
    entityType?: string | null;
    entityId?: string | null;
  },
): Promise<void> {
  if (!service) return;
  try {
    await service.from("notifications").insert({
      recipient_id: input.recipientId,
      category: input.category,
      title: input.title,
      body_safe: input.bodySafe,
      entity_type: input.entityType ?? null,
      entity_id: input.entityId ?? null,
    });
  } catch {
    // Non-blocking notification write — primary transaction remains source of truth.
  }
}

export async function isPairBlockedByDoNotMatch(
  service: SupabaseClient,
  seekerIdA: string,
  seekerIdB: string,
): Promise<boolean> {
  const [a, b] = seekerIdA < seekerIdB ? [seekerIdA, seekerIdB] : [seekerIdB, seekerIdA];
  const { data } = await service
    .from("do_not_match")
    .select("id, expires_at")
    .eq("seeker_a_id", a)
    .eq("seeker_b_id", b)
    .maybeSingle();

  if (!data) return false;
  if (!data.expires_at) return true;
  return new Date(String(data.expires_at)).getTime() > Date.now();
}

export async function loadActiveProposalSeekerIds(
  service: SupabaseClient,
): Promise<Set<string>> {
  const { data } = await service
    .from("proposals")
    .select("proposer_id, recipient_id")
    .in("status", ["pending_pair", "awaiting_response", "active"]);

  const busy = new Set<string>();
  for (const row of data ?? []) {
    busy.add(String(row.proposer_id));
    busy.add(String(row.recipient_id));
  }
  return busy;
}

export async function loadVerifiedWaliIds(
  service: SupabaseClient,
): Promise<Set<string>> {
  const { data } = await service
    .from("profiles")
    .select("id")
    .eq("role", "wali")
    .eq("verification_status", "verified");

  return new Set((data ?? []).map((r) => String(r.id)));
}

export function rowToMatchableProfile(
  row: Record<string, unknown>,
  verifiedWaliIds: Set<string>,
  activeProposalSeekerIds: Set<string>,
): MatchableProfile {
  const waliId = row.wali_id ? String(row.wali_id) : null;
  return {
    id: String(row.id),
    role: String(row.role ?? ""),
    displayAlias: String(row.display_alias ?? "Seeker"),
    gender: row.gender === "male" || row.gender === "female" ? row.gender : null,
    dateOfBirth: row.date_of_birth ? String(row.date_of_birth) : null,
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
    dealBreakers: Array.isArray(row.deal_breakers)
      ? row.deal_breakers.map(String)
      : [],
    verificationStatus: String(row.verification_status ?? "unverified"),
    hasVerifiedWali: Boolean(waliId && verifiedWaliIds.has(waliId)),
    preparationVerifiedAt: row.preparation_verified_at
      ? String(row.preparation_verified_at)
      : null,
    readyForMatchAt: row.ready_for_match_at ? String(row.ready_for_match_at) : null,
    pausedAt: row.paused_at ? String(row.paused_at) : null,
    hasActiveProposal: activeProposalSeekerIds.has(String(row.id)),
  };
}
