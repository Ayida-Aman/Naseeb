"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AuthGateCard } from "@/components/AuthGateCard";
import { DemoFailureDrawer } from "@/components/DemoFailureDrawer";
import { JourneyRail } from "@/components/JourneyRail";
import { StageReveal } from "@/components/StageReveal";
import { NASEEB_STATUS } from "@/lib/states";

interface OwnProfile {
  id: string;
  role: string;
  displayAlias: string;
  verificationStatus: string;
  waliId: string | null;
  hasVerifiedWali: boolean;
  gatedStatus: string;
}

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
  coolingOffUntil: string | null;
}

interface SafeMessage {
  id: string;
  threadId: string;
  senderId: string;
  visibleBody: string | null;
  moderationStatus: string;
  dailySeq: number;
}

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function SeekerPage() {
  const [proposal, setProposal] = useState<SafeProposal | null>(null);
  const [thread, setThread] = useState<ThreadRow | null>(null);
  const [messages, setMessages] = useState<SafeMessage[]>([]);
  const [profile, setProfile] = useState<OwnProfile | null>(null);
  const [aliasInput, setAliasInput] = useState("");
  const [waliInput, setWaliInput] = useState("");
  const [persistence, setPersistence] = useState<string>("loading");
  const [draft, setDraft] = useState("");
  const [declineNote, setDeclineNote] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadState = useCallback(async () => {
    const [propRes, profRes] = await Promise.all([
      fetch("/api/proposals", {
        headers: {
          "x-naseeb-actor-id": "seeker-2",
          "x-naseeb-actor-role": "seeker",
        },
        cache: "no-store",
      }),
      fetch("/api/profile", {
        headers: {
          "x-naseeb-actor-id": "seeker-2",
          "x-naseeb-actor-role": "seeker",
        },
        cache: "no-store",
      }),
    ]);

    if (propRes.ok) {
      const data = (await propRes.json()) as {
        persistence?: string;
        proposals: SafeProposal[];
        threads: ThreadRow[];
        messages: SafeMessage[];
      };
      setPersistence(data.persistence ?? "non-persistent-demo");
      const latestProposal = data.proposals[data.proposals.length - 1] ?? null;
      setProposal(latestProposal);
      const latestThread = latestProposal
        ? (data.threads.find((t) => t.proposalId === latestProposal.id) ?? null)
        : null;
      setThread(latestThread);
      setMessages(
        latestThread
          ? data.messages.filter((m) => m.threadId === latestThread.id)
          : [],
      );
    }

    if (profRes.ok) {
      const pData = (await profRes.json()) as { profile: OwnProfile };
      setProfile(pData.profile);
      setAliasInput(pData.profile.displayAlias);
      setWaliInput(pData.profile.waliId ?? "");
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/proposals", {
        headers: {
          "x-naseeb-actor-id": "seeker-2",
          "x-naseeb-actor-role": "seeker",
        },
        cache: "no-store",
      }).then((res) => (res.ok ? res.json() : null)),
      fetch("/api/profile", {
        headers: {
          "x-naseeb-actor-id": "seeker-2",
          "x-naseeb-actor-role": "seeker",
        },
        cache: "no-store",
      }).then((res) => (res.ok ? res.json() : null)),
    ])
      .then(([data, pData]) => {
        if (!active) return;
        if (data) {
          const typed = data as {
            persistence?: string;
            proposals: SafeProposal[];
            threads: ThreadRow[];
            messages: SafeMessage[];
          };
          setPersistence(typed.persistence ?? "non-persistent-demo");
          const latestProposal =
            typed.proposals[typed.proposals.length - 1] ?? null;
          setProposal(latestProposal);
          const latestThread = latestProposal
            ? (typed.threads.find((t) => t.proposalId === latestProposal.id) ??
              null)
            : null;
          setThread(latestThread);
          setMessages(
            latestThread
              ? typed.messages.filter((m) => m.threadId === latestThread.id)
              : [],
          );
        }
        if (pData) {
          const typedP = pData as { profile: OwnProfile };
          setProfile(typedP.profile);
          setAliasInput(typedP.profile.displayAlias);
          setWaliInput(typedP.profile.waliId ?? "");
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  async function saveOnboarding() {
    setBusy(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey("seeker-profile"),
          "x-naseeb-actor-id": "seeker-2",
          "x-naseeb-actor-role": "seeker",
        },
        body: JSON.stringify({
          displayAlias: aliasInput,
          waliId: waliInput.trim() ? waliInput.trim() : null,
        }),
      });
      const json = (await res.json()) as {
        profile?: OwnProfile;
        error?: { code: string; message: string };
      };
      setFeedback(
        res.ok
          ? `Profile saved (gated status: ${json.profile?.gatedStatus ?? NASEEB_STATUS.LOCKED_NO_WALI}).`
          : `${res.status} ${json.error?.code ?? "ERROR"}: ${json.error?.message ?? "Update failed."}`,
      );
      await loadState();
    } finally {
      setBusy(false);
    }
  }

  async function decide(action: "accept" | "decline") {
    if (!proposal) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/proposals/${proposal.id}/decision`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey(`seeker-${action}`),
          "x-naseeb-actor-id": "seeker-2",
          "x-naseeb-actor-role": "seeker",
        },
        body: JSON.stringify({
          action,
          privateDeclineReason: action === "decline" ? declineNote : undefined,
        }),
      });
      const json = (await res.json()) as {
        error?: { code: string; message: string };
      };
      setFeedback(
        res.ok
          ? action === "accept"
            ? "Proposal accepted. Guided talk thread is now open."
            : "Proposal respectfully declined. Any private reason goes to the ustadh only."
          : `${res.status} ${json.error?.code ?? "ERROR"}: ${json.error?.message ?? "Request denied."}`,
      );
      await loadState();
    } finally {
      setBusy(false);
    }
  }

  async function sendGuidedAnswer() {
    if (!thread) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/threads/${thread.id}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey("seeker-msg"),
          "x-naseeb-actor-id": "seeker-2",
          "x-naseeb-actor-role": "seeker",
        },
        body: JSON.stringify({ body: draft }),
      });
      const json = (await res.json()) as {
        policyDecision?: string;
        reasonCodes?: string[];
        error?: { code: string; message: string };
      };
      if (res.ok) {
        setFeedback(
          `Policy outcome: ${json.policyDecision}${(json.reasonCodes ?? []).length ? ` (${json.reasonCodes?.join(", ")})` : ""}`,
        );
        setDraft("");
      } else {
        setFeedback(
          `${res.status} ${json.error?.code ?? "ERROR"}: ${json.error?.message ?? "Blocked."}`,
        );
      }
      await loadState();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap">
      <section className="workspace-top">
        <p className="eyebrow tabular-nums hero-enter">
          Naseeb &middot; Stage 02 Workspace
        </p>
        <h1 className="workspace-top__heading hero-enter hero-enter--delay-1">
          Seeker Workspace
        </h1>
        <p className="lead workspace-top__lead hero-enter hero-enter--delay-2">
          Separate private consent at every step. No wali can click for you, and
          every guided answer is monitored &mdash;{" "}
          <strong>your ustadh can read this.</strong>
        </p>
        <div className="workspace-rail-wrap hero-enter hero-enter--delay-2">
          <JourneyRail mode="workspace" activeStage="02" />
        </div>
      </section>

      <section style={{ paddingBottom: 72 }}>
        <StageReveal>
          <AuthGateCard onAuthChange={loadState} />

          <div
            className="workspace-card"
            style={{ marginBottom: 20 }}
            aria-label="Seeker onboarding and wali link"
          >
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                marginBottom: 12,
              }}
            >
              <h2 className="workspace-card__title" style={{ marginBottom: 0 }}>
                Onboarding &amp; wali link
              </h2>
              <span className="status-chip">
                {profile?.gatedStatus ?? NASEEB_STATUS.LOCKED_NO_WALI}
              </span>
            </div>
            <p className="workspace-card__copy">
              Store mode:{" "}
              <strong>
                {persistence === "supabase"
                  ? "Supabase Postgres"
                  : "Non-persistent demo"}
              </strong>
              . Role and verification status are scholar-governed and cannot be
              changed from this form.
            </p>
            <div
              style={{
                marginTop: 14,
                display: "flex",
                flexWrap: "wrap",
                gap: 10,
                alignItems: "center",
              }}
            >
              <input
                type="text"
                value={aliasInput}
                onChange={(e) => setAliasInput(e.target.value)}
                placeholder="Display alias"
                aria-label="Display alias"
                style={{
                  flex: "1 1 200px",
                  padding: "10px 12px",
                  borderRadius: 12,
                  border: "1px solid var(--border-strong)",
                  fontFamily: "var(--font-sans)",
                  fontSize: 14,
                }}
              />
              <input
                type="text"
                value={waliInput}
                onChange={(e) => setWaliInput(e.target.value)}
                placeholder="Wali profile ID (e.g. wali-2)"
                aria-label="Wali profile ID"
                style={{
                  flex: "1 1 220px",
                  padding: "10px 12px",
                  borderRadius: 12,
                  border: "1px solid var(--border-strong)",
                  fontFamily: "var(--font-sans)",
                  fontSize: 14,
                }}
              />
              <button
                type="button"
                className="cta cta--sm"
                disabled={busy}
                onClick={saveOnboarding}
              >
                Save onboarding
              </button>
            </div>
          </div>

          <div className="workspace-grid">
            <div className="workspace-card">
              <h2 className="workspace-card__title">Active proposal &amp; guided talk</h2>
              <p className="workspace-card__copy">
                Zero swipe feeds, zero match percentages. One active proposal at
                a time with a fresh <code>Idempotency-Key</code> on every action.
              </p>

              <ul className="state-ledger">
                <li>
                  <span>Proposal status</span>
                  <span className="status-chip">
                    {proposal ? proposal.status : NASEEB_STATUS.LOCKED_NO_WALI}
                  </span>
                </li>
                <li>
                  <span>Pair scholar approval</span>
                  <span className="status-chip tabular-nums">
                    {proposal
                      ? `U:${proposal.pairUstadhApproved ? "Y" : "N"} / A:${proposal.pairUstadhahApproved ? "Y" : "N"}`
                      : NASEEB_STATUS.PENDING_PAIR_APPROVAL}
                  </span>
                </li>
                <li>
                  <span>Thread status</span>
                  <span className="status-chip tabular-nums">
                    {thread ? `Stage ${thread.stage} · ${thread.status}` : "not_open"}
                  </span>
                </li>
              </ul>

              {proposal && (
                <div style={{ marginTop: 20, display: "grid", gap: 12 }}>
                  <input
                    type="text"
                    value={declineNote}
                    onChange={(e) => setDeclineNote(e.target.value)}
                    placeholder="Optional private decline reason (ustadh only)"
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: 12,
                      border: "1px solid var(--border-strong)",
                      fontFamily: "var(--font-sans)",
                      fontSize: 14,
                    }}
                  />
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                    <button
                      type="button"
                      className="cta"
                      disabled={busy}
                      onClick={() => decide("accept")}
                    >
                      Accept proposal
                    </button>
                    <button
                      type="button"
                      className="cta cta--ghost"
                      disabled={busy}
                      onClick={() => decide("decline")}
                    >
                      Decline respectfully
                    </button>
                  </div>
                </div>
              )}

              {thread && (
                <div
                  style={{
                    marginTop: 24,
                    paddingTop: 20,
                    borderTop: "1px solid var(--border-hairline)",
                  }}
                >
                  <p className="eyebrow" style={{ marginBottom: 8 }}>
                    Guided answer &middot; max 300 chars
                  </p>
                  <textarea
                    rows={3}
                    maxLength={300}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Share a respectful answer. Your ustadh can read this."
                    style={{
                      width: "100%",
                      padding: "12px 14px",
                      borderRadius: 14,
                      border: "1px solid var(--border-strong)",
                      fontFamily: "var(--font-sans)",
                      fontSize: 14,
                      resize: "vertical",
                    }}
                  />
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginTop: 10,
                    }}
                  >
                    <span className="tabular-nums" style={{ fontSize: 12, color: "var(--color-ink-muted)" }}>
                      {draft.length} / 300
                    </span>
                    <button
                      type="button"
                      className="cta cta--sm"
                      disabled={busy || !draft.trim()}
                      onClick={sendGuidedAnswer}
                    >
                      Send guided answer
                    </button>
                  </div>

                  {messages.length > 0 && (
                    <ul className="state-ledger" style={{ marginTop: 16 }}>
                      {messages.map((m) => (
                        <li key={m.id}>
                          <span>
                            {m.visibleBody ?? "Held for scholar review"}
                          </span>
                          <span className="status-chip tabular-nums">
                            #{m.dailySeq} &middot; {m.moderationStatus}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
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
                <Link href="/scholar" className="cta cta--ghost cta--sm">
                  Go to Scholar Desk
                </Link>
                <Link href="/wali" className="cta cta--ghost cta--sm">
                  Preview Wali View
                </Link>
              </div>
            </div>

            <aside
              className="workspace-card workspace-card--dark"
              aria-label="Consent reminder"
            >
              <p className="workspace-card__label">Privacy &amp; consent</p>
              <p className="workspace-card__copy">
                Decline reasons remain private to the ustadh pair. Obfuscated
                phones, handles, and off-platform links are held automatically
                for review.
              </p>
            </aside>
          </div>

          <DemoFailureDrawer onActionComplete={loadState} />
        </StageReveal>
      </section>
    </div>
  );
}
