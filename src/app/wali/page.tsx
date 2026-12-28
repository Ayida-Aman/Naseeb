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
  pairUstadhApproved: boolean;
  pairUstadhahApproved: boolean;
}

interface ThreadRow {
  id: string;
  proposalId: string;
  stage: number;
  status: string;
}

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function WaliPage() {
  const [proposal, setProposal] = useState<SafeProposal | null>(null);
  const [thread, setThread] = useState<ThreadRow | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadState = useCallback(async () => {
    const res = await fetch("/api/proposals", {
      headers: {
        "x-naseeb-actor-id": "wali-1",
        "x-naseeb-actor-role": "wali",
      },
      cache: "no-store",
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      proposals: SafeProposal[];
      threads: ThreadRow[];
    };
    const latest = data.proposals[data.proposals.length - 1] ?? null;
    setProposal(latest);
    setThread(
      latest ? (data.threads.find((t) => t.proposalId === latest.id) ?? null) : null,
    );
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/proposals", {
      headers: {
        "x-naseeb-actor-id": "wali-1",
        "x-naseeb-actor-role": "wali",
      },
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (data: { proposals: SafeProposal[]; threads: ThreadRow[] } | null) => {
          if (!active || !data) return;
          const latest = data.proposals[data.proposals.length - 1] ?? null;
          setProposal(latest);
          setThread(
            latest
              ? (data.threads.find((t) => t.proposalId === latest.id) ?? null)
              : null,
          );
        },
      )
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  async function requestAction(action: "cooling_off" | "close_respectful") {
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
          "Idempotency-Key": makeKey(`wali-${action}`),
          "x-naseeb-actor-id": "wali-1",
          "x-naseeb-actor-role": "wali",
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
            : "Proposal closed respectfully."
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
          Naseeb &middot; Stage 05 Workspace
        </p>
        <h1 className="workspace-top__heading hero-enter hero-enter--delay-1">
          Wali Workspace
        </h1>
        <p className="lead workspace-top__lead hero-enter hero-enter--delay-2">
          Family stewardship with clear boundaries. Walis follow progress and
          coordinate the supervised sit-down &mdash;{" "}
          <strong>no wali can click accept or decline for the seeker.</strong>
        </p>
        <div className="workspace-rail-wrap hero-enter hero-enter--delay-2">
          <JourneyRail mode="workspace" activeStage="05" />
        </div>
      </section>

      <section style={{ paddingBottom: 72 }}>
        <StageReveal>
          <AuthGateCard onAuthChange={loadState} />
          <div className="workspace-grid">
            <div className="workspace-card">
              <h2 className="workspace-card__title">Ward progress projection</h2>
              <p className="workspace-card__copy">
                Private decline reasons, legal names of the counterparty, and
                held message bodies are excluded from this projection.
              </p>

              <ul className="state-ledger">
                <li>
                  <span>Proposal state</span>
                  <span className="status-chip">
                    {proposal ? proposal.status : NASEEB_STATUS.LOCKED_NO_WALI}
                  </span>
                </li>
                <li>
                  <span>Match thread stage</span>
                  <span className="status-chip tabular-nums">
                    {thread ? `Stage ${thread.stage} · ${thread.status}` : "awaiting_match"}
                  </span>
                </li>
                <li>
                  <span>Pair approval check</span>
                  <span className="status-chip">
                    {proposal?.pairUstadhApproved && proposal?.pairUstadhahApproved
                      ? "pair_approved"
                      : NASEEB_STATUS.PENDING_PAIR_APPROVAL}
                  </span>
                </li>
              </ul>

              {proposal && (
                <div className="workspace-actions">
                  <button
                    type="button"
                    className="cta"
                    disabled={busy}
                    onClick={() => requestAction("cooling_off")}
                  >
                    Request 7-day rest
                  </button>
                  <button
                    type="button"
                    className="cta cta--ghost"
                    disabled={busy}
                    onClick={() => requestAction("close_respectful")}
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
                <Link href="/closure" className="cta cta--ghost cta--sm">
                  Open Closure View
                </Link>
              </div>
            </div>

            <aside
              className="workspace-card workspace-card--dark"
              aria-label="Boundary note"
            >
              <p className="workspace-card__label">Boundary note</p>
              <p className="workspace-card__copy">
                Religious governance rules remain subject to qualified
                scholar-board review. Consent is collected separately from each
                seeker.
              </p>
            </aside>
          </div>

          <DemoFailureDrawer onActionComplete={loadState} />
        </StageReveal>
      </section>
    </div>
  );
}
