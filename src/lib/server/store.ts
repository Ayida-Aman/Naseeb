import { randomUUID } from "node:crypto";
import {
  GENESIS_HASH,
  buildAuditEvent,
  type AuditActorRole,
  type AuditEventRecord,
} from "../audit";
import { evaluateMessagePolicy } from "../policy-guard";
import {
  canTransitionStage,
  canTransitionStatus,
} from "../state-machine";
import { NASEEB_STATUS } from "../states";
import {
  apiError,
  canCreateProposal,
  canDecideProposal,
  canSendMessage,
  computePayloadFingerprint,
  toSafeMessageProjection,
  toSafeProposalProjection,
  type ActorContext,
  type ApiResponseBody,
  type CreateProposalRequest,
  type MatchThreadRecord,
  type MessageRecord,
  type ProfileRecord,
  type ProposalDecisionAction,
  type ProposalDecisionRequest,
  type ProposalRecord,
  type ProposalStatus,
  type SendMessageRequest,
  type ServiceResponse,
} from "./contracts";

const ACTIVE_PROPOSAL_STATUSES = new Set<ProposalStatus>([
  "pending_pair",
  "awaiting_response",
  "active",
]);

const PROPOSAL_TTL_MS = 72 * 60 * 60 * 1000;

export interface IdempotencyRecord {
  scope: string;
  key: string;
  payloadFingerprint: string;
  status: number;
  body: ApiResponseBody;
}

export interface SupabaseReadinessStatus {
  supabaseConfigured: boolean;
  hasUrl: boolean;
  hasPublishableKey: boolean;
  hasServiceRoleKey: boolean;
}

/**
 * Non-sensitive server-side readiness descriptor for Supabase env configuration.
 * NEVER returns secret values or raw URLs.
 * SUPABASE_SERVICE_ROLE_KEY is read strictly on the server.
 */
export function getSupabaseServerReadiness(
  env: NodeJS.ProcessEnv = process.env,
): SupabaseReadinessStatus {
  const hasUrl = Boolean(env.NEXT_PUBLIC_SUPABASE_URL?.trim());
  const hasPublishableKey = Boolean(
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim(),
  );
  const hasServiceRoleKey = Boolean(env.SUPABASE_SERVICE_ROLE_KEY?.trim());

  return {
    supabaseConfigured: hasUrl && hasPublishableKey,
    hasUrl,
    hasPublishableKey,
    hasServiceRoleKey,
  };
}

export interface NaseebStore {
  now(): Date;
  getProfile(id: string): ProfileRecord | null;
  hasVerifiedWaliBothParties(proposerId: string, recipientId: string): boolean;
  isLinkedWaliForProposal(waliId: string, proposal: ProposalRecord): boolean;

  getIdempotencyRecord(scope: string, key: string): IdempotencyRecord | null;
  saveIdempotencyRecord(record: IdempotencyRecord): void;

  getProposalById(id: string): ProposalRecord | null;
  findActiveProposalConflict(
    proposerId: string,
    recipientId: string,
  ): ProposalRecord | null;
  createProposal(input: {
    proposerId: string;
    recipientId: string;
    createdAt: string;
    expiresAt: string;
  }): ProposalRecord;
  saveProposal(proposal: ProposalRecord): ProposalRecord;

  getThreadById(id: string): MatchThreadRecord | null;
  getThreadByProposalId(proposalId: string): MatchThreadRecord | null;
  createThread(input: {
    proposalId: string;
    stage: MatchThreadRecord["stage"];
    status: MatchThreadRecord["status"];
    coolingOffUntil: string | null;
    createdAt: string;
  }): MatchThreadRecord;
  saveThread(thread: MatchThreadRecord): MatchThreadRecord;

  createMessage(input: {
    threadId: string;
    senderId: string;
    body: string;
    moderationStatus: MessageRecord["moderationStatus"];
    reasonCodes: string[];
    queuedForScholarReview: boolean;
    createdAt: string;
  }): MessageRecord;
  listMessagesForThread(threadId: string): MessageRecord[];

