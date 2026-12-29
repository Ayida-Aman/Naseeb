"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { JourneyRail } from "@/components/JourneyRail";
import { StageReveal } from "@/components/StageReveal";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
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
  latestHash: string | null;
  valid: boolean;
}

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function ClosurePage() {
  const router = useRouter();
  const [proposal, setProposal] = useState<SafeProposal | null>(null);
  const [thread, setThread] = useState<ThreadRow | null>(null);
  const [audit, setAudit] = useState<AuditSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadState = useCallback(async () => {
    const res = await fetch("/api/proposals", { cache: "no-store" });
    if (res.status === 401) {
      setAuthError("Please sign in to manage pause or respectful closure.");
      return;
    }
    if (!res.ok) return;
    const data = (await res.json()) as {
      proposals: SafeProposal[];
      threads: ThreadRow[];
      audit: AuditSummary;
    };
    const latest = data.proposals[0] ?? null;
    setProposal(latest);
    setThread(
      latest ? (data.threads.find((t) => t.proposalId === latest.id) ?? null) : null,
    );
    setAudit(data.audit);
    setAuthError(null);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/proposals", { cache: "no-store" })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          setAuthError("Please sign in to manage pause or respectful closure.");
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as {
          proposals: SafeProposal[];
          threads: ThreadRow[];
          audit: AuditSummary;
        };
        const latest = data.proposals[0] ?? null;
        setProposal(latest);
        setThread(
          latest ? (data.threads.find((t) => t.proposalId === latest.id) ?? null) : null,
        );
        setAudit(data.audit);
      })
      .catch(() => {})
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
      const json = (await res.json()) as { error?: { code: string; message: string } };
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

  async function handleSignOut() {
    const supabase = getSupabaseBrowserClient();
    if (supabase) await supabase.auth.signOut();
    await fetch("/api/auth/signout", { method: "POST" });
    router.push("/auth");
    router.refresh();
  }

  return (
    <div className="wrap">
      <section className="workspace-top">
        <div className="workspace-top__row">
          <div>
            <p className="eyebrow tabular-nums hero-enter">
              Naseeb &middot; Stage 08 Workspace
            </p>
            <h1 className="workspace-top__heading hero-enter hero-enter--delay-1">
              Closure Workspace
            </h1>
            <p className="lead workspace-top__lead hero-enter hero-enter--delay-2">
              One match moves forward or closes with dignity. Every outcome is
              recorded in the append-only audit chain, with a quiet 7-day rest
              before re-entering the queue.
            </p>
          </div>
          {!authError && (
            <button type="button" className="cta cta--ghost cta--sm" onClick={handleSignOut}>
              Sign out
            </button>
          )}
        </div>
        <div className="workspace-rail-wrap hero-enter hero-enter--delay-2">
          <JourneyRail mode="workspace" activeStage="08" />
        </div>
      </section>

      <section style={{ paddingBottom: 72 }}>
        <StageReveal>
          {loading && (
            <div className="workspace-card">
              <p className="eyebrow">Loading closure state...</p>
            </div>
          )}

          {!loading && authError && (
            <div className="workspace-card">
              <h2 className="workspace-card__title">Sign in required</h2>
              <p className="workspace-card__copy">{authError}</p>
              <div className="workspace-actions">
                <Link href="/auth?next=/closure" className="cta">Sign in</Link>
              </div>
            </div>
          )}

          {!loading && !authError && (
            <div className="workspace-grid">
              <div className="workspace-card">
                <h2 className="workspace-card__title">Pause &amp; closure controls</h2>
                <p className="workspace-card__copy">
                  <code>{NASEEB_STATUS.CLOSED_RESPECTFUL}</code> is terminal.{" "}
                  <code>{NASEEB_STATUS.COOLING_OFF_7D}</code> requires a future ISO timestamp.
                </p>

                <ul className="state-ledger">
                  <li>
                    <span>Proposal state</span>
                    <span className="status-chip">{proposal ? proposal.status : "none_active"}</span>
                  </li>
                  <li>
                    <span className="tabular-nums">7-day pause status</span>
                    <span className="status-chip tabular-nums">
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

                {proposal && proposal.status !== "closed_respectful" && (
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

                <div className="workspace-actions">
                  <Link href="/" className="cta cta--ghost cta--sm">Back to overview</Link>
                  <Link href="/seeker" className="cta cta--ghost cta--sm">Open Seeker View</Link>
                </div>
              </div>

              <aside className="workspace-card workspace-card--dark" aria-label="Audit status">
                <p className="workspace-card__label">Audit verification</p>
                <p className="workspace-card__copy tabular-nums">
                  Logged events (oversight): <strong>{audit?.count ?? 0}</strong>
                  <br />
                  Chain valid: <strong>{audit?.valid ? "YES" : "Pending"}</strong>
                </p>
              </aside>
            </div>
          )}
        </StageReveal>
      </section>
    </div>
  );
}
