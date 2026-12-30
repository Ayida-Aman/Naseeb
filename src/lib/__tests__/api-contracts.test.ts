import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { verifyAuditChain } from "../audit";
import {
  extractIdempotencyKey,
  resolveActorContext,
  resolveActorFromHeaders,
  toSafeMessageProjection,
  validateFullOnboardingInput,
  validateProfileOnboardingInput,
  type ActorContext,
  type ProposalRecord,
  type SafeMessageProjection,
} from "../server/contracts";
import {
  InMemoryNaseebStore,
  SupabaseNaseebStore,
  getSupabaseServerReadiness,
  handleCreateProposal,
  handleProposalDecision,
  handleReadThread,
  handleSendMessage,
  handleUpsertOwnProfile,
  mapPostgresErrorCode,
  resolvePersistenceMode,
  resolveServerSupabaseSecretKey,
  selectStoreMode,
  type SupabaseLikeClient,
} from "../server/store";

function createSeededStore(options: { verifiedWalis?: boolean } = {}) {
  const verified = options.verifiedWalis ?? true;
  let ticks = 0;
  const store = new InMemoryNaseebStore({
    clock: () => {
      ticks += 1;
      return new Date(Date.UTC(2026, 11, 27, 15, 0, ticks));
    },
  });

  store.seedProfile({
    id: "wali-1",
    role: "wali",
    displayAlias: "Wali One",
    verificationStatus: verified ? "verified" : "pending",
    waliId: null,
  });
  store.seedProfile({
    id: "wali-2",
    role: "wali",
    displayAlias: "Wali Two",
    verificationStatus: verified ? "verified" : "unverified",
    waliId: null,
  });
  store.seedProfile({
    id: "seeker-1",
    role: "seeker",
    displayAlias: "Seeker One",
    verificationStatus: "verified",
    waliId: "wali-1",
  });
  store.seedProfile({
    id: "seeker-2",
    role: "seeker",
    displayAlias: "Seeker Two",
    verificationStatus: "verified",
    waliId: "wali-2",
  });
  store.seedProfile({
    id: "seeker-3",
    role: "seeker",
    displayAlias: "Seeker Three",
    verificationStatus: "verified",
    waliId: "wali-1",
  });
  store.seedProfile({
    id: "ustadh-1",
    role: "ustadh",
    displayAlias: "Ustadh One",
    verificationStatus: "verified",
    waliId: null,
  });
  store.seedProfile({
    id: "ustadhah-1",
    role: "ustadhah",
    displayAlias: "Ustadhah One",
    verificationStatus: "verified",
    waliId: null,
  });

  return store;
}

const USTADH: ActorContext = { id: "ustadh-1", role: "ustadh" };
const USTADHAH: ActorContext = { id: "ustadhah-1", role: "ustadhah" };
const SEEKER_1: ActorContext = { id: "seeker-1", role: "seeker" };
const SEEKER_2: ActorContext = { id: "seeker-2", role: "seeker" };
const SEEKER_3: ActorContext = { id: "seeker-3", role: "seeker" };

function asRecord(body: unknown): Record<string, unknown> {
  return body as Record<string, unknown>;
}

