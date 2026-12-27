import { createHash } from "node:crypto";

export const GENESIS_HASH = "0".repeat(64);

export type AuditActorRole =
  | "seeker"
  | "wali"
  | "ustadh"
  | "ustadhah"
  | "board"
  | "admin"
  | "system";

export interface AuditEventHashInput {
  actorId: string | null;
  actorRole: AuditActorRole;
  eventType: string;
  entityId: string;
  reasonCode: string | null;
  metadata: Record<string, unknown>;
  prevHash: string;
  createdAt: string;
}

export interface AuditEventRecord extends AuditEventHashInput {
  eventHash: string;
}

export type AuditChainFailureReason =
  | "INVALID_GENESIS_PREV_HASH"
  | "BROKEN_PREV_HASH_LINK"
  | "EVENT_HASH_MISMATCH";

export interface AuditChainVerificationResult {
  valid: boolean;
  checkedCount: number;
  failedIndex?: number;
  reason?: AuditChainFailureReason;
}

function normalizeForCanonicalJson(value: unknown): unknown {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return value;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("Canonical JSON does not allow NaN or Infinity values.");
    }
    return value;
  }

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new TypeError("Canonical JSON does not allow invalid Date values.");
    }
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value.map((item) =>
      item === undefined ? null : normalizeForCanonicalJson(item),
    );
  }

  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const entry = record[key];
      if (entry !== undefined) {
        sorted[key] = normalizeForCanonicalJson(entry);
      }
    }
    return sorted;
  }

  throw new TypeError(`Unsupported value type in canonical JSON: ${typeof value}`);
}

export function canonicalizeJson(value: unknown): string {
  return JSON.stringify(normalizeForCanonicalJson(value));
}

export function computeEventHash(input: AuditEventHashInput): string {
  const payload = {
    actorId: input.actorId,
    actorRole: input.actorRole,
    eventType: input.eventType,
    entityId: input.entityId,
    reasonCode: input.reasonCode,
    metadata: input.metadata,
    prevHash: input.prevHash,
    createdAt: input.createdAt,
  };

  const canonical = canonicalizeJson(payload);
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function buildAuditEvent(
  input: Omit<AuditEventHashInput, "prevHash">,
  prevHash: string = GENESIS_HASH,
): AuditEventRecord {
  const fullInput: AuditEventHashInput = {
    ...input,
    prevHash,
  };

  return {
    ...fullInput,
    eventHash: computeEventHash(fullInput),
  };
}

export function verifyAuditChain(
  events: readonly AuditEventRecord[],
  expectedInitialPrevHash: string = GENESIS_HASH,
): AuditChainVerificationResult {
  if (events.length === 0) {
    return { valid: true, checkedCount: 0 };
  }

  for (let i = 0; i < events.length; i += 1) {
    const event = events[i];
    const expectedPrev =
      i === 0 ? expectedInitialPrevHash : events[i - 1].eventHash;

    if (event.prevHash !== expectedPrev) {
      return {
        valid: false,
        checkedCount: i + 1,
        failedIndex: i,
        reason:
          i === 0 ? "INVALID_GENESIS_PREV_HASH" : "BROKEN_PREV_HASH_LINK",
      };
    }

    const recomputed = computeEventHash(event);
    if (event.eventHash !== recomputed) {
      return {
        valid: false,
        checkedCount: i + 1,
        failedIndex: i,
        reason: "EVENT_HASH_MISMATCH",
      };
    }
  }

  return { valid: true, checkedCount: events.length };
}