  appendAuditEvent(input: {
    actorId: string | null;
    actorRole: AuditActorRole;
    eventType: string;
    entityId: string;
    reasonCode: string | null;
    metadata: Record<string, unknown>;
    createdAt: string;
  }): AuditEventRecord;
  listAuditEvents(): AuditEventRecord[];
}

export class InMemoryNaseebStore implements NaseebStore {
  private readonly clock: () => Date;
  private readonly genesisPrevHash: string;
  private readonly profiles = new Map<string, ProfileRecord>();
  private readonly idempotency = new Map<string, IdempotencyRecord>();
  private readonly proposals = new Map<string, ProposalRecord>();
  private readonly threads = new Map<string, MatchThreadRecord>();
  private readonly threadsByProposal = new Map<string, string>();
  private readonly messages: MessageRecord[] = [];
  private readonly auditEvents: AuditEventRecord[] = [];

  constructor(options: { clock?: () => Date; genesisPrevHash?: string } = {}) {
    this.clock = options.clock ?? (() => new Date());
    this.genesisPrevHash = options.genesisPrevHash ?? GENESIS_HASH;
  }

  now(): Date {
    return this.clock();
  }

  seedProfile(profile: ProfileRecord): ProfileRecord {
    this.profiles.set(profile.id, { ...profile });
    return { ...profile };
  }

  getProfile(id: string): ProfileRecord | null {
    const profile = this.profiles.get(id);
    return profile ? { ...profile } : null;
  }

  hasVerifiedWaliBothParties(proposerId: string, recipientId: string): boolean {
    const proposer = this.profiles.get(proposerId);
    const recipient = this.profiles.get(recipientId);
    if (!proposer?.waliId || !recipient?.waliId) return false;

    const pWali = this.profiles.get(proposer.waliId);
    const rWali = this.profiles.get(recipient.waliId);
    return (
      pWali?.role === "wali" &&
      pWali.verificationStatus === "verified" &&
      rWali?.role === "wali" &&
      rWali.verificationStatus === "verified"
    );
  }

  isLinkedWaliForProposal(waliId: string, proposal: ProposalRecord): boolean {
    const proposer = this.profiles.get(proposal.proposerId);
    const recipient = this.profiles.get(proposal.recipientId);
    return proposer?.waliId === waliId || recipient?.waliId === waliId;
  }

  getIdempotencyRecord(scope: string, key: string): IdempotencyRecord | null {
    const found = this.idempotency.get(`${scope}::${key}`);
    return found ? { ...found } : null;
  }

  saveIdempotencyRecord(record: IdempotencyRecord): void {
    this.idempotency.set(`${record.scope}::${record.key}`, { ...record });
  }

  getProposalById(id: string): ProposalRecord | null {
    const proposal = this.proposals.get(id);
    return proposal ? { ...proposal } : null;
  }

  findActiveProposalConflict(
    proposerId: string,
    recipientId: string,
  ): ProposalRecord | null {
    for (const existing of this.proposals.values()) {
      if (!ACTIVE_PROPOSAL_STATUSES.has(existing.status)) continue;
      if (
        existing.proposerId === proposerId ||
        existing.proposerId === recipientId ||
        existing.recipientId === proposerId ||
        existing.recipientId === recipientId
      ) {
        return { ...existing };
      }
    }
    return null;
  }

  createProposal(input: {
    proposerId: string;
    recipientId: string;
    createdAt: string;
    expiresAt: string;
  }): ProposalRecord {
    const conflict = this.findActiveProposalConflict(
      input.proposerId,
      input.recipientId,
    );
    if (conflict) {
      throw new Error("CONFLICT_ACTIVE_PROPOSAL");
    }

    const record: ProposalRecord = {
      id: randomUUID(),
      proposerId: input.proposerId,
      recipientId: input.recipientId,
      status: "pending_pair",
      expiresAt: input.expiresAt,
      pairUstadhApproved: false,
      pairUstadhahApproved: false,
      privateDeclineReason: null,
      createdAt: input.createdAt,
    };

    this.proposals.set(record.id, { ...record });
    return { ...record };
  }

  saveProposal(proposal: ProposalRecord): ProposalRecord {
    this.proposals.set(proposal.id, { ...proposal });
    return { ...proposal };
  }

