// Find Your Naseeb — Explainable Non-Percentage Matching & Assignment Logic
//
// Core rules:
//   * ZERO compatibility percentages, arbitrary scores, or AI suitability claims.
//   * Distinguishes missing profile information from negative matches.
//   * Hard eligibility gates enforce verified identity, verified preparation,
//     completed/ready interview, verified wali, not paused, opposite gender,
//     do_not_match blocks, and active proposal conflicts.
//   * Algorithm assists qualified scholars — NEVER replaces scholar judgment.

export type InterviewModality = "in_person" | "online" | "phone";

export type InterviewStatus =
  | "scheduled"
  | "reschedule_requested"
  | "completed"
  | "cancelled"
  | "no_show"
  | "needs_followup";

export type InterviewOutcome =
  | "pending"
  | "ready_for_match"
  | "needs_followup"
  | "deferred";

export type RecommendationStatus =
  | "shortlisted"
  | "needs_review"
  | "selected"
  | "dismissed";

export interface MatchableProfile {
  id: string;
  role: string;
  displayAlias: string;
  gender: "male" | "female" | null;
  dateOfBirth: string | null;
  city: string;
  neighborhood: string | null;
  relocationOpen: boolean;
  education: string | null;
  occupation: string | null;
  languages: string[];
  maritalStatus: "never_married" | "divorced" | "widowed" | null;
  hasChildren: boolean;
  childrenCount: number;
  preferredAgeMin: number | null;
  preferredAgeMax: number | null;
  preferredEducation: string | null;
  preferredLocations: string[];
  religiousOutlook: string | null;
  livingPlan: string | null;
  maritalStatusPreferences: string[];
  childrenPreference: "open" | "yes" | "no" | "discuss" | null;
  dealBreakers: string[];
  verificationStatus: string;
  hasVerifiedWali: boolean;
  preparationVerifiedAt: string | null;
  readyForMatchAt: string | null;
  pausedAt: string | null;
  hasActiveProposal: boolean;
}

export interface ExplainableMatchEvaluation {
  eligible: boolean;
  blockedReasons: string[];
  strongSignals: string[];
  discussionPoints: string[];
  attentionFlags: string[];
  missingInfo: string[];
}

export interface ScholarWorkloadEntry {
  id: string;
  role: "ustadh" | "ustadhah";
  displayAlias: string;
  neighborhood: string | null;
  serviceAreas: string[];
  city: string;
  acceptingAssignments: boolean;
  activeAssignedCount: number;
}

export function calculateAgeYears(
  dob: string | null | undefined,
  now: Date = new Date(),
): number | null {
  if (!dob) return null;
  const parsed = new Date(dob);
  if (Number.isNaN(parsed.getTime())) return null;
  let age = now.getUTCFullYear() - parsed.getUTCFullYear();
  const monthDiff = now.getUTCMonth() - parsed.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < parsed.getUTCDate())) {
    age -= 1;
  }
  return age >= 0 && age <= 120 ? age : null;
}

function norm(value: string): string {
  return value.trim().toLowerCase();
}

function normalizeList(values: readonly string[]): string[] {
  return values.map(norm).filter(Boolean);
}

/**
 * Checks if a single seeker meets the hard pool-entry gates.
 * Missing data is clearly reported instead of fabricated.
 */
export function getPoolEligibilityIssues(profile: MatchableProfile): string[] {
  const issues: string[] = [];
  if (profile.role !== "seeker") issues.push("Account is not a seeker profile.");
  if (profile.gender !== "male" && profile.gender !== "female") {
    issues.push("Seeker gender is not set.");
  }
  if (profile.verificationStatus !== "verified") {
    issues.push("Identity/profile verification is not complete.");
  }
  if (!profile.preparationVerifiedAt) {
    issues.push("Stage 02 preparation is not verified yet.");
  }
  if (!profile.readyForMatchAt) {
    issues.push("Scholar interview readiness sign-off is pending.");
  }
  if (!profile.hasVerifiedWali) {
    issues.push("A verified wali is required before entering the matching pool.");
  }
  if (profile.pausedAt) {
    issues.push("Profile is currently paused.");
  }
  if (profile.hasActiveProposal) {
    issues.push("Seeker already has an active or pending proposal.");
  }
  return issues;
}

/**
 * Deterministic check for explicit dealbreaker terms against structured facts.
 * Never invents religious rulings — checks only clear, user-declared constraints.
 */