describe("api contracts — headers & readiness", () => {
  it("requires valid Idempotency-Key header", () => {
    const missing = extractIdempotencyKey(new Headers());
    assert.equal(missing.ok, false);
    if (!missing.ok) {
      assert.equal(missing.response.status, 400);
      assert.equal(missing.response.body.error.code, "MISSING_IDEMPOTENCY_KEY");
    }

    const valid = extractIdempotencyKey(
      new Headers({ "idempotency-key": "req-key-0001" }),
    );
    assert.equal(valid.ok, true);
  });

  it("fails closed in production actor resolution", () => {
    const res = resolveActorFromHeaders(
      new Headers({
        "x-naseeb-actor-id": "ustadh-1",
        "x-naseeb-actor-role": "ustadh",
      }),
      { nodeEnv: "production" },
    );
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.response.status, 401);
      assert.equal(res.response.body.error.code, "UNAUTHORIZED");
    }
  });

  it("reports Supabase readiness flags without leaking secrets and prefers SUPABASE_SECRET_KEY", () => {
    const modernStatus = getSupabaseServerReadiness({
      NODE_ENV: "test",
      NEXT_PUBLIC_SUPABASE_URL: "https://demo.invalid",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pub-placeholder",
      SUPABASE_SECRET_KEY: "sb_secret_placeholder",
      SUPABASE_SERVICE_ROLE_KEY: "legacy-placeholder",
    } as NodeJS.ProcessEnv);

    assert.deepEqual(modernStatus, {
      supabaseConfigured: true,
      hasUrl: true,
      hasPublishableKey: true,
      hasSecretKey: true,
      hasServiceRoleKey: true,
      secretKeySource: "secret_key",
    });
    assert.equal(
      JSON.stringify(modernStatus).includes("sb_secret_placeholder"),
      false,
    );
    assert.equal(
      resolveServerSupabaseSecretKey({
        NODE_ENV: "test",
        SUPABASE_SECRET_KEY: "sb_secret_primary",
        SUPABASE_SERVICE_ROLE_KEY: "legacy-fallback",
      } as NodeJS.ProcessEnv),
      "sb_secret_primary",
    );
    assert.equal(
      resolveServerSupabaseSecretKey({
        NODE_ENV: "test",
        SUPABASE_SERVICE_ROLE_KEY: "legacy-fallback",
      } as NodeJS.ProcessEnv),
      "legacy-fallback",
    );
    assert.equal(
      resolveServerSupabaseSecretKey({ NODE_ENV: "test" } as NodeJS.ProcessEnv),
      null,
    );

    const legacyStatus = getSupabaseServerReadiness({
      NODE_ENV: "test",
      NEXT_PUBLIC_SUPABASE_URL: "https://demo.invalid",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pub-placeholder",
      SUPABASE_SERVICE_ROLE_KEY: "legacy-placeholder",
    } as NodeJS.ProcessEnv);
    assert.equal(legacyStatus.secretKeySource, "legacy_service_role");
    assert.equal(legacyStatus.hasSecretKey, true);
  });

  it("rejects non-object JSON payloads cleanly with 400 BAD_REQUEST", () => {
    const store = createSeededStore();
    for (const badBody of [null, [], "text", 42]) {
      const res = handleCreateProposal(
        store,
        USTADH,
        `bad-body-${String(badBody)}-001`,
        badBody,
      );
      assert.equal(res.status, 400);
      assert.equal(
        (res.body as { error: { code: string } }).error.code,
        "BAD_REQUEST",
      );
    }
  });
});

describe("POST /api/proposals — idempotency & concurrency", () => {
  it("replays cached response on duplicate key and rejects mismatched payload with 409", () => {
    const store = createSeededStore();

    const first = handleCreateProposal(store, USTADH, "prop-key-0001", {
      proposerId: "seeker-1",
      recipientId: "seeker-2",
    });
    assert.equal(first.status, 201);
    assert.equal(first.replayed, false);

    // Reordered keys produce same canonical fingerprint -> replay
    const replay = handleCreateProposal(store, USTADH, "prop-key-0001", {
      recipientId: "seeker-2",
      proposerId: "seeker-1",
    });
    assert.equal(replay.status, 201);
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.body, first.body);

    // Same key with different payload -> 409
    const mismatch = handleCreateProposal(store, USTADH, "prop-key-0001", {
      proposerId: "seeker-1",
      recipientId: "seeker-3",
    });
    assert.equal(mismatch.status, 409);
    assert.equal(
      (mismatch.body as { error: { code: string } }).error.code,
      "CONFLICT_IDEMPOTENCY_MISMATCH",
    );
  });

  it("enforces at most one active proposal per seeker (including cross-column) and writes audit chain", () => {
    const store = createSeededStore();

    const created = handleCreateProposal(store, USTADH, "prop-key-0002", {
      proposerId: "seeker-1",
      recipientId: "seeker-2",
    });
    assert.equal(created.status, 201);

    // Cross-column conflict: seeker-2 already active as recipient
    const conflict = handleCreateProposal(store, USTADH, "prop-key-0003", {
      proposerId: "seeker-2",
      recipientId: "seeker-3",
    });
    assert.equal(conflict.status, 409);
    assert.equal(
      (conflict.body as { error: { code: string } }).error.code,
      "CONFLICT_ACTIVE_PROPOSAL",
    );

    // Seeker denied creating proposal
    const forbidden = handleCreateProposal(store, SEEKER_1, "prop-key-0004", {
      proposerId: "seeker-1",
      recipientId: "seeker-3",
    });
    assert.equal(forbidden.status, 403);

    const events = store.listAuditEvents();
    assert.equal(events.length, 1);
    assert.equal(events[0].eventType, "PROPOSAL_CREATED");
    assert.deepEqual(verifyAuditChain(events), { valid: true, checkedCount: 1 });
  });
});

