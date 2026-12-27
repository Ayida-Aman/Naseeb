import type { Metadata } from "next";
import Link from "next/link";
import { JourneyRail } from "@/components/JourneyRail";
import { StageReveal } from "@/components/StageReveal";
import { NASEEB_STATUS } from "@/lib/states";

export const metadata: Metadata = {
  title: "Wali Shell",
  alternates: {
    canonical: "https://naseeb.one/wali",
  },
};

export default function WaliPage() {
  return (
    <div className="wrap">
      <section className="workspace-top">
        <p className="eyebrow tabular-nums hero-enter">
          Naseeb &middot; Stage 05 Shell
        </p>
        <h1 className="workspace-top__heading hero-enter hero-enter--delay-1">
          Wali Shell
        </h1>
        <p className="lead workspace-top__lead hero-enter hero-enter--delay-2">
          Reserved entry shell for future family stewardship and wali review
          views on Find Your Naseeb. No invite tokens, authentication, or
          database mutations exist here.
        </p>
        <div className="workspace-rail-wrap hero-enter hero-enter--delay-2">
          <JourneyRail mode="workspace" activeStage="05" />
        </div>
      </section>

      <section style={{ paddingBottom: 72 }}>
        <StageReveal>
          <div className="workspace-grid">
            <div className="workspace-card">
              <h2 className="workspace-card__title">Static status constants</h2>
              <p className="workspace-card__copy">
                Imported from <code>src/lib/states.ts</code> as inert enum
                constants only; no approval workflows or notifications are
                active.
              </p>
              <ul className="state-ledger">
                <li>
                  <span>No wali linked yet</span>
                  <span className="status-chip">
                    {NASEEB_STATUS.LOCKED_NO_WALI}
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
                <Link href="/scholar" className="cta cta--ghost">
                  Preview scholar shell
                </Link>
              </div>
            </div>

            <aside
              className="workspace-card workspace-card--dark"
              aria-label="Boundary note"
            >
              <p className="workspace-card__label">Boundary note</p>
              <p className="workspace-card__copy">
                Religious governance rules remain subject to qualified
                scholar-board review before any real family workflow is built.
              </p>
            </aside>
          </div>
        </StageReveal>
      </section>
    </div>
  );
}
