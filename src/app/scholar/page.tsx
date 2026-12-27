import type { Metadata } from "next";
import Link from "next/link";
import { JourneyRail } from "@/components/JourneyRail";
import { StageReveal } from "@/components/StageReveal";
import { NASEEB_STATUS } from "@/lib/states";

export const metadata: Metadata = {
  title: "Scholar Shell",
  alternates: {
    canonical: "https://naseeb.one/scholar",
  },
};

export default function ScholarPage() {
  return (
    <div className="wrap">
      <section className="workspace-top">
        <p className="eyebrow tabular-nums hero-enter">
          Naseeb &middot; Stage 03 Shell
        </p>
        <h1 className="workspace-top__heading hero-enter hero-enter--delay-1">
          Scholar Shell
        </h1>
        <p className="lead workspace-top__lead hero-enter hero-enter--delay-2">
          Reserved entry shell for future ustadh review and guided mediation
          views on Find Your Naseeb. No matching algorithms, messaging tables,
          or backend API routes are implemented here.
        </p>
        <div className="workspace-rail-wrap hero-enter hero-enter--delay-2">
          <JourneyRail mode="workspace" activeStage="03" />
        </div>
      </section>

      <section style={{ paddingBottom: 72 }}>
        <StageReveal>
          <div className="workspace-grid">
            <div className="workspace-card">
              <h2 className="workspace-card__title">Static status constants</h2>
              <p className="workspace-card__copy">
                Displayed statically from <code>src/lib/states.ts</code> to
                preserve consistent naming across shells.
              </p>
              <ul className="state-ledger">
                <li>
                  <span>Review queue placeholder</span>
                  <span className="status-chip">
                    {NASEEB_STATUS.HELD_FOR_REVIEW}
                  </span>
                </li>
                <li>
                  <span>Pair approval placeholder</span>
                  <span className="status-chip">
                    {NASEEB_STATUS.PENDING_PAIR_APPROVAL}
                  </span>
                </li>
              </ul>

              <div className="workspace-actions">
                <Link href="/" className="cta">
                  Back to overview
                </Link>
                <Link href="/closure" className="cta cta--ghost">
                  Preview closure shell
                </Link>
              </div>
            </div>

            <aside
              className="workspace-card workspace-card--dark"
              aria-label="Boundary note"
            >
              <p className="workspace-card__label">Boundary note</p>
              <p className="workspace-card__copy">
                This draft shell is non-fatwa and intentionally omits automated
                compatibility scoring or percentage rankings.
              </p>
            </aside>
          </div>
        </StageReveal>
      </section>
    </div>
  );
}
