import type { Metadata } from "next";
import Link from "next/link";
import { NASEEB_STATUS } from "@/lib/states";

export const metadata: Metadata = {
  title: "Scholar Shell",
  alternates: {
    canonical: "https://naseeb.one/scholar",
  },
};

export default function ScholarPage() {
  return (
    <div className="wrap shell-hero">
      <p className="eyebrow">Naseeb &middot; Placeholder Route</p>
      <h1>Scholar Shell</h1>
      <p className="lead" style={{ marginTop: 14 }}>
        Reserved entry shell for future ustadh review and guided mediation views
        on Find Your Naseeb (naseeb.one). No matching algorithms, messaging
        tables, or backend API routes are implemented in Chunk 1.
      </p>

      <section className="shell-card" aria-labelledby="scholar-states-heading">
        <h2 id="scholar-states-heading" className="shell-card__title">
          Static status constants referenced
        </h2>
        <p className="shell-card__muted">
          Displayed statically from <code>src/lib/states.ts</code> to preserve
          consistent naming across shells.
        </p>
        <ul className="shell-list">
          <li>
            <span>Review queue placeholder</span>
            <span className="status-chip">{NASEEB_STATUS.HELD_FOR_REVIEW}</span>
          </li>
          <li>
            <span>Pair approval placeholder</span>
            <span className="status-chip">
              {NASEEB_STATUS.PENDING_PAIR_APPROVAL}
            </span>
          </li>
        </ul>
      </section>

      <section className="shell-card shell-card--light" aria-label="Scope note">
        <p className="shell-card__muted">
          This draft shell is non-fatwa and intentionally omits automated
          compatibility scoring or percentage rankings.
        </p>
      </section>

      <div className="hero__actions" style={{ marginTop: 28 }}>
        <Link href="/" className="cta">
          Back to overview
        </Link>
        <Link href="/closure" className="cta cta--ghost">
          Preview closure shell
        </Link>
      </div>
    </div>
  );
}
