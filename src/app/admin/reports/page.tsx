"use client";

import { useEffect, useState } from "react";
import { WorkspaceShell } from "@/components/WorkspaceShell";

const ADMIN_NAV = [
  { label: "Overview", href: "/admin" },
  { label: "Users", href: "/admin/users" },
  { label: "Preparation", href: "/admin/prepare" },
  { label: "Reports", href: "/admin/reports" },
  { label: "Audit Logs", href: "/admin/audit" },
] as const;

export default function AdminReportsPage() {
  const [openReports, setOpenReports] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/workspace", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { openReports?: number } | null) => {
        if (active && json) setOpenReports(json.openReports ?? 0);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return (
    <WorkspaceShell
      roleLabel="Admin Console · Safety"
      heading="Reports & appeals"
      subtitle="Restricted queue for safety complaints, contact leaks, and resolution appeals."
      navItems={ADMIN_NAV}
      onSignOutRedirect="/auth/admin"
    >
      <div className="workspace-card">
        <span className="stage-card__badge">Upcoming feature</span>
        <h2 className="workspace-card__title" style={{ marginTop: 14 }}>
          Open reports: {openReports ?? "—"}
        </h2>
        <p className="workspace-card__copy">
          The database schema for <code>reports</code> and{" "}
          <code>report_appeals</code> is active with strict oversight RLS. Case
          submission and resolution UI actions will be built in a later chunk.
        </p>
      </div>
    </WorkspaceShell>
  );
}
