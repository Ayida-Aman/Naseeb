import type { Metadata } from "next";
import Link from "next/link";
import { NASEEB_STATUS } from "@/lib/states";

export const metadata: Metadata = {
  title: "Closure Shell",
  alternates: {
    canonical: "https://naseeb.one/closure",
  },
};

export default function ClosurePage() {
  return (
    <div className="wrap shell-hero">
      <p className="eyebrow">Naseeb &middot; Placeholder Route</p>
      <h1>Closure Shell</h1>
      <p className="lead" style={{ marginTop: 14 }}>
        Reserved entry shell for future respectful pause and closure views on
        Find Your Naseeb (naseeb.one). No timers, background jobs, or database
        mutations exist in Chunk 1.
      </p>

      <section className="shell-card" aria-labelledby="closure-states-heading">
        <h2 id="closure-states-heading" className="shell-card__title">
          Static status constants referenced
        </h2>
        <p className="shell-card__muted">
          Constants imported from <code>src/lib/states.ts</code>; no cooling-off
          enforcement or archive writes run in this chunk.
        </p>
        <ul className="shell-list">
          <li>
            <span className="tabular-nums">7-day pause placeholder</span>
            <span className="status-chip">{NASEEB_STATUS.COOLING_OFF_7D}</span>
          </li>
          <li>
            <span>Respectful closure placeholder</span>
            <span className="status-chip">
              {NASEEB_STATUS.CLOSED_RESPECTFUL}
            </span>
          </li>
        </ul>
      </section>

      <section className="shell-card shell-card--light" aria-label="Scope note">
        <p className="shell-card__muted">
          Every shell in Chunk 1 is read-only and safe to inspect via the{" "}
          <strong>Naseeb Demo</strong> switcher with zero side effects.
        </p>
      </section>

      <div className="hero__actions" style={{ marginTop: 28 }}>
        <Link href="/" className="cta">
          Back to overview
        </Link>
        <Link href="/seeker" className="cta cta--ghost">
          Preview seeker shell
        </Link>
      </div>
    </div>
  );
}
