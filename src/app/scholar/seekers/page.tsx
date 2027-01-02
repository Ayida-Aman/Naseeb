"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BrandLoader, BrandLoaderMark } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { SCHOLAR_NAV } from "@/lib/workspace-nav";

interface AssignedSeeker {
  id: string;
  displayAlias: string;
  neighborhood: string | null;
  verificationStatus: string;
  preparationVerifiedAt: string | null;
  interviewStatus: string;
  readyForMatchAt: string | null;
  hasVerifiedWali: boolean;
}

interface ScholarData {
  actor: { id: string; role: string };
  roleLabel: string;
  deskGenderScope: "male" | "female";
  assignedSeekers: AssignedSeeker[];
}

export default function ScholarSeekersPage() {
  const [data, setData] = useState<ScholarData | null>(null);
  const [loading, setLoading] = useState(true);
  const [bio, setBio] = useState("");
  const [credentials, setCredentials] = useState("");
  const [accepting, setAccepting] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/workspace", { cache: "no-store" }),
      fetch("/api/scholar/assignments", { cache: "no-store" }),
    ])
      .then(async ([wsRes, selfRes]) => {
        if (!active) return;
        if (wsRes.ok) setData((await wsRes.json()) as ScholarData);
        if (selfRes.ok) {
          const s = (await selfRes.json()) as {
            self?: {
              scholarBio: string;
              scholarCredentials: string;
              acceptingAssignments: boolean;
            } | null;
          };
          if (s.self) {
            setBio(s.self.scholarBio || "");
            setCredentials(s.self.scholarCredentials || "");
            setAccepting(s.self.acceptingAssignments);
          }
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/scholar/assignments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scholarBio: bio,
          scholarCredentials: credentials,
          acceptingAssignments: accepting,
        }),
      });
      setFeedback(res.ok ? "Scholar desk profile saved." : "Could not save profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <WorkspaceShell
      roleLabel={data ? `${data.roleLabel} Desk · ${data.deskGenderScope} seekers` : "Scholar Desk"}
      heading="My seekers"
      subtitle="Review readiness for seekers assigned to your desk, jump to interviews or matching, and keep your public scholar profile current."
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
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                        <span className="status-chip">{s.verificationStatus}</span>
                        <span className="status-chip">{s.preparationVerifiedAt ? "prep_verified" : "prep_pending"}</span>
                        <span className="status-chip">{s.hasVerifiedWali ? "wali_verified" : "wali_pending"}</span>
                        <span className="status-chip">{s.interviewStatus}</span>
                        {s.readyForMatchAt && <span className="status-chip">ready_for_match</span>}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <Link href="/scholar/interviews" className="cta cta--ghost cta--sm">
                        Interview
                      </Link>
                      {s.readyForMatchAt && (
                        <Link href="/scholar/matching" className="cta cta--sm">
                          Match
                        </Link>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="workspace-card">
            <h2 className="workspace-card__title">Desk availability &amp; bio</h2>
            <p className="workspace-card__copy">
              Shown to assigned seekers so they know who is guiding them. Never enter private contact details or residential addresses.
            </p>
            <form onSubmit={saveProfile} className="auth-form" style={{ marginTop: 14 }}>
              <label className="field">
                <span className="field__label">Credentials / background</span>
                <input
                  type="text"
                  className="field__input"
                  value={credentials}
                  onChange={(e) => setCredentials(e.target.value)}
                  placeholder="e.g. BA Islamic Studies · Addis Ababa community advisor"
                />
              </label>
              <label className="field">
                <span className="field__label">Short biography</span>
                <textarea
                  className="field__input"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Brief calm introduction shown to assigned seekers."
                />
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={accepting}
                  onChange={(e) => setAccepting(e.target.checked)}
                />
                <span>Accepting new same-gender seeker assignments</span>
              </label>
              <div>
                <button type="submit" className="cta cta--sm" disabled={saving}>
                  {saving ? (
                    <>
                      <BrandLoaderMark size={16} subtle />
                      <span>Saving...</span>
                    </>
                  ) : (
                    "Save desk profile"
                  )}
                </button>
              </div>
              {feedback && <p className="notice notice--compact" role="status">{feedback}</p>}
            </form>
          </div>
        </>
      )}
    </WorkspaceShell>
  );
}
