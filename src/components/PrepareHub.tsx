"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BrandLoader, BrandLoaderMark } from "@/components/BrandLoader";
import { formatEatDateTime } from "@/lib/prepare";

interface PrepareData {
  profile: {
    id: string;
    role: string;
    displayAlias: string;
    gender: "male" | "female" | null;
    neighborhood: string | null;
    expectedScholarRole: "ustadh" | "ustadhah" | null;
    preparationMethod: string | null;
    preparationVerifiedAt: string | null;
    isPreparationVerified: boolean;
  };
  submissions: Array<{
    id: string;
    institutionName: string;
    courseName: string;
    certificateNumber: string | null;
    issuedDate: string;
    status: string;
    reviewReason: string | null;
    createdAt: string;
  }>;
  knowledgeChecks: Array<{
    id: string;
    selectionMode: string;
    preferredScholarAlias: string | null;
    assignedScholarAlias: string | null;
    modality: string;
    scheduledAt: string | null;
    venueName: string | null;
    venueAddress: string | null;
    meetingInstructions: string | null;
    status: string;
    rescheduleReason: string | null;
    cancellationReason: string | null;
    feedback: string | null;
    assessedAt: string | null;
    reassessmentAllowedAfter: string | null;
  }>;
  availableScholars: Array<{
    id: string;
    role: "ustadh" | "ustadhah";
    displayAlias: string;
    neighborhood: string | null;
    serviceAreas: string[];
    city: string;
    proximityLabel: string;
  }>;
  externalCourses: Array<{
    id: string;
    name: string;
    url: string;
    summary: string;
  }>;
}

