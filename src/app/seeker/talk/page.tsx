"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BrandLoader } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";

interface ThreadItem {
  id: string;
  proposalId: string;
  stage: number;
  status: string;
  answeredQuestionsCount: number;
}

interface MessageItem {
  id: string;
  threadId: string;
  senderId: string;
  visibleBody: string | null;
  moderationStatus: string;
  dailySeq: number;
}

interface WorkspaceData {
  roleLabel: string;
  proposals: Array<{ id: string; status: string }>;
  threads: ThreadItem[];
  messages: MessageItem[];
}

const SEEKER_NAV = [
  { label: "Home", href: "/seeker" },
  { label: "Prepare", href: "/prepare" },
  { label: "Profile", href: "/onboarding" },
  { label: "Proposals", href: "/seeker/proposals" },
  { label: "Talk", href: "/seeker/talk" },
] as const;

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function SeekerTalkPage() {
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/workspace", { cache: "no-store" });
    if (res.ok) setData((await res.json()) as WorkspaceData);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/workspace", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: WorkspaceData | null) => {
        if (active && json) setData(json);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const activeThread = data?.threads[0] ?? null;
  const messages = activeThread
    ? (data?.messages.filter((m) => m.threadId === activeThread.id) ?? [])
    : [];

  async function sendAnswer() {
    if (!activeThread) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/threads/${activeThread.id}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey("seeker-msg"),
        },
        body: JSON.stringify({ body: draft }),
      });
      const json = (await res.json()) as {
        policyDecision?: string;
        error?: { message: string };
      };
      if (res.ok) {
        setFeedback(`Message processed: ${json.policyDecision}.`);
        setDraft("");
        await load();
      } else {
        setFeedback(json.error?.message ?? "Could not send message.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceShell
      roleLabel={data?.roleLabel ?? "Seeker Workspace"}
      heading="Guided Talk"
      subtitle="Structured, respectful answers supervised by your scholar desk — no open chat or contact sharing."
      navItems={SEEKER_NAV}
      onSignOutRedirect="/auth/seeker"
    >
      {loading && <BrandLoader label="Loading conversation..." size="md" />}

      {!loading && !activeThread && (
        <div className="workspace-card">
          <h2 className="workspace-card__title">No active conversation yet</h2>
          <p className="workspace-card__copy">
            Guided talk opens gently once a scholar-approved proposal is
            accepted by both seekers and both walis are verified. The curated
            question bank (3/day, 30/match, 21-day window) is an upcoming feature.
          </p>
          <div className="workspace-actions">
            <Link href="/seeker/proposals" className="cta cta--ghost cta--sm">
              Check proposals
            </Link>
          </div>
        </div>
      )}

      {!loading && activeThread && (
        <div className="workspace-card">
          <div className="workspace-card__head">
            <h2 className="workspace-card__title" style={{ marginBottom: 0 }}>
              Active thread &middot; Stage 0{activeThread.stage}
            </h2>
            <span className="status-chip">{activeThread.status}</span>
          </div>
          <p className="workspace-card__copy">
            Reminder: <strong>Your ustadh can read this conversation.</strong>{" "}
            Phone numbers, handles, and external links are automatically held or
            redacted.
          </p>

          {messages.length > 0 && (
            <ul className="state-ledger" style={{ marginTop: 18 }}>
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

          <div className="guided-box">
            <label className="field" htmlFor="guided-answer-box">
              <span className="field__label">Write a respectful answer (max 300 chars)</span>
              <textarea
                id="guided-answer-box"
                name="body"
                rows={3}
                maxLength={300}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Share clearly and kindly. Your ustadh can read this."
                className="field__input"
              />
            </label>
            <div className="guided-box__foot">
              <span className="tabular-nums" style={{ fontSize: 12, color: "var(--color-ink-muted)" }}>
                {draft.length} / 300
              </span>
              <button
                type="button"
                className="cta cta--sm"
                disabled={busy || !draft.trim()}
                onClick={sendAnswer}
              >
                Send answer
              </button>
            </div>
          </div>

          {feedback && (
            <p className="notice" role="status" style={{ marginTop: 16 }}>
              {feedback}
            </p>
          )}
        </div>
      )}
    </WorkspaceShell>
  );
}
