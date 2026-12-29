"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BrandLoader } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";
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

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function ClosurePage() {
  const [proposal, setProposal] = useState<SafeProposal | null>(null);
  const [thread, setThread] = useState<ThreadRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadState = useCallback(async () => {
    const res = await fetch("/api/proposals", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as {
      proposals: SafeProposal[];
      threads: ThreadRow[];
    };
    const latest = data.proposals[0] ?? null;
    setProposal(latest);
    setThread(
      latest ? (data.threads.find((t) => t.proposalId === latest.id) ?? null) : null,
    );
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/proposals", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { proposals: SafeProposal[]; threads: ThreadRow[] } | null) => {
        if (!active || !data) return;
        const latest = data.proposals[0] ?? null;
        setProposal(latest);
        setThread(
          latest ? (data.threads.find((t) => t.proposalId === latest.id) ?? null) : null,
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function applyOutcome(action: "cooling_off" | "close_respectful") {
    if (!proposal) return;
    setBusy(true);
    setFeedback(null);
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
        },
        body: JSON.stringify({ action, coolingOffUntil }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      setFeedback(
        res.ok
          ? action === "cooling_off"
            ? "7-day cooling-off pause recorded."
            : "Closed respectfully."
          : json.error?.message ?? "Blocked.",
      );
      await loadState();
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceShell
      roleLabel="Stage 08 · Pause & Closure"
      heading="Dignified closure"
      subtitle="Step back for a 7-day cooling-off rest or close an open proposal with dignity. Every outcome is logged."
      navItems={[
        { label: "Seeker Home", href: "/seeker" },
        { label: "Proposals", href: "/seeker/proposals" },
        { label: "Closure", href: "/closure" },
      ]}
      onSignOutRedirect="/auth"
    >
      {loading && <BrandLoader label="Loading closure state..." size="md" />}

      {!loading && (
        <div className="workspace-card">
          {!proposal && (
            <>
              <h2 className="workspace-card__title">No active proposals to close</h2>
              <p className="workspace-card__copy">
                When you have an active proposal or thread, pause and respectful
                closure options appear here.
              </p>
              <div className="workspace-actions">
                <Link href="/seeker" className="cta cta--ghost cta--sm">
                  Return to my journey
                </Link>
              </div>
            </>
          )}

          {proposal && (
            <>
              <ul className="state-ledger" style={{ marginTop: 0 }}>
                <li>
                  <span>Proposal state</span>
                  <span className="status-chip">{proposal.status}</span>
                </li>
                <li>
                  <span>7-day rest status</span>
                  <span className="status-chip">
                    {thread?.coolingOffUntil ? NASEEB_STATUS.COOLING_OFF_7D : "not_paused"}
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

              {proposal.status !== "closed_respectful" && (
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
                <p className="notice" role="status" style={{ marginTop: 16 }}>
                  {feedback}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </WorkspaceShell>
  );
}
