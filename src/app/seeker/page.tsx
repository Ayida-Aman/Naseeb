"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BrandLoader } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { formatEatDateTime } from "@/lib/prepare";
import { OFFICIAL_JOURNEY_STAGES } from "@/lib/states";

interface SeekerWorkspaceData {
  actor: { id: string; role: string };
  roleLabel: string;
  expectedScholarRole: string;
  assignedScholarAlias: string | null;
  assignedScholar: {
    id: string;
    displayAlias: string;
    role: string;
    bio: string | null;
    credentials: string | null;
    neighborhood: string | null;
    assignedAt: string | null;
  } | null;
  latestInterview: {
    id: string;
    scheduledAt: string;
    modality: string;
    venueName: string | null;
    venueAddress: string | null;
    meetingInstructions: string | null;
    status: string;
    outcome: string;
    seekerConfirmedAt: string | null;
    rescheduleRequestedAt: string | null;
  } | null;
  notifications: Array<{
    id: string;
    title: string;
    bodySafe: string;
    category: string;
    readAt: string | null;
    createdAt: string;
  }>;
  matchingState: string;
  hasVerifiedWali: boolean;
  profile: {
    displayAlias: string;
    gender: string | null;
    neighborhood: string | null;
    city: string;
    preparationMethod: string | null;
    preparationVerifiedAt: string | null;
    interviewStatus: string;
    readyForMatchAt: string | null;
  };
  waliLink: { status: string } | null;
  onboarding: { completedSteps: number; totalSteps: number };
  proposals: Array<{ id: string; status: string }>;
  threads: Array<{ id: string; status: string; stage: number }>;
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

export default function SeekerHomePage() {
  const [data, setData] = useState<SeekerWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [ivBusy, setIvBusy] = useState(false);
  const [ivFeedback, setIvFeedback] = useState<string | null>(null);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rescheduleNote, setRescheduleNote] = useState("");