  getThreadById(id: string): MatchThreadRecord | null {
    const thread = this.threads.get(id);
    return thread ? { ...thread } : null;
  }

  getThreadByProposalId(proposalId: string): MatchThreadRecord | null {
    const threadId = this.threadsByProposal.get(proposalId);
    if (!threadId) return null;
    return this.getThreadById(threadId);
  }

  createThread(input: {
    proposalId: string;
    stage: MatchThreadRecord["stage"];
    status: MatchThreadRecord["status"];
    coolingOffUntil: string | null;
    createdAt: string;
  }): MatchThreadRecord {
    const proposal = this.proposals.get(input.proposalId);
    if (!proposal) {
      throw new Error("NOT_FOUND");
    }
    if (!this.hasVerifiedWaliBothParties(proposal.proposerId, proposal.recipientId)) {
      throw new Error("MISSING_VERIFIED_WALI");
    }

    const record: MatchThreadRecord = {
      id: randomUUID(),
      proposalId: input.proposalId,
      stage: input.stage,
      status: input.status,
      coolingOffUntil: input.coolingOffUntil,
      createdAt: input.createdAt,
    };

    this.threads.set(record.id, { ...record });
    this.threadsByProposal.set(record.proposalId, record.id);
    return { ...record };
  }

  saveThread(thread: MatchThreadRecord): MatchThreadRecord {
    this.threads.set(thread.id, { ...thread });
    this.threadsByProposal.set(thread.proposalId, thread.id);
    return { ...thread };
  }

  createMessage(input: {
    threadId: string;
    senderId: string;
    body: string;
    moderationStatus: MessageRecord["moderationStatus"];
    reasonCodes: string[];
    queuedForScholarReview: boolean;
    createdAt: string;
  }): MessageRecord {
    const dayKey = input.createdAt.slice(0, 10);
    const sameDayCount = this.messages.filter(
      (msg) =>
        msg.threadId === input.threadId &&
        msg.senderId === input.senderId &&
        msg.createdAt.slice(0, 10) === dayKey,
    ).length;

    const record: MessageRecord = {
      id: randomUUID(),
      threadId: input.threadId,
      senderId: input.senderId,
      body: input.body,
      moderationStatus: input.moderationStatus,
      dailySeq: sameDayCount + 1,
      createdAt: input.createdAt,
      reasonCodes: [...input.reasonCodes],
      queuedForScholarReview: input.queuedForScholarReview,
    };

    this.messages.push({ ...record });
    return { ...record };
  }

  listMessagesForThread(threadId: string): MessageRecord[] {
    return this.messages
      .filter((msg) => msg.threadId === threadId)
      .map((msg) => ({ ...msg }));
  }

  appendAuditEvent(input: {
    actorId: string | null;
    actorRole: AuditActorRole;
    eventType: string;
    entityId: string;
    reasonCode: string | null;
    metadata: Record<string, unknown>;
    createdAt: string;
  }): AuditEventRecord {
    const prevHash =
      this.auditEvents.length === 0
        ? this.genesisPrevHash
        : this.auditEvents[this.auditEvents.length - 1].eventHash;

    const record = buildAuditEvent(input, prevHash);
    this.auditEvents.push({ ...record });
    return { ...record };
  }

  listAuditEvents(): AuditEventRecord[] {
    return this.auditEvents.map((event) => ({ ...event }));
  }
}

// Default process-local adapter used until Supabase persistence adapter is plugged in.
const defaultStore = new InMemoryNaseebStore();

export function getDefaultStore(): NaseebStore {
  return defaultStore;
}

function checkIdempotency(
  store: NaseebStore,
  scope: string,
  key: string,
  fingerprint: string,
): ServiceResponse | null {
  const existing = store.getIdempotencyRecord(scope, key);
  if (!existing) return null;

  if (existing.payloadFingerprint !== fingerprint) {
    return apiError(
      409,
      "CONFLICT_IDEMPOTENCY_MISMATCH",
      "Idempotency-Key was already used with a different request payload.",
    );
  }

  return {
    status: existing.status,
    body: existing.body,
    replayed: true,
  };
}

