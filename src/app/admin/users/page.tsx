"use client";

import { useEffect, useState } from "react";
import { BrandLoader } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";

interface AdminUsersData {
  totalProfiles: number;
  pendingVerifications: number;
  roleCounts: Record<string, number>;
}

const ADMIN_NAV = [
  { label: "Overview", href: "/admin" },
  { label: "Users", href: "/admin/users" },
  { label: "Preparation", href: "/admin/prepare" },
  { label: "Reports", href: "/admin/reports" },
  { label: "Audit Logs", href: "/admin/audit" },
] as const;

export default function AdminUsersPage() {
  const [data, setData] = useState<AdminUsersData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/workspace", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: AdminUsersData | null) => {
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
      roleLabel="Admin Console · Users"
      heading="User & role overview"
      subtitle="Live profile distribution across roles from Postgres."
      navItems={ADMIN_NAV}
      onSignOutRedirect="/auth/admin"
    >
      {loading && <BrandLoader label="Loading counts..." size="md" />}

      {!loading && data && (
        <div className="workspace-card">
          <ul className="state-ledger" style={{ marginTop: 0 }}>
            <li>
              <span>Total registered profiles</span>
              <span className="status-chip tabular-nums">{data.totalProfiles}</span>
            </li>
            <li>
              <span>Pending identity/profile verifications</span>
              <span className="status-chip tabular-nums">{data.pendingVerifications}</span>
            </li>
            {Object.entries(data.roleCounts).map(([role, count]) => (
              <li key={role}>
                <span>Role: {role}</span>
                <span className="status-chip tabular-nums">{count}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!loading && (
        <div className="workspace-card">
          <span className="stage-card__badge">Upcoming feature</span>
          <p className="workspace-card__copy" style={{ marginTop: 10 }}>
            Full user directory search, role promotion controls, and manual
            prototype ID verification actions will be implemented in a later chunk.
          </p>
        </div>
      )}
    </WorkspaceShell>
  );
}