describe("POST /api/proposals/[id]/decision — roles, dual approval, wali gate & cooling off", () => {
  it("denies unauthorized roles and requires both ustadh and ustadhah approval", () => {
    const store = createSeededStore({ verifiedWalis: true });
    const created = handleCreateProposal(store, USTADH, "prop-dec-0001", {
      proposerId: "seeker-1",
      recipientId: "seeker-2",
    });
    const proposalId = (asRecord(created.body).proposal as ProposalRecord).id;

    // Seeker cannot self-approve pair
    const denied = handleProposalDecision(
      store,
      SEEKER_1,
      proposalId,
      "dec-key-0001",
      { action: "approve_ustadh" },
    );
    assert.equal(denied.status, 403);

    // Ustadh approves alone -> still pending_pair
    const step1 = handleProposalDecision(
      store,
      USTADH,
      proposalId,
      "dec-key-0002",
      { action: "approve_ustadh" },
    );
    assert.equal(step1.status, 200);
    assert.equal(
      (asRecord(step1.body).proposal as ProposalRecord).status,
      "pending_pair",
    );

    // Recipient cannot accept before ustadhah approves
    const earlyAccept = handleProposalDecision(
      store,
      SEEKER_2,
      proposalId,
      "dec-key-0003",
      { action: "accept" },
    );
    assert.equal(earlyAccept.status, 409);
    assert.equal(
      (earlyAccept.body as { error: { code: string } }).error.code,
      "MISSING_PAIR_SCHOLAR_APPROVAL",
    );

    // Ustadhah approves -> awaiting_response
    const step2 = handleProposalDecision(
      store,
      USTADHAH,
      proposalId,
      "dec-key-0004",
      { action: "approve_ustadhah" },
    );
    assert.equal(step2.status, 200);
    assert.equal(
      (asRecord(step2.body).proposal as ProposalRecord).status,
      "awaiting_response",
    );

    // Cooling off requires future ISO timestamp
    const badCool = handleProposalDecision(
      store,
      SEEKER_2,
      proposalId,
      "dec-key-0005",
      { action: "cooling_off" },
    );
    assert.equal(badCool.status, 400);
    assert.equal(
      (badCool.body as { error: { code: string } }).error.code,
      "COOLING_OFF_REQUIRED",
    );

    // Recipient accepts first -> still awaiting_response until proposer also consents
    const firstAccept = handleProposalDecision(
      store,
      SEEKER_2,
      proposalId,
      "dec-key-0006",
      { action: "accept" },
    );
    assert.equal(firstAccept.status, 200);
    assert.equal(
      (asRecord(firstAccept.body).proposal as ProposalRecord).status,
      "awaiting_response",
    );

    // Proposer independently consents -> now active + thread created
    const accepted = handleProposalDecision(
      store,
      SEEKER_1,
      proposalId,
      "dec-key-0007",
      { action: "accept" },
    );
    assert.equal(accepted.status, 200);
    assert.equal(
      (asRecord(accepted.body).proposal as ProposalRecord).status,
      "active",
    );
    assert.ok(asRecord(accepted.body).thread);

    const events = store.listAuditEvents();
    assert.equal(verifyAuditChain(events).valid, true);
  });

  it("blocks accepting when either seeker lacks a verified wali", () => {
    const store = createSeededStore({ verifiedWalis: false });
    const created = handleCreateProposal(store, USTADH, "prop-wali-0001", {
      proposerId: "seeker-1",
      recipientId: "seeker-2",
    });
    const proposalId = (asRecord(created.body).proposal as ProposalRecord).id;

    handleProposalDecision(store, USTADH, proposalId, "wali-dec-0001", {
      action: "approve_ustadh",
    });
    handleProposalDecision(store, USTADHAH, proposalId, "wali-dec-0002", {
      action: "approve_ustadhah",
    });

    const blocked = handleProposalDecision(
      store,
      SEEKER_2,
      proposalId,
      "wali-dec-0003",
      { action: "accept" },
    );
    assert.equal(blocked.status, 409);
    assert.equal(
      (blocked.body as { error: { code: string } }).error.code,
      "MISSING_VERIFIED_WALI",
    );
  });
});