function rememberResponse(
  store: NaseebStore,
  scope: string,
  key: string,
  fingerprint: string,
  response: ServiceResponse,
): ServiceResponse {
  store.saveIdempotencyRecord({
    scope,
    key,
    payloadFingerprint: fingerprint,
    status: response.status,
    body: response.body,
  });
  return { ...response, replayed: false };
}

const VALID_DECISION_ACTIONS = new Set<ProposalDecisionAction>([
  "approve_ustadh",
  "approve_ustadhah",
  "accept",
  "decline",
  "hold_for_review",
  "cooling_off",
  "close_respectful",
]);

export function handleCreateProposal(
  store: NaseebStore,
  actor: ActorContext,
  idempotencyKey: string,
  rawBody: unknown,
): ServiceResponse {
  const scope = `POST:/api/proposals:${actor.id}`;
  const fingerprint = computePayloadFingerprint(rawBody);
  const cached = checkIdempotency(store, scope, idempotencyKey, fingerprint);
  if (cached) return cached;

  if (!canCreateProposal(actor)) {
    return rememberResponse(
      store,
      scope,
      idempotencyKey,
      fingerprint,
      apiError(
        403,
        "FORBIDDEN",
        "Only scholars or admins may initiate a proposal.",
      ),
    );
  }

  const body = rawBody as Partial<CreateProposalRequest> | null;
  const proposerId = typeof body?.proposerId === "string" ? body.proposerId.trim() : "";
  const recipientId = typeof body?.recipientId === "string" ? body.recipientId.trim() : "";

  if (!proposerId || !recipientId || proposerId === recipientId) {
    return rememberResponse(
      store,
      scope,
      idempotencyKey,
      fingerprint,
      apiError(
        400,
        "BAD_REQUEST",
        "Distinct proposerId and recipientId are required.",
      ),
    );
  }

  const proposer = store.getProfile(proposerId);
  const recipient = store.getProfile(recipientId);
  if (
    !proposer ||
    !recipient ||
    proposer.role !== "seeker" ||
    recipient.role !== "seeker"
  ) {
    return rememberResponse(
      store,
      scope,
      idempotencyKey,
      fingerprint,
      apiError(
        400,
        "BAD_REQUEST",
        "Both proposerId and recipientId must reference existing seeker profiles.",
      ),
    );
  }

  const conflict = store.findActiveProposalConflict(proposerId, recipientId);
  if (conflict) {
    return rememberResponse(
      store,
      scope,
      idempotencyKey,
      fingerprint,
      apiError(
        409,
        "CONFLICT_ACTIVE_PROPOSAL",
        "One or both seekers already have an active proposal.",
      ),
    );
  }

  const nowDate = store.now();
  const createdAt = nowDate.toISOString();
  const expiresAt = new Date(nowDate.getTime() + PROPOSAL_TTL_MS).toISOString();

  const proposal = store.createProposal({
    proposerId,
    recipientId,
    createdAt,
    expiresAt,
  });

  const auditEvent = store.appendAuditEvent({
    actorId: actor.id,
    actorRole: actor.role,
    eventType: "PROPOSAL_CREATED",
    entityId: proposal.id,
    reasonCode: "SCHOLAR_PROPOSED",
    metadata: {
      proposerId,
      recipientId,
      expiresAt,
    },
    createdAt,
  });

  return rememberResponse(store, scope, idempotencyKey, fingerprint, {
    status: 201,
    body: {
      proposal: toSafeProposalProjection(proposal),
      auditEventHash: auditEvent.eventHash,
    },
  });
}

