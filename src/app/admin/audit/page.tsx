"use client";

import { useEffect, useState } from "react";
import { BrandLoader } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";

interface AuditData {
  audit: {
    count: number;
    latestHash: string | null;
    valid: boolean;
    recent: Array<{
      eventType: string;
      actorRole: string;
      reasonCode: string | null;
      eventHash: string;
      createdAt: string;
    }>;
  };
}

const ADMIN_NAV = [
  { label: "Overview", href: "/admin" },
  { label: "Users", href: "/admin/users" },
  { label: "Preparation", href: "/admin/prepare" },
  { label: "Reports", href: "/admin/reports" },
  { label: "Audit Logs", href: "/admin/audit" },
] as const;

export default function AdminAuditPage() {
  const [data, setData] = useState<AuditData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/workspace", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: AuditData | null) => {
        if (active && json?.audit) setData(json);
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
      roleLabel="Admin Console · Integrity"
      heading="Audit ledger"
      subtitle="Append-only SHA-256 hash-chained events. UPDATE, DELETE, and TRUNCATE are prohibited at the database level."
      navItems={ADMIN_NAV}
      onSignOutRedirect="/auth/admin"
    >
      {loading && <BrandLoader label="Verifying audit chain..." size="md" />}

      {!loading && data && (
        <>
          <div className="next-step-card">
            <div>
              <p className="workspace-card__label" style={{ marginBottom: 4 }}>
                Chain integrity
              </p>
              <h2 className="next-step-card__title">
                {data.audit.valid ? "YES — verified intact" : "Tamper warning"}
              </h2>
              <p className="next-step-card__body tabular-nums">
                {data.audit.count} immutable events &middot; Head:{" "}
                <code style={{ fontSize: 12 }}>
                  {data.audit.latestHash ? `${data.audit.latestHash.slice(0, 16)}...` : "genesis"}
                </code>
              </p>
            </div>
          </div>

          <div className="workspace-card">
            <h2 className="workspace-card__title" style={{ fontSize: 22 }}>
              Recent events
            </h2>
            {data.audit.recent.length === 0 ? (
              <p className="workspace-card__copy">No audit events recorded yet.</p>
            ) : (
              <ul className="state-ledger">
                {data.audit.recent.map((e) => (
                  <li key={e.eventHash}>
                    <div>
                      <strong>{e.eventType}</strong> &middot; {e.actorRole}
                      {e.reasonCode ? ` (${e.reasonCode})` : ""}
                      <div style={{ fontSize: 12, color: "var(--color-ink-muted)", marginTop: 2 }}>
                        {new Date(e.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <span className="status-chip tabular-nums">
                      {e.eventHash.slice(0, 10)}...
                    </span>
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
