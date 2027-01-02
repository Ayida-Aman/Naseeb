"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BrandLoader, BrandLoaderMark } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { SCHOLAR_NAV } from "@/lib/workspace-nav";

interface PoolSeeker {
  id: string;
  displayAlias: string;
  gender: string | null;
  age: number | null;
  city: string;
  neighborhood: string | null;
  education: string | null;
  languages: string[];
  maritalStatus: string | null;
  eligibleForPool: boolean;
  eligibilityIssues: string[];
}

interface RecommendationCard {
  id: string;
  forSeekerId: string;
  forSeekerAlias: string;
  candidateId: string;
  candidateSummary: {
    displayAlias: string;
    age: number | null;
    city: string;
    neighborhood: string | null;
    education: string | null;
    occupation: string | null;
    languages: string[];
    maritalStatus: string | null;
    hasChildren: boolean;
    childrenPreference: string | null;
    livingPlan: string | null;
  } | null;
  strongSignals: string[];
  discussionPoints: string[];
  attentionFlags: string[];
  missingInfo: string[];
  status: string;
  scholarNote: string;
}

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function ScholarMatchingPage() {
  const [roleLabel, setRoleLabel] = useState("Scholar Desk · Matching");
  const [seekers, setSeekers] = useState<PoolSeeker[]>([]);
  const [selectedSeekerId, setSelectedSeekerId] = useState("");
  const [recs, setRecs] = useState<RecommendationCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Proposal / decision confirmation state
  const [confirmRec, setConfirmRec] = useState<{ rec: RecommendationCard; decision: "select" | "dismiss" | "needs_review" } | null>(null);
  const [scholarNote, setScholarNote] = useState("");

  const loadData = useCallback(async () => {
    const [wsRes, matchRes] = await Promise.all([
      fetch("/api/workspace", { cache: "no-store" }),
      fetch("/api/matching", { cache: "no-store" }),
    ]);
    if (matchRes.status === 401 || wsRes.status === 401) {
      setErrorMsg("Please sign in through the Scholar Desk portal.");
      return;
    }
    if (!matchRes.ok) {
      setErrorMsg("Matching desk is restricted to Ustadh and Ustadhah accounts.");
      return;
    }
    if (wsRes.ok) {
      const ws = (await wsRes.json()) as { roleLabel: string };
      setRoleLabel(`${ws.roleLabel} Desk · Explainable Matching`);
    }
    const json = (await matchRes.json()) as {
      assignedSeekers?: PoolSeeker[];
      recommendations?: RecommendationCard[];
    };
    const list = json.assignedSeekers ?? [];
    setSeekers(list);
    setSelectedSeekerId((prev) => prev || list[0]?.id || "");
    setRecs(json.recommendations ?? []);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/workspace", { cache: "no-store" }),
      fetch("/api/matching", { cache: "no-store" }),
    ])
      .then(async ([wsRes, matchRes]) => {
        if (!active) return;
        if (matchRes.status === 401 || wsRes.status === 401) {
          setErrorMsg("Please sign in through the Scholar Desk portal.");
          return;
        }
        if (!matchRes.ok) {
          setErrorMsg("Matching desk is restricted to Ustadh and Ustadhah accounts.");
          return;
        }
        if (wsRes.ok) {
          const ws = (await wsRes.json()) as { roleLabel: string };
          if (active) setRoleLabel(`${ws.roleLabel} Desk · Explainable Matching`);
        }
        const json = (await matchRes.json()) as {
          assignedSeekers?: PoolSeeker[];
          recommendations?: RecommendationCard[];
        };
        if (active) {
          const list = json.assignedSeekers ?? [];
          setSeekers(list);
          setSelectedSeekerId((prev) => prev || list[0]?.id || "");
          setRecs(json.recommendations ?? []);
        }
      })
      .catch(() => {
        if (active) setErrorMsg("Network error loading matching desk.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function generateShortlist() {
    if (!selectedSeekerId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/matching", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey("shortlist"),
        },
        body: JSON.stringify({ forSeekerId: selectedSeekerId }),
      });
      const json = (await res.json()) as {
        candidatesEvaluated?: number;
        shortlistedNew?: number;
        filteredOut?: number;
        error?: { message: string };
      };
      if (!res.ok) {
        setFeedback(json.error?.message ?? "Could not generate shortlist.");
        return;
      }
      setFeedback(
        `Evaluated ${json.candidatesEvaluated ?? 0} verified candidate(s): ${json.shortlistedNew ?? 0} newly shortlisted, ${json.filteredOut ?? 0} filtered out by eligibility or dealbreaker gates.`,
      );
      await loadData();
    } finally {
      setBusy(false);
    }
  }

  async function submitDecision() {
    if (!confirmRec) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/matching/${confirmRec.rec.id}/decide`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey("rec-dec"),
        },
        body: JSON.stringify({
          decision: confirmRec.decision,
          scholarNote: scholarNote.trim() || null,
        }),
      });
      const json = (await res.json()) as { error?: { message: string }; proposal?: { id: string } };
      if (!res.ok) {
        setFeedback(json.error?.message ?? "Action could not be completed.");
        return;
      }
      setFeedback(
        confirmRec.decision === "select"
          ? "Proposal created in pending_pair status. Both Ustadh and Ustadhah must now approve under Proposals before seekers are notified."
          : confirmRec.decision === "dismiss"
            ? "Recommendation dismissed."
            : "Recommendation marked for further scholar review.",
      );
      setConfirmRec(null);
      setScholarNote("");
      await loadData();
    } finally {
      setBusy(false);
    }
  }

  const activeSeeker = seekers.find((s) => s.id === selectedSeekerId) ?? null;
  const filteredRecs = selectedSeekerId
    ? recs.filter((r) => r.forSeekerId === selectedSeekerId)
    : recs;

  return (
    <WorkspaceShell
      roleLabel={roleLabel}
      heading="Explainable matching"
      subtitle="Human-readable candidate signals — zero percentages, zero automated suitability scores. Qualified scholars make every proposal decision."
      navItems={SCHOLAR_NAV}
      onSignOutRedirect="/auth/scholar"
    >
      {loading && <BrandLoader label="Loading matching desk..." size="md" />}

      {!loading && errorMsg && (
        <div className="workspace-card">
          <p className="notice notice--error" role="alert">{errorMsg}</p>
        </div>
      )}

      {!loading && !errorMsg && (
        <>
          <div className="workspace-card">
            <h2 className="workspace-card__title">Select assigned seeker</h2>
            {seekers.length === 0 ? (
              <p className="workspace-card__copy" style={{ marginTop: 8 }}>
                No seekers are assigned to your desk yet.
              </p>
            ) : (
              <>
                <div className="form-grid-2" style={{ marginTop: 14, alignItems: "end" }}>
                  <label className="field">
                    <span className="field__label">Assigned seeker</span>
                    <select
                      className="field__input"
                      value={selectedSeekerId}
                      onChange={(e) => setSelectedSeekerId(e.target.value)}
                    >
                      {seekers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.displayAlias} {s.eligibleForPool ? "(Eligible)" : "(Pending gates)"}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div>
                    <button
                      type="button"
                      className="cta"
                      disabled={busy || !activeSeeker?.eligibleForPool}
                      aria-busy={busy}
                      onClick={generateShortlist}
                    >
                      {busy ? (
                        <>
                          <BrandLoaderMark size={18} subtle />
                          <span>Evaluating pool...</span>
                        </>
                      ) : (
                        "Generate explainable shortlist"
                      )}
                    </button>
                  </div>
                </div>

                {activeSeeker && !activeSeeker.eligibleForPool && (
                  <div className="notice" style={{ marginTop: 14 }}>
                    <strong>Not eligible for matching pool yet:</strong>
                    <ul style={{ marginTop: 6, paddingLeft: 18 }}>
                      {activeSeeker.eligibilityIssues.map((issue) => (
                        <li key={issue}>{issue}</li>
                      ))}
                    </ul>
                    <div style={{ marginTop: 8 }}>
                      {activeSeeker.eligibilityIssues.some((i) => i.includes("active or pending proposal")) ? (
                        <Link href="/scholar/proposals" style={{ textDecoration: "underline" }}>
                          View proposals &rarr;
                        </Link>
                      ) : (
                        <Link href="/scholar/interviews" style={{ textDecoration: "underline" }}>
                          Complete interview readiness &rarr;
                        </Link>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}

            {feedback && (
              <p className="notice" role="status" style={{ marginTop: 14 }}>{feedback}</p>
            )}
          </div>

          <div className="workspace-card">
            <h2 className="workspace-card__title">
              Shortlist for {activeSeeker?.displayAlias ?? "desk"} ({filteredRecs.length})
            </h2>
            {filteredRecs.length === 0 ? (
              <p className="workspace-card__copy" style={{ marginTop: 8 }}>
                No shortlisted recommendations yet. Once a seeker meets verification, preparation,
                wali, and interview readiness gates, generate an explainable shortlist above.
              </p>
            ) : (
              <div style={{ display: "grid", gap: 16, marginTop: 14 }}>
                {filteredRecs.map((rec) => (
                  <div key={rec.id} className="c5-item-card">
                    <div className="c5-item-card__head">
                      <div>
                        <strong style={{ fontSize: 16 }}>
                          {rec.candidateSummary?.displayAlias ?? "Candidate"}
                        </strong>
                        <p className="c5-meta">
                          {[
                            rec.candidateSummary?.age ? `Age ${rec.candidateSummary.age}` : null,
                            rec.candidateSummary?.neighborhood ?? rec.candidateSummary?.city,
                            rec.candidateSummary?.education,
                            rec.candidateSummary?.occupation,
                            rec.candidateSummary?.maritalStatus?.replace("_", " "),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <span className="status-chip">{rec.status}</span>
                    </div>

                    <div className="c5-signal-grid">
                      {rec.strongSignals.length > 0 && (
                        <div>
                          <p className="c5-signal-label">Why suggested</p>
                          <ul className="c5-signal-list">
                            {rec.strongSignals.map((s) => <li key={s}>{s}</li>)}
                          </ul>
                        </div>
                      )}
                      {rec.discussionPoints.length > 0 && (
                        <div>
                          <p className="c5-signal-label">Worth discussing</p>
                          <ul className="c5-signal-list">
                            {rec.discussionPoints.map((s) => <li key={s}>{s}</li>)}
                          </ul>
                        </div>
                      )}
                      {rec.attentionFlags.length > 0 && (
                        <div>
                          <p className="c5-signal-label">Needs scholar review</p>
                          <ul className="c5-signal-list">
                            {rec.attentionFlags.map((s) => <li key={s}>{s}</li>)}
                          </ul>
                        </div>
                      )}
                      {rec.missingInfo.length > 0 && (
                        <div>
                          <p className="c5-signal-label">Missing profile info (not a negative signal)</p>
                          <ul className="c5-signal-list">
                            {rec.missingInfo.map((s) => <li key={s}>{s}</li>)}
                          </ul>
                        </div>
                      )}
                    </div>

                    {rec.scholarNote && (
                      <p className="c5-private-note">
                        <strong>Private scholar note:</strong> {rec.scholarNote}
                      </p>
                    )}

                    {rec.status !== "selected" && rec.status !== "dismissed" && (
                      <div className="workspace-actions" style={{ marginTop: 12 }}>
                        <button
                          type="button"
                          className="cta cta--sm"
                          disabled={busy}
                          onClick={() => {
                            setConfirmRec({ rec, decision: "select" });
                            setScholarNote(rec.scholarNote || "");
                          }}
                        >
                          Propose match
                        </button>
                        <button
                          type="button"
                          className="cta cta--ghost cta--sm"
                          disabled={busy}
                          onClick={() => {
                            setConfirmRec({ rec, decision: "needs_review" });
                            setScholarNote(rec.scholarNote || "");
                          }}
                        >
                          Needs review
                        </button>
                        <button
                          type="button"
                          className="cta cta--ghost cta--sm"
                          disabled={busy}
                          onClick={() => {
                            setConfirmRec({ rec, decision: "dismiss" });
                            setScholarNote(rec.scholarNote || "");
                          }}
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {confirmRec && (
            <div className="c5-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Confirm recommendation decision">
              <div className="c5-dialog">
                <h2 className="workspace-card__title">
                  {confirmRec.decision === "select"
                    ? "Initiate pending proposal"
                    : confirmRec.decision === "dismiss"
                      ? "Dismiss recommendation"
                      : "Flag for further review"}
                </h2>
                <p className="workspace-card__copy" style={{ marginTop: 8 }}>
                  {confirmRec.decision === "select"
                    ? `Creates a pending_pair proposal between ${confirmRec.rec.forSeekerAlias} and ${confirmRec.rec.candidateSummary?.displayAlias ?? "candidate"}. Neither seeker is notified until both Ustadh and Ustadhah independently approve.`
                    : "Record an optional private explanation visible only to authorized scholars."}
                </p>
                <label className="field" style={{ marginTop: 14 }}>
                  <span className="field__label">Private rationale / scholar note</span>
                  <textarea
                    className="field__input"
                    value={scholarNote}
                    onChange={(e) => setScholarNote(e.target.value)}
                    placeholder="Why are you making this decision?"
                  />
                </label>
                <div className="workspace-actions" style={{ marginTop: 16 }}>
                  <button type="button" className="cta" disabled={busy} aria-busy={busy} onClick={submitDecision}>
                    {busy ? (
                      <>
                        <BrandLoaderMark size={18} subtle />
                        <span>Saving...</span>
                      </>
                    ) : confirmRec.decision === "select" ? (
                      "Confirm & initiate proposal"
                    ) : (
                      "Save decision"
                    )}
                  </button>
                  <button
                    type="button"
                    className="cta cta--ghost"
                    disabled={busy}
                    onClick={() => setConfirmRec(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </WorkspaceShell>
  );
}