export function handleProposalDecision(
  store: NaseebStore,
  actor: ActorContext,
  proposalId: string,
  idempotencyKey: string,
  rawBody: unknown,
): ServiceResponse {
  const scope = `POST:/api/proposals/${proposalId}/decision:${actor.id}`;
  const fingerprint = computePayloadFingerprint(rawBody);
  const cached = checkIdempotency(store, scope, idempotencyKey, fingerprint);
  if (cached) return cached;

  const proposal = store.getProposalById(proposalId);
  if (!proposal) {
    return rememberResponse(
      store,
      scope,
      idempotencyKey,
      fingerprint,
      apiError(404, "NOT_FOUND", "Proposal not found."),
    );
  }

  const body = rawBody as Partial<ProposalDecisionRequest> | null;
  const action = body?.action;
  if (!action || !VALID_DECISION_ACTIONS.has(action)) {
    return rememberResponse(
      store,
      scope,
      idempotencyKey,
      fingerprint,
      apiError(400, "BAD_REQUEST", "Valid decision action is required."),
    );
  }

  const isLinkedWali = store.isLinkedWaliForProposal(actor.id, proposal);
  if (!canDecideProposal(actor, action, proposal, isLinkedWali)) {
    return rememberResponse(
      store,
      scope,
      idempotencyKey,
      fingerprint,
      apiError(
        403,
        "FORBIDDEN",
        "Your role is not authorized to perform this proposal action.",
      ),
    );
  }

  if (
    proposal.status === "closed_respectful" ||
    proposal.status === "declined" ||
    proposal.status === "expired"
  ) {
    return rememberResponse(
      store,
      scope,
      idempotencyKey,
      fingerprint,
      apiError(
        409,
        "CONFLICT_INVALID_TRANSITION",
        "Proposal is already in a terminal state.",
      ),
    );
  }

  const nowDate = store.now();
  const createdAt = nowDate.toISOString();
  const walisVerified = store.hasVerifiedWaliBothParties(
    proposal.proposerId,
    proposal.recipientId,
  );
  let thread = store.getThreadByProposalId(proposal.id);
  const currentStatus = thread
    ? thread.status
    : walisVerified
      ? NASEEB_STATUS.PENDING_PAIR_APPROVAL
      : NASEEB_STATUS.LOCKED_NO_WALI;

  let updatedProposal = { ...proposal };
  let eventType = "PROPOSAL_DECISION";
  let reasonCode = body?.reasonCode?.trim() || action.toUpperCase();

  if (action === "approve_ustadh" || action === "approve_ustadhah") {
    if (action === "approve_ustadh") {
      updatedProposal.pairUstadhApproved = true;
    } else {
      updatedProposal.pairUstadhahApproved = true;
    }

    if (
      updatedProposal.pairUstadhApproved &&
      updatedProposal.pairUstadhahApproved
    ) {
      if (thread) {
        const stageCheck = canTransitionStage(thread.stage, 4, {
          hasVerifiedWaliBothParties: walisVerified,
          pairUstadhApproved: true,
          pairUstadhahApproved: true,
        });
        if (!stageCheck.allowed && thread.stage === 3) {
          return rememberResponse(
            store,
            scope,
            idempotencyKey,
            fingerprint,
            apiError(
              409,
              stageCheck.reasonCode === "MISSING_VERIFIED_WALI"
                ? "MISSING_VERIFIED_WALI"
                : "CONFLICT_INVALID_TRANSITION",
              stageCheck.message,
            ),
          );
        }
        if (stageCheck.allowed) {
          thread = store.saveThread({ ...thread, stage: 4 });
        }
      }
      updatedProposal.status = "awaiting_response";
    }
    eventType = "PAIR_APPROVED";
  } else if (action === "accept") {
    if (
      !(
        updatedProposal.pairUstadhApproved &&
        updatedProposal.pairUstadhahApproved
      )
    ) {
      return rememberResponse(
        store,
        scope,
        idempotencyKey,
        fingerprint,
        apiError(
          409,
          "MISSING_PAIR_SCHOLAR_APPROVAL",
          "Both ustadh and ustadhah must approve before accepting.",
        ),
      );
    }

    if (!walisVerified) {
      return rememberResponse(
        store,
        scope,
        idempotencyKey,
        fingerprint,
        apiError(
          409,
          "MISSING_VERIFIED_WALI",
          "Both parties must have a verified wali before a match thread can open.",
        ),
      );
    }

    if (updatedProposal.status !== "awaiting_response") {
      return rememberResponse(
        store,
        scope,
        idempotencyKey,
        fingerprint,
        apiError(
          409,
          "CONFLICT_INVALID_TRANSITION",
          "Proposal is not awaiting response.",
        ),
      );
    }

    updatedProposal.status = "active";
    if (!thread) {
      thread = store.createThread({
        proposalId: updatedProposal.id,
        stage: 5,
        status: NASEEB_STATUS.PENDING_PAIR_APPROVAL,
        coolingOffUntil: null,
        createdAt,
      });
    }
    eventType = "PROPOSAL_ACCEPTED";
  } else if (action === "decline") {
    updatedProposal.status = "declined";
    updatedProposal.privateDeclineReason =
      typeof body?.privateDeclineReason === "string"
        ? body.privateDeclineReason.trim() || null
        : null;
    if (thread) {
      thread = store.saveThread({
        ...thread,
        status: NASEEB_STATUS.CLOSED_RESPECTFUL,
        stage: 8,
      });
    }
    eventType = "PROPOSAL_DECLINED";
  } else if (action === "hold_for_review") {
    const check = canTransitionStatus(
      currentStatus,
      NASEEB_STATUS.HELD_FOR_REVIEW,
      { hasVerifiedWaliBothParties: walisVerified },
    );
    if (!check.allowed) {
      return rememberResponse(
        store,
        scope,
        idempotencyKey,
        fingerprint,
        apiError(409, "CONFLICT_INVALID_TRANSITION", check.message),
      );
    }
    if (thread) {
      thread = store.saveThread({
        ...thread,
        status: NASEEB_STATUS.HELD_FOR_REVIEW,
      });
    }
    eventType = "THREAD_HELD_FOR_REVIEW";
  } else if (action === "cooling_off") {
    const coolingOffUntil =
      typeof body?.coolingOffUntil === "string"
        ? body.coolingOffUntil.trim()
        : "";
    const parsedUntil = coolingOffUntil ? new Date(coolingOffUntil).getTime() : Number.NaN;
    if (!coolingOffUntil || Number.isNaN(parsedUntil) || parsedUntil <= nowDate.getTime()) {
      return rememberResponse(
        store,
        scope,
        idempotencyKey,
        fingerprint,
        apiError(
          400,
          "COOLING_OFF_REQUIRED",
          "A future ISO coolingOffUntil timestamp is required for COOLING_OFF_7D.",
        ),
      );
    }

    const check = canTransitionStatus(
      currentStatus,
      NASEEB_STATUS.COOLING_OFF_7D,
      {
        hasVerifiedWaliBothParties: walisVerified,
        coolingOffUntil,
        now: nowDate,
      },
    );
    if (!check.allowed) {
      return rememberResponse(
        store,
        scope,
        idempotencyKey,
        fingerprint,
        apiError(409, "CONFLICT_INVALID_TRANSITION", check.message),
      );
    }

    if (thread) {
      thread = store.saveThread({
        ...thread,
        status: NASEEB_STATUS.COOLING_OFF_7D,
        coolingOffUntil,
      });
    }
    eventType = "COOLING_OFF_STARTED";
    reasonCode = body?.reasonCode?.trim() || "COOLING_OFF_7D";
  } else if (action === "close_respectful") {
    const check = canTransitionStatus(
      currentStatus,
      NASEEB_STATUS.CLOSED_RESPECTFUL,
    );
    if (!check.allowed) {
      return rememberResponse(
        store,
        scope,
        idempotencyKey,
        fingerprint,
        apiError(409, "CONFLICT_INVALID_TRANSITION", check.message),
      );
    }
    updatedProposal.status = "closed_respectful";
    if (thread) {
      thread = store.saveThread({
        ...thread,
        status: NASEEB_STATUS.CLOSED_RESPECTFUL,
        stage: 8,
      });
    }
    eventType = "PROPOSAL_CLOSED_RESPECTFUL";
  }

  updatedProposal = store.saveProposal(updatedProposal);

  const auditEvent = store.appendAuditEvent({
    actorId: actor.id,
    actorRole: actor.role,
    eventType,
    entityId: updatedProposal.id,
    reasonCode,
    metadata: {
      action,
      proposalStatus: updatedProposal.status,
      pairUstadhApproved: updatedProposal.pairUstadhApproved,
      pairUstadhahApproved: updatedProposal.pairUstadhahApproved,
      threadId: thread?.id ?? null,
      threadStatus: thread?.status ?? null,
      threadStage: thread?.stage ?? null,
    },
    createdAt,
  });

  return rememberResponse(store, scope, idempotencyKey, fingerprint, {
    status: 200,
    body: {
      proposal: toSafeProposalProjection(updatedProposal),
      thread,
      auditEventHash: auditEvent.eventHash,
    },
  });
}