  const loadWorkspace = useCallback(async () => {
    const res = await fetch("/api/workspace", { cache: "no-store" });
    if (res.status === 401) {
      setErrorMsg("Please sign in through the Seeker Portal to continue.");
      return;
    }
    if (!res.ok) {
      setErrorMsg("We could not load your journey right now.");
      return;
    }
    const json = (await res.json()) as SeekerWorkspaceData;
    if (json.actor.role !== "seeker") {
      setErrorMsg(`You are signed in as ${json.roleLabel}. Please use your assigned workspace.`);
      return;
    }
    setData(json);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/workspace", { cache: "no-store" })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          setErrorMsg("Please sign in through the Seeker Portal to continue.");
          return;
        }
        if (!res.ok) {
          setErrorMsg("We could not load your journey right now.");
          return;
        }
        const json = (await res.json()) as SeekerWorkspaceData;
        if (!active) return;
        if (json.actor.role !== "seeker") {
          setErrorMsg(`You are signed in as ${json.roleLabel}. Please use your assigned workspace.`);
          return;
        }
        setData(json);
      })
      .catch(() => {
        if (active) setErrorMsg("Network error while loading your journey.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function actOnInterview(
    interviewId: string,
    action: "confirm" | "request_reschedule" | "cancel",
    note?: string,
  ) {
    setIvBusy(true);
    setIvFeedback(null);
    try {
      const res = await fetch(`/api/interviews/${interviewId}/update`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey("seeker-iv"),
        },
        body: JSON.stringify({ action, note: note?.trim() || null }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      if (!res.ok) {
        setIvFeedback(json.error?.message ?? "Could not update interview.");
        return;
      }
      setIvFeedback(
        action === "confirm"
          ? "Attendance confirmed."
          : action === "request_reschedule"
            ? "Reschedule request sent to your scholar."
            : "Interview cancelled.",
      );
      setRescheduleOpen(false);
      setRescheduleNote("");
      await loadWorkspace();
    } finally {
      setIvBusy(false);
    }
  }

  let currentStageNum = 2;
  let nextTitle = "Prepare at your own pace";
  let nextBody =
    "Choose the preparation path that fits you best: upload an existing certificate, study an external course, or meet a scholar for a knowledge check.";
  let nextHref = "/prepare";
  let nextCta = "Go to Preparation";

  if (data) {
    const activeProposal = data.proposals[0];
    const activeThread = data.threads[0];
    const prepDone = Boolean(data.profile.preparationVerifiedAt);
    const profileDone = data.onboarding.completedSteps >= 5;

    if (!prepDone) {
      currentStageNum = 2;
    } else if (!profileDone || !data.hasVerifiedWali) {
      currentStageNum = 3;
      nextTitle = "Share your story & involve your wali";
      nextBody = !profileDone
        ? "A few thoughtful details help your assigned scholar introduce you with care."
        : "Your profile is ready. Once your wali confirms and is verified, you can move gently toward your scholar interview.";
      nextHref = "/onboarding";
      nextCta = profileDone ? "Check wali link" : "Continue profile";
    } else if (activeThread && activeProposal?.status === "active") {
      currentStageNum = 6;
      nextTitle = "Your guided conversation is open";
      nextBody =
        "Take your time sharing honest, respectful answers. Your scholar desk supervises every step for everyone's peace of mind.";
      nextHref = "/seeker/talk";
      nextCta = "Open conversation";
    } else if (activeProposal && activeProposal.status === "awaiting_response") {
      currentStageNum = 5;
      nextTitle = "A scholar-approved proposal awaits you";
      nextBody =
        "Both scholars have reviewed and approved this introduction. Take your time and respond privately whenever you feel ready.";
      nextHref = "/seeker/proposals";
      nextCta = "Review proposal";
    } else if (data.profile.readyForMatchAt) {
      currentStageNum = 4;
      nextTitle = "Ready for scholar matching";
      nextBody = `Your interview is complete and ${data.assignedScholarAlias ?? `your ${data.expectedScholarRole}`} can now review suitable introductions carefully on your behalf.`;
      nextHref = "/seeker/proposals";
      nextCta = "Check proposals";
    } else if (data.latestInterview && ["scheduled", "reschedule_requested"].includes(data.latestInterview.status)) {
      currentStageNum = 4;
      nextTitle = "Your scholar interview is scheduled";
      nextBody = `Meeting on ${formatEatDateTime(data.latestInterview.scheduledAt)}${data.latestInterview.venueName ? ` at ${data.latestInterview.venueName}` : ""}. Confirm or request a change below.`;
      nextHref = "/seeker#interview-card";
      nextCta = "View interview";
    } else {
      currentStageNum = 4;
      nextTitle = `Meet your ${data.expectedScholarRole}`;
      nextBody = `Your preparation and wali verification are complete. ${data.assignedScholarAlias ?? `Your assigned ${data.expectedScholarRole}`} will schedule your readiness interview soon.`;
      nextHref = "/prepare";
      nextCta = "View preparation";
    }
  }

  return (
    <WorkspaceShell
      roleLabel={data?.roleLabel ?? "Seeker Workspace"}
      heading={data ? `Peace be upon you, ${data.profile.displayAlias}` : "Your Journey"}
      subtitle={
        data?.profile.gender === "female"
          ? "A calm, protected space guided by an Ustadhah and your wali — with your private consent at every step."
          : "A calm, intentional space guided by an Ustadh and your family — with one thoughtful match at a time."
      }
      navItems={SEEKER_NAV}
      onSignOutRedirect="/auth/seeker"
    >
      {loading && <BrandLoader label="Loading your space..." size="md" />}

      {!loading && errorMsg && (
        <div className="workspace-card">
          <h2 className="workspace-card__title">Sign in to continue</h2>
          <p className="workspace-card__copy">{errorMsg}</p>
          <div className="workspace-actions">
            <Link href="/auth/seeker" className="cta">Go to Seeker Portal</Link>
          </div>
        </div>
      )}

      {!loading && data && (
        <>
          <div className="next-step-card">
            <div>
              <p className="workspace-card__label" style={{ marginBottom: 4 }}>
                Your next step &middot; Stage 0{currentStageNum}
              </p>
              <h2 className="next-step-card__title">{nextTitle}</h2>
              <p className="next-step-card__body">{nextBody}</p>
            </div>
            <Link href={nextHref} className="cta cta--ivory">
              {nextCta} &rarr;
            </Link>
          </div>

          <div className="journey-compact" aria-label="Eight-stage marriage journey progress">
            {OFFICIAL_JOURNEY_STAGES.map((s) => {
              const cls =
                s.stage < currentStageNum
                  ? "journey-compact__step journey-compact__step--done"
                  : s.stage === currentStageNum
                    ? "journey-compact__step journey-compact__step--current"
                    : "journey-compact__step";
              return (
                <span key={s.num} className={cls}>
                  <span className="tabular-nums">{s.num}</span>
                  <span>{s.label}</span>
                </span>
              );
            })}
          </div>

          <div className="form-grid-2">
            <div className="workspace-card">
              <p className="eyebrow" style={{ marginBottom: 8 }}>Family &amp; Wali</p>
              <h3 className="workspace-card__title" style={{ fontSize: 22 }}>
                {data.hasVerifiedWali
                  ? "Your wali is verified"
                  : data.waliLink
                    ? "Wali confirmation in progress"
                    : "Not linked yet"}
              </h3>
              <p className="workspace-card__copy">
                {data.hasVerifiedWali
                  ? "Your family is quietly connected. Only you can accept or decline a proposal."
                  : "Adding a trusted wali protects every conversation before introductions open."}
              </p>
              <div className="workspace-actions" style={{ marginTop: 16 }}>
                <Link href="/onboarding" className="cta cta--ghost cta--sm">
                  {data.hasVerifiedWali ? "View profile" : "Link your wali"}
                </Link>
              </div>
            </div>

            <div className="workspace-card">
              <p className="eyebrow" style={{ marginBottom: 8 }}>Assigned Scholar</p>
              <h3 className="workspace-card__title" style={{ fontSize: 22 }}>
                {data.assignedScholar?.displayAlias ?? `Assigned ${data.expectedScholarRole} pending`}
              </h3>
              {data.assignedScholar?.credentials && (
                <p className="c5-meta" style={{ marginTop: 4 }}>{data.assignedScholar.credentials}</p>
              )}
              <p className="workspace-card__copy" style={{ marginTop: 6 }}>
                {data.assignedScholar?.bio ||
                  `Your ${data.expectedScholarRole} guides your readiness review, interview, and scholar-approved introductions.`}
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                <span className="status-chip">
                  {data.assignedScholar ? "assigned" : "pending_assignment"}
                </span>
                <span className="status-chip">
                  {data.profile.readyForMatchAt
                    ? "ready_for_matching"
                    : data.profile.preparationVerifiedAt
                      ? "prep_verified"
                      : "awaiting_prep"}
                </span>
              </div>
            </div>
          </div>

          {data.latestInterview && (
            <div id="interview-card" className="workspace-card">
              <div className="c5-item-card__head">
                <div>
                  <p className="eyebrow" style={{ marginBottom: 4 }}>Stage 04 &middot; Scholar Interview</p>
                  <h3 className="workspace-card__title" style={{ fontSize: 22 }}>
                    {formatEatDateTime(data.latestInterview.scheduledAt)}
                  </h3>
                  <p className="c5-meta">
                    Format: {data.latestInterview.modality.replace("_", " ")}
                    {data.latestInterview.venueName ? ` · ${data.latestInterview.venueName}` : ""}
                  </p>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <span className="status-chip">{data.latestInterview.status}</span>
                  {data.latestInterview.seekerConfirmedAt && (
                    <span className="status-chip">confirmed</span>
                  )}
                </div>
              </div>
              {data.latestInterview.venueAddress && (
                <p className="workspace-card__copy" style={{ marginTop: 8 }}>
                  Venue address: {data.latestInterview.venueAddress}
                </p>
              )}
              {data.latestInterview.meetingInstructions && (
                <p className="c5-meta" style={{ marginTop: 4 }}>
                  Instructions: {data.latestInterview.meetingInstructions}
                </p>
              )}

              {["scheduled", "reschedule_requested"].includes(data.latestInterview.status) && (
                <div className="workspace-actions" style={{ marginTop: 14 }}>
                  {!data.latestInterview.seekerConfirmedAt && data.latestInterview.status === "scheduled" && (
                    <button
                      type="button"
                      className="cta cta--sm"
                      disabled={ivBusy}
                      onClick={() => actOnInterview(data.latestInterview!.id, "confirm")}
                    >
                      Confirm attendance
                    </button>
                  )}
                  <button
                    type="button"
                    className="cta cta--ghost cta--sm"
                    disabled={ivBusy}
                    onClick={() => setRescheduleOpen((v) => !v)}
                  >
                    Request reschedule
                  </button>
                  <button
                    type="button"
                    className="cta cta--ghost cta--sm"
                    disabled={ivBusy}
                    onClick={() => actOnInterview(data.latestInterview!.id, "cancel")}
                  >
                    Cancel
                  </button>
                </div>
              )}

              {rescheduleOpen && (
                <div className="c5-inline-panel">
                  <label className="field">
                    <span className="field__label">Preferred alternative time or note</span>
                    <input
                      type="text"
                      className="field__input"
                      placeholder="e.g. Prefer Thursday afternoon after 3 PM EAT"
                      value={rescheduleNote}
                      onChange={(e) => setRescheduleNote(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="cta cta--sm"
                    disabled={ivBusy}
                    onClick={() =>
                      actOnInterview(
                        data.latestInterview!.id,
                        "request_reschedule",
                        rescheduleNote,
                      )
                    }
                  >
                    Send request
                  </button>
                </div>
              )}

              {ivFeedback && (
                <p className="notice notice--compact" role="status" style={{ marginTop: 12 }}>
                  {ivFeedback}
                </p>
              )}
            </div>
          )}

          {data.notifications && data.notifications.length > 0 && (
            <div className="workspace-card">
              <p className="eyebrow" style={{ marginBottom: 8 }}>Recent updates</p>
              <ul className="state-ledger" style={{ marginTop: 0 }}>
                {data.notifications.map((n) => (
                  <li key={n.id}>
                    <div>
                      <strong>{n.title}</strong>
                      <p className="c5-meta">{n.bodySafe}</p>
                    </div>
                    <span className="status-chip">{n.category}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </WorkspaceShell>
  );
}