function checkDealBreakers(
  owner: MatchableProfile,
  other: MatchableProfile,
  otherAge: number | null,
): { violations: string[]; clarify: string[] } {
  const violations: string[] = [];
  const clarify: string[] = [];

  for (const raw of owner.dealBreakers) {
    const db = norm(raw);
    if (!db) continue;

    if (
      (db.includes("no children") || db.includes("without children") || db.includes("childless")) &&
      other.hasChildren
    ) {
      violations.push(
        `${owner.displayAlias} listed "${raw}" and ${other.displayAlias} has children.`,
      );
      continue;
    }
    if (
      (db.includes("never married") || db.includes("not divorced")) &&
      other.maritalStatus === "divorced"
    ) {
      violations.push(
        `${owner.displayAlias} listed "${raw}" and ${other.displayAlias} is divorced.`,
      );
      continue;
    }
    if (db.includes("not widowed") && other.maritalStatus === "widowed") {
      violations.push(
        `${owner.displayAlias} listed "${raw}" and ${other.displayAlias} is widowed.`,
      );
      continue;
    }
    if (db.includes("must live in addis") && norm(other.city) !== "addis ababa" && !other.relocationOpen) {
      violations.push(
        `${owner.displayAlias} listed "${raw}" and ${other.displayAlias} is outside Addis Ababa without relocation openness.`,
      );
      continue;
    }
    if (db.includes("no relocation") && norm(owner.city) !== norm(other.city) && !other.relocationOpen) {
      violations.push(
        `${owner.displayAlias} listed "${raw}" across different cities.`,
      );
      continue;
    }
    if (db.includes("age") && otherAge === null) {
      clarify.push(
        `${owner.displayAlias} noted an age-related dealbreaker ("${raw}"), and date of birth is missing for review.`,
      );
      continue;
    }

    // Any free-text dealbreaker that cannot be safely evaluated automatically
    // is surfaced for qualified scholar review — NEVER silently ignored or guessed.
    clarify.push(
      `Manual scholar review needed for stated dealbreaker: "${raw}" (${owner.displayAlias}).`,
    );
  }

  return { violations, clarify };
}

/**
 * Generates an explainable, non-percentage evaluation of a seeker pair.
 * Never returns numeric compatibility scores or religious judgments.
 */
