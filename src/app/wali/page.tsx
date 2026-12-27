import type { Metadata } from "next";
import Link from "next/link";
import { NASEEB_STATUS } from "@/lib/states";

export const metadata: Metadata = {
  title: "Wali Shell",
  alternates: {
    canonical: "https://naseeb.one/wali",
  },
};

export default function WaliPage() {
  return (
    <div className="wrap shell-hero">
      <p className="eyebrow">Naseeb &middot; Placeholder Route</p>
      <h1>Wali Shell</h1>
      <p className="lead" style={{ marginTop: 14 }}>
        Reserved entry shell for future family stewardship and wali review views
        on Find Your Naseeb (naseeb.one). No invite tokens, authentication, or
        database mutations exist in Chunk 1.
      </p>

      <section className="shell-card" aria-labelledby="wali-states-heading">
        <h2 id="wali-states-heading" className="shell-card__title">
          Static status constants referenced
        </h2>
        <p className="shell-card__muted">
          Imported from <code>src/lib/states.ts</code> as inert enum constants
          only; no approval workflows or notifications are active.
        </p>
        <ul className="shell-list">
          <li>
            <span>No wali linked yet</span>
            <span className="status-chip">{NASEEB_STATUS.LOCKED_NO_WALI}</span>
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
          Religious governance rules remain subject to qualified scholar-board
          review before any real family workflow is built.
        </p>
      </section>

      <div className="hero__actions" style={{ marginTop: 28 }}>
        <Link href="/" className="cta">
          Back to overview
        </Link>
        <Link href="/scholar" className="cta cta--ghost">
          Preview scholar shell
        </Link>
      </div>
    </div>
  );
}
