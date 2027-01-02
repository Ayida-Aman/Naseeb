import { createHash } from "node:crypto";
import { canonicalizeJson } from "../audit";
import {
  isAdultDateOfBirth,
  normalizeEthiopianPhone,
} from "../ethiopia";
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
  | "CONFLICT_ACTIVE_ASSIGNMENT"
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
  proposerAcceptedAt?: string | null;
  recipientAcceptedAt?: string | null;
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
  proposerAcceptedAt: string | null;
  recipientAcceptedAt: string | null;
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

export interface FullOnboardingProfile {
  id: string;
  role: ActorRole;
  displayAlias: string;
  gender: "male" | "female" | null;
  dateOfBirth: string | null;
  contactPhone: string | null;
  country: string;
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
  lifestylePreferences: Record<string, string>;
  dealBreakers: string[];
  verificationStatus: ProfileRecord["verificationStatus"];
  identityVerificationStatus: ProfileRecord["verificationStatus"];
  photoApproved: boolean;
  waliId: string | null;
  waliRelationship: string | null;
  waliVerifiedAt: string | null;
  assignedScholarId: string | null;
  courseCompletedAt: string | null;
  pledgeAcceptedAt: string | null;
  interviewStatus: string;
  interviewCompletedAt: string | null;
  readyForMatchAt: string | null;
}

export interface FullOnboardingPatch {
  displayAlias?: string;
  gender?: "male" | "female" | null;
  dateOfBirth?: string | null;
  contactPhone?: string | null;
  country?: string;
  city?: string;
  neighborhood?: string | null;
  relocationOpen?: boolean;
  education?: string | null;
  occupation?: string | null;
  languages?: string[];
  maritalStatus?: "never_married" | "divorced" | "widowed" | null;
  hasChildren?: boolean;
  childrenCount?: number;
  preferredAgeMin?: number | null;
  preferredAgeMax?: number | null;
  preferredEducation?: string | null;
  preferredLocations?: string[];
  religiousOutlook?: string | null;
  livingPlan?: string | null;
  maritalStatusPreferences?: string[];
  childrenPreference?: "open" | "yes" | "no" | "discuss" | null;
  lifestylePreferences?: Record<string, string>;
  dealBreakers?: string[];
  waliRelationship?: string | null;
  prepPledgeAccepted?: boolean;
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
  const allowHeaderStub =
    nodeEnv === "test" || process.env.ALLOW_DEV_HEADER_STUB === "1";

  if (nodeEnv === "production" || !allowHeaderStub) {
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
      return (
        actor.role === "seeker" &&
        (actor.id === proposal.proposerId || actor.id === proposal.recipientId)
      );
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

const FORBIDDEN_PRIVILEGE_KEYS = new Set([
  "role",
  "verificationStatus",
  "verification_status",
  "identityVerificationStatus",
  "identity_verification_status",
  "identityVerifiedAt",
  "identity_verified_at",
  "photoApproved",
  "photo_approved",
  "assignedScholarId",
  "assigned_scholar_id",
  "courseCompletedAt",
  "course_completed_at",
  "interviewCompletedAt",
  "interview_completed_at",
  "readyForMatchAt",
  "ready_for_match_at",
  "waliVerifiedAt",
  "wali_verified_at",
]);

function cleanStringArray(value: unknown, maxItems = 12, maxLen = 64): string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") return null;
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (trimmed.length > maxLen) return null;
    if (!out.includes(trimmed)) out.push(trimmed);
    if (out.length > maxItems) return null;
  }
  return out;
}

