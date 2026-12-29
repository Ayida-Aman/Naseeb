"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BrandLoader } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { OFFICIAL_JOURNEY_STAGES } from "@/lib/states";

interface SeekerWorkspaceData {
  actor: { id: string; role: string };
  roleLabel: string;
  expectedScholarRole: string;
  assignedScholarAlias: string | null;
  hasVerifiedWali: boolean;
  profile: {
    displayAlias: string;
    gender: string | null;
    neighborhood: string | null;
    city: string;
    preparationMethod: string | null;
    preparationVerifiedAt: string | null;
    interviewStatus: string;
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

export default function SeekerHomePage() {
  const [data, setData] = useState<SeekerWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  // Derive one calm, personal next step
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
        : "Your profile is ready. Once your wali confirms and is verified, you can move gently toward scholar review.";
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
    } else {
      currentStageNum = 4;
      nextTitle = "You are ready for scholar care";
      nextBody = `Your preparation and wali verification are complete. Your ${data.expectedScholarRole} will reach out when the next step is ready.`;
      nextHref = "/seeker/proposals";
      nextCta = "View proposals";
    }
  }

  return (
    <WorkspaceShell
      roleLabel={data?.roleLabel ?? "Seeker"}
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
              <p className="eyebrow" style={{ marginBottom: 8 }}>Scholar Supervision</p>
              <h3 className="workspace-card__title" style={{ fontSize: 22 }}>
                {data.assignedScholarAlias ?? `Assigned ${data.expectedScholarRole} pending`}
              </h3>
              <p className="workspace-card__copy">
                {data.profile.preparationVerifiedAt
                  ? `Preparation verified (${data.profile.preparationMethod}). Interview scheduling is an upcoming release.`
                  : "Complete Stage 02 preparation whenever you are ready to move closer to your scholar introduction."}
              </p>
              <div className="workspace-actions" style={{ marginTop: 16 }}>
                <Link href="/prepare" className="cta cta--ghost cta--sm">
                  {data.profile.preparationVerifiedAt ? "View preparation" : "Choose a path"}
                </Link>
              </div>
            </div>
          </div>
        </>
      )}
    </WorkspaceShell>
  );
}
