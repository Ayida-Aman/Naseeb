/** Lifecycle statuses — strictly separate from the 8 journey stages. */
export const NASEEB_STATUS = {
  LOCKED_NO_WALI: "LOCKED_NO_WALI",
  PENDING_PAIR_APPROVAL: "PENDING_PAIR_APPROVAL",
  HELD_FOR_REVIEW: "HELD_FOR_REVIEW",
  COOLING_OFF_7D: "COOLING_OFF_7D",
  CLOSED_RESPECTFUL: "CLOSED_RESPECTFUL",
} as const;

export type NaseebStatus = (typeof NASEEB_STATUS)[keyof typeof NASEEB_STATUS];

/** Message moderation statuses — strictly separate from lifecycle statuses and stages. */
export const MESSAGE_MODERATION_STATUS = {
  ALLOWED: "allowed",
  HELD_FOR_REVIEW: "held_for_review",
  REDACTED: "redacted",
} as const;

export type MessageModerationStatusValue =
  (typeof MESSAGE_MODERATION_STATUS)[keyof typeof MESSAGE_MODERATION_STATUS];

/** Canonical 8 product journey stages (Find Your Naseeb Product Design). */
export const OFFICIAL_JOURNEY_STAGES = [
  { stage: 1, num: "01", label: "Join" },
  { stage: 2, num: "02", label: "Prepare" },
  { stage: 3, num: "03", label: "Profile" },
  { stage: 4, num: "04", label: "Meet Ustadh" },
  { stage: 5, num: "05", label: "Proposal" },
  { stage: 6, num: "06", label: "Guided Talk" },
  { stage: 7, num: "07", label: "Wali Escalation" },
  { stage: 8, num: "08", label: "Nikah" },
] as const;
