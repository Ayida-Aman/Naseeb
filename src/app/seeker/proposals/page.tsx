"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BrandLoader } from "@/components/BrandLoader";
import { WorkspaceShell } from "@/components/WorkspaceShell";

interface ProposalItem {
  id: string;
  proposerId: string;
  recipientId: string;
  status: string;
  pairUstadhApproved: boolean;
  pairUstadhahApproved: boolean;
  proposerAcceptedAt: string | null;
  recipientAcceptedAt: string | null;
}

interface WorkspaceData {
  actor: { id: string; role: string };
  roleLabel: string;
  proposals: ProposalItem[];
}

const SEEKER_NAV = [
  { label: "Home", href: "/seeker" },
  { label: "Prepare", href: "/prepare" },
  { label: "Profile", href: "/onboarding" },
  { label: "Proposals", href: "/seeker/proposals" },
  { label: "Talk", href: "/seeker/talk" },
] as const;

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function SeekerProposalsPage() {
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [declineNote, setDeclineNote] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/workspace", { cache: "no-store" });
    if (res.ok) setData((await res.json()) as WorkspaceData);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/workspace", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: WorkspaceData | null) => {
        if (active && json) setData(json);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function decide(proposalId: string, action: "accept" | "decline") {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/proposals/${proposalId}/decision`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey(`seeker-${action}`),
        },
        body: JSON.stringify({
          action,
          privateDeclineReason: action === "decline" ? declineNote : undefined,
        }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      setFeedback(
        res.ok
          ? action === "accept"
            ? "Your private consent has been recorded. Guided talk opens once both seekers consent."
            : "Proposal respectfully declined. Any private note goes to your scholar only."
          : json.error?.message ?? "Action could not be completed.",
      );
      setDeclineNote("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceShell
      roleLabel={data?.roleLabel ?? "Seeker Workspace"}
      heading="Proposals"
      subtitle="One thoughtful, scholar-approved introduction at a time — never swipe feeds or compatibility percentages."
      navItems={SEEKER_NAV}
      onSignOutRedirect="/auth/seeker"
    >
      {loading && <BrandLoader label="Loading proposals..." size="md" />}

      {!loading && (!data || data.proposals.length === 0) && (
        <div className="workspace-card">
          <h2 className="workspace-card__title">No proposals yet</h2>
          <p className="workspace-card__copy">
            When your preparation is verified, your wali is confirmed, and a
            scholar pair approves a match, it will appear here for your private
            decision.
          </p>
          <div className="workspace-actions">
            <Link href="/seeker" className="cta cta--ghost cta--sm">
              Back to my journey
            </Link>
            <Link href="/closure" className="cta cta--ghost cta--sm">
              Pause &amp; closure
            </Link>
          </div>
        </div>
      )}

      {!loading &&
        data?.proposals.map((proposal) => {
          const isProposer = proposal.proposerId === data.actor.id;
          const myConsent = isProposer
            ? Boolean(proposal.proposerAcceptedAt)
            : Boolean(proposal.recipientAcceptedAt);

          return (
            <div key={proposal.id} className="workspace-card">
              <div className="workspace-card__head">
                <h2 className="workspace-card__title" style={{ marginBottom: 0 }}>
                  Scholar-reviewed introduction
                </h2>
                <span className="status-chip">{proposal.status}</span>
              </div>

              <ul className="state-ledger">
                <li>
                  <span>Scholar pair approval</span>
                  <span className="status-chip tabular-nums">
                    Ustadh: {proposal.pairUstadhApproved ? "Approved" : "Pending"} &middot;
                    Ustadhah: {proposal.pairUstadhahApproved ? "Approved" : "Pending"}
                  </span>
                </li>
                <li>
                  <span>Your private consent</span>
                  <span className="status-chip">
                    {myConsent ? "Accepted" : "Waiting for you"}
                  </span>
                </li>
              </ul>

              {proposal.status === "awaiting_response" && (
                <div style={{ marginTop: 18, display: "grid", gap: 12 }}>
                  <input
                    id={`decline-${proposal.id}`}
                    name="declineReason"
                    className="field__input"
                    value={declineNote}
                    onChange={(e) => setDeclineNote(e.target.value)}
                    placeholder="Optional private decline note (visible to scholars only)"
                  />
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                    <button
                      type="button"
                      className="cta"
                      disabled={busy || myConsent}
                      onClick={() => decide(proposal.id, "accept")}
                    >
                      {myConsent ? "Consent recorded" : "Accept respectfully"}
                    </button>
                    <button
                      type="button"
                      className="cta cta--ghost"
                      disabled={busy}
                      onClick={() => decide(proposal.id, "decline")}
                    >
                      Decline respectfully
                    </button>
                  </div>
                </div>
              )}

              {proposal.status === "active" && (
                <div className="workspace-actions">
                  <Link href="/seeker/talk" className="cta cta--sm">
                    Open guided talk &rarr;
                  </Link>
                  <Link href="/closure" className="cta cta--ghost cta--sm">
                    Cooling-off or closure
                  </Link>
                </div>
              )}

              {feedback && (
                <p className="notice" role="status" style={{ marginTop: 16 }}>
                  {feedback}
                </p>
              )}
            </div>
          );
        })}
    </WorkspaceShell>
  );
}
