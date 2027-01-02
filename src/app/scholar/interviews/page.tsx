"use client";

import { useCallback, useEffect, useState } from "react";
import { BrandLoader, BrandLoaderMark } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { formatEatDateTime } from "@/lib/prepare";
import { SCHOLAR_NAV } from "@/lib/workspace-nav";

interface AssignedSeeker {
  id: string;
  displayAlias: string;
  neighborhood: string | null;
  interviewStatus: string;
  preparationVerifiedAt: string | null;
}

interface ScholarInterview {
  id: string;
  seekerId: string;
  seekerAlias: string;
  seekerNeighborhood: string | null;
  scheduledAt: string;
  modality: "in_person" | "online" | "phone";
  venueName: string | null;
  venueAddress: string | null;
  meetingInstructions: string | null;
  status: string;
  outcome: string;
  scholarNotes: string;
  seekerConfirmedAt: string | null;
  rescheduleRequestedAt: string | null;
  rescheduleNote: string | null;
  followUpOf: string | null;
  completedAt: string | null;
}

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function toIsoFromLocal(value: string): string {
  if (!value) return "";
  // Treat entered time as EAT (+03:00) consistently.
  const hasTz = /[zZ]|[+-]\d{2}:\d{2}$/.test(value);
  return new Date(hasTz ? value : `${value}:00+03:00`).toISOString();
}