describe("POST /api/threads/[id]/messages — policy guard & audit wiring", () => {
  it("handles allow, redact, and hold_for_review safely and blocks non-participants", () => {
    const store = createSeededStore({ verifiedWalis: true });
    const created = handleCreateProposal(store, USTADH, "msg-prop-0001", {
      proposerId: "seeker-1",
      recipientId: "seeker-2",
    });
    const proposalId = (asRecord(created.body).proposal as ProposalRecord).id;
    handleProposalDecision(store, USTADH, proposalId, "msg-dec-0001", {
      action: "approve_ustadh",
    });
    handleProposalDecision(store, USTADHAH, proposalId, "msg-dec-0002", {
      action: "approve_ustadhah",
    });
    handleProposalDecision(store, SEEKER_1, proposalId, "msg-dec-0002b", {
      action: "accept",
    });
    const accepted = handleProposalDecision(
      store,
      SEEKER_2,
      proposalId,
      "msg-dec-0003",
      { action: "accept" },
    );
    const threadId = (asRecord(accepted.body).thread as { id: string }).id;

    // Non-participant seeker denied
    const denied = handleSendMessage(
      store,
      SEEKER_3,
      threadId,
      "msg-key-0000",
      { body: "Assalamu alaikum" },
    );
    assert.equal(denied.status, 403);

    // 1. allow
    const allowed = handleSendMessage(
      store,
      SEEKER_1,
      threadId,
      "msg-key-0001",
      { body: "Assalamu alaikum, we value family and kindness." },
    );
    const allowedBody = asRecord(allowed.body);
    assert.equal(allowed.status, 201);
    assert.equal(allowedBody.policyDecision, "allow");
    assert.equal(
      (allowedBody.message as SafeMessageProjection).moderationStatus,
      "allowed",
    );
    assert.equal(
      (allowedBody.message as SafeMessageProjection).visibleBody,
      "Assalamu alaikum, we value family and kindness.",
    );

    // 2. redact — raw phone number must never be persisted or returned
    const redacted = handleSendMessage(
      store,
      SEEKER_1,
      threadId,
      "msg-key-0002",
      { body: "Reach my brother at +251 911 223 344." },
    );
    const redactedBody = asRecord(redacted.body);
    assert.equal(redacted.status, 201);
    assert.equal(redactedBody.policyDecision, "redact");
    assert.equal(
      (redactedBody.message as SafeMessageProjection).moderationStatus,
      "redacted",
    );
    assert.equal(JSON.stringify(redacted.body).includes("223 344"), false);

    // 3. hold_for_review — held, omitted from recipient projection, audit event appended
    const held = handleSendMessage(
      store,
      SEEKER_2,
      threadId,
      "msg-key-0003",
      { body: "t\u200B.\u200Bme/hidden_handle" },
    );
    const heldBody = asRecord(held.body);
    assert.equal(held.status, 202);
    assert.equal(heldBody.policyDecision, "hold_for_review");
    assert.equal(heldBody.queuedForScholarReview, true);
    assert.equal(
      (heldBody.message as SafeMessageProjection).visibleBody,
      null,
    );
    assert.ok(heldBody.auditEventHash);

    const storedMessages = store.listMessagesForThread(threadId);
    const heldStored = storedMessages[storedMessages.length - 1];
    assert.equal(
      toSafeMessageProjection(heldStored, "seeker").visibleBody,
      null,
    );
    assert.equal(JSON.stringify(storedMessages).includes("223 344"), false);

    const events = store.listAuditEvents();
    assert.ok(events.some((e) => e.eventType === "MESSAGE_REDACTED"));
    assert.ok(events.some((e) => e.eventType === "MESSAGE_HELD_FOR_REVIEW"));
    assert.equal(verifyAuditChain(events).valid, true);
  });
});

