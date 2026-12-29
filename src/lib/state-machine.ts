import { NASEEB_STATUS, type NaseebStatus } from "./states";

export type JourneyStage = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const JOURNEY_STAGE_LABELS: Readonly<Record<JourneyStage, string>> = {
  1: "Join",
  2: "Prepare",
  3: "Profile",
  4: "Meet Ustadh",
  5: "Proposal",
  6: "Guided Talk",
  7: "Wali Escalation",
  8: "Nikah",
};

export interface TransitionContext {
  /** True only when both proposer and recipient have verified wali accounts. */
  hasVerifiedWaliBothParties?: boolean;
  /** True when the ustadh has approved the pairing. */
  pairUstadhApproved?: boolean;
  /** True when the ustadhah has approved the pairing. */
  pairUstadhahApproved?: boolean;
  /** Optional ISO timestamp or epoch ms when a 7-day cooling-off period ends. */
  coolingOffUntil?: string | number | Date | null;
  /** Optional reference clock for deterministic cooling-off checks. */
  now?: string | number | Date;
}

export type TransitionReasonCode =
  | "OK"
  | "NO_OP"
  | "TERMINAL_STATE"
  | "INVALID_STATUS_TRANSITION"
  | "INVALID_STAGE_TRANSITION"
  | "MISSING_VERIFIED_WALI"
  | "MISSING_PAIR_SCHOLAR_APPROVAL"
  | "COOLING_OFF_ACTIVE";

export interface TransitionResult {
  allowed: boolean;
  reasonCode: TransitionReasonCode;
  message: string;
}

export const ALLOWED_STATUS_TRANSITIONS: Readonly<
  Record<NaseebStatus, readonly NaseebStatus[]>
> = {
  [NASEEB_STATUS.LOCKED_NO_WALI]: [
    NASEEB_STATUS.PENDING_PAIR_APPROVAL,
    NASEEB_STATUS.CLOSED_RESPECTFUL,
  ],
  [NASEEB_STATUS.PENDING_PAIR_APPROVAL]: [
    NASEEB_STATUS.HELD_FOR_REVIEW,
    NASEEB_STATUS.COOLING_OFF_7D,
    NASEEB_STATUS.CLOSED_RESPECTFUL,
  ],
  [NASEEB_STATUS.HELD_FOR_REVIEW]: [
    NASEEB_STATUS.PENDING_PAIR_APPROVAL,
    NASEEB_STATUS.COOLING_OFF_7D,
    NASEEB_STATUS.CLOSED_RESPECTFUL,
  ],
  [NASEEB_STATUS.COOLING_OFF_7D]: [
    NASEEB_STATUS.PENDING_PAIR_APPROVAL,
    NASEEB_STATUS.CLOSED_RESPECTFUL,
  ],
  [NASEEB_STATUS.CLOSED_RESPECTFUL]: [],
};

export const ALLOWED_STAGE_TRANSITIONS: Readonly<
  Record<JourneyStage, readonly JourneyStage[]>
> = {
  1: [2, 8],
  2: [3, 8],
  3: [4, 8],
  4: [5, 8],
  5: [6, 8],
  6: [7, 8],
  7: [8],
  8: [],
};

function toMs(value: string | number | Date): number {
  if (typeof value === "number") return value;
  const date = value instanceof Date ? value : new Date(value);
  return date.getTime();
}