export default function ScholarInterviewsPage() {
  const [roleLabel, setRoleLabel] = useState("Scholar Desk");
  const [seekers, setSeekers] = useState<AssignedSeeker[]>([]);
  const [interviews, setInterviews] = useState<ScholarInterview[]>([]);
  const [rubricCount, setRubricCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Schedule form
  const [seekerId, setSeekerId] = useState("");
  const [followUpOf, setFollowUpOf] = useState<string | null>(null);
  const [scheduledAt, setScheduledAt] = useState("");
  const [modality, setModality] = useState<"in_person" | "online" | "phone">("in_person");
  const [venueName, setVenueName] = useState("");
  const [venueAddress, setVenueAddress] = useState("");
  const [meetingInstructions, setMeetingInstructions] = useState("");

  // Active row action state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<"ready_for_match" | "needs_followup" | "deferred">("ready_for_match");
  const [scholarNotes, setScholarNotes] = useState("");
  const [rescheduleAt, setRescheduleAt] = useState("");
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [wsRes, ivRes] = await Promise.all([
      fetch("/api/workspace", { cache: "no-store" }),
      fetch("/api/interviews", { cache: "no-store" }),
    ]);
    if (wsRes.status === 401 || ivRes.status === 401) {
      setErrorMsg("Please sign in through the Scholar Desk portal.");
      return;
    }
    if (!ivRes.ok) {
      setErrorMsg("Unable to load interviews for your desk.");
      return;
    }
    if (wsRes.ok) {
      const ws = (await wsRes.json()) as {
        roleLabel: string;
        assignedSeekers?: AssignedSeeker[];
      };
      setRoleLabel(`${ws.roleLabel} Desk · Interviews`);
      const list = ws.assignedSeekers ?? [];
      setSeekers(list);
      setSeekerId((prev) => prev || list[0]?.id || "");
    }
    const iv = (await ivRes.json()) as {
      interviews: ScholarInterview[];
      rubricTemplates?: Array<{ id: string }>;
    };
    setInterviews(iv.interviews ?? []);
    setRubricCount((iv.rubricTemplates ?? []).length);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/workspace", { cache: "no-store" }),
      fetch("/api/interviews", { cache: "no-store" }),
    ])
      .then(async ([wsRes, ivRes]) => {
        if (!active) return;
        if (wsRes.status === 401 || ivRes.status === 401) {
          setErrorMsg("Please sign in through the Scholar Desk portal.");
          return;
        }
        if (!ivRes.ok) {
          setErrorMsg("Unable to load interviews for your desk.");
          return;
        }
        if (wsRes.ok) {
          const ws = (await wsRes.json()) as {
            roleLabel: string;
            assignedSeekers?: AssignedSeeker[];
          };
          if (active) {
            setRoleLabel(`${ws.roleLabel} Desk · Interviews`);
            const list = ws.assignedSeekers ?? [];
            setSeekers(list);
            setSeekerId((prev) => prev || list[0]?.id || "");
          }
        }
        const iv = (await ivRes.json()) as {
          interviews: ScholarInterview[];
          rubricTemplates?: Array<{ id: string }>;
        };
        if (active) {
          setInterviews(iv.interviews ?? []);
          setRubricCount((iv.rubricTemplates ?? []).length);
        }
      })
      .catch(() => {
        if (active) setErrorMsg("Network error loading interviews.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSchedule(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/interviews", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey("iv-sched"),
        },
        body: JSON.stringify({
          seekerId,
          followUpOf,
          scheduledAt: toIsoFromLocal(scheduledAt),
          modality,
          venueName: venueName.trim() || null,
          venueAddress: venueAddress.trim() || null,
          meetingInstructions: meetingInstructions.trim() || null,
        }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      if (!res.ok) {
        setFeedback(json.error?.message ?? "Could not schedule interview.");
        return;
      }
      setFeedback("Interview scheduled and seeker notified (EAT).");
      setScheduledAt("");
      setVenueName("");
      setVenueAddress("");
      setMeetingInstructions("");
      setFollowUpOf(null);
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function runInterviewAction(id: string, body: Record<string, unknown>, okMsg: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/interviews/${id}/update`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey("iv-upd"),
        },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { error?: { message: string } };
      if (!res.ok) {
        setFeedback(json.error?.message ?? "Update failed.");
        return;
      }
      setFeedback(okMsg);
      setEditingId(null);
      setRescheduleId(null);
      setRescheduleAt("");
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceShell
      roleLabel={roleLabel}
      heading="Interviews"
      subtitle="Schedule same-gender readiness interviews in East Africa Time (EAT), confirm approved public venues, and keep notes private to your desk."
      navItems={SCHOLAR_NAV}
      onSignOutRedirect="/auth/scholar"
    >
      {loading && <BrandLoader label="Loading interviews..." size="md" />}

      {!loading && errorMsg && (
        <div className="workspace-card">
          <p className="notice notice--error" role="alert">{errorMsg}</p>
        </div>
      )}

      {!loading && !errorMsg && (
        <>
          <div className="workspace-card">
            <h2 className="workspace-card__title">
              {followUpOf ? "Schedule follow-up interview" : "Schedule an interview"}
            </h2>
            <p className="workspace-card__copy">
              In-person interviews require an approved public or institutional venue. Never enter private residential addresses.
              {rubricCount === 0
                ? " Structured rubric templates are ready for qualified scholars to populate."
                : ` ${rubricCount} approved rubric template(s) available.`}
            </p>

            {seekers.length === 0 ? (
              <p className="notice" style={{ marginTop: 14 }}>
                No seekers are assigned to your desk yet. Ask an admin to assign a seeker before scheduling.
              </p>
            ) : (
              <form onSubmit={handleSchedule} className="auth-form" style={{ marginTop: 16 }}>
                <div className="form-grid-2">
                  <label className="field">
                    <span className="field__label">Assigned seeker</span>
                    <select
                      className="field__input"
                      value={seekerId}
                      onChange={(e) => setSeekerId(e.target.value)}
                      required
                    >
                      {seekers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.displayAlias}{s.neighborhood ? ` · ${s.neighborhood}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="field">
                    <span className="field__label">Format</span>
                    <select
                      className="field__input"
                      value={modality}
                      onChange={(e) => setModality(e.target.value as "in_person" | "online" | "phone")}
                    >
                      <option value="in_person">In person (default)</option>
                      <option value="online">Remote / Online</option>
                      <option value="phone">Phone</option>
                    </select>
                  </label>
                </div>

                <label className="field">
                  <span className="field__label">Date &amp; time (EAT / Addis Ababa)</span>
                  <input
                    type="datetime-local"
                    required
                    className="field__input"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                  />
                </label>

                {modality === "in_person" && (
                  <div className="form-grid-2">
                    <label className="field">
                      <span className="field__label">Approved public venue name</span>
                      <input
                        type="text"
                        required
                        className="field__input"
                        placeholder="e.g. Community Mosque Study Room"
                        value={venueName}
                        onChange={(e) => setVenueName(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span className="field__label">Venue address</span>
                      <input
                        type="text"
                        required
                        className="field__input"
                        placeholder="e.g. Bole Sub-city, near Edna Mall"
                        value={venueAddress}
                        onChange={(e) => setVenueAddress(e.target.value)}
                      />
                    </label>
                  </div>
                )}

                <label className="field">
                  <span className="field__label">Instructions for seeker (optional)</span>
                  <textarea
                    className="field__input"
                    placeholder="Check-in room, reception note, or online meeting instructions."
                    value={meetingInstructions}
                    onChange={(e) => setMeetingInstructions(e.target.value)}
                  />
                </label>

                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <button type="submit" className="cta" disabled={busy} aria-busy={busy}>
                    {busy ? (
                      <>
                        <BrandLoaderMark size={18} subtle />
                        <span>Scheduling...</span>
                      </>
                    ) : (
                      "Schedule interview"
                    )}
                  </button>
                  {followUpOf && (
                    <button
                      type="button"
                      className="cta cta--ghost"
                      onClick={() => setFollowUpOf(null)}
                    >
                      Cancel follow-up mode
                    </button>
                  )}
                </div>
              </form>
            )}

            {feedback && (
              <p className="notice" role="status" style={{ marginTop: 14 }}>{feedback}</p>
            )}
          </div>

          <div className="workspace-card">
            <h2 className="workspace-card__title">Desk interviews ({interviews.length})</h2>
            {interviews.length === 0 ? (
              <p className="workspace-card__copy" style={{ marginTop: 8 }}>
                No interviews scheduled yet.
              </p>
            ) : (
              <div style={{ display: "grid", gap: 14, marginTop: 14 }}>
                {interviews.map((iv) => (
                  <div key={iv.id} className="c5-item-card">
                    <div className="c5-item-card__head">
                      <div>
                        <strong>{iv.seekerAlias}</strong>
                        {iv.seekerNeighborhood ? ` · ${iv.seekerNeighborhood}` : ""}
                        <p className="c5-meta">
                          {formatEatDateTime(iv.scheduledAt)} &middot; {iv.modality.replace("_", " ")}
                          {iv.venueName ? ` · ${iv.venueName}` : ""}
                        </p>
                      </div>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <span className="status-chip">{iv.status}</span>
                        <span className="status-chip">{iv.outcome}</span>
                        {iv.seekerConfirmedAt && (
                          <span className="status-chip">seeker confirmed</span>
                        )}
                      </div>
                    </div>

                    {iv.venueAddress && (
                      <p className="c5-meta">Venue address: {iv.venueAddress}</p>
                    )}
                    {iv.rescheduleNote && (
                      <p className="notice notice--compact">
                        Reschedule request: {iv.rescheduleNote}
                      </p>
                    )}
                    {iv.scholarNotes && (
                      <p className="c5-private-note">
                        <strong>Private scholar note:</strong> {iv.scholarNotes}
                      </p>
                    )}

                    <div className="workspace-actions" style={{ marginTop: 10 }}>
                      {["scheduled", "reschedule_requested"].includes(iv.status) && (
                        <>
                          <button
                            type="button"
                            className="cta cta--sm"
                            disabled={busy}
                            onClick={() => {
                              setEditingId(editingId === iv.id ? null : iv.id);
                              setRescheduleId(null);
                              setScholarNotes(iv.scholarNotes || "");
                            }}
                          >
                            Record outcome
                          </button>
                          <button
                            type="button"
                            className="cta cta--ghost cta--sm"
                            disabled={busy}
                            onClick={() => {
                              setRescheduleId(rescheduleId === iv.id ? null : iv.id);
                              setEditingId(null);
                            }}
                          >
                            Reschedule
                          </button>
                          <button
                            type="button"
                            className="cta cta--ghost cta--sm"
                            disabled={busy}
                            onClick={() =>
                              runInterviewAction(iv.id, { action: "cancel" }, "Interview cancelled.")
                            }
                          >
                            Cancel
                          </button>
                        </>
                      )}
                      {iv.status === "needs_followup" && (
                        <button
                          type="button"
                          className="cta cta--ghost cta--sm"
                          onClick={() => {
                            setSeekerId(iv.seekerId);
                            setFollowUpOf(iv.id);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                        >
                          Schedule follow-up
                        </button>
                      )}
                    </div>

                    {rescheduleId === iv.id && (
                      <div className="c5-inline-panel">
                        <label className="field">
                          <span className="field__label">New date &amp; time (EAT)</span>
                          <input
                            type="datetime-local"
                            className="field__input"
                            value={rescheduleAt}
                            onChange={(e) => setRescheduleAt(e.target.value)}
                          />
                        </label>
                        <button
                          type="button"
                          className="cta cta--sm"
                          disabled={busy || !rescheduleAt}
                          onClick={() =>
                            runInterviewAction(
                              iv.id,
                              { action: "reschedule", scheduledAt: toIsoFromLocal(rescheduleAt) },
                              "Interview rescheduled and seeker notified.",
                            )
                          }
                        >
                          Save new time
                        </button>
                      </div>
                    )}

                    {editingId === iv.id && (
                      <div className="c5-inline-panel">
                        <label className="field">
                          <span className="field__label">Recommendation / outcome</span>
                          <select
                            className="field__input"
                            value={outcome}
                            onChange={(e) =>
                              setOutcome(e.target.value as "ready_for_match" | "needs_followup" | "deferred")
                            }
                          >
                            <option value="ready_for_match">Ready for matching</option>
                            <option value="needs_followup">Needs follow-up interview</option>
                            <option value="deferred">Remain under review / deferred</option>
                          </select>
                        </label>
                        <label className="field">
                          <span className="field__label">Private scholar observations (never visible to seekers or walis)</span>
                          <textarea
                            className="field__input"
                            value={scholarNotes}
                            onChange={(e) => setScholarNotes(e.target.value)}
                            placeholder="Record private readiness notes..."
                          />
                        </label>
                        <button
                          type="button"
                          className="cta cta--sm"
                          disabled={busy}
                          onClick={() =>
                            runInterviewAction(
                              iv.id,
                              { action: "complete", outcome, scholarNotes },
                              outcome === "ready_for_match"
                                ? "Interview completed — seeker marked ready for matching."
                                : "Interview outcome saved.",
                            )
                          }
                        >
                          Save outcome
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </WorkspaceShell>
  );
}
