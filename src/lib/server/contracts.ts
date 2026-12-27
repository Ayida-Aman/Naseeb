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
 * Chunk 4 actor-resolution seam.
 *
 * Production ALWAYS fails closed (401 UNAUTHORIZED) until real Supabase Auth
 * session verification is wired in the auth chunk.
 * In non-production environments (local dev / tests), explicit actor headers
 * may be supplied to exercise role-scoped authorization paths.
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
        "Authenticated session verification is not enabled yet.",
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
