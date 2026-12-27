import type { Metadata } from "next";
import Link from "next/link";
import { JourneyRail } from "@/components/JourneyRail";
import { StageReveal } from "@/components/StageReveal";
import { NASEEB_STATUS } from "@/lib/states";

export const metadata: Metadata = {
  title: "Seeker Shell",
  alternates: {
    canonical: "https://naseeb.one/seeker",
  },
};

export default function SeekerPage() {
  return (
    <div className="wrap">
      <section className="workspace-top">
        <p className="eyebrow tabular-nums hero-enter">
          Naseeb &middot; Stage 02 Shell
        </p>
        <h1 className="workspace-top__heading hero-enter hero-enter--delay-1">
          Seeker Shell
        </h1>
        <p className="lead workspace-top__lead hero-enter hero-enter--delay-2">
          Reserved entry shell for future seeker preparation and profile views
          on Find Your Naseeb. No authentication, session cookies, matching logic,
          or database mutations are active here.
        </p>
        <div className="workspace-rail-wrap hero-enter hero-enter--delay-2">
          <JourneyRail mode="workspace" activeStage="02" />
        </div>
      </section>

      <section style={{ paddingBottom: 72 }}>
        <StageReveal>
          <div className="workspace-grid">
            <div className="workspace-card">
              <h2 className="workspace-card__title">Static status constants</h2>
              <p className="workspace-card__copy">
                Imported from <code>src/lib/states.ts</code> as inert enum
                constants for consistent naming. No state transitions run in
                this shell.
              </p>
              <ul className="state-ledger">
                <li>
                  <span>Awaiting wali link</span>
                  <span className="status-chip">
                    {NASEEB_STATUS.LOCKED_NO_WALI}
                  </span>
                </li>
                <li>
                  <span>Awaiting paired family approval</span>
                  <span className="status-chip">
                    {NASEEB_STATUS.PENDING_PAIR_APPROVAL}
                  </span>
                </li>
              </ul>

              <div className="workspace-actions">
                <Link href="/" className="cta">
                  Back to overview
                </Link>
                <Link href="/wali" className="cta cta--ghost">
                  Next: Wali shell
                </Link>
              </div>
            </div>

            <aside
              className="workspace-card workspace-card--dark"
              aria-label="Boundary note"
            >
              <p className="workspace-card__label">Boundary note</p>
              <p className="workspace-card__copy">
                Compatibility scores, swipe discovery, and open messaging are
                intentionally omitted. Use the <strong>Naseeb</strong> switcher
                above to move across placeholder shells.
              </p>
            </aside>
          </div>
        </StageReveal>
      </section>
    </div>
  );
}
