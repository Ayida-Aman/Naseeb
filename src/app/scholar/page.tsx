"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BrandLoader } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { SCHOLAR_NAV } from "@/lib/workspace-nav";

interface ScholarWorkspaceData {
  actor: { id: string; role: string };
  roleLabel: string;
  deskGenderScope: "male" | "female";
  profile: { displayAlias: string };
  assignedSeekers: Array<{ id: string }>;
  heldMessagesCount: number;
  upcomingInterviewsCount?: number;
  readyForMatchCount?: number;
  recommendationsPendingCount?: number;
  proposals: Array<{ id: string; status: string }>;
}

interface ScholarPrepareCounts {
  pendingCerts: number;
  activeKcs: number;
}

export default function ScholarHomePage() {
  const [data, setData] = useState<ScholarWorkspaceData | null>(null);
  const [prepCounts, setPrepCounts] = useState<ScholarPrepareCounts>({
    pendingCerts: 0,
    activeKcs: 0,
  });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/workspace", { cache: "no-store" }),
      fetch("/api/scholar/prepare", { cache: "no-store" }),
    ])
      .then(async ([wsRes, prepRes]) => {
        if (!active) return;
        if (wsRes.status === 401) {
          setErrorMsg("Please sign in through the Scholar Desk portal.");
          return;
        }
        if (!wsRes.ok) {
          setErrorMsg("Unable to load Scholar Desk.");
          return;
        }
        const json = (await wsRes.json()) as ScholarWorkspaceData;
        if (json.actor.role !== "ustadh" && json.actor.role !== "ustadhah") {
          setErrorMsg(
            `The Scholar Desk is restricted to Ustadh and Ustadhah accounts. You are signed in as ${json.roleLabel}.`,
          );
          return;
        }
        setData(json);
        if (prepRes.ok) {
          const p = (await prepRes.json()) as {
            submissions: Array<{ status: string }>;
            knowledgeChecks: Array<{ status: string }>;
          };
          setPrepCounts({
            pendingCerts: p.submissions.filter((s) => s.status === "pending_review").length,
            activeKcs: p.knowledgeChecks.filter((k) =>
              ["requested", "scheduled", "reschedule_requested"].includes(k.status),
            ).length,
          });
        }
      })
      .catch(() => {
        if (active) setErrorMsg("Network error loading Scholar Desk.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const totalPrepActions = prepCounts.pendingCerts + prepCounts.activeKcs;
  const navWithBadges = SCHOLAR_NAV.map((item) =>
    item.href === "/scholar/prepare"
      ? { ...item, badge: totalPrepActions }
      : item.href === "/scholar/interviews"
        ? { ...item, badge: data?.upcomingInterviewsCount ?? 0 }
        : item.href === "/scholar/matching"
          ? { ...item, badge: data?.recommendationsPendingCount ?? 0 }
          : item,
  );

  return (
    <WorkspaceShell
      roleLabel={data ? `${data.roleLabel} Desk · ${data.deskGenderScope} seekers` : "Scholar Desk"}
      heading={
        data?.actor.role === "ustadhah"
          ? "Ustadhah Desk"
          : data?.actor.role === "ustadh"
            ? "Ustadh Desk"
            : "Scholar Desk"
      }
      subtitle="Focused overview of your assigned seekers, interviews, preparation reviews, explainable matching shortlist, and dual-scholar proposal approvals."
      navItems={navWithBadges}
      onSignOutRedirect="/auth/scholar"
    >
      {loading && <BrandLoader label="Loading desk overview..." size="md" />}

      {!loading && errorMsg && (
        <div className="workspace-card">
          <h2 className="workspace-card__title">Access restricted</h2>
          <p className="workspace-card__copy">{errorMsg}</p>
          <div className="workspace-actions">
            <Link href="/auth/scholar" className="cta">Scholar sign in</Link>
          </div>
        </div>
      )}

      {!loading && data && (
        <>
          <div className="metric-grid">
            <Link href="/scholar/interviews" className="metric-card">
              <span className="metric-card__label">Upcoming Interviews</span>
              <span className="metric-card__value tabular-nums">{data.upcomingInterviewsCount ?? 0}</span>
              <span className="metric-card__hint">Scheduled &amp; reschedule requests</span>
            </Link>
            <Link href="/scholar/prepare" className="metric-card">
              <span className="metric-card__label">Preparation Queue</span>
              <span className="metric-card__value tabular-nums">{totalPrepActions}</span>
              <span className="metric-card__hint">
                {prepCounts.pendingCerts} cert(s) &middot; {prepCounts.activeKcs} KC(s)
              </span>
            </Link>
            <Link href="/scholar/seekers" className="metric-card">
              <span className="metric-card__label">Assigned Seekers</span>
              <span className="metric-card__value tabular-nums">{data.assignedSeekers.length}</span>
              <span className="metric-card__hint">
                {data.readyForMatchCount ?? 0} ready for matching
              </span>
            </Link>
            <Link href="/scholar/matching" className="metric-card">
              <span className="metric-card__label">Matching Shortlist</span>
              <span className="metric-card__value tabular-nums">{data.recommendationsPendingCount ?? 0}</span>
              <span className="metric-card__hint">Explainable · zero percentages</span>
            </Link>
          </div>

          <div className="form-grid-2">
            <div className="workspace-card">
              <h2 className="workspace-card__title" style={{ fontSize: 22 }}>
                Daily scholar workflows
              </h2>
              <p className="workspace-card__copy">
                Conduct same-gender readiness interviews at approved venues, review Stage 02
                preparation submissions, evaluate explainable non-percentage shortlists, and
                approve proposals independently with your counterpart desk.
              </p>
              <div className="workspace-actions" style={{ marginTop: 16 }}>
                <Link href="/scholar/interviews" className="cta cta--sm">
                  Interviews
                </Link>
                <Link href="/scholar/matching" className="cta cta--ghost cta--sm">
                  Explainable matching
                </Link>
                <Link href="/scholar/proposals" className="cta cta--ghost cta--sm">
                  Proposals ({data.proposals.length})
                </Link>
              </div>
            </div>

            <div className="workspace-card">
              <p className="eyebrow" style={{ marginBottom: 8 }}>Moderation status</p>
              <h2 className="workspace-card__title" style={{ fontSize: 22 }}>
                Held messages: <span className="tabular-nums">{data.heldMessagesCount}</span>
              </h2>
              <p className="workspace-card__copy">
                Off-platform contact attempts are fail-closed and held automatically. Full
                moderation review controls are planned in the next chunk.
              </p>
            </div>
          </div>
        </>
      )}
    </WorkspaceShell>
  );
}
