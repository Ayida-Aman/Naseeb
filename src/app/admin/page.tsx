"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { JourneyRail } from "@/components/JourneyRail";
import { ScholarPrepareReview } from "@/components/ScholarPrepareReview";
import { StageReveal } from "@/components/StageReveal";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

interface AdminWorkspaceData {
  actor: { id: string; role: string };
  roleLabel: string;
  totalProfiles: number;
  roleCounts: Record<string, number>;
  pendingVerifications: number;
  openReports: number;
  pendingCertificates?: number;
  pendingKnowledgeChecks?: number;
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

export default function AdminPage() {
  const router = useRouter();
  const [data, setData] = useState<AdminWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/workspace", { cache: "no-store" })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          setAuthError("Please sign in with an Administrator or Board account.");
          return;
        }
        if (!res.ok) {
          setAuthError("Unable to load oversight overview.");
          return;
        }
        const json = (await res.json()) as AdminWorkspaceData;
        if (json.actor.role !== "admin" && json.actor.role !== "board") {
          setAuthError(
            `Oversight access is restricted to Admin and Board accounts. You are signed in as ${json.roleLabel}.`,
          );
          return;
        }
        setData(json);
      })
      .catch(() => {
        if (active) setAuthError("Network error while loading oversight overview.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSignOut() {
    const supabase = getSupabaseBrowserClient();
    if (supabase) await supabase.auth.signOut();
    await fetch("/api/auth/signout", { method: "POST" });
    router.push("/auth");
    router.refresh();
  }

  return (
    <div className="wrap">
      <section className="workspace-top">
        <div className="workspace-top__row">
          <div>
            <p className="eyebrow hero-enter">
              Naseeb &middot; Oversight &amp; Governance
            </p>
            <h1 className="workspace-top__heading hero-enter hero-enter--delay-1">
              {data?.roleLabel ?? "Admin"} Console
            </h1>
            <p className="lead workspace-top__lead hero-enter hero-enter--delay-2">
              Live counts from Postgres and tamper-evident audit chain status.
              Zero vanity engagement metrics &mdash; only integrity and outcomes.
            </p>
          </div>
          {data && (
            <button type="button" className="cta cta--ghost cta--sm" onClick={handleSignOut}>
              Sign out
            </button>
          )}
        </div>
        <div className="workspace-rail-wrap hero-enter hero-enter--delay-2">
          <JourneyRail mode="workspace" activeStage="08" />
        </div>
      </section>

      <section style={{ paddingBottom: 72 }}>
        <StageReveal>
          {loading && (
            <div className="workspace-card">
              <p className="eyebrow">Loading oversight overview...</p>
            </div>
          )}

          {!loading && authError && (
            <div className="workspace-card">
              <h2 className="workspace-card__title">Access restricted</h2>
              <p className="workspace-card__copy">{authError}</p>
              <div className="workspace-actions">
                <Link href="/auth?next=/admin" className="cta">Sign in</Link>
              </div>
            </div>
          )}

          {!loading && data && (
            <div className="workspace-grid">
              <div style={{ display: "grid", gap: 20 }}>
                <div className="workspace-card">
                  <h2 className="workspace-card__title">Platform counts (live)</h2>
                  <ul className="state-ledger">
                    <li>
                      <span>Total registered profiles</span>
                      <span className="status-chip tabular-nums">{data.totalProfiles}</span>
                    </li>
                    <li>
                      <span>Pending identity/profile verifications</span>
                      <span className="status-chip tabular-nums">{data.pendingVerifications}</span>
                    </li>
                    <li>
                      <span>Open safety reports</span>
                      <span className="status-chip tabular-nums">{data.openReports}</span>
                    </li>
                    <li>
                      <span>Pending preparation certificates</span>
                      <span className="status-chip tabular-nums">{data.pendingCertificates ?? 0}</span>
                    </li>
                    <li>
                      <span>Active knowledge checks</span>
                      <span className="status-chip tabular-nums">{data.pendingKnowledgeChecks ?? 0}</span>
                    </li>
                    {Object.entries(data.roleCounts).map(([role, count]) => (
                      <li key={role}>
                        <span>Role: {role}</span>
                        <span className="status-chip tabular-nums">{count}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="workspace-card">
                  <h2 className="workspace-card__title">Recent audit ledger events</h2>
                  {data.audit.recent.length === 0 ? (
                    <p className="workspace-card__copy">No audit events recorded yet.</p>
                  ) : (
                    <ul className="state-ledger">
                      {data.audit.recent.map((e) => (
                        <li key={e.eventHash}>
                          <div>
                            <strong>{e.eventType}</strong> &middot; {e.actorRole}
                            {e.reasonCode ? ` (${e.reasonCode})` : ""}
                          </div>
                          <span className="status-chip tabular-nums">
                            {e.eventHash.slice(0, 10)}...
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <ScholarPrepareReview />
              </div>

              <aside className="workspace-card workspace-card--dark" aria-label="Audit chain integrity">
                <p className="workspace-card__label">Hash-chain verification</p>
                <p className="workspace-card__copy tabular-nums">
                  Total events: <strong>{data.audit.count}</strong>
                  <br />
                  Chain valid:{" "}
                  <strong>{data.audit.valid ? "YES (verified)" : "TAMPER DETECTED"}</strong>
                  <br />
                  Head:{" "}
                  <code style={{ fontSize: 11 }}>
                    {data.audit.latestHash
                      ? `${data.audit.latestHash.slice(0, 12)}...`
                      : "genesis"}
                  </code>
                </p>
                <ul className="checklist-dark">
                  <li>Role &amp; verification actions UI (Chunk 7)</li>
                  <li>Report &amp; appeal resolution queue (Chunk 7)</li>
                  <li>Seeded 6-role demo guide (Chunk 8)</li>
                </ul>
              </aside>
            </div>
          )}
        </StageReveal>
      </section>
    </div>
  );
}
