import Link from "next/link";
import { DevTestAccountsPanel } from "@/components/DevTestAccountsPanel";

const PORTALS = [
  {
    href: "/auth/seeker",
    badge: "Male & Female",
    title: "Seeker Portal",
    body: "Register or sign in for your personal journey, preparation, and proposals.",
    cta: "Enter as Seeker",
  },
  {
    href: "/auth/wali",
    badge: "Family",
    title: "Wali Portal",
    body: "Confirm ward links and follow progress updates with clear boundaries.",
    cta: "Enter as Wali",
  },
  {
    href: "/auth/scholar",
    badge: "Ustadh & Ustadhah",
    title: "Scholar Desk",
    body: "Review certificates, schedule knowledge checks, and approve proposals.",
    cta: "Enter Scholar Desk",
  },
  {
    href: "/auth/admin",
    badge: "Oversight",
    title: "Admin Console",
    body: "Platform health, safety reports, and hash-chained audit verification.",
    cta: "Enter Admin Console",
  },
] as const;

export default function AuthPortalHubPage() {
  return (
    <div className="wrap portal-hub portal-hub--compact">
      <div className="portal-hub__head">
        <p className="eyebrow">Find Your Naseeb &middot; Choose Your Portal</p>
        <h1 className="workspace-shell__heading" style={{ marginTop: 8 }}>
          Sign in by role
        </h1>
        <p className="auth-split__sub" style={{ maxWidth: 560 }}>
          Each role has a focused, uncluttered workspace. If you enter through
          the wrong portal, we redirect you safely to your assigned dashboard.
        </p>
      </div>

      <div className="portal-grid portal-grid--compact">
        {PORTALS.map((portal) => (
          <Link key={portal.href} href={portal.href} className="portal-card portal-card--compact">
            <div>
              <span className="stage-card__badge">{portal.badge}</span>
              <h2 className="portal-card__title">{portal.title}</h2>
              <p className="portal-card__body">{portal.body}</p>
            </div>
            <span className="stage-card__link">{portal.cta} &rarr;</span>
          </Link>
        ))}
      </div>

      <DevTestAccountsPanel portal="all" variant="inline" />
    </div>
  );
}
