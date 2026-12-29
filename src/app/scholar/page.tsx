"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { JourneyRail } from "@/components/JourneyRail";
import { ScholarPrepareReview } from "@/components/ScholarPrepareReview";
import { StageReveal } from "@/components/StageReveal";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

interface SafeProposal {
  id: string;
  proposerId: string;
  recipientId: string;
  status: string;
  pairUstadhApproved: boolean;
  pairUstadhahApproved: boolean;
}

interface AssignedSeeker {
  id: string;
  displayAlias: string;
  gender: string | null;
  neighborhood: string | null;
  verificationStatus: string;
  interviewStatus: string;
}

interface ScholarWorkspaceData {
  actor: { id: string; role: string };
  roleLabel: string;
  deskGenderScope: "male" | "female";
  profile: { displayAlias: string };
  assignedSeekers: AssignedSeeker[];
  heldMessagesCount: number;
  proposals: SafeProposal[];
}

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function ScholarPage() {
  const router = useRouter();
  const [data, setData] = useState<ScholarWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadWorkspace = useCallback(async () => {
    const res = await fetch("/api/workspace", { cache: "no-store" });
    if (res.status === 401) {
      setAuthError("Please sign in with an Ustadh or Ustadhah account.");
      setData(null);
      return;
    }
    if (!res.ok) {
      setAuthError("Could not load Scholar Desk.");
      return;
    }
    const json = (await res.json()) as ScholarWorkspaceData;
    if (json.actor.role !== "ustadh" && json.actor.role !== "ustadhah") {
      setAuthError(
        `The Scholar Desk is restricted to Ustadh and Ustadhah accounts. You are signed in as ${json.roleLabel}.`,
      );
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
          setAuthError("Please sign in with an Ustadh or Ustadhah account.");
          return;
        }
        if (!res.ok) {
          setAuthError("Could not load Scholar Desk.");
          return;
        }
        const json = (await res.json()) as ScholarWorkspaceData;
        if (json.actor.role !== "ustadh" && json.actor.role !== "ustadhah") {
          setAuthError(
            `The Scholar Desk is restricted to Ustadh and Ustadhah accounts. You are signed in as ${json.roleLabel}.`,
          );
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

  async function actOnProposal(
    proposalId: string,
    action: "approve_ustadh" | "approve_ustadhah" | "hold_for_review",
  ) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/proposals/${proposalId}/decision`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey(`scholar-${action}`),
        },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json()) as { error?: { code: string; message: string } };
      setFeedback(
        res.ok
          ? `Action recorded: ${action}.`
          : `${res.status} ${json.error?.code ?? "ERROR"}: ${json.error?.message ?? "Denied."}`,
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

  const ownApprovalAction =
    data?.actor.role === "ustadhah" ? "approve_ustadhah" : "approve_ustadh";

  return (
    <div className="wrap">
      <section className="workspace-top">
        <div className="workspace-top__row">
          <div>
            <p className="eyebrow tabular-nums hero-enter">
              Naseeb &middot; Stage 05 &middot; {data?.roleLabel ?? "Scholar"} Desk
            </p>
            <h1 className="workspace-top__heading hero-enter hero-enter--delay-1">
              {data?.actor.role === "ustadhah"
                ? "Ustadhah Desk"
                : data?.actor.role === "ustadh"
                  ? "Ustadh Desk"
                  : "Scholar Pair Desk"}
            </h1>
            <p className="lead workspace-top__lead hero-enter hero-enter--delay-2">
              Software suggests; only a scholar pair proposes. Both ustadh and
              ustadhah must approve before a proposal reaches either seeker &mdash;
              zero match percentages, ever.
            </p>
          </div>
          {data && (
            <button type="button" className="cta cta--ghost cta--sm" onClick={handleSignOut}>
              Sign out
            </button>
          )}
        </div>
        <div className="workspace-rail-wrap hero-enter hero-enter--delay-2">
          <JourneyRail mode="workspace" activeStage="05" />
        </div>
      </section>

      <section style={{ paddingBottom: 72 }}>
        <StageReveal>
          {loading && (
            <div className="workspace-card">
              <p className="eyebrow">Loading scholar queue...</p>
            </div>
          )}

          {!loading && authError && (
            <div className="workspace-card">
              <h2 className="workspace-card__title">Access restricted</h2>
              <p className="workspace-card__copy">{authError}</p>
              <div className="workspace-actions">
                <Link href="/auth?next=/scholar" className="cta">Sign in</Link>
              </div>
            </div>
          )}

          {!loading && data && (
            <div className="workspace-grid">
              <div style={{ display: "grid", gap: 20 }}>
                <div className="workspace-card">
                  <h2 className="workspace-card__title">
                    Assigned {data.deskGenderScope} seekers ({data.assignedSeekers.length})
                  </h2>
                  {data.assignedSeekers.length === 0 ? (
                    <p className="workspace-card__copy">
                      No active seeker assignments yet. Admin assignment and
                      interview scheduling arrive in Chunk 5.
                    </p>
                  ) : (
                    <ul className="state-ledger">
                      {data.assignedSeekers.map((s) => (
                        <li key={s.id}>
                          <div>
                            <strong>{s.displayAlias}</strong>
                            {s.neighborhood ? ` · ${s.neighborhood}` : ""}
                          </div>
                          <div style={{ display: "flex", gap: 8 }}>
                            <span className="status-chip">{s.verificationStatus}</span>
                            <span className="status-chip">{s.interviewStatus}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="workspace-card">
                  <h2 className="workspace-card__title">
                    Proposal pair approval queue ({data.proposals.length})
                  </h2>
                  {data.proposals.length === 0 ? (
                    <p className="workspace-card__copy">
                      No proposals in your queue yet.
                    </p>
                  ) : (
                    <ul className="state-ledger">
                      {data.proposals.map((p) => {
                        const myApproved =
                          data.actor.role === "ustadhah"
                            ? p.pairUstadhahApproved
                            : p.pairUstadhApproved;
                        return (
                          <li key={p.id}>
                            <div>
                              <span className="status-chip">{p.status}</span>{" "}
                              <span className="status-chip tabular-nums">
                                U:{p.pairUstadhApproved ? "Y" : "N"} / A:{p.pairUstadhahApproved ? "Y" : "N"}
                              </span>
                            </div>
                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                              {!myApproved && p.status === "pending_pair" && (
                                <button
                                  type="button"
                                  className="cta cta--sm"
                                  disabled={busy}
                                  onClick={() => actOnProposal(p.id, ownApprovalAction)}
                                >
                                  Approve as {data.roleLabel}
                                </button>
                              )}
                              {p.status !== "closed_respectful" && (
                                <button
                                  type="button"
                                  className="cta cta--ghost cta--sm"
                                  disabled={busy}
                                  onClick={() => actOnProposal(p.id, "hold_for_review")}
                                >
                                  Hold
                                </button>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {feedback && (
                    <p className="notice" role="status" style={{ marginTop: 16 }}>
                      {feedback}
                    </p>
                  )}
                </div>

                <ScholarPrepareReview />
              </div>

              <aside className="workspace-card workspace-card--dark" aria-label="Moderation summary">
                <p className="workspace-card__label">Desk queue snapshot</p>
                <p className="workspace-card__copy tabular-nums">
                  Scope: <strong>{data.deskGenderScope} seekers</strong>
                  <br />
                  Held messages awaiting review:{" "}
                  <strong>{data.heldMessagesCount}</strong>
                </p>
                <ul className="checklist-dark">
                  <li>Interview scheduling (Chunk 5)</li>
                  <li>Explainable non-percentage matching desk (Chunk 5)</li>
                  <li>Held message review actions (Chunk 6)</li>
                </ul>
              </aside>
            </div>
          )}
        </StageReveal>
      </section>
    </div>
  );
}
