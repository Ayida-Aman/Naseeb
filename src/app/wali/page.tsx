"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BrandLoader } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";

interface WardOverview {
  ward_id: string;
  ward_alias: string;
  ward_verification_status: string;
  proposal_id: string | null;
  proposal_status: string | null;
  thread_stage: number | null;
  answered_questions_count: number | null;
}

interface WaliWorkspaceData {
  actor: { id: string; role: string };
  roleLabel: string;
  profile: { displayAlias: string; verificationStatus: string };
  wards: WardOverview[];
  waliLinks: Array<{ id: string; status: string }>;
}

export default function WaliHomePage() {
  const [data, setData] = useState<WaliWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/workspace", { cache: "no-store" })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          setErrorMsg("Please sign in through the Wali Portal.");
          return;
        }
        if (!res.ok) {
          setErrorMsg("Unable to load your wards right now.");
          return;
        }
        const json = (await res.json()) as WaliWorkspaceData;
        if (json.actor.role !== "wali") {
          setErrorMsg(`This workspace is for Wali accounts. You are signed in as ${json.roleLabel}.`);
          return;
        }
        setData(json);
      })
      .catch(() => {
        if (active) setErrorMsg("Network error loading ward overview.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const pendingCount =
    data?.waliLinks.filter((l) => l.status === "pending_wali").length ?? 0;

  const navItems = [
    { label: "Wards", href: "/wali" },
    { label: "Requests", href: "/wali/requests", badge: pendingCount },
    { label: "Family Meetings", href: "/wali/meetings" },
  ];

  return (
    <WorkspaceShell
      roleLabel="Wali · Family Stewardship"
      heading={data ? `Welcome, ${data.profile.displayAlias}` : "Wali Workspace"}
      subtitle="Follow your ward's journey and confirm family links. Proposals are always accepted or declined privately by the seeker."
      navItems={navItems}
      onSignOutRedirect="/auth/wali"
    >
      {loading && <BrandLoader label="Loading linked wards..." size="md" />}

      {!loading && errorMsg && (
        <div className="workspace-card">
          <h2 className="workspace-card__title">Access restricted</h2>
          <p className="workspace-card__copy">{errorMsg}</p>
          <div className="workspace-actions">
            <Link href="/auth/wali" className="cta">Wali sign in</Link>
          </div>
        </div>
      )}

      {!loading && data && (
        <>
          {pendingCount > 0 && (
            <div className="next-step-card">
              <div>
                <p className="workspace-card__label" style={{ marginBottom: 4 }}>
                  Action waiting
                </p>
                <h2 className="next-step-card__title">
                  {pendingCount} ward link request{pendingCount === 1 ? "" : "s"} to review
                </h2>
                <p className="next-step-card__body">
                  Confirm that you agree to serve as wali so scholars can complete verification.
                </p>
              </div>
              <Link href="/wali/requests" className="cta cta--ivory">
                Review requests &rarr;
              </Link>
            </div>
          )}

          <div className="metric-grid" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
            <div className="metric-card">
              <span className="metric-card__label">Linked Wards</span>
              <span className="metric-card__value tabular-nums">{data.wards.length}</span>
              <span className="metric-card__hint">Under your stewardship</span>
            </div>
            <Link href="/wali/requests" className="metric-card">
              <span className="metric-card__label">Pending Requests</span>
              <span className="metric-card__value tabular-nums">{pendingCount}</span>
              <span className="metric-card__hint">Awaiting your confirmation</span>
            </Link>
            <div className="metric-card">
              <span className="metric-card__label">Your Status</span>
              <span className="metric-card__value" style={{ fontSize: 24, paddingTop: 6 }}>
                {data.profile.verificationStatus}
              </span>
              <span className="metric-card__hint">Scholar-verified wali</span>
            </div>
          </div>

          <div className="workspace-card">
            <h2 className="workspace-card__title">Your wards</h2>
            <p className="workspace-card__copy">
              Private decline reasons, counterparty contact details, and held message bodies are never shown here.
            </p>
            {data.wards.length === 0 ? (
              <p className="workspace-card__copy" style={{ marginTop: 14 }}>
                No verified linked wards yet. When a seeker invites your email during onboarding, it will appear under Requests.
              </p>
            ) : (
              <ul className="state-ledger">
                {data.wards.map((ward) => (
                  <li key={`${ward.ward_id}-${ward.proposal_id ?? "none"}`}>
                    <div>
                      <strong>{ward.ward_alias}</strong>
                      <div style={{ fontSize: 13, color: "var(--color-ink-muted)", marginTop: 4 }}>
                        Proposal: {ward.proposal_status ?? "none"} &middot;{" "}
                        {ward.thread_stage ? `Stage ${ward.thread_stage}` : "No open thread"}
                        {ward.answered_questions_count != null
                          ? ` · ${ward.answered_questions_count}/10 guided answers`
                          : ""}
                      </div>
                    </div>
                    <span className="status-chip">{ward.ward_verification_status}</span>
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
