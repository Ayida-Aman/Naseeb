import { createHash } from "node:crypto";
import { canonicalizeJson } from "../audit";
import type { JourneyStage } from "../state-machine";
import type { NaseebStatus } from "../states";

export type ActorRole =
  | "seeker"
  | "wali"
  | "ustadh"
  | "ustadhah"
  | "board"
  | "admin";

export interface ActorContext {
  id: string;
  role: ActorRole;
}

export type ProposalStatus =
  | "pending_pair"
  | "awaiting_response"
  | "active"
  | "expired"
  | "declined"
  | "closed_respectful";

export type MessageModerationStatus =
  | "allowed"
  | "held_for_review"
  | "redacted";

export type ProposalDecisionAction =
  | "approve_ustadh"
  | "approve_ustadhah"
  | "accept"
  | "decline"
  | "hold_for_review"
  | "cooling_off"
  | "close_respectful";

export type ApiErrorCode =
  | "BAD_REQUEST"
  | "MISSING_IDEMPOTENCY_KEY"
  | "INVALID_IDEMPOTENCY_KEY"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT_ACTIVE_PROPOSAL"
  | "CONFLICT_IDEMPOTENCY_MISMATCH"
  | "CONFLICT_INVALID_TRANSITION"
  | "MISSING_VERIFIED_WALI"
  | "MISSING_PAIR_SCHOLAR_APPROVAL"
  | "COOLING_OFF_REQUIRED"
  | "INTERNAL_ERROR";

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
  };
}

export type ApiResponseBody = Record<string, unknown> | ApiErrorBody;

export interface ProfileRecord {
  id: string;
  role: ActorRole;
  displayAlias: string;
  verificationStatus: "unverified" | "pending" | "verified" | "rejected";
  waliId: string | null;
}

export interface ProposalRecord {
  id: string;
  proposerId: string;
  recipientId: string;
  status: ProposalStatus;
  expiresAt: string;
  pairUstadhApproved: boolean;
  pairUstadhahApproved: boolean;
  privateDeclineReason: string | null;
  createdAt: string;
}

export interface MatchThreadRecord {
  id: string;
  proposalId: string;
  stage: JourneyStage;
  status: NaseebStatus;
  coolingOffUntil: string | null;
  createdAt: string;
}

export interface MessageRecord {
  id: string;
  threadId: string;
  senderId: string;
  /** Stored sanitized text only for redacted/held records; never leaks raw contact info. */
  body: string;
  moderationStatus: MessageModerationStatus;
  dailySeq: number;
  createdAt: string;
  reasonCodes: string[];
  queuedForScholarReview: boolean;
}

export interface SafeMessageProjection {
  id: string;
  threadId: string;
  senderId: string;
  visibleBody: string | null;
  moderationStatus: MessageModerationStatus;
  dailySeq: number;
  createdAt: string;
}

export interface SafeProposalProjection {
  id: string;
  proposerId: string;
  recipientId: string;
  status: ProposalStatus;
  expiresAt: string;
  pairUstadhApproved: boolean;
  pairUstadhahApproved: boolean;
  createdAt: string;
}

export interface ProfileOnboardingRequest {
  displayAlias?: string;
  waliId?: string | null;
  prepPledgeAccepted?: boolean;
  // Forbidden privilege fields — accepted in type solely so handlers reject them with 403.
  role?: unknown;
  verificationStatus?: unknown;
  photoApproved?: unknown;
}

export interface SafeOwnProfileProjection {
  id: string;
  role: ActorRole;
  displayAlias: string;
  verificationStatus: ProfileRecord["verificationStatus"];
  waliId: string | null;
  hasVerifiedWali: boolean;
  gatedStatus: "LOCKED_NO_WALI" | "PENDING_PAIR_APPROVAL";
}

export interface CreateProposalRequest {
  proposerId: string;
  recipientId: string;
}

export interface ProposalDecisionRequest {
  action: ProposalDecisionAction;
  reasonCode?: string | null;
  privateDeclineReason?: string | null;
  coolingOffUntil?: string | null;
}

export interface SendMessageRequest {
  body: string;
}

export interface ServiceResponse<T = ApiResponseBody> {
  status: number;
  body: T;
  replayed?: boolean;
}

const VALID_ACTOR_ROLES = new Set<ActorRole>([
  "seeker",
  "wali",
  "ustadh",
  "ustadhah",
  "board",
  "admin",
]);

const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

export function isActorRole(value: string): value is ActorRole {
  return VALID_ACTOR_ROLES.has(value as ActorRole);
}