export function evaluateCandidateMatch(
  seeker: MatchableProfile,
  candidate: MatchableProfile,
  options: {
    blockedByDoNotMatch?: boolean;
    now?: Date;
  } = {},
): ExplainableMatchEvaluation {
  const blockedReasons: string[] = [];
  const strongSignals: string[] = [];
  const discussionPoints: string[] = [];
  const attentionFlags: string[] = [];
  const missingInfo: string[] = [];

  if (seeker.id === candidate.id) {
    return {
      eligible: false,
      blockedReasons: ["Cannot recommend a seeker with themselves."],
      strongSignals,
      discussionPoints,
      attentionFlags,
      missingInfo,
    };
  }

  // 1. Hard pool & gender gates
  for (const issue of getPoolEligibilityIssues(seeker)) {
    blockedReasons.push(`Seeker: ${issue}`);
  }
  for (const issue of getPoolEligibilityIssues(candidate)) {
    blockedReasons.push(`Candidate: ${issue}`);
  }
  if (seeker.gender && candidate.gender && seeker.gender === candidate.gender) {
    blockedReasons.push("Candidates must be opposite gender.");
  }
  if (options.blockedByDoNotMatch) {
    blockedReasons.push("Pairing is restricted by do_not_match policy.");
  }

  // 2. Mutual age preferences
  const seekerAge = calculateAgeYears(seeker.dateOfBirth, options.now);
  const candidateAge = calculateAgeYears(candidate.dateOfBirth, options.now);

  if (seekerAge === null) {
    missingInfo.push(`${seeker.displayAlias}'s date of birth is missing.`);
  } else if (candidate.preferredAgeMin !== null || candidate.preferredAgeMax !== null) {
    const min = candidate.preferredAgeMin ?? 18;
    const max = candidate.preferredAgeMax ?? 99;
    if (seekerAge < min || seekerAge > max) {
      blockedReasons.push(
        `${seeker.displayAlias} (age ${seekerAge}) is outside ${candidate.displayAlias}'s stated age preference (${min}–${max}).`,
      );
    } else {
      strongSignals.push(
        `${seeker.displayAlias}'s age fits within ${candidate.displayAlias}'s preferred range (${min}–${max}).`,
      );
    }
  } else {
    missingInfo.push(`${candidate.displayAlias} has not specified a preferred age range.`);
  }

  if (candidateAge === null) {
    missingInfo.push(`${candidate.displayAlias}'s date of birth is missing.`);
  } else if (seeker.preferredAgeMin !== null || seeker.preferredAgeMax !== null) {
    const min = seeker.preferredAgeMin ?? 18;
    const max = seeker.preferredAgeMax ?? 99;
    if (candidateAge < min || candidateAge > max) {
      blockedReasons.push(
        `${candidate.displayAlias} (age ${candidateAge}) is outside ${seeker.displayAlias}'s stated age preference (${min}–${max}).`,
      );
    } else {
      strongSignals.push(
        `${candidate.displayAlias}'s age fits within ${seeker.displayAlias}'s preferred range (${min}–${max}).`,
      );
    }
  } else {
    missingInfo.push(`${seeker.displayAlias} has not specified a preferred age range.`);
  }

  // 3. Explicit dealbreakers (mutual)
  const seekerDb = checkDealBreakers(seeker, candidate, candidateAge);
  const candidateDb = checkDealBreakers(candidate, seeker, seekerAge);
  blockedReasons.push(...seekerDb.violations, ...candidateDb.violations);
  attentionFlags.push(...seekerDb.clarify, ...candidateDb.clarify);

  // 4. Location & proximity
  const sCity = norm(seeker.city);
  const cCity = norm(candidate.city);
  const sLocs = normalizeList(seeker.preferredLocations);
  const cLocs = normalizeList(candidate.preferredLocations);
  const sharedLocations = seeker.preferredLocations.filter((l) => cLocs.includes(norm(l)));

  if (sCity && cCity && sCity === cCity) {
    if (
      seeker.neighborhood &&
      candidate.neighborhood &&
      norm(seeker.neighborhood) === norm(candidate.neighborhood)
    ) {
      strongSignals.push(
        `Both seekers are currently in ${seeker.neighborhood}, ${seeker.city}.`,
      );
    } else {
      strongSignals.push(`Both seekers live in ${seeker.city}.`);
    }
  } else if (sharedLocations.length > 0) {
    strongSignals.push(
      `Both seekers share preferred locations: ${sharedLocations.join(", ")}.`,
    );
  } else if (seeker.relocationOpen || candidate.relocationOpen) {
    discussionPoints.push(
      "Seekers are in different cities, though at least one indicated openness to relocation.",
    );
  } else if (sLocs.length === 0 && cLocs.length === 0 && (!sCity || !cCity)) {
    missingInfo.push("Preferred location details need clarification.");
  } else {
    attentionFlags.push(
      `Different current cities (${seeker.city} vs ${candidate.city}) without relocation openness noted.`,
    );
  }

  // 5. Languages
  const cLangs = normalizeList(candidate.languages);
  const sharedLanguages = seeker.languages.filter((l) => cLangs.includes(norm(l)));
  if (seeker.languages.length === 0 || candidate.languages.length === 0) {
    missingInfo.push("One or both seekers have not listed spoken languages.");
  } else if (sharedLanguages.length > 0) {
    strongSignals.push(`Shared spoken language(s): ${sharedLanguages.join(", ")}.`);
  } else {
    attentionFlags.push("No overlapping spoken languages listed — confirm communication comfort.");
  }

  // 6. Marital status & preferences (mutual)
  if (!seeker.maritalStatus || !candidate.maritalStatus) {
    missingInfo.push("Marital status is missing on one or both profiles.");
  } else {
    const sPrefs = normalizeList(seeker.maritalStatusPreferences);
    const cPrefs = normalizeList(candidate.maritalStatusPreferences);
    const sAcceptsC = sPrefs.length === 0 || sPrefs.includes(candidate.maritalStatus);
    const cAcceptsS = cPrefs.length === 0 || cPrefs.includes(seeker.maritalStatus);

    if (!sAcceptsC) {
      blockedReasons.push(
        `${candidate.displayAlias}'s marital status (${candidate.maritalStatus.replace("_", " ")}) does not match ${seeker.displayAlias}'s stated preference.`,
      );
    }
    if (!cAcceptsS) {
      blockedReasons.push(
        `${seeker.displayAlias}'s marital status (${seeker.maritalStatus.replace("_", " ")}) does not match ${candidate.displayAlias}'s stated preference.`,
      );
    }
    if (sAcceptsC && cAcceptsS) {
      if (sPrefs.length > 0 || cPrefs.length > 0) {
        strongSignals.push("Stated marital status preferences align mutually.");
      } else {
        discussionPoints.push(
          "No explicit marital status restriction stated — confirm during scholar review.",
        );
      }
    }
  }

  // 7. Existing children & children preferences (mutual)
  if (!seeker.childrenPreference || !candidate.childrenPreference) {
    missingInfo.push("Future children preference needs clarification on one or both profiles.");
  } else if (seeker.childrenPreference === candidate.childrenPreference) {
    strongSignals.push(
      `Both seekers selected the same children preference (${seeker.childrenPreference}).`,
    );
  } else if (
    (seeker.childrenPreference === "yes" && candidate.childrenPreference === "no") ||
    (seeker.childrenPreference === "no" && candidate.childrenPreference === "yes")
  ) {
    blockedReasons.push(
      `Conflicting stated preferences regarding children (${seeker.childrenPreference} vs ${candidate.childrenPreference}).`,
    );
  } else {
    discussionPoints.push(
      `Children preferences should be discussed early (${seeker.childrenPreference} vs ${candidate.childrenPreference}).`,
    );
  }

  if (seeker.hasChildren || candidate.hasChildren) {
    discussionPoints.push(
      "Existing family/children responsibilities should be discussed sensitively with both walis.",
    );
  }

  // 8. Education & living plan (neutral discussion signals, never religious ratings)
  if (seeker.education && candidate.education) {
    discussionPoints.push(
      `Education backgrounds listed (${seeker.education} and ${candidate.education}).`,
    );
  } else {
    missingInfo.push("Education details are incomplete on one or both profiles.");
  }

  if (seeker.livingPlan && candidate.livingPlan) {
    if (norm(seeker.livingPlan) === norm(candidate.livingPlan)) {
      strongSignals.push("Stated living plan expectations appear aligned.");
    } else {
      discussionPoints.push(
        "Living plan expectations differ in wording — worth clarifying in guided talk.",
      );
    }
  } else {
    missingInfo.push("Post-marriage living plan has not been specified by both seekers.");
  }

  // 9. Dealbreaker absence signal (only when clean and none pending)
  if (
    blockedReasons.length === 0 &&
    seekerDb.clarify.length === 0 &&
    candidateDb.clarify.length === 0
  ) {
    strongSignals.push("No explicit mutual dealbreaker conflicts detected.");
  }

  return {
    eligible: blockedReasons.length === 0,
    blockedReasons,
    strongSignals,
    discussionPoints,
    attentionFlags,
    missingInfo,
  };
}