export function handleSendMessage(
  store: NaseebStore,
  actor: ActorContext,
  threadId: string,
  idempotencyKey: string,
  rawBody: unknown,
): ServiceResponse {
  const scope = `POST:/api/threads/${threadId}/messages:${actor.id}`;
  const fingerprint = computePayloadFingerprint(rawBody);
  const cached = checkIdempotency(store, scope, idempotencyKey, fingerprint);
  if (cached) return cached;

  const thread = store.getThreadById(threadId);
  if (!thread) {
    return rememberResponse(
      store,
      scope,
      idempotencyKey,
      fingerprint,
      apiError(404, "NOT_FOUND", "Match thread not found."),
    );
  }

  const proposal = store.getProposalById(thread.proposalId);
  if (!proposal) {
    return rememberResponse(
      store,
      scope,
      idempotencyKey,
      fingerprint,
      apiError(404, "NOT_FOUND", "Associated proposal not found."),
    );
  }

  if (!canSendMessage(actor, proposal)) {
    return rememberResponse(
      store,
      scope,
      idempotencyKey,
      fingerprint,
      apiError(
        403,
        "FORBIDDEN",
        "Only participating seekers may send messages in this thread.",
      ),
    );
  }

  if (
    proposal.status !== "active" ||
    thread.status === NASEEB_STATUS.CLOSED_RESPECTFUL ||
    thread.status === NASEEB_STATUS.COOLING_OFF_7D
  ) {
    return rememberResponse(
      store,
      scope,
      idempotencyKey,
      fingerprint,
      apiError(
        409,
        "CONFLICT_INVALID_TRANSITION",
        "Messages cannot be sent while the thread is closed or cooling off.",
      ),
    );
  }

  const payload = rawBody as Partial<SendMessageRequest> | null;
  const policy = evaluateMessagePolicy(payload?.body);
  const createdAt = store.now().toISOString();

  const moderationStatus: MessageRecord["moderationStatus"] =
    policy.decision === "allow"
      ? "allowed"
      : policy.decision === "redact"
        ? "redacted"
        : "held_for_review";

  // Never persist raw leaked contact text for redacted/held messages.
  const storedBody =
    policy.decision === "allow"
      ? (payload?.body as string).trim()
      : (policy.redacted_body ?? "[held for review]");

  const message = store.createMessage({
    threadId: thread.id,
    senderId: actor.id,
    body: storedBody,
    moderationStatus,
    reasonCodes: policy.reason_codes,
    queuedForScholarReview: policy.decision === "hold_for_review",
    createdAt,
  });

  let auditEventHash: string | null = null;
  if (policy.decision !== "allow") {
    const auditEvent = store.appendAuditEvent({
      actorId: actor.id,
      actorRole: actor.role,
      eventType:
        policy.decision === "redact"
          ? "MESSAGE_REDACTED"
          : "MESSAGE_HELD_FOR_REVIEW",
      entityId: message.id,
      reasonCode: policy.reason_codes[0] ?? "POLICY_GUARD",
      metadata: {
        threadId: thread.id,
        moderationStatus,
        reasonCodes: policy.reason_codes,
        queuedForScholarReview: policy.decision === "hold_for_review",
      },
      createdAt,
    });
    auditEventHash = auditEvent.eventHash;
  }

  return rememberResponse(store, scope, idempotencyKey, fingerprint, {
    status: policy.decision === "hold_for_review" ? 202 : 201,
    body: {
      policyDecision: policy.decision,
      reasonCodes: policy.reason_codes,
      requiresScholarReview: policy.requires_scholar_review,
      queuedForScholarReview: policy.decision === "hold_for_review",
      message: toSafeMessageProjection(message, actor.role),
      auditEventHash,
    },
  });
}