export function validateFullOnboardingInput(
  rawBody: unknown,
):
  | { ok: true; patch: FullOnboardingPatch }
  | { ok: false; response: ServiceResponse<ApiErrorBody> } {
  if (typeof rawBody !== "object" || rawBody === null || Array.isArray(rawBody)) {
    return {
      ok: false,
      response: apiError(400, "BAD_REQUEST", "Request body must be a JSON object."),
    };
  }

  const body = rawBody as Record<string, unknown>;
  for (const key of Object.keys(body)) {
    if (FORBIDDEN_PRIVILEGE_KEYS.has(key)) {
      return {
        ok: false,
        response: apiError(
          403,
          "FORBIDDEN",
          "Role, verification status, photo approval, and scholar assignment are server/scholar-governed.",
        ),
      };
    }
  }

  const patch: FullOnboardingPatch = {};

  if ("displayAlias" in body) {
    if (typeof body.displayAlias !== "string") {
      return { ok: false, response: apiError(400, "BAD_REQUEST", "displayAlias must be a string.") };
    }
    const trimmed = body.displayAlias.trim();
    if (trimmed.length < 2 || trimmed.length > 64) {
      return { ok: false, response: apiError(400, "BAD_REQUEST", "displayAlias must be 2 to 64 characters.") };
    }
    patch.displayAlias = trimmed;
  }

  if ("gender" in body) {
    if (body.gender === null || body.gender === "") {
      patch.gender = null;
    } else if (body.gender === "male" || body.gender === "female") {
      patch.gender = body.gender;
    } else {
      return { ok: false, response: apiError(400, "BAD_REQUEST", "gender must be male or female.") };
    }
  }

  if ("dateOfBirth" in body) {
    if (body.dateOfBirth === null || body.dateOfBirth === "") {
      patch.dateOfBirth = null;
    } else if (typeof body.dateOfBirth === "string" && isAdultDateOfBirth(body.dateOfBirth.trim())) {
      patch.dateOfBirth = body.dateOfBirth.trim();
    } else {
      return {
        ok: false,
        response: apiError(
          400,
          "BAD_REQUEST",
          "You must provide a valid date of birth confirming you are at least 18 years old.",
        ),
      };
    }
  }

  if ("contactPhone" in body) {
    if (body.contactPhone === null || body.contactPhone === "") {
      patch.contactPhone = null;
    } else if (typeof body.contactPhone === "string") {
      const normalized = normalizeEthiopianPhone(body.contactPhone);
      if (!normalized) {
        return {
          ok: false,
          response: apiError(
            400,
            "BAD_REQUEST",
            "Enter a valid Ethiopian mobile number (+251 9XX XXX XXX or 09/07 format).",
          ),
        };
      }
      patch.contactPhone = normalized;
    } else {
      return { ok: false, response: apiError(400, "BAD_REQUEST", "contactPhone must be a string.") };
    }
  }

  for (const field of [
    "country",
    "city",
    "neighborhood",
    "education",
    "occupation",
    "preferredEducation",
    "religiousOutlook",
    "livingPlan",
    "waliRelationship",
  ] as const) {
    if (field in body) {
      const val = body[field];
      if (val === null || val === "") {
        if (field === "country") patch.country = "Ethiopia";
        else if (field === "city") patch.city = "Addis Ababa";
        else patch[field] = null;
      } else if (typeof val === "string") {
        const trimmed = val.trim();
        const maxLen = field === "religiousOutlook" || field === "livingPlan" ? 600 : 120;
        if (trimmed.length > maxLen) {
          return { ok: false, response: apiError(400, "BAD_REQUEST", `${field} is too long.`) };
        }
        if (field === "country") patch.country = trimmed;
        else if (field === "city") patch.city = trimmed;
        else patch[field] = trimmed;
      } else {
        return { ok: false, response: apiError(400, "BAD_REQUEST", `${field} must be a string.`) };
      }
    }
  }

  if ("relocationOpen" in body && typeof body.relocationOpen === "boolean") {
    patch.relocationOpen = body.relocationOpen;
  }

  if ("maritalStatus" in body) {
    if (body.maritalStatus === null || body.maritalStatus === "") {
      patch.maritalStatus = null;
    } else if (
      body.maritalStatus === "never_married" ||
      body.maritalStatus === "divorced" ||
      body.maritalStatus === "widowed"
    ) {
      patch.maritalStatus = body.maritalStatus;
    } else {
      return { ok: false, response: apiError(400, "BAD_REQUEST", "Invalid maritalStatus.") };
    }
  }

  if ("hasChildren" in body && typeof body.hasChildren === "boolean") {
    patch.hasChildren = body.hasChildren;
  }

  if ("childrenCount" in body) {
    const n = Number(body.childrenCount);
    if (!Number.isInteger(n) || n < 0 || n > 20) {
      return { ok: false, response: apiError(400, "BAD_REQUEST", "childrenCount must be between 0 and 20.") };
    }
    patch.childrenCount = n;
  }

  if ("preferredAgeMin" in body) {
    if (body.preferredAgeMin === null || body.preferredAgeMin === "") {
      patch.preferredAgeMin = null;
    } else {
      const n = Number(body.preferredAgeMin);
      if (!Number.isInteger(n) || n < 18 || n > 99) {
        return { ok: false, response: apiError(400, "BAD_REQUEST", "preferredAgeMin must be 18 to 99.") };
      }
      patch.preferredAgeMin = n;
    }
  }

  if ("preferredAgeMax" in body) {
    if (body.preferredAgeMax === null || body.preferredAgeMax === "") {
      patch.preferredAgeMax = null;
    } else {
      const n = Number(body.preferredAgeMax);
      if (!Number.isInteger(n) || n < 18 || n > 99) {
        return { ok: false, response: apiError(400, "BAD_REQUEST", "preferredAgeMax must be 18 to 99.") };
      }
      patch.preferredAgeMax = n;
    }
  }

  if (
    patch.preferredAgeMin != null &&
    patch.preferredAgeMax != null &&
    patch.preferredAgeMin > patch.preferredAgeMax
  ) {
    return {
      ok: false,
      response: apiError(
        400,
        "BAD_REQUEST",
        "Minimum preferred age cannot exceed maximum preferred age.",
      ),
    };
  }

  if ("childrenPreference" in body) {
    if (body.childrenPreference === null || body.childrenPreference === "") {
      patch.childrenPreference = null;
    } else if (
      body.childrenPreference === "open" ||
      body.childrenPreference === "yes" ||
      body.childrenPreference === "no" ||
      body.childrenPreference === "discuss"
    ) {
      patch.childrenPreference = body.childrenPreference;
    } else {
      return { ok: false, response: apiError(400, "BAD_REQUEST", "Invalid childrenPreference.") };
    }
  }

  for (const arrField of [
    "languages",
    "preferredLocations",
    "maritalStatusPreferences",
    "dealBreakers",
  ] as const) {
    if (arrField in body) {
      const cleaned = cleanStringArray(body[arrField], 15, arrField === "dealBreakers" ? 160 : 64);
      if (!cleaned) {
        return { ok: false, response: apiError(400, "BAD_REQUEST", `${arrField} must be an array of strings.`) };
      }
      patch[arrField] = cleaned;
    }
  }

  if ("lifestylePreferences" in body) {
    if (
      typeof body.lifestylePreferences === "object" &&
      body.lifestylePreferences !== null &&
      !Array.isArray(body.lifestylePreferences)
    ) {
      const cleanObj: Record<string, string> = {};
      for (const [k, v] of Object.entries(body.lifestylePreferences as Record<string, unknown>)) {
        if (typeof v === "string" && k.length <= 48 && v.length <= 300) {
          cleanObj[k] = v.trim();
        }
      }
      patch.lifestylePreferences = cleanObj;
    } else {
      return { ok: false, response: apiError(400, "BAD_REQUEST", "lifestylePreferences must be an object.") };
    }
  }

  if ("prepPledgeAccepted" in body && typeof body.prepPledgeAccepted === "boolean") {
    patch.prepPledgeAccepted = body.prepPledgeAccepted;
  }

  return { ok: true, patch };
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
    proposerAcceptedAt: proposal.proposerAcceptedAt ?? null,
    recipientAcceptedAt: proposal.recipientAcceptedAt ?? null,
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
