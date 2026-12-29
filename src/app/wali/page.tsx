"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { JourneyRail } from "@/components/JourneyRail";
import { StageReveal } from "@/components/StageReveal";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

interface WardOverview {
  ward_id: string;
  ward_alias: string;
  ward_verification_status: string;
  proposal_id: string | null;
  proposal_status: string | null;
  thread_id: string | null;
  thread_stage: number | null;
  thread_status: string | null;
  answered_questions_count: number | null;
}

interface WaliLinkItem {
  id: string;
  seekerId: string;
  seekerAlias: string;
  relationship: string;
  status: string;
  createdAt: string;
}

interface WaliWorkspaceData {
  actor: { id: string; role: string };
  roleLabel: string;
  profile: { displayAlias: string; verificationStatus: string };
  wards: WardOverview[];
  waliLinks: WaliLinkItem[];
}

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function WaliPage() {
  const router = useRouter();
  const [data, setData] = useState<WaliWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadWorkspace = useCallback(async () => {
    const res = await fetch("/api/workspace", { cache: "no-store" });
    if (res.status === 401) {
      setAuthError("Please sign in with a Wali account to access this workspace.");
      setData(null);
      return;
    }
    if (!res.ok) {
      setAuthError("Unable to load Wali workspace.");
      return;
    }
    const json = (await res.json()) as WaliWorkspaceData;
    if (json.actor.role !== "wali") {
      setAuthError(`This workspace is for Wali accounts. You are signed in as ${json.roleLabel}.`);
      setData(null);
      return;
    }
    setData(json);
    setAuthError(null);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/workspace", { cache: "no-store" })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          setAuthError("Please sign in with a Wali account to access this workspace.");
          return;
        }
        if (!res.ok) {
          setAuthError("Unable to load Wali workspace.");
          return;
        }
        const json = (await res.json()) as WaliWorkspaceData;
        if (json.actor.role !== "wali") {
          setAuthError(`This workspace is for Wali accounts. You are signed in as ${json.roleLabel}.`);
          return;
        }
        setData(json);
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

  async function respondLink(linkId: string, decision: "confirm" | "reject") {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/wali/links/${linkId}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey(`wali-link-${decision}`),
        },
        body: JSON.stringify({ decision }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      setFeedback(
        res.ok
          ? decision === "confirm"
            ? "Wali link confirmed. A scholar will complete verification."
            : "Wali link request rejected."
          : json.error?.message ?? "Could not update wali link.",
      );
      await loadWorkspace();
    } finally {
      setBusy(false);
    }
  }

  async function requestClosure(proposalId: string, action: "cooling_off" | "close_respectful") {
    setBusy(true);
    setFeedback(null);
    try {
      const coolingOffUntil =
        action === "cooling_off"
          ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
          : undefined;
      const res = await fetch(`/api/proposals/${proposalId}/decision`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey(`wali-${action}`),
        },
        body: JSON.stringify({ action, coolingOffUntil }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      setFeedback(
        res.ok
          ? action === "cooling_off"
            ? "7-day cooling-off pause recorded."
            : "Proposal closed respectfully."
          : json.error?.message ?? "Action blocked.",
      );
      await loadWorkspace();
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
              Naseeb &middot; Stage 07 Workspace
            </p>
            <h1 className="workspace-top__heading hero-enter hero-enter--delay-1">
              Wali Workspace
            </h1>
            <p className="lead workspace-top__lead hero-enter hero-enter--delay-2">
              Family stewardship with clear boundaries. Walis follow progress and
              coordinate the supervised sit-down &mdash;{" "}
              <strong>no wali can click accept or decline for the seeker.</strong>
            </p>
          </div>
          {data && (
            <button type="button" className="cta cta--ghost cta--sm" onClick={handleSignOut}>
              Sign out
            </button>
          )}
        </div>
        <div className="workspace-rail-wrap hero-enter hero-enter--delay-2">
          <JourneyRail mode="workspace" activeStage="07" />
        </div>
      </section>

      <section style={{ paddingBottom: 72 }}>
        <StageReveal>
          {loading && (
            <div className="workspace-card">
              <p className="eyebrow">Loading ward overview...</p>
            </div>
          )}

          {!loading && authError && (
            <div className="workspace-card">
              <h2 className="workspace-card__title">Access restricted</h2>
              <p className="workspace-card__copy">{authError}</p>
              <div className="workspace-actions">
                <Link href="/auth?next=/wali" className="cta">Sign in</Link>
              </div>
            </div>
          )}

          {!loading && data && (
            <div className="workspace-grid">
              <div style={{ display: "grid", gap: 20 }}>
                <div className="workspace-card">
                  <h2 className="workspace-card__title">Ward link requests &amp; history</h2>
                  {data.waliLinks.length === 0 ? (
                    <p className="workspace-card__copy">
                      No ward link requests yet. When a seeker invites your email
                      during onboarding, it will appear here for confirmation.
                    </p>
                  ) : (
                    <ul className="state-ledger">
                      {data.waliLinks.map((link) => (
                        <li key={link.id}>
                          <div>
                            <strong>{link.seekerAlias}</strong> &middot; {link.relationship}
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span className="status-chip">{link.status}</span>
                            {link.status === "pending_wali" && (
                              <>
                                <button
                                  type="button"
                                  className="cta cta--sm"
                                  disabled={busy}
                                  onClick={() => respondLink(link.id, "confirm")}
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  className="cta cta--ghost cta--sm"
                                  disabled={busy}
                                  onClick={() => respondLink(link.id, "reject")}
                                >
                                  Reject
                                </button>
                              </>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="workspace-card">
                  <h2 className="workspace-card__title">Linked ward overview</h2>
                  <p className="workspace-card__copy">
                    Private decline reasons, legal names of the counterparty, and
                    held message bodies are excluded from this projection.
                  </p>
                  {data.wards.length === 0 ? (
                    <p className="workspace-card__copy" style={{ marginTop: 12 }}>
                      No verified linked wards yet.
                    </p>
                  ) : (
                    <ul className="state-ledger">
                      {data.wards.map((ward) => (
                        <li key={`${ward.ward_id}-${ward.proposal_id ?? "none"}`}>
                          <div>
                            <strong>{ward.ward_alias}</strong>{" "}
                            <span className="status-chip">{ward.ward_verification_status}</span>
                            <div style={{ fontSize: 13, color: "var(--color-ink-muted)", marginTop: 4 }}>
                              Proposal: {ward.proposal_status ?? "none"} &middot; Thread:{" "}
                              {ward.thread_stage ? `Stage ${ward.thread_stage}` : "not open"}
                              {ward.answered_questions_count != null
                                ? ` · ${ward.answered_questions_count}/10 guided answers`
                                : ""}
                            </div>
                          </div>
                          {ward.proposal_id && ward.proposal_status === "active" && (
                            <div style={{ display: "flex", gap: 8 }}>
                              <button
                                type="button"
                                className="cta cta--ghost cta--sm"
                                disabled={busy}
                                onClick={() => requestClosure(ward.proposal_id!, "cooling_off")}
                              >
                                7-day rest
                              </button>
                              <button
                                type="button"
                                className="cta cta--ghost cta--sm"
                                disabled={busy}
                                onClick={() => requestClosure(ward.proposal_id!, "close_respectful")}
                              >
                                Close
                              </button>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {feedback && (
                    <p className="notice" role="status" style={{ marginTop: 16 }}>
                      {feedback}
                    </p>
                  )}
                </div>
              </div>

              <aside className="workspace-card workspace-card--dark" aria-label="Boundary note">
                <p className="workspace-card__label">Boundary &amp; next features</p>
                <p className="workspace-card__copy">
                  Your account verification status is{" "}
                  <strong>{data.profile.verificationStatus}</strong>. Religious
                  governance rules remain subject to qualified scholar-board review.
                </p>
                <ul className="checklist-dark">
                  <li>Real-time escalation notices (coming in Chunk 7)</li>
                  <li>Family meeting scheduler (coming in Chunk 7)</li>
                  <li>Consent remains strictly with each seeker</li>
                </ul>
              </aside>
            </div>
          )}
        </StageReveal>
      </section>
    </div>
  );
}
