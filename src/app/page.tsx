import Link from "next/link";
import { JourneyRail } from "@/components/JourneyRail";
import { JourneyStageGrid } from "@/components/JourneyStageGrid";
import { LogoMotion } from "@/components/LogoMotion";
import { StageReveal } from "@/components/StageReveal";
import { NASEEB_STATUS } from "@/lib/states";

const PRINCIPLES = [
  {
    title: "Scholar-made matches",
    body: "One thoughtful proposal at a time, chosen by a trusted ustadh.",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3l7 4v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V7l7-4z" />
        <path d="M9.5 12l1.8 1.8 3.7-3.8" />
      </svg>
    ),
  },
  {
    title: "Wali involved early",
    body: "Families are part of the process before any personal contact is shared.",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="9" cy="8" r="3" />
        <circle cx="17" cy="9" r="2.5" />
        <path d="M3 19c0-3 2.7-5 6-5s6 2 6 5" />
        <path d="M15.5 19c.3-2 2-3.5 4.2-3.5 1 0 1.8.3 2.3.7" />
      </svg>
    ),
  },
  {
    title: "No open chat or scores",
    body: "Guided questions replace swipe feeds, algorithms, and match percentages.",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="4" y="5" width="16" height="14" rx="3" />
        <path d="M8 10h8M8 14h5" />
      </svg>
    ),
  },
  {
    title: "Dignified closure",
    body: "Clear pause and respectful closure states keep every step accountable.",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M9 12l2 2 4-4" />
      </svg>
    ),
  },
] as const;

const SWATCHES = [
  { name: "Sakina (Primary)", hex: "#3E685B" },
  { name: "Deep green", hex: "#2C5247" },
  { name: "Ivory", hex: "#F7F5F0" },
  { name: "Cream", hex: "#F2EDE4" },
  { name: "Blush", hex: "#DDB5A1" },
  { name: "Ink", hex: "#1E2B27" },
] as const;