describe("Chunk 5 — Supabase adapter & session-first auth resolution", () => {
  it("prefers verified Supabase session actor over forged headers and fails closed in production", async () => {
    const forgedHeaders = new Headers({
      "x-naseeb-actor-id": "admin-forged",
      "x-naseeb-actor-role": "admin",
    });

    const withSession = await resolveActorContext(forgedHeaders, {
      nodeEnv: "development",
      getSessionActor: async () => ({ id: "real-seeker-1", role: "seeker" }),
    });
    assert.equal(withSession.ok, true);
    if (withSession.ok) {
      assert.equal(withSession.source, "supabase");
      assert.deepEqual(withSession.actor, {
        id: "real-seeker-1",
        role: "seeker",
      });
    }

    const prodNoSession = await resolveActorContext(forgedHeaders, {
      nodeEnv: "production",
      getSessionActor: async () => null,
    });
    assert.equal(prodNoSession.ok, false);
    if (!prodNoSession.ok) {
      assert.equal(prodNoSession.response.status, 401);
    }
  });

  it("maps Postgres 23505/23514 errors and chains audit_events via service client", async () => {
    assert.deepEqual(mapPostgresErrorCode("23505"), {
      status: 409,
      code: "CONFLICT_ACTIVE_PROPOSAL",
    });
    assert.deepEqual(mapPostgresErrorCode("23514"), {
      status: 409,
      code: "MISSING_VERIFIED_WALI",
    });

    const conflictMock: SupabaseLikeClient = {
      from() {
        return {
          select() {
            return {
              eq() {
                return {
                  maybeSingle: async () => ({ data: null, error: null }),
                };
              },
            };
          },
          insert() {
            return {
              select() {
                return {
                  single: async () => ({
                    data: null,
                    error: { code: "23505", message: "duplicate active proposal" },
                  }),
                };
              },
            };
          },
          update() {
            return {
              eq() {
                return {
                  select() {
                    return {
                      single: async () => ({ data: null, error: null }),
                    };
                  },
                };
              },
            };
          },
        };
      },
    };

    const insertedAudit: Record<string, unknown>[] = [];
    const auditMock: SupabaseLikeClient = {
      from() {
        return {
          select() {
            return {
              eq() {
                return {
                  maybeSingle: async () => ({ data: null, error: null }),
                };
              },
              order() {
                return {
                  limit: async () => ({
                    data: insertedAudit.length
                      ? [
                          {
                            event_hash:
                              insertedAudit[insertedAudit.length - 1]
                                .event_hash,
                          },
                        ]
                      : [],
                    error: null,
                  }),
                };
              },
            };
          },
          insert(values) {
            insertedAudit.push(values);
            return {
              select() {
                return {
                  single: async () => ({
                    data: { event_hash: values.event_hash },
                    error: null,
                  }),
                };
              },
            };
          },
          update() {
            return {
              eq() {
                return {
                  select() {
                    return {
                      single: async () => ({ data: null, error: null }),
                    };
                  },
                };
              },
            };
          },
        };
      },
    };

    const adapter = new SupabaseNaseebStore(conflictMock, auditMock);
    const propRes = await adapter.createProposal({
      proposerId: "s1",
      recipientId: "s2",
      expiresAt: "2026-12-30T00:00:00.000Z",
    });
    assert.equal(propRes.ok, false);
    if (!propRes.ok) {
      assert.equal(propRes.status, 409);
      assert.equal(propRes.code, "CONFLICT_ACTIVE_PROPOSAL");
    }

    const ev1 = await adapter.appendAuditEvent({
      actorId: "u1",
      actorRole: "ustadh",
      eventType: "PAIR_APPROVED",
      entityId: "p1",
      reasonCode: "OK",
      metadata: { approved: true },
      createdAt: "2026-12-27T15:00:00.000Z",
    });
    const ev2 = await adapter.appendAuditEvent({
      actorId: "u2",
      actorRole: "ustadhah",
      eventType: "PAIR_APPROVED",
      entityId: "p1",
      reasonCode: "OK",
      metadata: { approved: true },
      createdAt: "2026-12-27T15:05:00.000Z",
    });

    assert.equal(ev1.ok, true);
    assert.equal(ev2.ok, true);
    if (ev1.ok && ev2.ok) {
      assert.equal(verifyAuditChain([ev1.event, ev2.event]).valid, true);
    }

    // Without service client, audit writes fail closed with 503
    const noServiceAdapter = new SupabaseNaseebStore(conflictMock, null);
    const blockedAudit = await noServiceAdapter.appendAuditEvent({
      actorId: "u1",
      actorRole: "ustadh",
      eventType: "PAIR_APPROVED",
      entityId: "p1",
      reasonCode: "OK",
      metadata: {},
      createdAt: "2026-12-27T15:10:00.000Z",
    });
    assert.equal(blockedAudit.ok, false);
    if (!blockedAudit.ok) {
      assert.equal(blockedAudit.status, 503);
    }

    // Store-mode factory picks supabase with modern SUPABASE_SECRET_KEY or legacy fallback
    assert.equal(
      selectStoreMode({
        NODE_ENV: "test",
        NEXT_PUBLIC_SUPABASE_URL: "https://demo.invalid",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pub-placeholder",
        SUPABASE_SECRET_KEY: "sb_secret_placeholder",
      } as NodeJS.ProcessEnv),
      "supabase",
    );
    assert.equal(
      selectStoreMode({
        NODE_ENV: "test",
        NEXT_PUBLIC_SUPABASE_URL: "https://demo.invalid",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pub-placeholder",
        SUPABASE_SERVICE_ROLE_KEY: "srv-placeholder",
      } as NodeJS.ProcessEnv),
      "supabase",
    );
    assert.equal(
      selectStoreMode({
        NODE_ENV: "test",
        NEXT_PUBLIC_SUPABASE_URL: "https://demo.invalid",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pub-placeholder",
      } as NodeJS.ProcessEnv),
      "memory",
    );

    // Policy-guarded Supabase message write never persists raw contact leaks
    const insertedMsgs: Record<string, unknown>[] = [];
    const msgMock: SupabaseLikeClient = {
      from() {
        return {
          select() {
            return {
              eq() {
                return {
                  maybeSingle: async () => ({ data: null, error: null }),
                };
              },
            };
          },
          insert(values) {
            insertedMsgs.push(values);
            return {
              select() {
                return {
                  single: async () => ({
                    data: { id: "m-1", ...values },
                    error: null,
                  }),
                };
              },
            };
          },
          update() {
            return {
              eq() {
                return {
                  select() {
                    return {
                      single: async () => ({ data: null, error: null }),
                    };
                  },
                };
              },
            };
          },
        };
      },
    };
    const msgAdapter = new SupabaseNaseebStore(msgMock, msgMock);
    const redMsg = await msgAdapter.createMessage({
      threadId: "t-1",
      senderId: "s-1",
      rawBody: "Call +251 911 223 344",
      dailySeq: 1,
      createdAt: "2026-12-27T16:00:00.000Z",
    });
    assert.equal(redMsg.ok, true);
    if (redMsg.ok) {
      assert.equal(redMsg.policyDecision, "redact");
      assert.equal(redMsg.message.moderationStatus, "redacted");
      assert.equal(String(insertedMsgs[0].body).includes("223 344"), false);
    }
  });
});

