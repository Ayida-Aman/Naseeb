import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NASEEB_STATUS } from "../states";
import {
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

  it("blocks Stage 3 -> 4 unless both ustadh and ustadhah approve", () => {
    const ustadhOnly = canTransitionStage(3, 4, {
      hasVerifiedWaliBothParties: true,
      pairUstadhApproved: true,
      pairUstadhahApproved: false,
    });
    assert.equal(ustadhOnly.allowed, false);
    assert.equal(ustadhOnly.reasonCode, "MISSING_PAIR_SCHOLAR_APPROVAL");

    const ustadhahOnly = canTransitionStage(3, 4, {
      hasVerifiedWaliBothParties: true,
      pairUstadhApproved: false,
      pairUstadhahApproved: true,
    });
    assert.equal(ustadhahOnly.allowed, false);
    assert.equal(ustadhahOnly.reasonCode, "MISSING_PAIR_SCHOLAR_APPROVAL");
  });

  it("blocks Stage 2 -> 3 without verified walis for both parties", () => {
    const res = canTransitionStage(2, 3, {
      hasVerifiedWaliBothParties: false,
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