export function apiError(
  status: number,
  code: ApiErrorCode,
  message: string,
): ServiceResponse<ApiErrorBody> {
  return {
    status,
    body: {
      error: {
        code,
        message,
      },
    },
  };
}

export function extractIdempotencyKey(
  headers: Headers,
): { ok: true; key: string } | { ok: false; response: ServiceResponse<ApiErrorBody> } {
  const raw = headers.get("idempotency-key");
  if (!raw || raw.trim().length === 0) {
    return {
      ok: false,
      response: apiError(
        400,
        "MISSING_IDEMPOTENCY_KEY",
        "Idempotency-Key header is required for this mutation.",
      ),
    };
  }

  const trimmed = raw.trim();
  if (!IDEMPOTENCY_KEY_RE.test(trimmed)) {
    return {
      ok: false,
      response: apiError(
        400,
        "INVALID_IDEMPOTENCY_KEY",
        "Idempotency-Key must be 8-128 characters using letters, digits, '.', '_', ':', or '-'.",
      ),
    };
  }

  return { ok: true, key: trimmed };
}

export function computePayloadFingerprint(payload: unknown): string {
  const canonical = canonicalizeJson(payload);
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

/**
 * Legacy non-production header actor stub kept for deterministic tests and local dev.
 * Always fails closed (401 UNAUTHORIZED) when `nodeEnv === "production"`.
 */
export function resolveActorFromHeaders(
  headers: Headers,
  env: { nodeEnv?: string } = { nodeEnv: process.env.NODE_ENV },
): { ok: true; actor: ActorContext } | { ok: false; response: ServiceResponse<ApiErrorBody> } {
  if (env.nodeEnv === "production") {
    return {
      ok: false,
      response: apiError(
        401,
        "UNAUTHORIZED",
        "Authentication is required.",
      ),
    };
  }

  const id = headers.get("x-naseeb-actor-id")?.trim();
  const role = headers.get("x-naseeb-actor-role")?.trim();

  if (!id || !role || !isActorRole(role)) {
    return {
      ok: false,
      response: apiError(
        401,
        "UNAUTHORIZED",
        "Valid actor context is required.",
      ),
    };
  }

  return {
    ok: true,
    actor: { id, role },
  };
}

/**
 * Session-first actor resolver:
 * 1. Checks verified Supabase Auth session actor first (never overridden by headers).
 * 2. Fails closed (401) in production when no verified session exists.
 * 3. Falls back to explicit non-production header stub only in dev/test mode.
 */
export async function resolveActorContext(
  headers: Headers,
  options: {
    getSessionActor?: () => Promise<ActorContext | null>;
    nodeEnv?: string;
  } = {},
): Promise<
  | { ok: true; actor: ActorContext; source: "supabase" | "dev-header" }
  | { ok: false; response: ServiceResponse<ApiErrorBody> }
> {
  if (options.getSessionActor) {
    const sessionActor = await options.getSessionActor();
    if (sessionActor) {
      return { ok: true, actor: sessionActor, source: "supabase" };
    }
  }

  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV;
  if (nodeEnv === "production") {
    return {
      ok: false,
      response: apiError(
        401,
        "UNAUTHORIZED",
        "Authenticated session is required.",
      ),
    };
  }

  const headerRes = resolveActorFromHeaders(headers, { nodeEnv });
  if (!headerRes.ok) {
    return headerRes;
  }

  return { ok: true, actor: headerRes.actor, source: "dev-header" };
}

export function canCreateProposal(actor: ActorContext): boolean {
  return (
    actor.role === "ustadh" ||
    actor.role === "ustadhah" ||
    actor.role === "admin"
  );
}

export function canDecideProposal(
  actor: ActorContext,
  action: ProposalDecisionAction,
  proposal: ProposalRecord,
  isLinkedWali: boolean,
): boolean {
  switch (action) {
    case "approve_ustadh":
      return actor.role === "ustadh" || actor.role === "admin";
    case "approve_ustadhah":
      return actor.role === "ustadhah" || actor.role === "admin";
    case "accept":
    case "decline":
      return actor.role === "seeker" && actor.id === proposal.recipientId;
    case "hold_for_review":
      return (
        actor.role === "ustadh" ||
        actor.role === "ustadhah" ||
        actor.role === "board" ||
        actor.role === "admin"
      );
    case "cooling_off":
    case "close_respectful":
      return (
        actor.role === "ustadh" ||
        actor.role === "ustadhah" ||
        actor.role === "board" ||
        actor.role === "admin" ||
        (actor.role === "seeker" &&
          (actor.id === proposal.proposerId ||
            actor.id === proposal.recipientId)) ||
        (actor.role === "wali" && isLinkedWali)
      );
  }
}

export function canReadThread(
  actor: ActorContext,
  proposal: ProposalRecord,
  isLinkedWali: boolean,
): boolean {
  if (
    actor.role === "ustadh" ||
    actor.role === "ustadhah" ||
    actor.role === "board" ||
    actor.role === "admin"
  ) {
    return true;
  }

  if (actor.role === "seeker") {
    return (
      actor.id === proposal.proposerId || actor.id === proposal.recipientId
    );
  }

  if (actor.role === "wali") {
    return isLinkedWali;
  }

  return false;
}

export function validateProfileOnboardingInput(
  actorId: string,
  rawBody: unknown,
):
  | {
      ok: true;
      displayAlias?: string;
      waliId?: string | null;
      hasWaliField: boolean;
    }
  | { ok: false; response: ServiceResponse<ApiErrorBody> } {
  if (typeof rawBody !== "object" || rawBody === null || Array.isArray(rawBody)) {
    return {
      ok: false,
      response: apiError(400, "BAD_REQUEST", "Request body must be a JSON object."),
    };
  }

  const body = rawBody as Record<string, unknown>;

  // Hard guard: clients may NEVER self-assign role, verification_status, or photo_approved.
  if (
    "role" in body ||
    "verificationStatus" in body ||
    "verification_status" in body ||
    "photoApproved" in body ||
    "photo_approved" in body
  ) {
    return {
      ok: false,
      response: apiError(
        403,
        "FORBIDDEN",
        "Role, verification status, and photo approval are scholar/server-governed and cannot be modified by clients.",
      ),
    };
  }

  let displayAlias: string | undefined;
  if ("displayAlias" in body) {
    if (typeof body.displayAlias !== "string") {
      return {
        ok: false,
        response: apiError(400, "BAD_REQUEST", "displayAlias must be a string."),
      };
    }
    const trimmed = body.displayAlias.trim();
    if (trimmed.length < 2 || trimmed.length > 64) {
      return {
        ok: false,
        response: apiError(
          400,
          "BAD_REQUEST",
          "displayAlias must be between 2 and 64 characters.",
        ),
      };
    }
    displayAlias = trimmed;
  }

  const hasWaliField = "waliId" in body;
  let waliId: string | null | undefined;
  if (hasWaliField) {
    if (body.waliId === null || body.waliId === "") {
      waliId = null;
    } else if (typeof body.waliId === "string") {
      const trimmedWali = body.waliId.trim();
      if (trimmedWali === actorId) {
        return {
          ok: false,
          response: apiError(
            400,
            "BAD_REQUEST",
            "You cannot link yourself as your own wali.",
          ),
        };
      }
      waliId = trimmedWali;
    } else {
      return {
        ok: false,
        response: apiError(400, "BAD_REQUEST", "waliId must be a string or null."),
      };
    }
  }

  return { ok: true, displayAlias, waliId, hasWaliField };
}

export function canSendMessage(
  actor: ActorContext,
  proposal: ProposalRecord,
): boolean {
  return (
    actor.role === "seeker" &&
    (actor.id === proposal.proposerId || actor.id === proposal.recipientId)
  );
}

export function toSafeProposalProjection(
  proposal: ProposalRecord,
): SafeProposalProjection {
  return {
    id: proposal.id,
    proposerId: proposal.proposerId,
    recipientId: proposal.recipientId,
    status: proposal.status,
    expiresAt: proposal.expiresAt,
    pairUstadhApproved: proposal.pairUstadhApproved,
    pairUstadhahApproved: proposal.pairUstadhahApproved,
    createdAt: proposal.createdAt,
  };
}

export function toSafeMessageProjection(
  message: MessageRecord,
  viewerRole: ActorRole,
): SafeMessageProjection {
  const isReviewer =
    viewerRole === "ustadh" ||
    viewerRole === "ustadhah" ||
    viewerRole === "board" ||
    viewerRole === "admin";

  return {
    id: message.id,
    threadId: message.threadId,
    senderId: message.senderId,
    visibleBody:
      message.moderationStatus === "allowed" || isReviewer
        ? message.body
        : null,
    moderationStatus: message.moderationStatus,
    dailySeq: message.dailySeq,
    createdAt: message.createdAt,
  };
}
