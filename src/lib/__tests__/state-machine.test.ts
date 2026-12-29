import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  NASEEB_STATUS,
  OFFICIAL_JOURNEY_STAGES,
} from "../states";
import {
  JOURNEY_STAGE_LABELS,
  assertStageTransition,
  assertStatusTransition,
  canTransitionStage,
  canTransitionStatus,
} from "../state-machine";

describe("status state machine", () => {
  it("blocks leaving LOCKED_NO_WALI to PENDING_PAIR_APPROVAL without verified walis", () => {
    const res = canTransitionStatus(
      NASEEB_STATUS.LOCKED_NO_WALI,
      NASEEB_STATUS.PENDING_PAIR_APPROVAL,
      { hasVerifiedWaliBothParties: false },
    );
    assert.equal(res.allowed, false);
    assert.equal(res.reasonCode, "MISSING_VERIFIED_WALI");
    assert.throws(() =>
      assertStatusTransition(
        NASEEB_STATUS.LOCKED_NO_WALI,
        NASEEB_STATUS.PENDING_PAIR_APPROVAL,
      ),
    );
  });

  it("allows LOCKED_NO_WALI -> PENDING_PAIR_APPROVAL once both walis are verified", () => {
    const res = canTransitionStatus(
      NASEEB_STATUS.LOCKED_NO_WALI,
      NASEEB_STATUS.PENDING_PAIR_APPROVAL,
      { hasVerifiedWaliBothParties: true },
    );
    assert.equal(res.allowed, true);
    assert.equal(res.reasonCode, "OK");
  });

  it("allows review and cooling-off transitions while blocking invalid jumps", () => {
    assert.equal(
      canTransitionStatus(
        NASEEB_STATUS.PENDING_PAIR_APPROVAL,
        NASEEB_STATUS.HELD_FOR_REVIEW,
      ).allowed,
      true,
    );
    assert.equal(
      canTransitionStatus(
        NASEEB_STATUS.HELD_FOR_REVIEW,
        NASEEB_STATUS.COOLING_OFF_7D,
      ).allowed,
      true,
    );
    assert.equal(
      canTransitionStatus(
        NASEEB_STATUS.LOCKED_NO_WALI,
        NASEEB_STATUS.HELD_FOR_REVIEW,
      ).reasonCode,
      "INVALID_STATUS_TRANSITION",
    );
    assert.equal(
      canTransitionStatus(
        NASEEB_STATUS.PENDING_PAIR_APPROVAL,
        NASEEB_STATUS.PENDING_PAIR_APPROVAL,
      ).reasonCode,
      "NO_OP",
    );
  });

  it("blocks resuming from COOLING_OFF_7D before expiry and allows after expiry", () => {
    const blocked = canTransitionStatus(
      NASEEB_STATUS.COOLING_OFF_7D,
      NASEEB_STATUS.PENDING_PAIR_APPROVAL,
      {
        coolingOffUntil: "2027-01-03T08:00:00.000Z",
        now: "2026-12-30T08:00:00.000Z",
      },
    );
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.reasonCode, "COOLING_OFF_ACTIVE");

    const allowed = canTransitionStatus(
      NASEEB_STATUS.COOLING_OFF_7D,
      NASEEB_STATUS.PENDING_PAIR_APPROVAL,
      {
        coolingOffUntil: "2027-01-03T08:00:00.000Z",
        now: "2027-01-03T08:00:01.000Z",
      },
    );
    assert.equal(allowed.allowed, true);
  });

  it("treats CLOSED_RESPECTFUL as terminal", () => {
    const res = canTransitionStatus(
      NASEEB_STATUS.CLOSED_RESPECTFUL,
      NASEEB_STATUS.PENDING_PAIR_APPROVAL,
    );
    assert.equal(res.allowed, false);
    assert.equal(res.reasonCode, "TERMINAL_STATE");
  });
});

describe("stage 1-8 state machine", () => {
  it("allows sequential progression 1 -> 8 when all invariants are satisfied", () => {
    const ctx = {
      hasVerifiedWaliBothParties: true,
      pairUstadhApproved: true,
      pairUstadhahApproved: true,
    };

    assert.doesNotThrow(() => assertStageTransition(1, 2, ctx));
    assert.doesNotThrow(() => assertStageTransition(2, 3, ctx));
    assert.doesNotThrow(() => assertStageTransition(3, 4, ctx));
    assert.doesNotThrow(() => assertStageTransition(4, 5, ctx));
    assert.doesNotThrow(() => assertStageTransition(5, 6, ctx));
    assert.doesNotThrow(() => assertStageTransition(6, 7, ctx));
    assert.doesNotThrow(() => assertStageTransition(7, 8, ctx));
  });

  it("matches the official eight-stage journey labels separately from lifecycle statuses", () => {
    assert.equal(OFFICIAL_JOURNEY_STAGES.length, 8);
    assert.deepEqual(JOURNEY_STAGE_LABELS, {
      1: "Join",
      2: "Prepare",
      3: "Profile",
      4: "Meet Ustadh",
      5: "Proposal",
      6: "Guided Talk",
      7: "Wali Escalation",
      8: "Nikah",
    });

    // Confirm lifecycle statuses remain distinct from journey stage labels.
    const labels = new Set<string>(Object.values(JOURNEY_STAGE_LABELS));
    for (const status of Object.values(NASEEB_STATUS)) {
      assert.equal(labels.has(status), false);
    }
  });

  it("blocks Stage 4 -> 5 and 5 -> 6 unless both ustadh and ustadhah approve", () => {
    const ustadhOnly45 = canTransitionStage(4, 5, {
      hasVerifiedWaliBothParties: true,
      pairUstadhApproved: true,
      pairUstadhahApproved: false,
    });
    assert.equal(ustadhOnly45.allowed, false);
    assert.equal(ustadhOnly45.reasonCode, "MISSING_PAIR_SCHOLAR_APPROVAL");

    const ustadhahOnly56 = canTransitionStage(5, 6, {
      hasVerifiedWaliBothParties: true,
      pairUstadhApproved: false,
      pairUstadhahApproved: true,
    });
    assert.equal(ustadhahOnly56.allowed, false);
    assert.equal(ustadhahOnly56.reasonCode, "MISSING_PAIR_SCHOLAR_APPROVAL");
  });

  it("blocks Stage 4 -> 5 (Proposal) without verified walis for both parties", () => {
    const res = canTransitionStage(4, 5, {
      hasVerifiedWaliBothParties: false,
      pairUstadhApproved: true,
      pairUstadhahApproved: true,
    });
    assert.equal(res.allowed, false);
    assert.equal(res.reasonCode, "MISSING_VERIFIED_WALI");
  });

  it("allows early respectful closure (jump to Stage 8) and blocks leaving Stage 8", () => {
    assert.equal(canTransitionStage(1, 8).allowed, true);
    assert.equal(canTransitionStage(4, 8).allowed, true);
    assert.equal(canTransitionStage(8, 1).reasonCode, "TERMINAL_STATE");
  });

  it("blocks stage skipping and backward transitions", () => {
    assert.equal(
      canTransitionStage(1, 3, { hasVerifiedWaliBothParties: true }).reasonCode,
      "INVALID_STAGE_TRANSITION",
    );
    assert.equal(
      canTransitionStage(5, 3, { hasVerifiedWaliBothParties: true }).reasonCode,
      "INVALID_STAGE_TRANSITION",
    );
  });
});
