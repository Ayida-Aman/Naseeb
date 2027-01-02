"use client";

import { useCallback, useEffect, useState } from "react";
import { BrandLoader, BrandLoaderMark } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { formatEatDateTime } from "@/lib/prepare";
import { ADMIN_NAV } from "@/lib/workspace-nav";

interface ScholarRow {
  id: string;
  role: string;
  displayAlias: string;
  neighborhood: string | null;
  serviceAreas: string[];
  acceptingAssignments: boolean;
  activeAssignedCount: number;
  scholarCredentials: string;
}

interface SeekerRow {
  id: string;
  displayAlias: string;
  gender: "male" | "female" | null;
  neighborhood: string | null;
  verificationStatus: string;
  preparationVerifiedAt: string | null;
  interviewStatus: string;
  assignedScholarId: string | null;
  assignedScholarAlias: string | null;
  suggestedScholarId: string | null;
  suggestedScholarAlias: string | null;
}

interface OversightInterview {
  id: string;
  seekerAlias: string;
  scholarAlias: string;
  scheduledAt: string;
  modality: string;
  venueName: string | null;
  status: string;
  outcome: string;
}

interface MatchingCounts {
  shortlisted: number;
  needsReview: number;
  selected: number;
  dismissed: number;
  doNotMatchActive: number;
}

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function AdminAssignmentsPage() {
  const [scholars, setScholars] = useState<ScholarRow[]>([]);
  const [seekers, setSeekers] = useState<SeekerRow[]>([]);
  const [interviews, setInterviews] = useState<OversightInterview[]>([]);
  const [matchCounts, setMatchCounts] = useState<MatchingCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [selectedSeekerId, setSelectedSeekerId] = useState("");
  const [selectedScholarId, setSelectedScholarId] = useState("");
  const [reason, setReason] = useState("");

  const loadAll = useCallback(async () => {
    const [aRes, ivRes, mRes] = await Promise.all([
      fetch("/api/scholar/assignments", { cache: "no-store" }),
      fetch("/api/interviews", { cache: "no-store" }),
      fetch("/api/matching", { cache: "no-store" }),
    ]);
    if (aRes.status === 401) {
      setErrorMsg("Please sign in through the Admin Console portal.");
      return;
    }
    if (!aRes.ok) {
      setErrorMsg("Admin oversight access required.");
      return;
    }
    const aJson = (await aRes.json()) as { scholars?: ScholarRow[]; seekers?: SeekerRow[] };
    setScholars(aJson.scholars ?? []);
    setSeekers(aJson.seekers ?? []);
    if (ivRes.ok) {
      const ivJson = (await ivRes.json()) as { interviews?: OversightInterview[] };
      setInterviews(ivJson.interviews ?? []);
    }
    if (mRes.ok) {
      const mJson = (await mRes.json()) as { counts?: MatchingCounts };
      setMatchCounts(mJson.counts ?? null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/scholar/assignments", { cache: "no-store" }),
      fetch("/api/interviews", { cache: "no-store" }),
      fetch("/api/matching", { cache: "no-store" }),
    ])
      .then(async ([aRes, ivRes, mRes]) => {
        if (!active) return;
        if (aRes.status === 401) {
          setErrorMsg("Please sign in through the Admin Console portal.");
          return;
        }
        if (!aRes.ok) {
          setErrorMsg("Admin oversight access required.");
          return;
        }
        const aJson = (await aRes.json()) as { scholars?: ScholarRow[]; seekers?: SeekerRow[] };
        if (!active) return;
        setScholars(aJson.scholars ?? []);
        setSeekers(aJson.seekers ?? []);
        if (ivRes.ok) {
          const ivJson = (await ivRes.json()) as { interviews?: OversightInterview[] };
          if (active) setInterviews(ivJson.interviews ?? []);
        }
        if (mRes.ok) {
          const mJson = (await mRes.json()) as { counts?: MatchingCounts };
          if (active) setMatchCounts(mJson.counts ?? null);
        }
      })
      .catch(() => {
        if (active) setErrorMsg("Network error loading assignments.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const activeSeeker = seekers.find((s) => s.id === selectedSeekerId) ?? null;
  const matchingScholars = activeSeeker?.gender
    ? scholars.filter((sc) => sc.role === (activeSeeker.gender === "male" ? "ustadh" : "ustadhah"))
    : scholars;

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSeekerId || !selectedScholarId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/scholar/assignments", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey("assign"),
        },
        body: JSON.stringify({
          seekerId: selectedSeekerId,
          scholarId: selectedScholarId,
          reason: reason.trim() || null,
        }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      if (!res.ok) {
        setFeedback(json.error?.message ?? "Assignment failed.");
        return;
      }
      setFeedback("Scholar assignment updated and recorded in the audit ledger.");
      setReason("");
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceShell
      roleLabel="Admin Console · Assignments & Oversight"
      heading="Assignments & interviews"
      subtitle="Manage same-gender scholar workload and inspect operational scheduling activity. Private scholar interview notes remain hidden."
      navItems={ADMIN_NAV}
      onSignOutRedirect="/auth/admin"
    >
      {loading && <BrandLoader label="Loading assignments oversight..." size="md" />}

      {!loading && errorMsg && (
        <div className="workspace-card">
          <p className="notice notice--error" role="alert">{errorMsg}</p>
        </div>
      )}

      {!loading && !errorMsg && (
        <>
          {matchCounts && (
            <div className="metric-grid">
              <div className="metric-card">
                <span className="metric-card__label">Shortlisted recs</span>
                <span className="metric-card__value tabular-nums">{matchCounts.shortlisted}</span>
                <span className="metric-card__hint">{matchCounts.needsReview} flagged for review</span>
              </div>
              <div className="metric-card">
                <span className="metric-card__label">Selected / dismissed</span>
                <span className="metric-card__value tabular-nums">
                  {matchCounts.selected} / {matchCounts.dismissed}
                </span>
                <span className="metric-card__hint">Human scholar decisions</span>
              </div>
              <div className="metric-card">
                <span className="metric-card__label">do_not_match rules</span>
                <span className="metric-card__value tabular-nums">{matchCounts.doNotMatchActive}</span>
                <span className="metric-card__hint">Active restrictions</span>
              </div>
            </div>
          )}

          <div className="workspace-card">
            <h2 className="workspace-card__title">Assign or reassign a scholar</h2>
            <form onSubmit={handleAssign} className="auth-form" style={{ marginTop: 14 }}>
              <div className="form-grid-2">
                <label className="field">
                  <span className="field__label">Seeker</span>
                  <select
                    className="field__input"
                    required
                    value={selectedSeekerId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedSeekerId(nextId);
                      const target = seekers.find((s) => s.id === nextId);
                      setSelectedScholarId(target?.suggestedScholarId ?? "");
                    }}
                  >
                    <option value="">Select seeker...</option>
                    {seekers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.displayAlias} ({s.gender ?? "gender unset"}) — {s.assignedScholarAlias ?? "Unassigned"}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span className="field__label">Same-gender scholar</span>
                  <select
                    className="field__input"
                    required
                    value={selectedScholarId}
                    onChange={(e) => setSelectedScholarId(e.target.value)}
                  >
                    <option value="">Select scholar...</option>
                    {matchingScholars.map((sc) => (
                      <option key={sc.id} value={sc.id}>
                        {sc.displayAlias} ({sc.role} · load {sc.activeAssignedCount})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="field">
                <span className="field__label">Assignment / handover reason (audited)</span>
                <input
                  type="text"
                  className="field__input"
                  placeholder="e.g. Initial assignment based on neighborhood"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>

              <div>
                <button type="submit" className="cta" disabled={busy || !selectedSeekerId || !selectedScholarId}>
                  {busy ? (
                    <>
                      <BrandLoaderMark size={18} subtle />
                      <span>Saving...</span>
                    </>
                  ) : (
                    "Save assignment"
                  )}
                </button>
              </div>
            </form>
            {feedback && <p className="notice" role="status" style={{ marginTop: 14 }}>{feedback}</p>}
          </div>

          <div className="workspace-card">
            <h2 className="workspace-card__title">Scholar workload ({scholars.length})</h2>
            <ul className="state-ledger">
              {scholars.map((sc) => (
                <li key={sc.id}>
                  <div>
                    <strong>{sc.displayAlias}</strong> &middot; {sc.role}
                    {sc.neighborhood ? ` · ${sc.neighborhood}` : ""}
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <span className="status-chip tabular-nums">{sc.activeAssignedCount} assigned</span>
                    <span className="status-chip">{sc.acceptingAssignments ? "accepting" : "paused"}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="workspace-card">
            <h2 className="workspace-card__title">Operational interview activity ({interviews.length})</h2>
            <p className="workspace-card__copy">Private scholar notes and rubric responses are never exposed to admin oversight.</p>
            {interviews.length === 0 ? (
              <p className="workspace-card__copy" style={{ marginTop: 10 }}>No interviews recorded yet.</p>
            ) : (
              <ul className="state-ledger">
                {interviews.map((iv) => (
                  <li key={iv.id}>
                    <div>
                      <strong>{iv.seekerAlias}</strong> &rarr; {iv.scholarAlias}
                      <p className="c5-meta">
                        {formatEatDateTime(iv.scheduledAt)} &middot; {iv.modality.replace("_", " ")}
                        {iv.venueName ? ` · ${iv.venueName}` : ""}
                      </p>
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <span className="status-chip">{iv.status}</span>
                      <span className="status-chip">{iv.outcome}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </WorkspaceShell>
  );
}
