"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { JourneyRail } from "@/components/JourneyRail";
import { StageReveal } from "@/components/StageReveal";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { NASEEB_STATUS } from "@/lib/states";

interface WorkspaceProposal {
  id: string;
  proposerId: string;
  recipientId: string;
  status: string;
  pairUstadhApproved: boolean;
  pairUstadhahApproved: boolean;
  proposerAcceptedAt: string | null;
  recipientAcceptedAt: string | null;
}

interface WorkspaceThread {
  id: string;
  proposalId: string;
  stage: number;
  status: string;
  coolingOffUntil: string | null;
  answeredQuestionsCount: number;
}

interface WorkspaceMessage {
  id: string;
  threadId: string;
  senderId: string;
  visibleBody: string | null;
  moderationStatus: string;
  dailySeq: number;
}

interface SeekerWorkspaceData {
  actor: { id: string; role: string };
  roleLabel: string;
  expectedScholarRole: string;
  assignedScholarAlias: string | null;
  hasVerifiedWali: boolean;
  gatedStatus: string;
  profile: {
    id: string;
    role: string;
    displayAlias: string;
    gender: string | null;
    neighborhood: string | null;
    city: string;
    verificationStatus: string;
    identityVerificationStatus: string;
    courseCompletedAt: string | null;
    pledgeAcceptedAt: string | null;
    preparationMethod: string | null;
    preparationVerifiedAt: string | null;
    interviewStatus: string;
  };
  waliLink: {
    id: string;
    relationship: string;
    status: string;
  } | null;
  onboarding: {
    completedSteps: number;
    totalSteps: number;
  };
  proposals: WorkspaceProposal[];
  threads: WorkspaceThread[];
  messages: WorkspaceMessage[];
}

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function SeekerPage() {
  const router = useRouter();
  const [data, setData] = useState<SeekerWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [declineNote, setDeclineNote] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadWorkspace = useCallback(async () => {
    const res = await fetch("/api/workspace", { cache: "no-store" });
    if (res.status === 401) {
      setAuthError("Please sign in to view your Seeker Workspace.");
      setData(null);
      return;
    }
    if (!res.ok) {
      setAuthError("Could not load workspace data.");
      return;
    }
    const json = (await res.json()) as SeekerWorkspaceData;
    setData(json);
    setAuthError(null);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/workspace", { cache: "no-store" })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          setAuthError("Please sign in to view your Seeker Workspace.");
          return;
        }
        if (!res.ok) {
          setAuthError("Could not load workspace data.");
          return;
        }
        setData((await res.json()) as SeekerWorkspaceData);
      })
      .catch(() => {
        if (active) setAuthError("Network error while loading workspace.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSignOut() {
    const supabase = getSupabaseBrowserClient();
    if (supabase) await supabase.auth.signOut();
    await fetch("/api/auth/signout", { method: "POST" });
    router.push("/auth");
    router.refresh();
  }

  const proposal = data?.proposals[0] ?? null;
  const thread = proposal
    ? (data?.threads.find((t) => t.proposalId === proposal.id) ?? null)
    : null;
  const messages = thread
    ? (data?.messages.filter((m) => m.threadId === thread.id) ?? [])
    : [];

  async function decide(action: "accept" | "decline") {
    if (!proposal) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/proposals/${proposal.id}/decision`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey(`seeker-${action}`),
        },
        body: JSON.stringify({
          action,
          privateDeclineReason: action === "decline" ? declineNote : undefined,
        }),
      });
      const json = (await res.json()) as { error?: { code: string; message: string } };
      setFeedback(
        res.ok
          ? action === "accept"
            ? "Your consent is recorded. Guided talk opens once both seekers consent."
            : "Proposal respectfully declined. Any private note is visible only to scholars."
          : `${res.status} ${json.error?.code ?? "ERROR"}: ${json.error?.message ?? "Action denied."}`,
      );
      await loadWorkspace();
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
          `Message processed: ${json.policyDecision}${(json.reasonCodes ?? []).length ? ` (${json.reasonCodes?.join(", ")})` : ""}`,
        );
        setDraft("");
      } else {
        setFeedback(
          `${res.status} ${json.error?.code ?? "ERROR"}: ${json.error?.message ?? "Blocked."}`,
        );
      }
      await loadWorkspace();
    } finally {
      setBusy(false);
    }
  }

  const isProposer = Boolean(proposal && data && proposal.proposerId === data.actor.id);
  const myConsentRecorded = proposal
    ? isProposer
      ? Boolean(proposal.proposerAcceptedAt)
      : Boolean(proposal.recipientAcceptedAt)
    : false;

  return (
    <div className="wrap">
      <section className="workspace-top">
        <div className="workspace-top__row">
          <div>
            <p className="eyebrow tabular-nums hero-enter">
              Naseeb &middot; {data?.roleLabel ?? "Seeker"} Workspace
            </p>
            <h1 className="workspace-top__heading hero-enter hero-enter--delay-1">
              {data?.profile.displayAlias
                ? `Welcome, ${data.profile.displayAlias}`
                : "Seeker Workspace"}
            </h1>
            <p className="lead workspace-top__lead hero-enter hero-enter--delay-2">
              Separate private consent at every step. No wali can click for you,
              and every guided answer is monitored &mdash;{" "}
              <strong>your ustadh can read this.</strong>
            </p>
          </div>
          {data && (
            <button type="button" className="cta cta--ghost cta--sm" onClick={handleSignOut}>
              Sign out
            </button>
          )}
        </div>
        <div className="workspace-rail-wrap hero-enter hero-enter--delay-2">
          <JourneyRail mode="workspace" activeStage="03" />
        </div>
      </section>

      <section style={{ paddingBottom: 72 }}>
        <StageReveal>
          {loading && (
            <div className="workspace-card">
              <p className="eyebrow">Loading your workspace...</p>
            </div>
          )}

          {!loading && authError && (
            <div className="workspace-card">
              <h2 className="workspace-card__title">Sign in required</h2>
              <p className="workspace-card__copy">{authError}</p>
              <div className="workspace-actions">
                <Link href="/auth?next=/seeker" className="cta">
                  Sign in or create account
                </Link>
              </div>
            </div>
          )}

          {!loading && data && (
            <div className="workspace-grid">
              <div style={{ display: "grid", gap: 20 }}>
                <div className="workspace-card">
                  <div className="workspace-card__head">
                    <h2 className="workspace-card__title" style={{ marginBottom: 0 }}>
                      Your readiness &amp; wali status
                    </h2>
                    <span className="status-chip">{data.gatedStatus}</span>
                  </div>
                  <p className="workspace-card__copy">
                    Role: <strong>{data.roleLabel}</strong>
                    {data.profile.neighborhood ? ` · ${data.profile.neighborhood}, ${data.profile.city}` : ""}
                    {" · "}Assigned desk:{" "}
                    <strong>
                      {data.assignedScholarAlias ?? `Pending (${data.expectedScholarRole})`}
                    </strong>
                  </p>

                  <ul className="state-ledger">
                    <li>
                      <span>Stage 02 preparation</span>
                      <span className="status-chip">
                        {data.profile.preparationVerifiedAt
                          ? `verified · ${data.profile.preparationMethod}`
                          : "pending"}
                      </span>
                    </li>
                    <li>
                      <span>Onboarding profile</span>
                      <span className="status-chip tabular-nums">
                        {data.onboarding.completedSteps} / {data.onboarding.totalSteps} steps
                      </span>
                    </li>
                    <li>
                      <span>Identity verification (prototype)</span>
                      <span className="status-chip">
                        {data.profile.identityVerificationStatus}
                      </span>
                    </li>
                    <li>
                      <span>Wali link</span>
                      <span className="status-chip">
                        {data.hasVerifiedWali
                          ? "verified"
                          : data.waliLink
                            ? data.waliLink.status
                            : NASEEB_STATUS.LOCKED_NO_WALI}
                      </span>
                    </li>
                    <li>
                      <span>Scholar interview</span>
                      <span className="status-chip">{data.profile.interviewStatus}</span>
                    </li>
                  </ul>

                  <div className="workspace-actions">
                    <Link href="/prepare" className="cta cta--sm">
                      {data.profile.preparationVerifiedAt
                        ? "View preparation"
                        : "Verify preparation"}
                    </Link>
                    <Link href="/onboarding" className="cta cta--ghost cta--sm">
                      {data.onboarding.completedSteps < 5
                        ? "Continue onboarding"
                        : "Edit profile"}
                    </Link>
                    <Link href="/closure" className="cta cta--ghost cta--sm">
                      Pause &amp; closure
                    </Link>
                  </div>
                </div>

                <div className="workspace-card">
                  <h2 className="workspace-card__title">Active proposal &amp; guided talk</h2>
                  {!proposal ? (
                    <p className="workspace-card__copy">
                      No active proposal yet. Once your wali is verified, your
                      marriage preparation course is complete, and your scholar
                      interview approves readiness, a scholar pair can send one
                      thoughtful proposal at a time.
                    </p>
                  ) : (
                    <>
                      <ul className="state-ledger">
                        <li>
                          <span>Proposal status</span>
                          <span className="status-chip">{proposal.status}</span>
                        </li>
                        <li>
                          <span>Pair scholar approval</span>
                          <span className="status-chip tabular-nums">
                            U:{proposal.pairUstadhApproved ? "Y" : "N"} / A:{proposal.pairUstadhahApproved ? "Y" : "N"}
                          </span>
                        </li>
                        <li>
                          <span>Independent consent</span>
                          <span className="status-chip tabular-nums">
                            P:{proposal.proposerAcceptedAt ? "Y" : "N"} / R:{proposal.recipientAcceptedAt ? "Y" : "N"}
                          </span>
                        </li>
                        <li>
                          <span>Match thread</span>
                          <span className="status-chip tabular-nums">
                            {thread ? `Stage ${thread.stage} · ${thread.status}` : "not_open"}
                          </span>
                        </li>
                      </ul>

                      {proposal.status === "awaiting_response" && (
                        <div style={{ marginTop: 20, display: "grid", gap: 12 }}>
                          <input
                            type="text"
                            value={declineNote}
                            onChange={(e) => setDeclineNote(e.target.value)}
                            placeholder="Optional private decline reason (ustadh only)"
                            className="field__input"
                          />
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                            <button
                              type="button"
                              className="cta"
                              disabled={busy || myConsentRecorded}
                              onClick={() => decide("accept")}
                            >
                              {myConsentRecorded ? "Consent recorded" : "Accept proposal"}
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

                      {thread && proposal.status === "active" && (
                        <div className="guided-box">
                          <p className="eyebrow" style={{ marginBottom: 8 }}>
                            Guided answer &middot; max 300 chars
                          </p>
                          <textarea
                            rows={3}
                            maxLength={300}
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            placeholder="Share a respectful answer. Your ustadh can read this."
                            className="field__input"
                          />
                          <div className="guided-box__foot">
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
                                  <span>{m.visibleBody ?? "Held for scholar review"}</span>
                                  <span className="status-chip tabular-nums">
                                    #{m.dailySeq} &middot; {m.moderationStatus}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </>
                  )}

                  {feedback && (
                    <p className="notice" role="status" style={{ marginTop: 16 }}>
                      {feedback}
                    </p>
                  )}
                </div>
              </div>

              <aside className="workspace-card workspace-card--dark" aria-label="Upcoming stages">
                <p className="workspace-card__label">Upcoming milestones</p>
                <p className="workspace-card__copy">
                  Your dashboard shows only real saved data. The next chunks unlock:
                </p>
                <ul className="checklist-dark">
                  <li>Stage 02 &mdash; Marriage prep course &amp; quizzes (coming next)</li>
                  <li>Stage 04 &mdash; Interview scheduling with {data.expectedScholarRole}</li>
                  <li>Stage 06 &mdash; Curated question bank (3/day, 30/match)</li>
                  <li>Stage 07 &mdash; Wali escalation after 10 guided answers</li>
                </ul>
              </aside>
            </div>
          )}
        </StageReveal>
      </section>
    </div>
  );
}