describe("Chunk 7 — onboarding guardrails, safe thread reads & persistence mode", () => {
  it("blocks privilege self-escalation and self-wali linking during onboarding", () => {
    const escRole = validateProfileOnboardingInput("seeker-1", {
      displayAlias: "Valid Alias",
      role: "admin",
    });
    assert.equal(escRole.ok, false);
    if (!escRole.ok) {
      assert.equal(escRole.response.status, 403);
    }

    const escVerify = validateProfileOnboardingInput("seeker-1", {
      verificationStatus: "verified",
    });
    assert.equal(escVerify.ok, false);
    if (!escVerify.ok) {
      assert.equal(escVerify.response.status, 403);
    }

    const selfWali = validateProfileOnboardingInput("seeker-1", {
      waliId: "seeker-1",
    });
    assert.equal(selfWali.ok, false);
    if (!selfWali.ok) {
      assert.equal(selfWali.response.status, 400);
    }

    const store = createSeededStore({ verifiedWalis: false });
    const saved = handleUpsertOwnProfile(store, SEEKER_1, "onboard-key-001", {
      displayAlias: "Seeker Updated",
      waliId: "wali-1",
    });
    assert.equal(saved.status, 200);
    assert.equal(
      (asRecord(saved.body).profile as { gatedStatus: string }).gatedStatus,
      "LOCKED_NO_WALI",
    );
  });

  it("enforces safe thread read authorization and hides held bodies from counterparties", () => {
    const store = createSeededStore({ verifiedWalis: true });
    const created = handleCreateProposal(store, USTADH, "read-prop-0001", {
      proposerId: "seeker-1",
      recipientId: "seeker-2",
    });
    const proposalId = (asRecord(created.body).proposal as ProposalRecord).id;
    handleProposalDecision(store, USTADH, proposalId, "read-dec-0001", {
      action: "approve_ustadh",
    });
    handleProposalDecision(store, USTADHAH, proposalId, "read-dec-0002", {
      action: "approve_ustadhah",
    });
    handleProposalDecision(store, SEEKER_1, proposalId, "read-dec-0002b", {
      action: "accept",
    });
    const accepted = handleProposalDecision(
      store,
      SEEKER_2,
      proposalId,
      "read-dec-0003",
      { action: "accept" },
    );
    const threadId = (asRecord(accepted.body).thread as { id: string }).id;

    handleSendMessage(store, SEEKER_1, threadId, "read-msg-0001", {
      body: "Assalamu alaikum, kind greetings.",
    });
    handleSendMessage(store, SEEKER_1, threadId, "read-msg-0002", {
      body: "t\u200B.\u200Bme/hidden_link",
    });

    // Unrelated seeker denied
    const denied = handleReadThread(store, SEEKER_3, threadId);
    assert.equal(denied.status, 403);

    // Counterparty sees allowed body, NOT held body
    const recipientRead = handleReadThread(store, SEEKER_2, threadId);
    assert.equal(recipientRead.status, 200);
    const recipientMsgs = asRecord(recipientRead.body)
      .messages as SafeMessageProjection[];
    assert.equal(
      recipientMsgs.find((m) => m.moderationStatus === "allowed")?.visibleBody,
      "Assalamu alaikum, kind greetings.",
    );
    assert.equal(
      recipientMsgs.find((m) => m.moderationStatus === "held_for_review")
        ?.visibleBody,
      null,
    );

    // Scholar can inspect held message projection
    const scholarRead = handleReadThread(store, USTADH, threadId);
    assert.equal(scholarRead.status, 200);
    const scholarMsgs = asRecord(scholarRead.body)
      .messages as SafeMessageProjection[];
    assert.ok(
      scholarMsgs.find((m) => m.moderationStatus === "held_for_review")
        ?.visibleBody !== null,
    );
  });

  it("routes authenticated Supabase sessions to supabase mode and dev headers to memory-demo", () => {
    const envWithSecret = {
      NODE_ENV: "test",
      NEXT_PUBLIC_SUPABASE_URL: "https://demo.invalid",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pub-placeholder",
      SUPABASE_SECRET_KEY: "sb_secret_placeholder",
    } as NodeJS.ProcessEnv;

    assert.equal(resolvePersistenceMode("supabase", envWithSecret), "supabase");
    assert.equal(
      resolvePersistenceMode("dev-header", envWithSecret),
      "memory-demo",
    );
    assert.equal(
      resolvePersistenceMode("supabase", { NODE_ENV: "test" } as NodeJS.ProcessEnv),
      "memory-demo",
    );
  });

  it("blocks header impersonation outside test/explicit flag and validates full onboarding inputs", async () => {
    const blocked = await resolveActorContext(
      new Headers({
        "x-naseeb-actor-id": "admin-1",
        "x-naseeb-actor-role": "admin",
      }),
      { nodeEnv: "development" },
    );
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.equal(blocked.response.status, 401);
    }

    const forbiddenPriv = validateFullOnboardingInput({
      displayAlias: "Abdellah",
      identityVerificationStatus: "verified",
    });
    assert.equal(forbiddenPriv.ok, false);
    if (!forbiddenPriv.ok) {
      assert.equal(forbiddenPriv.response.status, 403);
    }

    const badDob = validateFullOnboardingInput({
      dateOfBirth: "2015-05-01",
    });
    assert.equal(badDob.ok, false);
    if (!badDob.ok) {
      assert.equal(badDob.response.status, 400);
    }

    const validPhone = validateFullOnboardingInput({
      contactPhone: "0911 223 344",
      gender: "male",
      dateOfBirth: "1996-04-12",
      neighborhood: "Megenagna",
      preferredAgeMin: 22,
      preferredAgeMax: 30,
      prepPledgeAccepted: true,
    });
    assert.equal(validPhone.ok, true);
    if (validPhone.ok) {
      assert.equal(validPhone.patch.contactPhone, "+251911223344");
      assert.equal(validPhone.patch.prepPledgeAccepted, true);
    }
  });
});
