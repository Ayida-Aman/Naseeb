import { randomUUID } from "node:crypto";
import {
  GENESIS_HASH,
  buildAuditEvent,
  verifyAuditChain,
  type AuditActorRole,
  type AuditEventRecord,
} from "../audit";
import { evaluateMessagePolicy } from "../policy-guard";
import {
  canTransitionStage,
  canTransitionStatus,
  type JourneyStage,
} from "../state-machine";
import { NASEEB_STATUS, type NaseebStatus } from "../states";
import {
  apiError,
  canCreateProposal,
  canDecideProposal,
  canReadThread,
  canSendMessage,
  computePayloadFingerprint,
  toSafeMessageProjection,
  toSafeProposalProjection,
  validateProfileOnboardingInput,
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
  type SafeOwnProfileProjection,
  type SendMessageRequest,
  type ServiceResponse,
} from "./contracts";

const ACTIVE_PROPOSAL_STATUSES = new Set<ProposalStatus>([
  "pending_pair",
  "awaiting_response",
  "active",
]);

const PROPOSAL_TTL_MS = 72 * 60 * 60 * 1000;

export const DEMO_ACTOR_IDS = {
  wali1: "wali-1",
  wali2: "wali-2",
  seeker1: "seeker-1",
  seeker2: "seeker-2",
  seeker3: "seeker-3",
  ustadh1: "ustadh-1",
  ustadhah1: "ustadhah-1",
} as const;

export interface IdempotencyRecord {
  scope: string;
  key: string;
  payloadFingerprint: string;
  status: number;
  body: ApiResponseBody;
}

export type SecretKeySource = "secret_key" | "legacy_service_role" | "none";

export interface SupabaseReadinessStatus {
  supabaseConfigured: boolean;
  hasUrl: boolean;
  hasPublishableKey: boolean;
  hasSecretKey: boolean;
  /** Maintained for backwards compatibility with existing /api/health consumers. */
  hasServiceRoleKey: boolean;
  secretKeySource: SecretKeySource;
}

/**
 * Resolves the server-only Supabase privileged API key.
 * Prefers modern `SUPABASE_SECRET_KEY` (`sb_secret_...`), falling back to legacy
 * `SUPABASE_SERVICE_ROLE_KEY` during the early-2027 deprecation window.
 */
export function resolveServerSupabaseSecretKey(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const modern = env.SUPABASE_SECRET_KEY?.trim();
  if (modern) return modern;
  const legacy = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (legacy) return legacy;
  return null;
}

/**
 * Non-sensitive server-side readiness descriptor for Supabase env configuration.
 * NEVER returns secret values or raw URLs.
 * Secret keys are read strictly on the server.
 */