export function canTransitionStatus(
  from: NaseebStatus,
  to: NaseebStatus,
  context: TransitionContext = {},
): TransitionResult {
  if (from === to) {
    return {
      allowed: false,
      reasonCode: "NO_OP",
      message: `Status is already ${from}.`,
    };
  }

  if (from === NASEEB_STATUS.CLOSED_RESPECTFUL) {
    return {
      allowed: false,
      reasonCode: "TERMINAL_STATE",
      message: "CLOSED_RESPECTFUL is terminal and cannot transition.",
    };
  }

  if (!ALLOWED_STATUS_TRANSITIONS[from].includes(to)) {
    return {
      allowed: false,
      reasonCode: "INVALID_STATUS_TRANSITION",
      message: `Transition from ${from} to ${to} is not permitted.`,
    };
  }

  if (
    from === NASEEB_STATUS.LOCKED_NO_WALI &&
    to === NASEEB_STATUS.PENDING_PAIR_APPROVAL &&
    context.hasVerifiedWaliBothParties !== true
  ) {
    return {
      allowed: false,
      reasonCode: "MISSING_VERIFIED_WALI",
      message:
        "Cannot unlock to PENDING_PAIR_APPROVAL without verified walis for both parties.",
    };
  }

  if (
    from === NASEEB_STATUS.COOLING_OFF_7D &&
    to === NASEEB_STATUS.PENDING_PAIR_APPROVAL &&
    context.coolingOffUntil != null
  ) {
    const untilMs = toMs(context.coolingOffUntil);
    const nowMs = context.now != null ? toMs(context.now) : Date.now();
    if (Number.isFinite(untilMs) && Number.isFinite(nowMs) && nowMs < untilMs) {
      return {
        allowed: false,
        reasonCode: "COOLING_OFF_ACTIVE",
        message: "Cannot resume before the 7-day cooling-off period expires.",
      };
    }
  }

  return {
    allowed: true,
    reasonCode: "OK",
    message: `Allowed status transition: ${from} -> ${to}.`,
  };
}

export function assertStatusTransition(
  from: NaseebStatus,
  to: NaseebStatus,
  context: TransitionContext = {},
): void {
  const result = canTransitionStatus(from, to, context);
  if (!result.allowed) {
    throw new Error(`[${result.reasonCode}] ${result.message}`);
  }
}

export function canTransitionStage(
  from: JourneyStage,
  to: JourneyStage,
  context: TransitionContext = {},
): TransitionResult {
  if (from === to) {
    return {
      allowed: false,
      reasonCode: "NO_OP",
      message: `Stage is already ${from}.`,
    };
  }

  if (from === 8) {
    return {
      allowed: false,
      reasonCode: "TERMINAL_STATE",
      message: "Stage 8 (Nikah) is terminal and cannot transition.",
    };
  }

  if (!ALLOWED_STAGE_TRANSITIONS[from].includes(to)) {
    return {
      allowed: false,
      reasonCode: "INVALID_STAGE_TRANSITION",
      message: `Stage transition from ${from} to ${to} is not permitted.`,
    };
  }

  // Stage 8 (Nikah / terminal closure) is always reachable as an early respectful exit.
  if (to === 8) {
    return {
      allowed: true,
      reasonCode: "OK",
      message: `Allowed stage transition: ${from} -> 8 (${JOURNEY_STAGE_LABELS[8]}).`,
    };
  }

  // Entering Stage 5 (Proposal) or beyond requires verified walis for both parties.
  if (to >= 5 && context.hasVerifiedWaliBothParties !== true) {
    return {
      allowed: false,
      reasonCode: "MISSING_VERIFIED_WALI",
      message: `Stage ${to} (${JOURNEY_STAGE_LABELS[to]}) requires verified walis for both parties.`,
    };
  }

  // Advancing into Stage 5 (Proposal) or Stage 6 (Guided Talk) requires dual ustadh + ustadhah approval.
  if (
    ((from === 4 && to === 5) || (from === 5 && to === 6)) &&
    !(context.pairUstadhApproved === true && context.pairUstadhahApproved === true)
  ) {
    return {
      allowed: false,
      reasonCode: "MISSING_PAIR_SCHOLAR_APPROVAL",
      message:
        `Advancing from Stage ${from} (${JOURNEY_STAGE_LABELS[from]}) to Stage ${to} (${JOURNEY_STAGE_LABELS[to]}) requires both ustadh and ustadhah approval.`,
    };
  }

  return {
    allowed: true,
    reasonCode: "OK",
    message: `Allowed stage transition: ${from} -> ${to}.`,
  };
}

export function assertStageTransition(
  from: JourneyStage,
  to: JourneyStage,
  context: TransitionContext = {},
): void {
  const result = canTransitionStage(from, to, context);
  if (!result.allowed) {
    throw new Error(`[${result.reasonCode}] ${result.message}`);
  }
}
