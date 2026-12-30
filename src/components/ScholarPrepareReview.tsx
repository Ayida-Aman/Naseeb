"use client";

import { useCallback, useEffect, useState } from "react";
import { BrandLoader } from "@/components/BrandLoader";
import { formatEatDateTime } from "@/lib/prepare";

interface ScholarSubmission {
  id: string;
  seekerAlias: string;
  seekerGender: string | null;
  institutionName: string;
  courseName: string;
  certificateNumber: string | null;
  issuedDate: string;
  status: string;
  reviewReason: string | null;
}

interface ScholarKc {
  id: string;
  seekerAlias: string;
  seekerNeighborhood: string | null;
  selectionMode: string;
  modality: string;
  scheduledAt: string | null;
  venueName: string | null;
  venueAddress: string | null;
  meetingInstructions: string | null;
  status: string;
  seekerNote: string | null;
  rescheduleReason: string | null;
  feedback: string | null;
  reassessmentAllowedAfter: string | null;
}

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function ScholarPrepareReview() {
  const [submissions, setSubmissions] = useState<ScholarSubmission[]>([]);
  const [checks, setChecks] = useState<ScholarKc[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Per-row quick controls
  const [rejectReason, setRejectReason] = useState("");
  const [schedAt, setSchedAt] = useState("");
  const [schedModality, setSchedModality] = useState<"in_person" | "online" | "phone">("in_person");
  const [venueName, setVenueName] = useState("");
  const [venueAddress, setVenueAddress] = useState("");
  const [instructions, setInstructions] = useState("");
  const [outcomeNote, setOutcomeNote] = useState("");
  const [reassessAfter, setReassessAfter] = useState("");

  const loadQueue = useCallback(async () => {
    const res = await fetch("/api/scholar/prepare", { cache: "no-store" });
    if (!res.ok) return;
    const json = (await res.json()) as {
      submissions: ScholarSubmission[];
      knowledgeChecks: ScholarKc[];
    };
    setSubmissions(json.submissions);
    setChecks(json.knowledgeChecks);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/scholar/prepare", { cache: "no-store" })
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          const err = (await res.json().catch(() => null)) as { error?: { message: string } } | null;
          setErrorMsg(err?.error?.message ?? "Unable to load preparation review queue.");
          return;
        }
        const json = (await res.json()) as {
          submissions: ScholarSubmission[];
          knowledgeChecks: ScholarKc[];
        };
        if (!active) return;
        setSubmissions(json.submissions);
        setChecks(json.knowledgeChecks);
      })
      .catch(() => {
        if (active) setErrorMsg("Network error loading preparation review queue.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function openPrivateFile(id: string) {
    const res = await fetch(`/api/prepare/certificates/${id}/url`, { cache: "no-store" });
    const json = (await res.json()) as { signedUrl?: string; error?: { message: string } };
    if (res.ok && json.signedUrl) {
      window.open(json.signedUrl, "_blank", "noopener,noreferrer");
    } else {
      setFeedback(json.error?.message ?? "Could not open certificate file.");
    }
  }

  async function reviewCert(id: string, decision: "approve" | "reject") {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/scholar/prepare/certificates/${id}/review`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey(`rev-${decision}`),
        },
        body: JSON.stringify({ decision, reason: rejectReason.trim() || undefined }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      setFeedback(
        res.ok
          ? decision === "approve"
            ? "Certificate approved and logged to audit trail."
            : "Certificate rejected with reason logged."
          : json.error?.message ?? "Review failed.",
      );
      setRejectReason("");
      await loadQueue();
    } finally {
      setBusy(false);
    }
  }

  async function updateKc(id: string, action: "schedule" | "pass" | "fail" | "cancel") {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/scholar/prepare/knowledge-checks/${id}/update`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey(`kc-${action}`),
        },
        body: JSON.stringify({
          action,
          modality: schedModality,
          scheduledAt: schedAt ? new Date(schedAt).toISOString() : undefined,
          venueName: venueName.trim() || undefined,
          venueAddress: venueAddress.trim() || undefined,
          meetingInstructions: instructions.trim() || undefined,
          feedback: outcomeNote.trim() || undefined,
          reassessmentAllowedAfter: reassessAfter ? new Date(reassessAfter).toISOString() : null,
        }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      setFeedback(
        res.ok
          ? `Knowledge check updated: ${action}.`
          : json.error?.message ?? "Update failed.",
      );
      await loadQueue();
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <BrandLoader label="Loading preparation queue..." size="md" />;
  }

  if (errorMsg) {
    return (
      <div className="workspace-card">
        <p className="notice notice--error" role="alert">
          {errorMsg}
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <div className="workspace-card">
        <h2 className="workspace-card__title">
          Certificate review queue ({submissions.filter((s) => s.status === "pending_review").length} pending)
        </h2>
        {submissions.some((s) => s.status === "pending_review") && (
          <input
            className="field__input"
            placeholder="Rejection reason (required when rejecting a certificate)"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            style={{ marginTop: 8 }}
          />
        )}
        {submissions.length === 0 ? (
          <p className="workspace-card__copy" style={{ marginTop: 12 }}>
            No certificate submissions in your desk yet.
          </p>
        ) : (
          <ul className="state-ledger">
            {submissions.map((s) => (
              <li key={s.id}>
                <div>
                  <strong>{s.seekerAlias}</strong> &middot; {s.institutionName} ({s.courseName})
                  <div style={{ fontSize: 12.5, color: "var(--color-ink-muted)", marginTop: 3 }}>
                    Issued {s.issuedDate}
                    {s.certificateNumber ? ` · #${s.certificateNumber}` : ""}
                    {s.reviewReason ? ` · ${s.reviewReason}` : ""}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <span className="status-chip">{s.status}</span>
                  <button type="button" className="cta cta--ghost cta--sm" onClick={() => openPrivateFile(s.id)}>
                    Open file
                  </button>
                  {s.status === "pending_review" && (
                    <>
                      <button type="button" className="cta cta--sm" disabled={busy} onClick={() => reviewCert(s.id, "approve")}>
                        Approve
                      </button>
                      <button type="button" className="cta cta--ghost cta--sm" disabled={busy} onClick={() => reviewCert(s.id, "reject")}>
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
        <h2 className="workspace-card__title">
          Knowledge checks ({checks.filter((c) => ["requested", "scheduled", "reschedule_requested"].includes(c.status)).length} active)
        </h2>
        {checks.some((c) => ["requested", "scheduled", "reschedule_requested"].includes(c.status)) && (
          <div className="form-grid-2" style={{ marginTop: 10 }}>
            <input type="datetime-local" className="field__input" value={schedAt} onChange={(e) => setSchedAt(e.target.value)} aria-label="Appointment date and time" />
            <select className="field__input" value={schedModality} onChange={(e) => setSchedModality(e.target.value as "in_person" | "online" | "phone")}>
              <option value="in_person">In-person (default)</option>
              <option value="online">Online</option>
              <option value="phone">Phone</option>
            </select>
            <input className="field__input" placeholder="Approved public venue name (required in-person)" value={venueName} onChange={(e) => setVenueName(e.target.value)} />
            <input className="field__input" placeholder="Approved venue address (never private residence)" value={venueAddress} onChange={(e) => setVenueAddress(e.target.value)} />
            <input className="field__input" placeholder="Meeting instructions (optional)" value={instructions} onChange={(e) => setInstructions(e.target.value)} />
            <input className="field__input" placeholder="Outcome feedback (required on fail)" value={outcomeNote} onChange={(e) => setOutcomeNote(e.target.value)} />
            <label className="field">
              <span className="field__label">Optional reassessment date (scholar-chosen)</span>
              <input type="date" className="field__input" value={reassessAfter} onChange={(e) => setReassessAfter(e.target.value)} />
            </label>
          </div>
        )}

        {checks.length === 0 ? (
          <p className="workspace-card__copy" style={{ marginTop: 12 }}>
            No knowledge check requests in your desk yet.
          </p>
        ) : (
          <ul className="state-ledger">
            {checks.map((kc) => (
              <li key={kc.id}>
                <div style={{ flex: "1 1 260px" }}>
                  <strong>{kc.seekerAlias}</strong>{" "}
                  <span className="status-chip">{kc.status}</span>{" "}
                  <span className="status-chip">{kc.modality}</span>
                  <div style={{ fontSize: 12.5, color: "var(--color-ink-muted)", marginTop: 4 }}>
                    {kc.seekerNeighborhood ? `Area: ${kc.seekerNeighborhood} · ` : ""}
                    Mode: {kc.selectionMode}
                    {kc.scheduledAt ? ` · ${formatEatDateTime(kc.scheduledAt)}` : ""}
                    {kc.venueName ? ` · ${kc.venueName}` : ""}
                    {kc.rescheduleReason ? ` · Reschedule: ${kc.rescheduleReason}` : ""}
                  </div>
                </div>
                {["requested", "scheduled", "reschedule_requested"].includes(kc.status) && (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button type="button" className="cta cta--ghost cta--sm" disabled={busy} onClick={() => updateKc(kc.id, "schedule")}>
                      Schedule
                    </button>
                    <button type="button" className="cta cta--sm" disabled={busy} onClick={() => updateKc(kc.id, "pass")}>
                      Pass
                    </button>
                    <button type="button" className="cta cta--ghost cta--sm" disabled={busy} onClick={() => updateKc(kc.id, "fail")}>
                      Fail
                    </button>
                    <button type="button" className="cta cta--ghost cta--sm" disabled={busy} onClick={() => updateKc(kc.id, "cancel")}>
                      Cancel
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {feedback && (
          <p className="notice" role="status" style={{ marginTop: 14 }}>
            {feedback}
          </p>
        )}
      </div>
    </div>
  );
}