export default function HomePage() {
  return (
    <>
      <section className="hero-section" aria-labelledby="hero-heading">
        <div className="wrap">
          <div className="hero">
            <div>
              <p className="eyebrow hero-enter">Concept preview</p>
              <h1
                id="hero-heading"
                className="hero__heading hero-enter hero-enter--delay-1"
              >
                Find Your
                <br />
                Naseeb.
              </h1>
              <p className="lead hero__lead hero-enter hero-enter--delay-2">
                A calm marriage platform where a trusted scholar makes the match,
                guides the conversation, and brings in the families.
              </p>
              <div className="hero__actions hero-enter hero-enter--delay-2">
                <Link href="/auth/seeker" className="cta">
                  Seeker Portal
                </Link>
                <Link href="#portals" className="cta cta--ghost">
                  All Role Portals
                </Link>
              </div>
            </div>

            <div className="hero__motion hero-enter hero-enter--delay-1">
              <LogoMotion
                src="/logo-motion/mark-two-paths.svg"
                alt="Naseeb two paths logo animation drawing itself on Sakina green"
                caption="Two Paths · Signature draw"
                showReplay
              />
            </div>
          </div>

          <div className="stage-strip hero-enter hero-enter--delay-2">
            <JourneyRail mode="workspace" activeStage="01" />
          </div>
        </div>
      </section>

      <section className="band band--surface" aria-labelledby="guided-heading">
        <div className="wrap split-showcase">
          <StageReveal>
            <div className="sheet-stack" aria-label="Role shell concept preview">
              <div className="preview-sheet preview-sheet--back">
                <span className="preview-sheet__tag tabular-nums">Stage 03</span>
                <p className="preview-sheet__title">Seeker shell</p>
                <p className="preview-sheet__line">
                  Calm readiness state linked to family oversight before any
                  proposal opens.
                </p>
                <span className="preview-sheet__code">
                  {NASEEB_STATUS.LOCKED_NO_WALI}
                </span>
              </div>

              <div className="preview-sheet preview-sheet--front">
                <div className="preview-sheet__thumb">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/logo-motion/09-loader.svg"
                    alt="Animated Naseeb emblem loop"
                  />
                </div>
                <span className="preview-sheet__tag tabular-nums">Stage 05</span>
                <p className="preview-sheet__title">Scholar shell</p>
                <p className="preview-sheet__line">
                  One scholar-guided match at a time, with families brought in
                  deliberately.
                </p>
                <span className="preview-sheet__code">
                  {NASEEB_STATUS.HELD_FOR_REVIEW}
                </span>
              </div>
            </div>
          </StageReveal>

          <StageReveal delayMs={80}>
            <p className="eyebrow">Thoughtful structure</p>
            <h2 id="guided-heading" style={{ marginTop: 10 }}>
              Guided by Scholars
            </h2>
            <p className="lead split-copy__lead">
              No swipe feeds, no open chat, and no compatibility percentages.
              Every step is paced around dignity, clarity, and qualified family
              involvement.
            </p>
            <Link href="/scholar" className="cta">
              View scholar shell
            </Link>
          </StageReveal>
        </div>
      </section>

      <section id="stages" className="band" aria-labelledby="stages-heading">
        <div className="wrap">
          <StageReveal>
            <div className="centered-head">
              <p className="eyebrow">Process specification</p>
              <h2 id="stages-heading" style={{ marginTop: 10 }}>
                The Eight Stages
              </h2>
              <p className="lead">
                Filter the concept flow below to inspect each stage and open its
                read-only workspace shell.
              </p>
            </div>
          </StageReveal>

          <StageReveal delayMs={60}>
            <JourneyStageGrid />
          </StageReveal>
        </div>
      </section>

      <section
        id="principles"
        className="band band--surface"
        aria-labelledby="principles-heading"
      >
        <div className="wrap">
          <StageReveal>
            <div className="features-head">
              <p className="eyebrow">Core principles</p>
              <h2 id="principles-heading" style={{ marginTop: 10 }}>
                Built for Clarity
              </h2>
              <p className="lead">
                Every religious ruling still requires formal scholar-board
                review. These four guardrails anchor the draft specification.
              </p>
            </div>
          </StageReveal>

          <div className="features-grid">
            {PRINCIPLES.map((item, index) => (
              <StageReveal key={item.title} delayMs={index * 60}>
                <article className="feature-card">
                  <div className="feature-card__icon">{item.icon}</div>
                  <div>
                    <h3 className="feature-card__title">{item.title}</h3>
                    <p className="feature-card__body">{item.body}</p>
                  </div>
                </article>
              </StageReveal>
            ))}
          </div>

          <StageReveal delayMs={80}>
            <div className="motion-gallery-grid" aria-label="Brand logo animations">
              <LogoMotion
                src="/logo-motion/mark-meeting.svg"
                alt="Naseeb The Meeting animation on warm cream"
                caption="The Meeting · Light"
                className="logo-motion--cream"
                showReplay
              />
              <LogoMotion
                src="/logo-motion/mark-orbit.svg"
                alt="Naseeb Orbit animation on Sakina green"
                caption="Orbit · Intro"
                showReplay
              />
              <LogoMotion
                src="/logo-motion/09-loader.svg"
                alt="Naseeb continuous loader animation on Sakina green"
                caption="Loader · Continuous loop"
              />
            </div>
          </StageReveal>

          <StageReveal delayMs={120}>
            <div className="identity-row" aria-label="Brand palette tokens">
              <span className="eyebrow" style={{ color: "var(--color-ink)" }}>
                Brand palette &middot; Fraunces &amp; Plus Jakarta Sans
              </span>
              <div className="swatch-dots">
                {SWATCHES.map((swatch) => (
                  <span key={swatch.hex} className="swatch-dot tabular-nums">
                    <i style={{ backgroundColor: swatch.hex }} aria-hidden="true" />
                    {swatch.name} {swatch.hex}
                  </span>
                ))}
              </div>
            </div>
          </StageReveal>
        </div>
      </section>

      <section id="portals" className="band" aria-labelledby="portals-heading">
        <div className="wrap">
          <StageReveal>
            <div className="centered-head">
              <p className="eyebrow">Dedicated entry points</p>
              <h2 id="portals-heading" style={{ marginTop: 10 }}>
                Enter by Role
              </h2>
              <p className="lead">
                Every role uses a focused, uncluttered workspace tailored to its
                exact responsibilities.
              </p>
            </div>
          </StageReveal>

          <StageReveal delayMs={60}>
            <div className="portal-grid">
              <Link href="/auth/seeker" className="portal-card">
                <div>
                  <span className="stage-card__badge">Male &amp; Female</span>
                  <h3 className="portal-card__title">Seeker Portal</h3>
                  <p className="portal-card__body">
                    Register or sign in for your personal journey, preparation,
                    profile, and proposals.
                  </p>
                </div>
                <span className="stage-card__link">Sign in / register &rarr;</span>
              </Link>
              <Link href="/auth/wali" className="portal-card">
                <div>
                  <span className="stage-card__badge">Family</span>
                  <h3 className="portal-card__title">Wali Portal</h3>
                  <p className="portal-card__body">
                    Confirm ward links and follow progress updates with clear
                    consent boundaries.
                  </p>
                </div>
                <span className="stage-card__link">Wali sign in &rarr;</span>
              </Link>
              <Link href="/auth/scholar" className="portal-card">
                <div>
                  <span className="stage-card__badge">Ustadh &amp; Ustadhah</span>
                  <h3 className="portal-card__title">Scholar Desk</h3>
                  <p className="portal-card__body">
                    Review certificates, schedule knowledge checks, and approve
                    proposals as a pair.
                  </p>
                </div>
                <span className="stage-card__link">Scholar sign in &rarr;</span>
              </Link>
              <Link href="/auth/admin" className="portal-card">
                <div>
                  <span className="stage-card__badge">Oversight</span>
                  <h3 className="portal-card__title">Admin Console</h3>
                  <p className="portal-card__body">
                    Monitor platform counts, safety reports, and hash-chained
                    audit verification.
                  </p>
                </div>
                <span className="stage-card__link">Admin sign in &rarr;</span>
              </Link>
            </div>
          </StageReveal>
        </div>
      </section>

      <section className="dark-banner-wrap" aria-labelledby="closing-heading">
        <div className="wrap">
          <StageReveal>
            <div className="dark-banner">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand/mark-on-dark.svg"
                alt=""
                width={60}
                height={60}
                className="dark-banner__mark"
                aria-hidden="true"
              />
              <h2 id="closing-heading" className="dark-banner__heading">
                Begin With Intention
              </h2>
              <p className="dark-banner__lead">
                Choose the portal that matches your role to continue calmly and
                securely.
              </p>
              <Link href="/auth" className="cta cta--ivory">
                Choose Your Portal
              </Link>
            </div>
          </StageReveal>
        </div>
      </section>
    </>
  );
}
