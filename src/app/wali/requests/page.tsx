"use client";

import { useCallback, useEffect, useState } from "react";
import { BrandLoader } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";

interface WaliLinkItem {
  id: string;
  seekerAlias: string;
  relationship: string;
  status: string;
  createdAt: string;
}

interface WaliWorkspaceData {
  waliLinks: WaliLinkItem[];
}

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function WaliRequestsPage() {
  const [data, setData] = useState<WaliWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/workspace", { cache: "no-store" });
    if (res.ok) setData((await res.json()) as WaliWorkspaceData);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/workspace", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: WaliWorkspaceData | null) => {
        if (active && json) setData(json);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function respond(linkId: string, decision: "confirm" | "reject") {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/wali/links/${linkId}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey(`wali-link-${decision}`),
        },
        body: JSON.stringify({ decision }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      setFeedback(
        res.ok
          ? decision === "confirm"
            ? "Wali link confirmed. A scholar will complete final verification."
            : "Wali link request rejected."
          : json.error?.message ?? "Could not update request.",
      );
      await load();
    } finally {
      setBusy(false);
    }
  }

  const pendingCount =
    data?.waliLinks.filter((l) => l.status === "pending_wali").length ?? 0;

  return (
    <WorkspaceShell
      roleLabel="Wali · Family Stewardship"
      heading="Ward link requests & history"
      subtitle="Confirm or decline requests from seekers who invite you as their wali."
      navItems={[
        { label: "Wards", href: "/wali" },
        { label: "Requests", href: "/wali/requests", badge: pendingCount },
        { label: "Family Meetings", href: "/wali/meetings" },
      ]}
      onSignOutRedirect="/auth/wali"
    >
      {loading && <BrandLoader label="Loading requests..." size="md" />}

      {!loading && (
        <div className="workspace-card">
          {(!data || data.waliLinks.length === 0) && (
            <p className="workspace-card__copy">
              No ward link requests yet. When a seeker invites your email during
              onboarding, their request appears here.
            </p>
          )}

          {data && data.waliLinks.length > 0 && (
            <ul className="state-ledger" style={{ marginTop: 0 }}>
              {data.waliLinks.map((link) => (
                <li key={link.id}>
                  <div>
                    <strong>{link.seekerAlias}</strong> &middot; {link.relationship}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span className="status-chip">{link.status}</span>
                    {link.status === "pending_wali" && (
                      <>
                        <button
                          type="button"
                          className="cta cta--sm"
                          disabled={busy}
                          onClick={() => respond(link.id, "confirm")}
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          className="cta cta--ghost cta--sm"
                          disabled={busy}
                          onClick={() => respond(link.id, "reject")}
                        >
                          Reject
                        </button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {feedback && (
            <p className="notice" role="status" style={{ marginTop: 16 }}>
              {feedback}
            </p>
          )}
        </div>
      )}
    </WorkspaceShell>
  );
}
