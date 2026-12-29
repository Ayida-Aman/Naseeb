"use client";

import { useCallback, useEffect, useState } from "react";
import { BrandLoader } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";

interface SafeProposal {
  id: string;
  status: string;
  pairUstadhApproved: boolean;
  pairUstadhahApproved: boolean;
}

interface ScholarData {
  actor: { id: string; role: string };
  roleLabel: string;
  proposals: SafeProposal[];
  heldMessagesCount: number;
}

const SCHOLAR_NAV = [
  { label: "Overview", href: "/scholar" },
  { label: "Preparation", href: "/scholar/prepare" },
  { label: "Seekers", href: "/scholar/seekers" },
  { label: "Proposals", href: "/scholar/proposals" },
] as const;

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function ScholarProposalsPage() {
  const [data, setData] = useState<ScholarData | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/workspace", { cache: "no-store" });
    if (res.ok) setData((await res.json()) as ScholarData);
  }, []);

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

  async function act(proposalId: string, action: "approve_ustadh" | "approve_ustadhah" | "hold_for_review") {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/proposals/${proposalId}/decision`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey(`scholar-${action}`),
        },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      setFeedback(
        res.ok
          ? `Action recorded: ${action}.`
          : json.error?.message ?? "Action denied.",
      );
      await load();
    } finally {
      setBusy(false);
    }
  }

  const ownApprovalAction =
    data?.actor.role === "ustadhah" ? "approve_ustadhah" : "approve_ustadh";

  return (
    <WorkspaceShell
      roleLabel={data ? `${data.roleLabel} Desk · Dual Approval` : "Scholar Desk"}
      heading="Proposals & pair approval"
      subtitle="Both Ustadh and Ustadhah must independently approve a proposal before it reaches either seeker."
      navItems={SCHOLAR_NAV}
      onSignOutRedirect="/auth/scholar"
    >
      {loading && <BrandLoader label="Loading proposals..." size="md" />}

      {!loading && (
        <div className="workspace-card">
          {(!data || data.proposals.length === 0) && (
            <p className="workspace-card__copy">
              No proposals awaiting review right now. The explainable
              non-percentage matching desk is an upcoming release.
            </p>
          )}

          {data && data.proposals.length > 0 && (
            <ul className="state-ledger" style={{ marginTop: 0 }}>
              {data.proposals.map((p) => {
                const myApproved =
                  data.actor.role === "ustadhah"
                    ? p.pairUstadhahApproved
                    : p.pairUstadhApproved;
                return (
                  <li key={p.id}>
                    <div>
                      <span className="status-chip">{p.status}</span>{" "}
                      <span className="status-chip tabular-nums">
                        Ustadh: {p.pairUstadhApproved ? "OK" : "Pending"} &middot;
                        Ustadhah: {p.pairUstadhahApproved ? "OK" : "Pending"}
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      {!myApproved && p.status === "pending_pair" && (
                        <button
                          type="button"
                          className="cta cta--sm"
                          disabled={busy}
                          onClick={() => act(p.id, ownApprovalAction)}
                        >
                          Approve as {data.roleLabel}
                        </button>
                      )}
                      {p.status !== "closed_respectful" && (
                        <button
                          type="button"
                          className="cta cta--ghost cta--sm"
                          disabled={busy}
                          onClick={() => act(p.id, "hold_for_review")}
                        >
                          Hold
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {feedback && (
            <p className="notice" role="status" style={{ marginTop: 16 }}>
              {feedback}
            </p>
          )}
        </div>
      )}

      {data && (
        <div className="workspace-card">
          <span className="stage-card__badge">Upcoming feature</span>
          <p className="workspace-card__copy" style={{ marginTop: 10 }}>
            Held messages awaiting moderation:{" "}
            <strong className="tabular-nums">{data.heldMessagesCount}</strong>.
            Full moderation actions and the explainable shortlist arrive in
            upcoming releases.
          </p>
        </div>
      )}
    </WorkspaceShell>
  );
}
