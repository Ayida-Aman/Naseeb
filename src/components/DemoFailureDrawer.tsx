"use client";

import { useState } from "react";

interface DemoResult {
  label: string;
  status: number;
  replayed: string | null;
  body: unknown;
}

function makeKey(prefix: string): string {
  const suffix =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${suffix}`;
}

export function DemoFailureDrawer({
  onActionComplete,
}: {
  onActionComplete?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<DemoResult | null>(null);

  // Never render the dev failure simulation drawer in production builds.
  if (process.env.NODE_ENV === "production") {
    return null;
  }

  async function ensureActiveProposalAndThread(): Promise<{
    proposalId: string;
    threadId: string | null;
  } | null> {
    const readRes = await fetch("/api/proposals", {
      headers: {
        "x-naseeb-actor-id": "ustadh-1",
        "x-naseeb-actor-role": "ustadh",
      },
      cache: "no-store",
    });
    if (!readRes.ok) return null;
    const data = (await readRes.json()) as {
      proposals: { id: string; status: string }[];
      threads: { id: string; proposalId: string }[];
    };

    const existing = data.proposals.find((p) =>
      ["pending_pair", "awaiting_response", "active"].includes(p.status),
    );
    if (existing) {
      const thread = data.threads.find((t) => t.proposalId === existing.id);
      return { proposalId: existing.id, threadId: thread?.id ?? null };
    }

    const createRes = await fetch("/api/proposals", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": makeKey("demo-init"),
        "x-naseeb-actor-id": "ustadh-1",
        "x-naseeb-actor-role": "ustadh",
      },
      body: JSON.stringify({
        proposerId: "seeker-1",
        recipientId: "seeker-2",
      }),
    });
    if (!createRes.ok) return null;
    const created = (await createRes.json()) as { proposal: { id: string } };
    return { proposalId: created.proposal.id, threadId: null };
  }

  async function triggerRace409() {
    setBusy("race");
    try {
      await ensureActiveProposalAndThread();
      const res = await fetch("/api/proposals", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey("demo-race"),
          "x-naseeb-actor-id": "ustadh-1",
          "x-naseeb-actor-role": "ustadh",
        },
        body: JSON.stringify({
          proposerId: "seeker-2",
          recipientId: "seeker-3",
        }),
      });
      setResult({
        label: "409 Active-Proposal Race",
        status: res.status,
        replayed: res.headers.get("X-Idempotency-Replayed"),
        body: await res.json(),
      });
      onActionComplete?.();
    } finally {
      setBusy(null);
    }
  }

  async function triggerRoleDenial403() {
    setBusy("deny");
    try {
      const ensured = await ensureActiveProposalAndThread();
      if (!ensured) return;
      const res = await fetch(`/api/proposals/${ensured.proposalId}/decision`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey("demo-403"),
          "x-naseeb-actor-id": "seeker-1",
          "x-naseeb-actor-role": "seeker",
        },
        body: JSON.stringify({ action: "approve_ustadh" }),
      });
      setResult({
        label: "403 Role Denial (Seeker attempting Ustadh approval)",
        status: res.status,
        replayed: res.headers.get("X-Idempotency-Replayed"),
        body: await res.json(),
      });
      onActionComplete?.();
    } finally {
      setBusy(null);
    }
  }

  async function triggerHeldMessage() {
    setBusy("hold");
    try {
      let ensured = await ensureActiveProposalAndThread();
      if (!ensured) return;

      if (!ensured.threadId) {
        await fetch(`/api/proposals/${ensured.proposalId}/decision`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": makeKey("demo-u1"),
            "x-naseeb-actor-id": "ustadh-1",
            "x-naseeb-actor-role": "ustadh",
          },
          body: JSON.stringify({ action: "approve_ustadh" }),
        });
        await fetch(`/api/proposals/${ensured.proposalId}/decision`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": makeKey("demo-u2"),
            "x-naseeb-actor-id": "ustadhah-1",
            "x-naseeb-actor-role": "ustadhah",
          },
          body: JSON.stringify({ action: "approve_ustadhah" }),
        });
        await fetch(`/api/proposals/${ensured.proposalId}/decision`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": makeKey("demo-acc"),
            "x-naseeb-actor-id": "seeker-2",
            "x-naseeb-actor-role": "seeker",
          },
          body: JSON.stringify({ action: "accept" }),
        });
        ensured = await ensureActiveProposalAndThread();
      }

      if (!ensured?.threadId) {
        setResult({
          label: "Held Message (Policy Guard)",
          status: 409,
          replayed: null,
          body: { message: "Open a thread first (proposal may be paused/closed)." },
        });
        return;
      }

      const res = await fetch(`/api/threads/${ensured.threadId}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey("demo-hold"),
          "x-naseeb-actor-id": "seeker-1",
          "x-naseeb-actor-role": "seeker",
        },
        body: JSON.stringify({ body: "t\u200B.\u200Bme/obfuscated_contact" }),
      });
      setResult({
        label: "Held Message (Zero-Width Policy Guard)",
        status: res.status,
        replayed: res.headers.get("X-Idempotency-Replayed"),
        body: await res.json(),
      });
      onActionComplete?.();
    } finally {
      setBusy(null);
    }
  }

  async function triggerCoolingOff() {
    setBusy("cool");
    try {
      const ensured = await ensureActiveProposalAndThread();
      if (!ensured) return;
      const res = await fetch(`/api/proposals/${ensured.proposalId}/decision`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey("demo-cool"),
          "x-naseeb-actor-id": "ustadh-1",
          "x-naseeb-actor-role": "ustadh",
        },
        body: JSON.stringify({ action: "cooling_off" }),
      });
      setResult({
        label: "Cooling-Off Validation (Missing Timestamp)",
        status: res.status,
        replayed: res.headers.get("X-Idempotency-Replayed"),
        body: await res.json(),
      });
      onActionComplete?.();
    } finally {
      setBusy(null);
    }
  }

  return (
    <section
      aria-label="Demo failure simulation drawer"
      style={{
        marginTop: 28,
        borderRadius: 20,
        border: "1px dashed rgba(62, 104, 91, 0.45)",
        backgroundColor: "var(--color-surface)",
        padding: 20,
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <div>
          <span
            style={{
              display: "inline-block",
              fontSize: 10,
              fontWeight: 700,
              letterSpacing: "0.12em",
              textTransform: "uppercase",
              color: "var(--color-primary)",
              marginBottom: 4,
            }}
          >
            Demo / Dev Only &middot; Safe Guardrail Checks
          </span>
          <p style={{ fontSize: 14, color: "var(--color-ink-secondary)" }}>
            Trigger real server-side API rejections and policy holds against the
            live route handlers.
          </p>
        </div>

        <button
          type="button"
          className="cta cta--ghost cta--sm"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
        >
          {open ? "Hide drawer" : "Open failure drawer"}
        </button>
      </div>

      {open && (
        <div style={{ marginTop: 18 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button
              type="button"
              className="filter-pill"
              disabled={busy !== null}
              onClick={triggerRace409}
            >
              {busy === "race" ? "Running..." : "Trigger 409 Race"}
            </button>
            <button
              type="button"
              className="filter-pill"
              disabled={busy !== null}
              onClick={triggerHeldMessage}
            >
              {busy === "hold" ? "Running..." : "Trigger Held Message"}
            </button>
            <button
              type="button"
              className="filter-pill"
              disabled={busy !== null}
              onClick={triggerRoleDenial403}
            >
              {busy === "deny" ? "Running..." : "Trigger 403 Denial"}
            </button>
            <button
              type="button"
              className="filter-pill"
              disabled={busy !== null}
              onClick={triggerCoolingOff}
            >
              {busy === "cool" ? "Running..." : "Trigger Cooling-Off Check"}
            </button>
          </div>

          {result && (
            <div
              style={{
                marginTop: 16,
                padding: 14,
                borderRadius: 12,
                backgroundColor: "var(--color-canvas)",
                border: "1px solid var(--border-hairline)",
                fontSize: 12,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  marginBottom: 8,
                  fontWeight: 600,
                  color: "var(--color-primary-deep)",
                }}
              >
                <span>{result.label}</span>
                <span className="tabular-nums">
                  HTTP {result.status}
                  {result.replayed ? ` · replayed=${result.replayed}` : ""}
                </span>
              </div>
              <pre
                style={{
                  fontFamily: "var(--font-mono)",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                  color: "var(--color-ink)",
                  fontSize: 11.5,
                }}
              >
                {JSON.stringify(result.body, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
