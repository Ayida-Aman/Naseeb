"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BrandLoader } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";

interface AssignedSeeker {
  id: string;
  displayAlias: string;
  neighborhood: string | null;
  verificationStatus: string;
  interviewStatus: string;
}

interface ScholarData {
  actor: { id: string; role: string };
  roleLabel: string;
  deskGenderScope: "male" | "female";
  assignedSeekers: AssignedSeeker[];
}

const SCHOLAR_NAV = [
  { label: "Overview", href: "/scholar" },
  { label: "Preparation", href: "/scholar/prepare" },
  { label: "Seekers", href: "/scholar/seekers" },
  { label: "Proposals", href: "/scholar/proposals" },
] as const;

export default function ScholarSeekersPage() {
  const [data, setData] = useState<ScholarData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/workspace", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: ScholarData | null) => {
        if (active && json) setData(json);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <WorkspaceShell
      roleLabel={data ? `${data.roleLabel} Desk · ${data.deskGenderScope} seekers` : "Scholar Desk"}
      heading="Assigned seekers"
      subtitle="Seekers currently assigned to your desk for supervision and interviews."
      navItems={SCHOLAR_NAV}
      onSignOutRedirect="/auth/scholar"
    >
      {loading && <BrandLoader label="Loading assigned seekers..." size="md" />}

      {!loading && (
        <>
          <div className="workspace-card">
            {(!data || data.assignedSeekers.length === 0) && (
              <p className="workspace-card__copy">
                No active seeker assignments in your desk yet.
              </p>
            )}

            {data && data.assignedSeekers.length > 0 && (
              <ul className="state-ledger" style={{ marginTop: 0 }}>
                {data.assignedSeekers.map((s) => (
                  <li key={s.id}>
                    <div>
                      <strong>{s.displayAlias}</strong>
                      {s.neighborhood ? ` · ${s.neighborhood}` : ""}
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <span className="status-chip">{s.verificationStatus}</span>
                      <span className="status-chip">{s.interviewStatus}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="workspace-card">
            <span className="stage-card__badge">Upcoming feature</span>
            <p className="workspace-card__copy" style={{ marginTop: 10 }}>
              Stage 04 interview scheduling and readiness sign-off notes will live
              here. Meanwhile, you can review Stage 02 preparation under{" "}
              <Link href="/scholar/prepare" style={{ textDecoration: "underline" }}>
                Preparation
              </Link>
              .
            </p>
          </div>
        </>
      )}
    </WorkspaceShell>
  );
}
