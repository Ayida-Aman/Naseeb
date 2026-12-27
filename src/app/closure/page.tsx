import type { Metadata } from "next";
import Link from "next/link";
import { JourneyRail } from "@/components/JourneyRail";
import { StageReveal } from "@/components/StageReveal";
import { NASEEB_STATUS } from "@/lib/states";

export const metadata: Metadata = {
  title: "Closure Shell",
  alternates: {
    canonical: "https://naseeb.one/closure",
  },
};

export default function ClosurePage() {
  return (
    <div className="wrap">
      <section className="workspace-top">
        <p className="eyebrow tabular-nums hero-enter">
          Naseeb &middot; Stage 06 Shell
        </p>
        <h1 className="workspace-top__heading hero-enter hero-enter--delay-1">
          Closure Shell
        </h1>
        <p className="lead workspace-top__lead hero-enter hero-enter--delay-2">
          Reserved entry shell for future respectful pause and closure views on
          Find Your Naseeb. No timers, background jobs, or database mutations
          exist here.
        </p>
        <div className="workspace-rail-wrap hero-enter hero-enter--delay-2">
          <JourneyRail mode="workspace" activeStage="06" />
        </div>
      </section>

      <section style={{ paddingBottom: 72 }}>
        <StageReveal>
          <div className="workspace-grid">
            <div className="workspace-card">
              <h2 className="workspace-card__title">Static status constants</h2>
              <p className="workspace-card__copy">
                Constants imported from <code>src/lib/states.ts</code>; no
                cooling-off enforcement or archive writes run in this shell.
              </p>
              <ul className="state-ledger">
                <li>
                  <span className="tabular-nums">7-day pause placeholder</span>
                  <span className="status-chip">
                    {NASEEB_STATUS.COOLING_OFF_7D}
                  </span>
                </li>
                <li>
                  <span>Respectful closure placeholder</span>
                  <span className="status-chip">
                    {NASEEB_STATUS.CLOSED_RESPECTFUL}
                  </span>
                </li>
              </ul>

              <div className="workspace-actions">
                <Link href="/" className="cta">
                  Back to overview
                </Link>
                <Link href="/seeker" className="cta cta--ghost">
                  Preview seeker shell
                </Link>
              </div>
            </div>

            <aside
              className="workspace-card workspace-card--dark"
              aria-label="Boundary note"
            >
              <p className="workspace-card__label">Boundary note</p>
              <p className="workspace-card__copy">
                Every shell in this preview is read-only and safe to inspect via
                the <strong>Naseeb</strong> switcher with zero side effects.
              </p>
            </aside>
          </div>
        </StageReveal>
      </section>
    </div>
  );
}