type PathTab = "certificate" | "external" | "knowledge_check";

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function PrepareHub() {
  const [data, setData] = useState<PrepareData | null>(null);
  const [tab, setTab] = useState<PathTab>("certificate");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Path 1 state
  const [institutionName, setInstitutionName] = useState("");
  const [courseName, setCourseName] = useState("");
  const [certificateNumber, setCertificateNumber] = useState("");
  const [issuedDate, setIssuedDate] = useState("");
  const [file, setFile] = useState<File | null>(null);

  // Path 3 state (in-person default!)
  const [selectionMode, setSelectionMode] = useState<"nearest" | "selected" | "assign_for_me">("nearest");
  const [preferredScholarId, setPreferredScholarId] = useState("");
  const [modality, setModality] = useState<"in_person" | "online" | "phone">("in_person");
  const [seekerNote, setSeekerNote] = useState("");
  const [manageReason, setManageReason] = useState("");

  const loadData = useCallback(async () => {
    const res = await fetch("/api/prepare", { cache: "no-store" });
    if (res.status === 401) {
      setErrorMsg("Please sign in to access Stage 2 preparation.");
      return;
    }
    if (!res.ok) {
      setErrorMsg("Could not load preparation options.");
      return;
    }
    setData((await res.json()) as PrepareData);
    setErrorMsg(null);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/prepare", { cache: "no-store" })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          setErrorMsg("Please sign in to access Stage 2 preparation.");
          return;
        }
        if (!res.ok) {
          setErrorMsg("Could not load preparation options.");
          return;
        }
        setData((await res.json()) as PrepareData);
      })
      .catch(() => {
        if (active) setErrorMsg("Network error loading preparation hub.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function submitCertificate(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      setErrorMsg("Please choose a certificate file (PDF, JPEG, PNG, or WebP).");
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.set("institutionName", institutionName.trim());
      fd.set("courseName", courseName.trim());
      if (certificateNumber.trim()) fd.set("certificateNumber", certificateNumber.trim());
      fd.set("issuedDate", issuedDate);
      fd.set("file", file);

      const res = await fetch("/api/prepare/certificate", {
        method: "POST",
        headers: { "Idempotency-Key": makeKey("prep-cert") },
        body: fd,
      });
      const json = (await res.json()) as { error?: { message: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Certificate upload failed.");
        return;
      }
      setFeedback("Certificate submitted securely for manual scholar review. Approval is never automatic.");
      setInstitutionName("");
      setCourseName("");
      setCertificateNumber("");
      setIssuedDate("");
      setFile(null);
      await loadData();
    } finally {
      setBusy(false);
    }
  }

  async function viewCertificate(submissionId: string) {
    const res = await fetch(`/api/prepare/certificates/${submissionId}/url`, {
      cache: "no-store",
    });
    const json = (await res.json()) as { signedUrl?: string; error?: { message: string } };
    if (res.ok && json.signedUrl) {
      window.open(json.signedUrl, "_blank", "noopener,noreferrer");
    } else {
      setErrorMsg(json.error?.message ?? "Could not open private certificate link.");
    }
  }

  async function requestKnowledgeCheck(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/prepare/knowledge-check", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey("prep-kc"),
        },
        body: JSON.stringify({
          selectionMode,
          preferredScholarId: selectionMode === "selected" ? preferredScholarId : null,
          modality,
          seekerNote,
        }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Could not submit knowledge check request.");
        return;
      }
      setFeedback("Knowledge check requested. An authorized scholar will confirm your appointment and approved venue.");
      setSeekerNote("");
      await loadData();
    } finally {
      setBusy(false);
    }
  }

  async function manageKnowledgeCheck(id: string, action: "request_reschedule" | "cancel") {
    setBusy(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/prepare/knowledge-checks/${id}/manage`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey(`kc-${action}`),
        },
        body: JSON.stringify({ action, reason: manageReason.trim() }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Update failed.");
        return;
      }
      setFeedback(
        action === "cancel"
          ? "Appointment cancelled."
          : "Reschedule request sent to the scholar.",
      );
      setManageReason("");
      await loadData();
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <BrandLoader label="Loading Stage 2 preparation options..." size="md" />;
  }

  if (!data) {
    return (
      <div className="workspace-card">
        <h2 className="workspace-card__title">Sign in required</h2>
        <p className="workspace-card__copy">{errorMsg ?? "Sign in to verify your preparation."}</p>
        <div className="workspace-actions">
          <Link href="/auth?next=/prepare" className="cta">Sign in</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="workspace-grid">
      <div style={{ display: "grid", gap: 20 }}>
        <div className="workspace-card">
          <div className="workspace-card__head">
            <h2 className="workspace-card__title" style={{ marginBottom: 0 }}>
              Choose one preparation path
            </h2>
            <span className="status-chip">
              {data.profile.isPreparationVerified
                ? `verified · ${data.profile.preparationMethod}`
                : "pending_preparation"}
            </span>
          </div>
          <p className="workspace-card__copy">
            Stage 3 unlocks only after a <strong>manually approved certificate</strong> or a{" "}
            <strong>manually passed knowledge check</strong>. We do not run an in-house video course or auto-approve certificates.
          </p>

          <div className="auth-tabs" role="group" aria-label="Preparation paths">
            <button type="button" className="filter-pill" aria-pressed={tab === "certificate"} onClick={() => setTab("certificate")}>
              Path 1 &middot; Upload Certificate
            </button>
            <button type="button" className="filter-pill" aria-pressed={tab === "external"} onClick={() => setTab("external")}>
              Path 2 &middot; External Courses
            </button>
            <button type="button" className="filter-pill" aria-pressed={tab === "knowledge_check"} onClick={() => setTab("knowledge_check")}>
              Path 3 &middot; Knowledge Check
            </button>
          </div>

          {errorMsg && (
            <p className="notice notice--error" role="alert" style={{ marginTop: 16 }}>
              {errorMsg}
            </p>
          )}
          {feedback && (
            <p className="notice" role="status" style={{ marginTop: 16 }}>
              {feedback}
            </p>
          )}

          {tab === "certificate" && (
            <div style={{ marginTop: 22, display: "grid", gap: 18 }}>
              <form onSubmit={submitCertificate} style={{ display: "grid", gap: 14 }}>
                <div className="form-grid-2">
                  <label className="field">
                    <span className="field__label">Institution / provider name</span>
                    <input
                      required
                      className="field__input"
                      placeholder="e.g. Zad Academy"
                      value={institutionName}
                      onChange={(e) => setInstitutionName(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span className="field__label">Course / program name</span>
                    <input
                      required
                      className="field__input"
                      placeholder="e.g. Islamic Studies Level 1"
                      value={courseName}
                      onChange={(e) => setCourseName(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span className="field__label">Certificate number (optional)</span>
                    <input
                      className="field__input"
                      placeholder="If listed on your certificate"
                      value={certificateNumber}
                      onChange={(e) => setCertificateNumber(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span className="field__label">Completion / issue date</span>
                    <input
                      required
                      type="date"
                      className="field__input"
                      value={issuedDate}
                      onChange={(e) => setIssuedDate(e.target.value)}
                    />
                  </label>
                </div>
                <label className="field">
                  <span className="field__label">Certificate file (private storage · PDF, JPEG, PNG, WebP · max 10 MB)</span>
                  <input
                    required
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    className="field__input"
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                <div>
                  <button type="submit" className="cta" disabled={busy} aria-busy={busy}>
                    {busy ? (
                      <>
                        <BrandLoaderMark size={18} subtle />
                        <span>Uploading...</span>
                      </>
                    ) : (
                      "Submit certificate for manual review"
                    )}
                  </button>
                </div>
              </form>

              {data.submissions.length > 0 && (
                <ul className="state-ledger">
                  {data.submissions.map((sub) => (
                    <li key={sub.id}>
                      <div>
                        <strong>{sub.institutionName}</strong> &mdash; {sub.courseName}
                        <div style={{ fontSize: 12.5, color: "var(--color-ink-muted)", marginTop: 4 }}>
                          Issued {sub.issuedDate}
                          {sub.certificateNumber ? ` · #${sub.certificateNumber}` : ""}
                          {sub.reviewReason ? ` · Note: ${sub.reviewReason}` : ""}
                        </div>
                        {sub.status === "rejected" && (
                          <div style={{ fontSize: 12.5, color: "var(--color-primary-deep)", marginTop: 6 }}>
                            Next step: re-upload a corrected certificate above, explore{" "}
                            <button type="button" onClick={() => setTab("external")} style={{ textDecoration: "underline", background: "none", border: "none", cursor: "pointer", color: "inherit", fontWeight: 600 }}>
                              external courses
                            </button>
                            , or{" "}
                            <button type="button" onClick={() => setTab("knowledge_check")} style={{ textDecoration: "underline", background: "none", border: "none", cursor: "pointer", color: "inherit", fontWeight: 600 }}>
                              request a knowledge check
                            </button>
                            .
                          </div>
                        )}
                      </div>
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <span className="status-chip">{sub.status}</span>
                        <button type="button" className="cta cta--ghost cta--sm" onClick={() => viewCertificate(sub.id)}>
                          View file
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {tab === "external" && (
            <div style={{ marginTop: 22, display: "grid", gap: 16 }}>
              {data.externalCourses.map((course) => (
                <div key={course.id} className="auth-card__note" style={{ marginTop: 0 }}>
                  <p style={{ fontWeight: 600, fontSize: 16, color: "var(--color-primary-deep)" }}>
                    {course.name}
                  </p>
                  <p style={{ marginTop: 6 }}>{course.summary}</p>
                  <div className="workspace-actions" style={{ marginTop: 14 }}>
                    <a
                      href={course.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="cta cta--sm"
                    >
                      Visit {course.name} &rarr;
                    </a>
                  </div>
                </div>
              ))}
              <p className="workspace-card__copy">
                Other recognized Islamic or marriage preparation courses are also welcome.
                Recognition criteria remain pending qualified scholar review. After completing
                your learning, return here to choose Path 1 or Path 3:
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                <button type="button" className="cta cta--ghost cta--sm" onClick={() => setTab("certificate")}>
                  Return to upload certificate
                </button>
                <button type="button" className="cta cta--ghost cta--sm" onClick={() => setTab("knowledge_check")}>
                  Request a knowledge check
                </button>
              </div>
            </div>
          )}

          {tab === "knowledge_check" && (
            <div style={{ marginTop: 22, display: "grid", gap: 18 }}>
              {!data.profile.gender && (
                <p className="notice notice--error">
                  Please set your gender in <Link href="/onboarding" style={{ textDecoration: "underline" }}>onboarding</Link> before requesting a same-gender scholar assessment.
                </p>
              )}

              <form onSubmit={requestKnowledgeCheck} style={{ display: "grid", gap: 14 }}>
                <div className="form-grid-2">
                  <label className="field">
                    <span className="field__label">How should we assign your {data.profile.expectedScholarRole ?? "scholar"}?</span>
                    <select
                      className="field__input"
                      value={selectionMode}
                      onChange={(e) => setSelectionMode(e.target.value as "nearest" | "selected" | "assign_for_me")}
                    >
                      <option value="nearest">Nearest available by neighborhood / service area</option>
                      <option value="selected">Choose a known registered scholar</option>
                      <option value="assign_for_me">Request assignment for me</option>
                    </select>
                  </label>
                  <label className="field">
                    <span className="field__label">Preferred format (in-person is default)</span>
                    <select
                      className="field__input"
                      value={modality}
                      onChange={(e) => setModality(e.target.value as "in_person" | "online" | "phone")}
                    >
                      <option value="in_person">In-person at an approved public venue (default)</option>
                      <option value="online">Online (optional alternative)</option>
                      <option value="phone">Phone (optional alternative)</option>
                    </select>
                  </label>
                </div>

                {selectionMode === "selected" && (
                  <label className="field">
                    <span className="field__label">Registered same-gender scholars ({data.availableScholars.length})</span>
                    <select
                      required
                      className="field__input"
                      value={preferredScholarId}
                      onChange={(e) => setPreferredScholarId(e.target.value)}
                    >
                      <option value="">Select a scholar</option>
                      {data.availableScholars.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.displayAlias} &middot; {s.proximityLabel}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {selectionMode === "nearest" && data.availableScholars.length > 0 && (
                  <p className="notice" style={{ fontSize: 13 }}>
                    Nearest available {data.profile.expectedScholarRole}:{" "}
                    <strong>{data.availableScholars[0].displayAlias}</strong>{" "}
                    ({data.availableScholars[0].proximityLabel}).
                  </p>
                )}

                <label className="field">
                  <span className="field__label">Optional note / preferred days</span>
                  <textarea
                    rows={2}
                    maxLength={500}
                    className="field__input"
                    placeholder="e.g. Prior Islamic studies completed; prefer weekday afternoons."
                    value={seekerNote}
                    onChange={(e) => setSeekerNote(e.target.value)}
                  />
                </label>

                <div>
                  <button
                    type="submit"
                    className="cta"
                    disabled={busy || !data.profile.gender}
                    aria-busy={busy}
                  >
                    {busy ? (
                      <>
                        <BrandLoaderMark size={18} subtle />
                        <span>Submitting...</span>
                      </>
                    ) : (
                      "Request knowledge check"
                    )}
                  </button>
                </div>
              </form>

              {data.knowledgeChecks.length > 0 && (
                <div style={{ display: "grid", gap: 12 }}>
                  <input
                    className="field__input"
                    placeholder="Optional reason if requesting reschedule or cancellation"
                    value={manageReason}
                    onChange={(e) => setManageReason(e.target.value)}
                  />
                  <ul className="state-ledger">
                    {data.knowledgeChecks.map((kc) => (
                      <li key={kc.id}>
                        <div style={{ flex: "1 1 280px" }}>
                          <strong>{kc.assignedScholarAlias ?? kc.preferredScholarAlias ?? "Assignment pending"}</strong>{" "}
                          <span className="status-chip">{kc.status}</span>{" "}
                          <span className="status-chip">{kc.modality}</span>
                          {kc.scheduledAt && (
                            <div style={{ fontSize: 13, color: "var(--color-primary-deep)", marginTop: 6 }}>
                              Appointment: <strong className="tabular-nums">{formatEatDateTime(kc.scheduledAt)}</strong>
                              {kc.venueName && (
                                <>
                                  <br />
                                  Approved venue: <strong>{kc.venueName}</strong> &mdash; {kc.venueAddress}
                                </>
                              )}
                              {kc.meetingInstructions && (
                                <>
                                  <br />
                                  Instructions: {kc.meetingInstructions}
                                </>
                              )}
                            </div>
                          )}
                          {kc.feedback && (
                            <div style={{ fontSize: 13, color: "var(--color-ink-secondary)", marginTop: 6 }}>
                              Scholar feedback: {kc.feedback}
                            </div>
                          )}
                          {kc.status === "failed" && (
                            <div style={{ fontSize: 12.5, color: "var(--color-primary-deep)", marginTop: 6 }}>
                              {kc.reassessmentAllowedAfter
                                ? `Reassessment allowed after ${formatEatDateTime(kc.reassessmentAllowedAfter)}. `
                                : "Reassessment timing will be guided by your scholar. "}
                              <button type="button" onClick={() => setTab("external")} style={{ textDecoration: "underline", background: "none", border: "none", cursor: "pointer", color: "inherit", fontWeight: 600 }}>
                                View external learning options
                              </button>
                            </div>
                          )}
                        </div>
                        {["requested", "scheduled", "reschedule_requested"].includes(kc.status) && (
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            {kc.status === "scheduled" && (
                              <button type="button" className="cta cta--ghost cta--sm" disabled={busy} onClick={() => manageKnowledgeCheck(kc.id, "request_reschedule")}>
                                Request reschedule
                              </button>
                            )}
                            <button type="button" className="cta cta--ghost cta--sm" disabled={busy} onClick={() => manageKnowledgeCheck(kc.id, "cancel")}>
                              Cancel
                            </button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <aside className="workspace-card workspace-card--dark" aria-label="Verification safeguards">
        <p className="workspace-card__label">Stage 2 safeguards</p>
        <p className="workspace-card__copy">
          Certificates live in private storage and are viewed only through short-lived
          authorized links. Approved meeting venues for in-person checks are public
          or community halls &mdash; never private residences.
        </p>
        <ul className="checklist-dark">
          <li>Manual review only (never auto-approved)</li>
          <li>Same-gender scholar assignment enforced</li>
          <li>All outcomes logged in the audit chain</li>
          <li>External recognition criteria pending scholar review</li>
        </ul>
      </aside>
    </div>
  );
}