export function getSupabaseServerReadiness(
  env: NodeJS.ProcessEnv = process.env,
): SupabaseReadinessStatus {
  const hasUrl = Boolean(env.NEXT_PUBLIC_SUPABASE_URL?.trim());
  const hasPublishableKey = Boolean(
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim(),
  );
  const modernSet = Boolean(env.SUPABASE_SECRET_KEY?.trim());
  const legacySet = Boolean(env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  const hasSecretKey = modernSet || legacySet;
  const secretKeySource: SecretKeySource = modernSet
    ? "secret_key"
    : legacySet
      ? "legacy_service_role"
      : "none";

  return {
    supabaseConfigured: hasUrl && hasPublishableKey,
    hasUrl,
    hasPublishableKey,
    hasSecretKey,
    hasServiceRoleKey: hasSecretKey,
    secretKeySource,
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
  listProposals(): ProposalRecord[];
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
  listThreads(): MatchThreadRecord[];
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

  listProposals(): ProposalRecord[] {
    return Array.from(this.proposals.values()).map((p) => ({ ...p }));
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

  listThreads(): MatchThreadRecord[] {
    return Array.from(this.threads.values()).map((t) => ({ ...t }));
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

// Minimal typed surface over SupabaseClient queries so unit tests can mock it cleanly.
export interface SupabaseQueryResult<T> {
  data: T | null;
  error: { code?: string; message: string } | null;
}

export interface SupabaseLikeClient {
  from(table: string): {
    select(columns?: string): {
      eq(column: string, value: unknown): {
        maybeSingle(): PromiseLike<SupabaseQueryResult<Record<string, unknown>>>;
        order?(
          column: string,
          opts?: { ascending?: boolean },
        ): PromiseLike<SupabaseQueryResult<Record<string, unknown>[]>>;
      };
      in?(column: string, values: unknown[]): PromiseLike<SupabaseQueryResult<Record<string, unknown>[]>>;
      order?(
        column: string,
        opts?: { ascending?: boolean },
      ): {
        limit(count: number): PromiseLike<SupabaseQueryResult<Record<string, unknown>[]>>;
      };
    };
    insert(values: Record<string, unknown>): {
      select(columns?: string): {
        single(): PromiseLike<SupabaseQueryResult<Record<string, unknown>>>;
      };
    };
    update(values: Record<string, unknown>): {
      eq(column: string, value: unknown): {
        select(columns?: string): {
          single(): PromiseLike<SupabaseQueryResult<Record<string, unknown>>>;
        };
      };
    };
    upsert?(
      values: Record<string, unknown>,
      opts?: { onConflict?: string },
    ): {
      select(columns?: string): {
        single(): PromiseLike<SupabaseQueryResult<Record<string, unknown>>>;
      };
    };
  };
}

/**
 * Translates Postgres error codes from `0001_core_schema.sql` constraints/triggers
 * into canonical API error codes.
 */
export function mapPostgresErrorCode(pgCode?: string): {
  status: number;
  code:
    | "CONFLICT_ACTIVE_PROPOSAL"
    | "MISSING_VERIFIED_WALI"
    | "FORBIDDEN"
    | "INTERNAL_ERROR";
} {
  if (pgCode === "23505") {
    return { status: 409, code: "CONFLICT_ACTIVE_PROPOSAL" };
  }
  if (pgCode === "23514") {
    return { status: 409, code: "MISSING_VERIFIED_WALI" };
  }
  if (pgCode === "42501") {
    return { status: 403, code: "FORBIDDEN" };
  }
  return { status: 500, code: "INTERNAL_ERROR" };
}

/**
 * Server-side Supabase Postgres adapter matching the Chunk 2 schema (`0001_core_schema.sql`).
 * Note: `audit_events` writes should use the server-only service-role client.
 */
export class SupabaseNaseebStore {
  constructor(
    private readonly client: SupabaseLikeClient,
    private readonly serviceClient: SupabaseLikeClient | null = null,
    private readonly genesisPrevHash: string = GENESIS_HASH,
  ) {}

  async getProfile(id: string): Promise<ProfileRecord | null> {
    const { data, error } = await this.client
      .from("profiles")
      .select("id, role, display_alias, verification_status, wali_id")
      .eq("id", id)
      .maybeSingle();

    if (error || !data) return null;
    return {
      id: String(data.id),
      role: String(data.role) as ProfileRecord["role"],
      displayAlias: String(data.display_alias),
      verificationStatus: String(
        data.verification_status,
      ) as ProfileRecord["verificationStatus"],
      waliId: data.wali_id ? String(data.wali_id) : null,
    };
  }

  async hasVerifiedWaliBothParties(
    proposerId: string,
    recipientId: string,
  ): Promise<boolean> {
    const [proposer, recipient] = await Promise.all([
      this.getProfile(proposerId),
      this.getProfile(recipientId),
    ]);
    if (!proposer?.waliId || !recipient?.waliId) return false;

    const [pWali, rWali] = await Promise.all([
      this.getProfile(proposer.waliId),
      this.getProfile(recipient.waliId),
    ]);

    return (
      pWali?.role === "wali" &&
      pWali.verificationStatus === "verified" &&
      rWali?.role === "wali" &&
      rWali.verificationStatus === "verified"
    );
  }

  async createProposal(input: {
    proposerId: string;
    recipientId: string;
    expiresAt: string;
  }): Promise<{ ok: true; proposal: ProposalRecord } | { ok: false; status: number; code: ReturnType<typeof mapPostgresErrorCode>["code"]; message: string }> {
    const { data, error } = await this.client
      .from("proposals")
      .insert({
        proposer_id: input.proposerId,
        recipient_id: input.recipientId,
        status: "pending_pair",
        expires_at: input.expiresAt,
      })
      .select(
        "id, proposer_id, recipient_id, status, expires_at, pair_ustadh_approved, pair_ustadhah_approved, created_at",
      )
      .single();

    if (error || !data) {
      const mapped = mapPostgresErrorCode(error?.code);
      return {
        ok: false,
        status: mapped.status,
        code: mapped.code,
        message: error?.message ?? "Failed to create proposal.",
      };
    }

    return {
      ok: true,
      proposal: {
        id: String(data.id),
        proposerId: String(data.proposer_id),
        recipientId: String(data.recipient_id),
        status: String(data.status) as ProposalStatus,
        expiresAt: String(data.expires_at),
        pairUstadhApproved: Boolean(data.pair_ustadh_approved),
        pairUstadhahApproved: Boolean(data.pair_ustadhah_approved),
        privateDeclineReason: null,
        createdAt: String(data.created_at),
      },
    };
  }

  async createThread(input: {
    proposalId: string;
    stage: JourneyStage;
    status: NaseebStatus;
  }): Promise<{ ok: true; thread: MatchThreadRecord } | { ok: false; status: number; code: ReturnType<typeof mapPostgresErrorCode>["code"]; message: string }> {
    const { data, error } = await this.client
      .from("match_threads")
      .insert({
        proposal_id: input.proposalId,
        stage: input.stage,
        status: input.status,
      })
      .select("id, proposal_id, stage, status, cooling_off_until, created_at")
      .single();

    if (error || !data) {
      const mapped = mapPostgresErrorCode(error?.code);
      return {
        ok: false,
        status: mapped.status,
        code: mapped.code,
        message: error?.message ?? "Failed to create match thread.",
      };
    }

    return {
      ok: true,
      thread: {
        id: String(data.id),
        proposalId: String(data.proposal_id),
        stage: Number(data.stage) as JourneyStage,
        status: String(data.status) as NaseebStatus,
        coolingOffUntil: data.cooling_off_until
          ? String(data.cooling_off_until)
          : null,
        createdAt: String(data.created_at),
      },
    };
  }

  async getProposalById(id: string): Promise<ProposalRecord | null> {
    const { data, error } = await this.client
      .from("proposals")
      .select(
        "id, proposer_id, recipient_id, status, expires_at, pair_ustadh_approved, pair_ustadhah_approved, created_at",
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
      privateDeclineReason: null,
      createdAt: String(data.created_at),
    };
  }

  async getThreadByProposalId(
    proposalId: string,
  ): Promise<MatchThreadRecord | null> {
    const { data, error } = await this.client
      .from("match_threads")
      .select("id, proposal_id, stage, status, cooling_off_until, created_at")
      .eq("proposal_id", proposalId)
      .maybeSingle();

    if (error || !data) return null;
    return {
      id: String(data.id),
      proposalId: String(data.proposal_id),
      stage: Number(data.stage) as JourneyStage,
      status: String(data.status) as NaseebStatus,
      coolingOffUntil: data.cooling_off_until
        ? String(data.cooling_off_until)
        : null,
      createdAt: String(data.created_at),
    };
  }

  /**
   * Persist policy-evaluated message using the privileged server client when available
   * so 'allowed' and 'redacted' messages succeed while `messages_insert_seeker` RLS
   * remains fail-closed (`held_for_review`) for direct client inserts.
   * NEVER stores raw leaked contact text for redacted or held records.
   */
  async createMessage(input: {
    threadId: string;
    senderId: string;
    rawBody: string;
    dailySeq: number;
    createdAt: string;
  }): Promise<
    | {
        ok: true;
        message: MessageRecord;
        policyDecision: "allow" | "redact" | "hold_for_review";
        reasonCodes: string[];
      }
    | {
        ok: false;
        status: number;
        code: ReturnType<typeof mapPostgresErrorCode>["code"];
        message: string;
      }
  > {
    const policy = evaluateMessagePolicy(input.rawBody);
    const moderationStatus: MessageRecord["moderationStatus"] =
      policy.decision === "allow"
        ? "allowed"
        : policy.decision === "redact"
          ? "redacted"
          : "held_for_review";

    const storedBody =
      policy.decision === "allow"
        ? input.rawBody.trim()
        : (policy.redacted_body ?? "[held for review]");

    const writer =
      moderationStatus === "held_for_review"
        ? this.client
        : (this.serviceClient ?? this.client);

    const { data, error } = await writer
      .from("messages")
      .insert({
        thread_id: input.threadId,
        sender_id: input.senderId,
        body: storedBody,
        moderation_status: moderationStatus,
        daily_seq: input.dailySeq,
        created_at: input.createdAt,
      })
      .select(
        "id, thread_id, sender_id, body, moderation_status, daily_seq, created_at",
      )
      .single();

    if (error || !data) {
      const mapped = mapPostgresErrorCode(error?.code);
      return {
        ok: false,
        status: mapped.status,
        code: mapped.code,
        message: error?.message ?? "Failed to persist message.",
      };
    }

    return {
      ok: true,
      policyDecision: policy.decision,
      reasonCodes: policy.reason_codes,
      message: {
        id: String(data.id),
        threadId: String(data.thread_id),
        senderId: String(data.sender_id),
        body: String(data.body),
        moderationStatus: String(
          data.moderation_status,
        ) as MessageRecord["moderationStatus"],
        dailySeq: Number(data.daily_seq),
        createdAt: String(data.created_at),
        reasonCodes: policy.reason_codes,
        queuedForScholarReview: policy.decision === "hold_for_review",
      },
    };
  }

  async getThreadById(id: string): Promise<MatchThreadRecord | null> {
    const { data, error } = await this.client
      .from("match_threads")
      .select("id, proposal_id, stage, status, cooling_off_until, created_at")
      .eq("id", id)
      .maybeSingle();

    if (error || !data) return null;
    return {
      id: String(data.id),
      proposalId: String(data.proposal_id),
      stage: Number(data.stage) as JourneyStage,
      status: String(data.status) as NaseebStatus,
      coolingOffUntil: data.cooling_off_until
        ? String(data.cooling_off_until)
        : null,
      createdAt: String(data.created_at),
    };
  }

  async listProposalsForActor(): Promise<ProposalRecord[]> {
    const query = this.client
      .from("v_proposal_safe")
      .select(
        "id, proposer_id, recipient_id, status, expires_at, pair_ustadh_approved, pair_ustadhah_approved, created_at",
      );
    if (!query.order) return [];
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .limit(50);
    if (error || !data) return [];
    return data.map((row) => ({
      id: String(row.id),
      proposerId: String(row.proposer_id),
      recipientId: String(row.recipient_id),
      status: String(row.status) as ProposalStatus,
      expiresAt: String(row.expires_at),
      pairUstadhApproved: Boolean(row.pair_ustadh_approved),
      pairUstadhahApproved: Boolean(row.pair_ustadhah_approved),
      privateDeclineReason: null,
      createdAt: String(row.created_at),
    }));
  }

  async listSafeMessagesForThread(
    threadId: string,
    viewerRole: ActorContext["role"],
  ): Promise<
    Array<{
      id: string;
      threadId: string;
      senderId: string;
      visibleBody: string | null;
      moderationStatus: MessageRecord["moderationStatus"];
      dailySeq: number;
      createdAt: string;
    }>
  > {
    const query = this.client
      .from("v_messages_safe")
      .select(
        "id, thread_id, sender_id, visible_body, moderation_status, daily_seq, created_at",
      )
      .eq("thread_id", threadId);

    if (!query.order) return [];
    const { data, error } = await query.order("created_at", { ascending: true });
    if (error || !data) return [];

    const isReviewer =
      viewerRole === "ustadh" ||
      viewerRole === "ustadhah" ||
      viewerRole === "board" ||
      viewerRole === "admin";

    return data.map((row) => {
      const modStatus = String(
        row.moderation_status,
      ) as MessageRecord["moderationStatus"];
      return {
        id: String(row.id),
        threadId: String(row.thread_id),
        senderId: String(row.sender_id),
        visibleBody:
          modStatus === "allowed" || isReviewer
            ? row.visible_body == null
              ? null
              : String(row.visible_body)
            : null,
        moderationStatus: modStatus,
        dailySeq: Number(row.daily_seq),
        createdAt: String(row.created_at),
      };
    });
  }

  async upsertOwnOnboardingProfile(
    actorId: string,
    input: { displayAlias?: string; waliId?: string | null; hasWaliField: boolean },
  ): Promise<
    | { ok: true; profile: ProfileRecord }
    | { ok: false; status: number; code: ReturnType<typeof mapPostgresErrorCode>["code"]; message: string }
  > {
    const existing = await this.getProfile(actorId);
    if (!existing) {
      const profilesTable = this.client.from("profiles");
      if (!profilesTable.upsert) {
        return {
          ok: false,
          status: 500,
          code: "INTERNAL_ERROR",
          message: "Profile upsert is not available.",
        };
      }
      const { data, error } = await profilesTable
        .upsert(
          {
            id: actorId,
            role: "seeker",
            display_alias: input.displayAlias ?? "New Seeker",
            verification_status: "unverified",
            photo_approved: false,
            wali_id: input.hasWaliField ? (input.waliId ?? null) : null,
          },
          { onConflict: "id" },
        )
        .select("id, role, display_alias, verification_status, wali_id")
        .single();

      if (error || !data) {
        const mapped = mapPostgresErrorCode(error?.code);
        return {
          ok: false,
          status: mapped.status,
          code: mapped.code,
          message: error?.message ?? "Failed to create profile.",
        };
      }
      return {
        ok: true,
        profile: {
          id: String(data.id),
          role: String(data.role) as ProfileRecord["role"],
          displayAlias: String(data.display_alias),
          verificationStatus: String(
            data.verification_status,
          ) as ProfileRecord["verificationStatus"],
          waliId: data.wali_id ? String(data.wali_id) : null,
        },
      };
    }

    const patch: Record<string, unknown> = {};
    if (input.displayAlias !== undefined) patch.display_alias = input.displayAlias;
    if (input.hasWaliField) patch.wali_id = input.waliId ?? null;

    if (Object.keys(patch).length === 0) {
      return { ok: true, profile: existing };
    }

    const { data, error } = await this.client
      .from("profiles")
      .update(patch)
      .eq("id", actorId)
      .select("id, role, display_alias, verification_status, wali_id")
      .single();

    if (error || !data) {
      const mapped = mapPostgresErrorCode(error?.code);
      return {
        ok: false,
        status: mapped.status,
        code: mapped.code,
        message: error?.message ?? "Failed to update profile.",
      };
    }

    return {
      ok: true,
      profile: {
        id: String(data.id),
        role: String(data.role) as ProfileRecord["role"],
        displayAlias: String(data.display_alias),
        verificationStatus: String(
          data.verification_status,
        ) as ProfileRecord["verificationStatus"],
        waliId: data.wali_id ? String(data.wali_id) : null,
      },
    };
  }

  async updateProposal(
    id: string,
    patch: Partial<{
      status: ProposalStatus;
      pairUstadhApproved: boolean;
      pairUstadhahApproved: boolean;
      privateDeclineReason: string | null;
    }>,
  ): Promise<
    | { ok: true; proposal: ProposalRecord }
    | { ok: false; status: number; code: ReturnType<typeof mapPostgresErrorCode>["code"]; message: string }
  > {
    const row: Record<string, unknown> = {};
    if (patch.status !== undefined) row.status = patch.status;
    if (patch.pairUstadhApproved !== undefined)
      row.pair_ustadh_approved = patch.pairUstadhApproved;
    if (patch.pairUstadhahApproved !== undefined)
      row.pair_ustadhah_approved = patch.pairUstadhahApproved;
    if ("privateDeclineReason" in patch)
      row.private_decline_reason = patch.privateDeclineReason ?? null;

    const { data, error } = await this.client
      .from("proposals")
      .update(row)
      .eq("id", id)
      .select(
        "id, proposer_id, recipient_id, status, expires_at, pair_ustadh_approved, pair_ustadhah_approved, created_at",
      )
      .single();

    if (error || !data) {
      const mapped = mapPostgresErrorCode(error?.code);
      return {
        ok: false,
        status: mapped.status,
        code: mapped.code,
        message: error?.message ?? "Failed to update proposal.",
      };
    }

    return {
      ok: true,
      proposal: {
        id: String(data.id),
        proposerId: String(data.proposer_id),
        recipientId: String(data.recipient_id),
        status: String(data.status) as ProposalStatus,
        expiresAt: String(data.expires_at),
        pairUstadhApproved: Boolean(data.pair_ustadh_approved),
        pairUstadhahApproved: Boolean(data.pair_ustadhah_approved),
        privateDeclineReason: null,
        createdAt: String(data.created_at),
      },
    };
  }

  async updateThread(
    id: string,
    patch: Partial<{
      stage: JourneyStage;
      status: NaseebStatus;
      coolingOffUntil: string | null;
    }>,
  ): Promise<
    | { ok: true; thread: MatchThreadRecord }
    | { ok: false; status: number; code: ReturnType<typeof mapPostgresErrorCode>["code"]; message: string }
  > {
    const row: Record<string, unknown> = {};
    if (patch.stage !== undefined) row.stage = patch.stage;
    if (patch.status !== undefined) row.status = patch.status;
    if ("coolingOffUntil" in patch)
      row.cooling_off_until = patch.coolingOffUntil ?? null;

    const { data, error } = await this.client
      .from("match_threads")
      .update(row)
      .eq("id", id)
      .select("id, proposal_id, stage, status, cooling_off_until, created_at")
      .single();

    if (error || !data) {
      const mapped = mapPostgresErrorCode(error?.code);
      return {
        ok: false,
        status: mapped.status,
        code: mapped.code,
        message: error?.message ?? "Failed to update thread.",
      };
    }

    return {
      ok: true,
      thread: {
        id: String(data.id),
        proposalId: String(data.proposal_id),
        stage: Number(data.stage) as JourneyStage,
        status: String(data.status) as NaseebStatus,
        coolingOffUntil: data.cooling_off_until
          ? String(data.cooling_off_until)
          : null,
        createdAt: String(data.created_at),
      },
    };
  }

  async appendAuditEvent(input: {
    actorId: string | null;
    actorRole: AuditActorRole;
    eventType: string;
    entityId: string;
    reasonCode: string | null;
    metadata: Record<string, unknown>;
    createdAt: string;
  }): Promise<{ ok: true; event: AuditEventRecord } | { ok: false; status: number; code: string; message: string }> {
    const writer = this.serviceClient;
    if (!writer) {
      return {
        ok: false,
        status: 503,
        code: "SERVICE_ROLE_NOT_CONFIGURED",
        message:
          "Server-only Supabase secret key is not configured for audit_events writes.",
      };
    }

    const latestQuery = writer.from("audit_events").select("event_hash");
    const latestRes = latestQuery.order
      ? await latestQuery.order("id", { ascending: false }).limit(1)
      : { data: [], error: null };

    const rawPrev =
      latestRes.data && latestRes.data[0]?.event_hash
        ? String(latestRes.data[0].event_hash).trim()
        : this.genesisPrevHash;

    if (!/^[0-9a-f]{64}$/.test(rawPrev)) {
      return {
        ok: false,
        status: 500,
        code: "INTERNAL_ERROR",
        message: "Audit ledger head hash is malformed.",
      };
    }

    const record = buildAuditEvent(input, rawPrev);

    const { error } = await writer
      .from("audit_events")
      .insert({
        actor_id: record.actorId,
        actor_role: record.actorRole,
        event_type: record.eventType,
        entity_id: record.entityId,
        reason_code: record.reasonCode,
        metadata: record.metadata,
        prev_hash: record.prevHash,
        event_hash: record.eventHash,
        created_at: record.createdAt,
      })
      .select("event_hash")
      .single();

    if (error) {
      const mapped = mapPostgresErrorCode(error.code);
      return {
        ok: false,
        status: mapped.status,
        code: mapped.code,
        message: error.message,
      };
    }

    return { ok: true, event: record };
  }
}

function seedNonProductionDemoProfiles(store: InMemoryNaseebStore): void {
  store.seedProfile({
    id: DEMO_ACTOR_IDS.wali1,
    role: "wali",
    displayAlias: "Wali One (Brother)",
    verificationStatus: "verified",
    waliId: null,
  });
  store.seedProfile({
    id: DEMO_ACTOR_IDS.wali2,
    role: "wali",
    displayAlias: "Wali Two (Father)",
    verificationStatus: "verified",
    waliId: null,
  });
  store.seedProfile({
    id: DEMO_ACTOR_IDS.seeker1,
    role: "seeker",
    displayAlias: "Seeker One",
    verificationStatus: "verified",
    waliId: DEMO_ACTOR_IDS.wali1,
  });
  store.seedProfile({
    id: DEMO_ACTOR_IDS.seeker2,
    role: "seeker",
    displayAlias: "Seeker Two",
    verificationStatus: "verified",
    waliId: DEMO_ACTOR_IDS.wali2,
  });
  store.seedProfile({
    id: DEMO_ACTOR_IDS.seeker3,
    role: "seeker",
    displayAlias: "Seeker Three",
    verificationStatus: "verified",
    waliId: DEMO_ACTOR_IDS.wali1,
  });
  store.seedProfile({
    id: DEMO_ACTOR_IDS.ustadh1,
    role: "ustadh",
    displayAlias: "Ustadh Desk",
    verificationStatus: "verified",
    waliId: null,
  });
  store.seedProfile({
    id: DEMO_ACTOR_IDS.ustadhah1,
    role: "ustadhah",
    displayAlias: "Ustadhah Desk",
    verificationStatus: "verified",
    waliId: null,
  });
}

// Default process-local adapter; seeded strictly outside production for offline tests & local demo.
const defaultStore = new InMemoryNaseebStore();
if (process.env.NODE_ENV !== "production") {
  seedNonProductionDemoProfiles(defaultStore);
}

export function selectStoreMode(
  env: NodeJS.ProcessEnv = process.env,
): "supabase" | "memory" {
  const readiness = getSupabaseServerReadiness(env);
  if (readiness.supabaseConfigured && readiness.hasSecretKey) {
    return "supabase";
  }
  return "memory";
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function resolvePersistenceMode(
  actorSource: "supabase" | "dev-header",
  env: NodeJS.ProcessEnv = process.env,
): "supabase" | "memory-demo" {
  if (actorSource === "supabase" && selectStoreMode(env) === "supabase") {
    return "supabase";
  }
  return "memory-demo";
}

function toSafeOwnProfile(
  store: NaseebStore,
  profile: ProfileRecord,
): SafeOwnProfileProjection {
  const wali = profile.waliId ? store.getProfile(profile.waliId) : null;
  const hasVerifiedWali =
    wali?.role === "wali" && wali.verificationStatus === "verified";
  return {
    id: profile.id,
    role: profile.role,
    displayAlias: profile.displayAlias,
    verificationStatus: profile.verificationStatus,
    waliId: profile.waliId,
    hasVerifiedWali,
    gatedStatus: hasVerifiedWali
      ? NASEEB_STATUS.PENDING_PAIR_APPROVAL
      : NASEEB_STATUS.LOCKED_NO_WALI,
  };
}

export function handleGetOwnProfile(
  store: NaseebStore,
  actor: ActorContext,
): ServiceResponse {
  const existing = store.getProfile(actor.id);
  if (!existing) {
    return apiError(404, "NOT_FOUND", "Profile not found.");
  }

  return {
    status: 200,
    body: {
      profile: toSafeOwnProfile(store, existing),
    },
  };
}

export function handleUpsertOwnProfile(
  store: NaseebStore,
  actor: ActorContext,
  idempotencyKey: string,
  rawBody: unknown,
): ServiceResponse {
  const scope = `PROFILE:/api/profile:${actor.id}`;
  const fingerprint = computePayloadFingerprint(rawBody);
  const cached = checkIdempotency(store, scope, idempotencyKey, fingerprint);
  if (cached) return cached;

  const parsed = validateProfileOnboardingInput(actor.id, rawBody);
  if (!parsed.ok) {
    return rememberResponse(store, scope, idempotencyKey, fingerprint, parsed.response);
  }

  if (parsed.hasWaliField && parsed.waliId) {
    const waliProfile = store.getProfile(parsed.waliId);
    if (!waliProfile || waliProfile.role !== "wali") {
      return rememberResponse(
        store,
        scope,
        idempotencyKey,
        fingerprint,
        apiError(
          400,
          "BAD_REQUEST",
          "Referenced waliId must belong to an existing wali profile.",
        ),
      );
    }
  }

  const existing = store.getProfile(actor.id);
  const updated: ProfileRecord = existing
    ? {
        ...existing,
        displayAlias: parsed.displayAlias ?? existing.displayAlias,
        waliId: parsed.hasWaliField ? (parsed.waliId ?? null) : existing.waliId,
      }
    : {
        id: actor.id,
        role: "seeker",
        displayAlias: parsed.displayAlias ?? "New Seeker",
        verificationStatus: "unverified",
        waliId: parsed.hasWaliField ? (parsed.waliId ?? null) : null,
      };

  if (store instanceof InMemoryNaseebStore) {
    store.seedProfile(updated);
  }

  const auditEvent = store.appendAuditEvent({
    actorId: actor.id,
    actorRole: actor.role,
    eventType: "PROFILE_ONBOARDING_UPDATED",
    entityId: updated.id,
    reasonCode: parsed.hasWaliField ? "WALI_LINK_UPDATED" : "ALIAS_UPDATED",
    metadata: {
      hasWaliId: updated.waliId !== null,
    },
    createdAt: store.now().toISOString(),
  });

  return rememberResponse(store, scope, idempotencyKey, fingerprint, {
    status: existing ? 200 : 201,
    body: {
      profile: toSafeOwnProfile(store, updated),
      auditEventHash: auditEvent.eventHash,
    },
  });
}

export function handleReadThread(
  store: NaseebStore,
  actor: ActorContext,
  threadId: string,
): ServiceResponse {
  const thread = store.getThreadById(threadId);
  if (!thread) {
    return apiError(404, "NOT_FOUND", "Match thread not found.");
  }

  const proposal = store.getProposalById(thread.proposalId);
  if (!proposal) {
    return apiError(404, "NOT_FOUND", "Associated proposal not found.");
  }

  const isLinkedWali = store.isLinkedWaliForProposal(actor.id, proposal);
  if (!canReadThread(actor, proposal, isLinkedWali)) {
    return apiError(
      403,
      "FORBIDDEN",
      "Your role is not authorized to view this thread.",
    );
  }

  const messages = store
    .listMessagesForThread(thread.id)
    .map((m) => toSafeMessageProjection(m, actor.role));

  return {
    status: 200,
    body: {
      proposal: toSafeProposalProjection(proposal),
      thread,
      messages,
    },
  };
}

export function getDefaultStore(): NaseebStore {
  return defaultStore;
}

export function getWorkspaceSnapshot(
  store: NaseebStore,
  viewerRole: ActorContext["role"],
) {
  const proposals = store.listProposals().map(toSafeProposalProjection);
  const threads = store.listThreads();
  const messages = threads.flatMap((thread) =>
    store
      .listMessagesForThread(thread.id)
      .map((msg) => toSafeMessageProjection(msg, viewerRole)),
  );
  const auditEvents = store.listAuditEvents();
  const auditVerification = verifyAuditChain(auditEvents);

  return {
    proposals,
    threads,
    messages,
    audit: {
      count: auditEvents.length,
      latestHash:
        auditEvents.length > 0
          ? auditEvents[auditEvents.length - 1].eventHash
          : GENESIS_HASH,
      valid: auditVerification.valid,
    },
    demoActors: process.env.NODE_ENV !== "production" ? DEMO_ACTOR_IDS : null,
  };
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

  if (!isPlainObject(rawBody)) {
    return rememberResponse(
      store,
      scope,
      idempotencyKey,
      fingerprint,
      apiError(400, "BAD_REQUEST", "Request body must be a JSON object."),
    );
  }

  const body = rawBody as Partial<CreateProposalRequest>;
  const proposerId =
    typeof body?.proposerId === "string" ? body.proposerId.trim() : "";
  const recipientId =
    typeof body?.recipientId === "string" ? body.recipientId.trim() : "";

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

  if (!isPlainObject(rawBody)) {
    return rememberResponse(
      store,
      scope,
      idempotencyKey,
      fingerprint,
      apiError(400, "BAD_REQUEST", "Request body must be a JSON object."),
    );
  }

  const body = rawBody as Partial<ProposalDecisionRequest>;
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
        const stageCheck = canTransitionStage(thread.stage, 5, {
          hasVerifiedWaliBothParties: walisVerified,
          pairUstadhApproved: true,
          pairUstadhahApproved: true,
        });
        if (!stageCheck.allowed && thread.stage === 4) {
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
          thread = store.saveThread({ ...thread, stage: 5 });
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

    if (actor.id === updatedProposal.proposerId) {
      updatedProposal.proposerAcceptedAt = createdAt;
    } else if (actor.id === updatedProposal.recipientId) {
      updatedProposal.recipientAcceptedAt = createdAt;
    }

    const bothAccepted = Boolean(
      updatedProposal.proposerAcceptedAt && updatedProposal.recipientAcceptedAt,
    );

    if (bothAccepted) {
      updatedProposal.status = "active";
      if (!thread) {
        thread = store.createThread({
          proposalId: updatedProposal.id,
          stage: 6,
          status: NASEEB_STATUS.PENDING_PAIR_APPROVAL,
          coolingOffUntil: null,
          createdAt,
        });
      }
      eventType = "PROPOSAL_ACCEPTED";
    } else {
      eventType = "PROPOSAL_CONSENT_RECORDED";
      reasonCode =
        actor.id === updatedProposal.proposerId
          ? "PROPOSER_ACCEPTED"
          : "RECIPIENT_ACCEPTED";
    }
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
    const parsedUntil = coolingOffUntil
      ? new Date(coolingOffUntil).getTime()
      : Number.NaN;
    if (
      !coolingOffUntil ||
      Number.isNaN(parsedUntil) ||
      parsedUntil <= nowDate.getTime()
    ) {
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

  if (!isPlainObject(rawBody)) {
    return rememberResponse(
      store,
      scope,
      idempotencyKey,
      fingerprint,
      apiError(400, "BAD_REQUEST", "Request body must be a JSON object."),
    );
  }

  const payload = rawBody as Partial<SendMessageRequest>;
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