/**
 * Recommends the best same-gender scholar for assignment by proximity first,
 * then lowest active workload, strictly among scholars accepting assignments.
 */
export function selectNearestAvailableScholar(
  scholars: readonly ScholarWorkloadEntry[],
  seekerGender: "male" | "female" | null | undefined,
  seekerNeighborhood: string | null | undefined,
): ScholarWorkloadEntry | null {
  const expectedRole =
    seekerGender === "male"
      ? "ustadh"
      : seekerGender === "female"
        ? "ustadhah"
        : null;
  if (!expectedRole) return null;

  const target = norm(seekerNeighborhood ?? "");
  const ranked = scholars
    .filter((s) => s.role === expectedRole && s.acceptingAssignments)
    .map((s) => {
      const exactNeighborhood = target && norm(s.neighborhood ?? "") === target;
      const servesArea =
        target && s.serviceAreas.some((a) => norm(a) === target);
      const tier = exactNeighborhood ? 0 : servesArea ? 1 : 2;
      return { s, tier };
    })
    .sort(
      (a, b) =>
        a.tier - b.tier ||
        a.s.activeAssignedCount - b.s.activeAssignedCount ||
        a.s.displayAlias.localeCompare(b.s.displayAlias),
    );

  return ranked[0]?.s ?? null;
}

export function validateInterviewScheduleInput(input: {
  modality: InterviewModality;
  scheduledAt: string;
  venueName?: string | null;
  venueAddress?: string | null;
}): { ok: true } | { ok: false; message: string } {
  const ts = new Date(input.scheduledAt).getTime();
  if (!input.scheduledAt || Number.isNaN(ts) || ts <= Date.now()) {
    return {
      ok: false,
      message: "Interview appointment must be a future date and time (EAT).",
    };
  }
  if (input.modality === "in_person") {
    if (!input.venueName || input.venueName.trim().length < 2) {
      return {
        ok: false,
        message: "Approved public or institutional venue name is required for in-person interviews.",
      };
    }
    if (!input.venueAddress || input.venueAddress.trim().length < 4) {
      return {
        ok: false,
        message: "Approved venue address is required for in-person interviews (never private residential addresses).",
      };
    }
  }
  return { ok: true };
}
