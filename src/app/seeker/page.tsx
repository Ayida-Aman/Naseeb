import type { Metadata } from "next";
import Link from "next/link";
import { NASEEB_STATUS } from "@/lib/states";

export const metadata: Metadata = {
  title: "Seeker Shell",
  alternates: {
    canonical: "https://naseeb.one/seeker",
  },
};

export default function SeekerPage() {
  return (
    <div className="wrap shell-hero">
      <p className="eyebrow">Naseeb &middot; Placeholder Route</p>
      <h1>Seeker Shell</h1>
      <p className="lead" style={{ marginTop: 14 }}>
        Reserved entry shell for future seeker preparation and profile views on
        Find Your Naseeb (naseeb.one). No authentication, session cookies, matching
        logic, or database mutations are active in Chunk 1.
      </p>

      <section className="shell-card" aria-labelledby="seeker-states-heading">
        <h2 id="seeker-states-heading" className="shell-card__title">
          Static status constants referenced
        </h2>
        <p className="shell-card__muted">
          These enum constants are imported from{" "}
          <code>src/lib/states.ts</code> purely as naming anchors for later
          chunks. No state transitions are implemented here.
        </p>
        <ul className="shell-list">
          <li>
            <span>Awaiting wali link</span>
            <span className="status-chip">{NASEEB_STATUS.LOCKED_NO_WALI}</span>
          </li>
          <li>
            <span>Awaiting paired family approval</span>
            <span className="status-chip">
              {NASEEB_STATUS.PENDING_PAIR_APPROVAL}
            </span>
          </li>
        </ul>
      </section>

      <section className="shell-card shell-card--light" aria-label="Scope note">
        <p className="shell-card__muted">
          Chunk 1 intentionally omits compatibility scores, swipe discovery, and
          open messaging. Use the <strong>Naseeb Demo</strong> switcher above to
          move between placeholder shells.
        </p>
      </section>

      <div className="hero__actions" style={{ marginTop: 28 }}>
        <Link href="/" className="cta">
          Back to overview
        </Link>
        <Link href="/wali" className="cta cta--ghost">
          Preview wali shell
        </Link>
      </div>
    </div>
  );
}
