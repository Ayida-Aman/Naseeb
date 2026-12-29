"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BrandLoader } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";

interface ScholarWorkspaceData {
  actor: { id: string; role: string };
  roleLabel: string;
  deskGenderScope: "male" | "female";
  profile: { displayAlias: string };
  assignedSeekers: Array<{ id: string }>;
  heldMessagesCount: number;
  proposals: Array<{ id: string; status: string }>;
}

interface ScholarPrepareCounts {
  pendingCerts: number;
  activeKcs: number;
}

const SCHOLAR_NAV = [
  { label: "Overview", href: "/scholar" },
  { label: "Preparation", href: "/scholar/prepare" },
  { label: "Seekers", href: "/scholar/seekers" },
  { label: "Proposals", href: "/scholar/proposals" },
] as const;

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
      subtitle="Focused overview of your assigned seekers, Stage 02 preparation reviews, and dual-scholar proposal approvals."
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
            <Link href="/scholar/prepare" className="metric-card">
              <span className="metric-card__label">Pending Certificates</span>
              <span className="metric-card__value tabular-nums">{prepCounts.pendingCerts}</span>
              <span className="metric-card__hint">Manual review queue</span>
            </Link>
            <Link href="/scholar/prepare" className="metric-card">
              <span className="metric-card__label">Active Knowledge Checks</span>
              <span className="metric-card__value tabular-nums">{prepCounts.activeKcs}</span>
              <span className="metric-card__hint">Schedule &amp; record outcome</span>
            </Link>
            <Link href="/scholar/seekers" className="metric-card">
              <span className="metric-card__label">Assigned Seekers</span>
              <span className="metric-card__value tabular-nums">{data.assignedSeekers.length}</span>
              <span className="metric-card__hint">Scoped to {data.deskGenderScope} seekers</span>
            </Link>
            <Link href="/scholar/proposals" className="metric-card">
              <span className="metric-card__label">Proposals / Held Msgs</span>
              <span className="metric-card__value tabular-nums">
                {data.proposals.length} / {data.heldMessagesCount}
              </span>
              <span className="metric-card__hint">Pair approvals &amp; moderation</span>
            </Link>
          </div>

          <div className="form-grid-2">
            <div className="workspace-card">
              <h2 className="workspace-card__title" style={{ fontSize: 22 }}>
                Live workflows
              </h2>
              <p className="workspace-card__copy">
                Review uploaded preparation certificates, schedule in-person
                knowledge checks at approved venues, record pass/fail outcomes,
                and approve dual-scholar proposals.
              </p>
              <div className="workspace-actions" style={{ marginTop: 16 }}>
                <Link href="/scholar/prepare" className="cta cta--sm">
                  Open preparation queue
                </Link>
                <Link href="/scholar/proposals" className="cta cta--ghost cta--sm">
                  Proposal queue
                </Link>
              </div>
            </div>

            <div className="workspace-card">
              <span className="stage-card__badge">Upcoming features</span>
              <h2 className="workspace-card__title" style={{ fontSize: 22, marginTop: 12 }}>
                In upcoming chunks
              </h2>
              <p className="workspace-card__copy">
                Interview slot scheduling, the explainable non-percentage
                matching shortlist, and held-message review actions are planned
                next. Zero match percentages are ever generated.
              </p>
            </div>
          </div>
        </>
      )}
    </WorkspaceShell>
  );
}
