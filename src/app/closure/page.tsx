"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AuthGateCard } from "@/components/AuthGateCard";
import { DemoFailureDrawer } from "@/components/DemoFailureDrawer";
import { JourneyRail } from "@/components/JourneyRail";
import { StageReveal } from "@/components/StageReveal";
import { NASEEB_STATUS } from "@/lib/states";

interface SafeProposal {
  id: string;
  status: string;
}

interface ThreadRow {
  id: string;
  proposalId: string;
  stage: number;
  status: string;
  coolingOffUntil: string | null;
}

interface AuditSummary {
  count: number;
  latestHash: string;
  valid: boolean;
}

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function ClosurePage() {
  const [proposal, setProposal] = useState<SafeProposal | null>(null);
  const [thread, setThread] = useState<ThreadRow | null>(null);
  const [audit, setAudit] = useState<AuditSummary | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadState = useCallback(async () => {
    const res = await fetch("/api/proposals", {
      headers: {
        "x-naseeb-actor-id": "ustadh-1",
        "x-naseeb-actor-role": "ustadh",
      },
      cache: "no-store",
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      proposals: SafeProposal[];
      threads: ThreadRow[];
      audit: AuditSummary;
    };
    const latest = data.proposals[data.proposals.length - 1] ?? null;
    setProposal(latest);
    setThread(
      latest ? (data.threads.find((t) => t.proposalId === latest.id) ?? null) : null,
    );
    setAudit(data.audit);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/proposals", {
      headers: {
        "x-naseeb-actor-id": "ustadh-1",
        "x-naseeb-actor-role": "ustadh",
      },
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            proposals: SafeProposal[];
            threads: ThreadRow[];
            audit: AuditSummary;
          } | null,
        ) => {
          if (!active || !data) return;
          const latest = data.proposals[data.proposals.length - 1] ?? null;
          setProposal(latest);
          setThread(
            latest
              ? (data.threads.find((t) => t.proposalId === latest.id) ?? null)
              : null,
          );
          setAudit(data.audit);
        },
      )
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  async function applyOutcome(action: "cooling_off" | "close_respectful") {
    if (!proposal) return;
    setBusy(true);
    try {
      const coolingOffUntil =
        action === "cooling_off"
          ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
          : undefined;
      const res = await fetch(`/api/proposals/${proposal.id}/decision`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey(`closure-${action}`),
          "x-naseeb-actor-id": "ustadh-1",
          "x-naseeb-actor-role": "ustadh",
        },
        body: JSON.stringify({ action, coolingOffUntil }),
      });
      const json = (await res.json()) as {
        error?: { code: string; message: string };
      };
      setFeedback(
        res.ok
          ? action === "cooling_off"
            ? "7-day cooling-off pause recorded."
            : "Outcome recorded as CLOSED_RESPECTFUL (terminal)."
          : `${res.status} ${json.error?.code ?? "ERROR"}: ${json.error?.message ?? "Blocked."}`,
      );
      await loadState();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap">
      <section className="workspace-top">
        <p className="eyebrow tabular-nums hero-enter">
          Naseeb &middot; Stage 06 Workspace
        </p>
        <h1 className="workspace-top__heading hero-enter hero-enter--delay-1">
          Closure Workspace
        </h1>
        <p className="lead workspace-top__lead hero-enter hero-enter--delay-2">
          One match moves forward or closes with dignity. Every outcome is
          recorded in the append-only audit chain, with a quiet 7-day rest
          before re-entering the queue.
        </p>
        <div className="workspace-rail-wrap hero-enter hero-enter--delay-2">
          <JourneyRail mode="workspace" activeStage="06" />
        </div>
      </section>

      <section style={{ paddingBottom: 72 }}>
        <StageReveal>
          <AuthGateCard onAuthChange={loadState} />
          <div className="workspace-grid">
            <div className="workspace-card">
              <h2 className="workspace-card__title">Pause &amp; closure controls</h2>
              <p className="workspace-card__copy">
                <code>CLOSED_RESPECTFUL</code> is terminal.{" "}
                <code>COOLING_OFF_7D</code> requires a future ISO timestamp.
              </p>

              <ul className="state-ledger">
                <li>
                  <span>Proposal state</span>
                  <span className="status-chip">
                    {proposal ? proposal.status : "none_active"}
                  </span>
                </li>
                <li>
                  <span className="tabular-nums">7-day pause status</span>
                  <span className="status-chip tabular-nums">
                    {thread?.coolingOffUntil
                      ? `${NASEEB_STATUS.COOLING_OFF_7D}`
                      : "not_paused"}
                  </span>
                </li>
                <li>
                  <span>Closure status</span>
                  <span className="status-chip">
                    {thread?.status === NASEEB_STATUS.CLOSED_RESPECTFUL
                      ? NASEEB_STATUS.CLOSED_RESPECTFUL
                      : "open"}
                  </span>
                </li>
              </ul>

              {proposal && (
                <div className="workspace-actions">
                  <button
                    type="button"
                    className="cta"
                    disabled={busy}
                    onClick={() => applyOutcome("cooling_off")}
                  >
                    Start 7-day cooling off
                  </button>
                  <button
                    type="button"
                    className="cta cta--ghost"
                    disabled={busy}
                    onClick={() => applyOutcome("close_respectful")}
                  >
                    Close respectfully
                  </button>
                </div>
              )}

              {feedback && (
                <p
                  role="status"
                  style={{
                    marginTop: 16,
                    padding: "10px 14px",
                    borderRadius: 12,
                    backgroundColor: "var(--color-canvas)",
                    border: "1px solid var(--border-hairline)",
                    fontSize: 13.5,
                    color: "var(--color-primary-deep)",
                  }}
                >
                  {feedback}
                </p>
              )}

              <div className="workspace-actions">
                <Link href="/" className="cta cta--ghost cta--sm">
                  Back to overview
                </Link>
                <Link href="/scholar" className="cta cta--ghost cta--sm">
                  Return to Scholar Desk
                </Link>
              </div>
            </div>

            <aside
              className="workspace-card workspace-card--dark"
              aria-label="Audit status"
            >
              <p className="workspace-card__label">Audit verification</p>
              <p className="workspace-card__copy tabular-nums">
                Logged events: <strong>{audit?.count ?? 0}</strong>
                <br />
                Chain valid: <strong>{audit?.valid ? "YES" : "Pending"}</strong>
              </p>
            </aside>
          </div>

          <DemoFailureDrawer onActionComplete={loadState} />
        </StageReveal>
      </section>
    </div>
  );
}
