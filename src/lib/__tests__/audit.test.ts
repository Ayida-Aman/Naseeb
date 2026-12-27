import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  GENESIS_HASH,
  buildAuditEvent,
  canonicalizeJson,
  computeEventHash,
  verifyAuditChain,
} from "../audit";

describe("audit hash chain", () => {
  it("canonicalizes nested object keys deterministically regardless of insertion order", () => {
    const a = canonicalizeJson({
      z: 1,
      a: { b: true, a: [3, { y: "hi", x: "ok" }] },
    });
    const b = canonicalizeJson({
      a: { a: [3, { x: "ok", y: "hi" }], b: true },
      z: 1,
    });

    assert.equal(a, b);
    assert.equal(a, '{"a":{"a":[3,{"x":"ok","y":"hi"}],"b":true},"z":1}');
  });

  it("rejects non-finite numbers in canonical JSON", () => {
    assert.throws(() => canonicalizeJson({ value: Number.NaN }), TypeError);
    assert.throws(
      () => canonicalizeJson({ value: Number.POSITIVE_INFINITY }),
      TypeError,
    );
  });

  it("produces identical 64-char SHA-256 hex hashes for equivalent metadata", () => {
    const h1 = computeEventHash({
      actorId: "00000000-0000-0000-0000-000000000001",
      actorRole: "ustadh",
      eventType: "PAIR_APPROVED",
      entityId: "00000000-0000-0000-0000-000000000010",
      reasonCode: "SCHOLAR_OK",
      metadata: { second: 2, first: 1 },
      prevHash: GENESIS_HASH,
      createdAt: "2026-12-27T08:00:00.000Z",
    });

    const h2 = computeEventHash({
      actorId: "00000000-0000-0000-0000-000000000001",
      actorRole: "ustadh",
      eventType: "PAIR_APPROVED",
      entityId: "00000000-0000-0000-0000-000000000010",
      reasonCode: "SCHOLAR_OK",
      metadata: { first: 1, second: 2 },
      prevHash: GENESIS_HASH,
      createdAt: "2026-12-27T08:00:00.000Z",
    });

    assert.match(h1, /^[0-9a-f]{64}$/);
    assert.equal(h1, h2);
  });

  it("verifies an empty chain and a valid multi-event chain", () => {
    assert.deepEqual(verifyAuditChain([]), { valid: true, checkedCount: 0 });

    const e1 = buildAuditEvent({
      actorId: "00000000-0000-0000-0000-000000000001",
      actorRole: "system",
      eventType: "PROPOSAL_CREATED",
      entityId: "00000000-0000-0000-0000-000000000100",
      reasonCode: null,
      metadata: { stage: 3 },
      createdAt: "2026-12-27T08:00:00.000Z",
    });
    const e2 = buildAuditEvent(
      {
        actorId: "00000000-0000-0000-0000-000000000002",
        actorRole: "ustadh",
        eventType: "PAIR_APPROVED",
        entityId: "00000000-0000-0000-0000-000000000100",
        reasonCode: "USTADH_APPROVED",
        metadata: { approved: true },
        createdAt: "2026-12-27T08:05:00.000Z",
      },
      e1.eventHash,
    );
    const e3 = buildAuditEvent(
      {
        actorId: "00000000-0000-0000-0000-000000000003",
        actorRole: "ustadhah",
        eventType: "PAIR_APPROVED",
        entityId: "00000000-0000-0000-0000-000000000100",
        reasonCode: "USTADHAH_APPROVED",
        metadata: { approved: true },
        createdAt: "2026-12-27T08:10:00.000Z",
      },
      e2.eventHash,
    );

    assert.deepEqual(verifyAuditChain([e1, e2, e3]), {
      valid: true,
      checkedCount: 3,
    });
  });

  it("detects metadata tampering, wrong genesis hash, broken links, and reordering", () => {
    const e1 = buildAuditEvent({
      actorId: "00000000-0000-0000-0000-000000000001",
      actorRole: "system",
      eventType: "PROPOSAL_CREATED",
      entityId: "00000000-0000-0000-0000-000000000100",
      reasonCode: null,
      metadata: { stage: 3 },
      createdAt: "2026-12-27T08:00:00.000Z",
    });
    const e2 = buildAuditEvent(
      {
        actorId: "00000000-0000-0000-0000-000000000002",
        actorRole: "board",
        eventType: "THREAD_HELD",
        entityId: "00000000-0000-0000-0000-000000000100",
        reasonCode: "REVIEW_NEEDED",
        metadata: { note: "original" },
        createdAt: "2026-12-27T08:05:00.000Z",
      },
      e1.eventHash,
    );

    // Tamper with metadata in event 2
    const tamperedMeta = { ...e2, metadata: { note: "forged" } };
    assert.deepEqual(verifyAuditChain([e1, tamperedMeta]), {
      valid: false,
      checkedCount: 2,
      failedIndex: 1,
      reason: "EVENT_HASH_MISMATCH",
    });

    // Wrong genesis hash
    const badGenesis = { ...e1, prevHash: "f".repeat(64) };
    assert.deepEqual(verifyAuditChain([badGenesis, e2]), {
      valid: false,
      checkedCount: 1,
      failedIndex: 0,
      reason: "INVALID_GENESIS_PREV_HASH",
    });

    // Broken prevHash link
    const brokenLink = { ...e2, prevHash: "a".repeat(64) };
    assert.deepEqual(verifyAuditChain([e1, brokenLink]), {
      valid: false,
      checkedCount: 2,
      failedIndex: 1,
      reason: "BROKEN_PREV_HASH_LINK",
    });

    // Reordered events
    assert.deepEqual(verifyAuditChain([e2, e1]), {
      valid: false,
      checkedCount: 1,
      failedIndex: 0,
      reason: "INVALID_GENESIS_PREV_HASH",
    });
  });
});
