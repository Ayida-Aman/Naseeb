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
  proposerId: string;
  recipientId: string;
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

interface AuditSummary {
  count: number;
  latestHash: string;
  valid: boolean;
}

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function ScholarPage() {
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

  async function initiateProposal() {
    setBusy(true);
    try {
      const res = await fetch("/api/proposals", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey("scholar-create"),
          "x-naseeb-actor-id": "ustadh-1",
          "x-naseeb-actor-role": "ustadh",
        },
        body: JSON.stringify({
          proposerId: "seeker-1",
          recipientId: "seeker-2",
        }),
      });
      const json = (await res.json()) as {
        error?: { code: string; message: string };
      };
      setFeedback(
        res.ok
          ? "Proposal created (72h window, awaiting both ustadh & ustadhah)."
          : `${res.status} ${json.error?.code ?? "ERROR"}: ${json.error?.message ?? "Conflict."}`,
      );
      await loadState();
    } finally {
      setBusy(false);
    }
  }

  async function scholarAction(
    role: "ustadh" | "ustadhah",
    action: "approve_ustadh" | "approve_ustadhah" | "hold_for_review",
  ) {
    if (!proposal) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/proposals/${proposal.id}/decision`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey(`scholar-${action}`),
          "x-naseeb-actor-id": role === "ustadh" ? "ustadh-1" : "ustadhah-1",
          "x-naseeb-actor-role": role,
        },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json()) as {
        error?: { code: string; message: string };
      };
      setFeedback(
        res.ok
          ? `Action recorded: ${action}.`
          : `${res.status} ${json.error?.code ?? "ERROR"}: ${json.error?.message ?? "Denied."}`,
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
          Naseeb &middot; Stage 03 Workspace
        </p>
        <h1 className="workspace-top__heading hero-enter hero-enter--delay-1">
          Scholar Pair Desk
        </h1>
        <p className="lead workspace-top__lead hero-enter hero-enter--delay-2">
          Software suggests; only a scholar pair proposes. Both ustadh and
          ustadhah must approve before a proposal reaches a seeker &mdash; zero
          match percentages, ever.
        </p>
        <div className="workspace-rail-wrap hero-enter hero-enter--delay-2">
          <JourneyRail mode="workspace" activeStage="03" />
        </div>
      </section>

      <section style={{ paddingBottom: 72 }}>
        <StageReveal>
          <AuthGateCard onAuthChange={loadState} />
          <div className="workspace-grid">
            <div className="workspace-card">
              <h2 className="workspace-card__title">Pair approval controls</h2>
              <p className="workspace-card__copy">
                Create one active proposal, approve separately as ustadh and
                ustadhah, or hold for review.
              </p>

              <ul className="state-ledger">
                <li>
                  <span>Proposal status</span>
                  <span className="status-chip">
                    {proposal ? proposal.status : "none_active"}
                  </span>
                </li>
                <li>
                  <span>Ustadh / Ustadhah approvals</span>
                  <span className="status-chip tabular-nums">
                    {proposal
                      ? `${proposal.pairUstadhApproved ? "Ustadh OK" : "Ustadh pending"} · ${proposal.pairUstadhahApproved ? "Ustadhah OK" : "Ustadhah pending"}`
                      : NASEEB_STATUS.PENDING_PAIR_APPROVAL}
                  </span>
                </li>
                <li>
                  <span>Thread status</span>
                  <span className="status-chip tabular-nums">
                    {thread ? `Stage ${thread.stage} · ${thread.status}` : NASEEB_STATUS.HELD_FOR_REVIEW}
                  </span>
                </li>
              </ul>

              <div className="workspace-actions">
                <button
                  type="button"
                  className="cta"
                  disabled={busy}
                  onClick={initiateProposal}
                >
                  Propose Seeker 1 &amp; 2
                </button>
                {proposal && (
                  <>
                    <button
                      type="button"
                      className="cta cta--ghost cta--sm"
                      disabled={busy}
                      onClick={() => scholarAction("ustadh", "approve_ustadh")}
                    >
                      Approve as Ustadh
                    </button>
                    <button
                      type="button"
                      className="cta cta--ghost cta--sm"
                      disabled={busy}
                      onClick={() => scholarAction("ustadhah", "approve_ustadhah")}
                    >
                      Approve as Ustadhah
                    </button>
                    <button
                      type="button"
                      className="cta cta--ghost cta--sm"
                      disabled={busy}
                      onClick={() => scholarAction("ustadh", "hold_for_review")}
                    >
                      Hold for review
                    </button>
                  </>
                )}
              </div>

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
                <Link href="/seeker" className="cta cta--ghost cta--sm">
                  Open Seeker View
                </Link>
                <Link href="/closure" className="cta cta--ghost cta--sm">
                  Open Closure View
                </Link>
              </div>
            </div>

            <aside
              className="workspace-card workspace-card--dark"
              aria-label="Audit chain status"
            >
              <p className="workspace-card__label">Audit chain integrity</p>
              <p className="workspace-card__copy tabular-nums">
                Events recorded: <strong>{audit?.count ?? 0}</strong>
                <br />
                Chain valid:{" "}
                <strong>{audit?.valid ? "YES (verified)" : "Pending"}</strong>
                <br />
                Head hash:{" "}
                <code style={{ fontSize: 11 }}>
                  {audit ? `${audit.latestHash.slice(0, 12)}...` : "000000000000..."}
                </code>
              </p>
            </aside>
          </div>

          <DemoFailureDrawer onActionComplete={loadState} />
        </StageReveal>
      </section>
    </div>
  );
}
