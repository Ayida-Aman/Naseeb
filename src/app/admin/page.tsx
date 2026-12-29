"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BrandLoader } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";

interface AdminWorkspaceData {
  actor: { id: string; role: string };
  roleLabel: string;
  totalProfiles: number;
  pendingVerifications: number;
  openReports: number;
  pendingCertificates?: number;
  pendingKnowledgeChecks?: number;
  audit: {
    count: number;
    latestHash: string | null;
    valid: boolean;
  };
}

const ADMIN_NAV = [
  { label: "Overview", href: "/admin" },
  { label: "Users", href: "/admin/users" },
  { label: "Preparation", href: "/admin/prepare" },
  { label: "Reports", href: "/admin/reports" },
  { label: "Audit Logs", href: "/admin/audit" },
] as const;

export default function AdminHomePage() {
  const [data, setData] = useState<AdminWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/workspace", { cache: "no-store" })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          setErrorMsg("Please sign in through the Admin Console portal.");
          return;
        }
        if (!res.ok) {
          setErrorMsg("Unable to load oversight overview.");
          return;
        }
        const json = (await res.json()) as AdminWorkspaceData;
        if (json.actor.role !== "admin" && json.actor.role !== "board") {
          setErrorMsg(
            `Oversight access is restricted to Admin and Board accounts. You are signed in as ${json.roleLabel}.`,
          );
          return;
        }
        setData(json);
      })
      .catch(() => {
        if (active) setErrorMsg("Network error loading Admin Console.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const prepBadge =
    (data?.pendingCertificates ?? 0) + (data?.pendingKnowledgeChecks ?? 0);
  const navWithBadges = ADMIN_NAV.map((item) =>
    item.href === "/admin/prepare"
      ? { ...item, badge: prepBadge }
      : item.href === "/admin/reports"
        ? { ...item, badge: data?.openReports ?? 0 }
        : item,
  );

  return (
    <WorkspaceShell
      roleLabel={data ? `${data.roleLabel} · Oversight` : "Admin Console"}
      heading="Platform overview"
      subtitle="Live integrity counts from Postgres and tamper-evident audit chain status. No vanity engagement metrics."
      navItems={navWithBadges}
      onSignOutRedirect="/auth/admin"
    >
      {loading && <BrandLoader label="Loading platform overview..." size="md" />}

      {!loading && errorMsg && (
        <div className="workspace-card">
          <h2 className="workspace-card__title">Access restricted</h2>
          <p className="workspace-card__copy">{errorMsg}</p>
          <div className="workspace-actions">
            <Link href="/auth/admin" className="cta">Admin sign in</Link>
          </div>
        </div>
      )}

      {!loading && data && (
        <>
          <div className="metric-grid">
            <Link href="/admin/users" className="metric-card">
              <span className="metric-card__label">Profiles</span>
              <span className="metric-card__value tabular-nums">{data.totalProfiles}</span>
              <span className="metric-card__hint">
                {data.pendingVerifications} pending verification
              </span>
            </Link>
            <Link href="/admin/prepare" className="metric-card">
              <span className="metric-card__label">Preparation Queue</span>
              <span className="metric-card__value tabular-nums">{prepBadge}</span>
              <span className="metric-card__hint">
                {data.pendingCertificates ?? 0} certs · {data.pendingKnowledgeChecks ?? 0} checks
              </span>
            </Link>
            <Link href="/admin/reports" className="metric-card">
              <span className="metric-card__label">Open Reports</span>
              <span className="metric-card__value tabular-nums">{data.openReports}</span>
              <span className="metric-card__hint">Safety &amp; appeals queue</span>
            </Link>
            <Link href="/admin/audit" className="metric-card">
              <span className="metric-card__label">Audit Chain</span>
              <span className="metric-card__value" style={{ fontSize: 24, paddingTop: 6 }}>
                {data.audit.valid ? "Verified" : "Check"}
              </span>
              <span className="metric-card__hint tabular-nums">
                {data.audit.count} immutable events
              </span>
            </Link>
          </div>

          <div className="form-grid-2">
            <div className="workspace-card">
              <h2 className="workspace-card__title" style={{ fontSize: 22 }}>
                Live governance tools
              </h2>
              <p className="workspace-card__copy">
                Cross-gender Stage 02 certificate/knowledge-check review and
                append-only audit chain verification are live.
              </p>
              <div className="workspace-actions" style={{ marginTop: 16 }}>
                <Link href="/admin/prepare" className="cta cta--sm">
                  Review preparation
                </Link>
                <Link href="/admin/audit" className="cta cta--ghost cta--sm">
                  Inspect audit chain
                </Link>
              </div>
            </div>

            <div className="workspace-card">
              <span className="stage-card__badge">Upcoming features</span>
              <h2 className="workspace-card__title" style={{ fontSize: 22, marginTop: 12 }}>
                Planned admin controls
              </h2>
              <p className="workspace-card__copy">
                In-app role assignment, manual identity verification actions,
                and safety report/appeal resolution workflows will be added in
                later chunks.
              </p>
            </div>
          </div>
        </>
      )}
    </WorkspaceShell>
  );
}
