import Link from "next/link";
import { NASEEB_STATUS } from "@/lib/states";

const MARK_PATH_D =
  "M297,597 L297,393 A91,91 0 0 1 452.35,328.65 L565,441.3 C615,491.3 625,535 580,585 C590,548 590,525.7 560,495.7 L422.65,358.35 A49,49 0 0 0 339,393 L339,597 Z M276,682 A54,54 0 1 1 349,751 A51,51 0 0 0 276,682 Z";

const STEPS = [
  {
    num: "01",
    title: "Prepare",
    body: "Seven short lessons on what marriage asks of you, and a certificate.",
  },
  {
    num: "02",
    title: "Profile",
    body: "Who you are, your deen, your family and your wali.",
  },
  {
    num: "03",
    title: "A scholar matches",
    body: "One proposal at a time, chosen by an ustadh you trust, or the nearest one.",
  },
  {
    num: "04",
    title: "Guided questions",
    body: "A limited set of honest questions. No open chat, no exchanging contacts.",
  },
  {
    num: "05",
    title: "The walis",
    body: "When both are serious, the ustadh brings the families together.",
  },
  {
    num: "06",
    title: "Nikah",
    body: "The story ends here. The profile closes.",
  },
] as const;

const SWATCHES = [
  { name: "Sakina green", hex: "#3E685B" },
  { name: "Deep green", hex: "#2C5247" },
  { name: "Night", hex: "#0C1C17" },
  { name: "Cream", hex: "#F2EDE4" },
  { name: "Ivory", hex: "#F7F5F0" },
  { name: "Blush", hex: "#DDB5A1" },
  { name: "Ink", hex: "#1E2B27" },
] as const;

const ROLE_PREVIEWS = [
  {
    href: "/seeker",
    routeLabel: "/seeker",
    title: "Seeker shell",
    description:
      "Placeholder surface for profile readiness and wali-linked state visibility.",
    status: NASEEB_STATUS.LOCKED_NO_WALI,
  },
  {
    href: "/wali",
    routeLabel: "/wali",
    title: "Wali shell",
    description:
      "Placeholder surface reserved for future family stewardship and approval steps.",
    status: NASEEB_STATUS.PENDING_PAIR_APPROVAL,
  },
  {
    href: "/scholar",
    routeLabel: "/scholar",
    title: "Scholar shell",
    description:
      "Placeholder surface for future review queues and guided mediation context.",
    status: NASEEB_STATUS.HELD_FOR_REVIEW,
  },
  {
    href: "/closure",
    routeLabel: "/closure",
    title: "Closure shell",
    description:
      "Placeholder surface representing dignified pause and closure state concepts.",
    status: NASEEB_STATUS.CLOSED_RESPECTFUL,
  },
] as const;

function BrandMark({
  primary,
  secondary,
  size = 64,
}: {
  primary: string;
  secondary: string;
  size?: number;
}) {
  return (
    <svg
      viewBox="262 262 500 500"
      width={size}
      height={size}
      aria-hidden="true"
    >
      <path fill={primary} d={MARK_PATH_D} />
      <path fill={secondary} d={MARK_PATH_D} transform="rotate(180 512 512)" />
    </svg>
  );
}

export default function HomePage() {
  return (
    <div className="wrap">
      <section className="hero" aria-labelledby="hero-heading">
        <div className="hero__copy">
          <p className="eyebrow">naseeb.one &middot; editorial concept shell</p>
          <h1 id="hero-heading">
            Find Your
            <br />
            Naseeb.
          </h1>
          <p className="lead">
            A marriage platform where a trusted scholar makes the match, guides the
            conversation and brings in the families. Not a dating app.
          </p>
          <div className="hero__actions">
            <Link href="#preview" className="cta">
              Preview role shells
            </Link>
            <Link href="#how" className="cta cta--ghost">
              How it works
            </Link>
          </div>
          <p className="hero__meta">
            No compatibility scores, no swipe feeds, no match percentages &mdash; one
            scholar-guided proposal at a time.
          </p>
        </div>

        <div className="hero__stage" aria-label="Find Your Naseeb two-path emblem">
          <BrandMark primary="#F2EDE4" secondary="#DDB5A1" size={240} />
          <span className="hero__stage-caption">Two paths &middot; one moon</span>
        </div>
      </section>

      <section id="how" className="page-section" aria-labelledby="how-heading">
        <h2 id="how-heading">How it works</h2>
        <p className="lead">
          The concept today. Nothing is built yet, and the religious rulings still
          need a scholar board.
        </p>
        <ol className="steps-grid">
          {STEPS.map((step) => (
            <li key={step.num} className="step-card">
              <span className="step-card__num tabular-nums">{step.num}</span>
              <span className="step-card__title">{step.title}</span>
              <span className="step-card__body">{step.body}</span>
            </li>
          ))}
        </ol>
      </section>

      <section
        id="identity"
        className="page-section"
        aria-labelledby="identity-heading"
      >
        <h2 id="identity-heading">Identity</h2>
        <p className="lead">
          One letter made of two paths, each with its own moon. Built on a deep
          night canvas with warm parchment contrast surfaces and restrained hairline
          borders.
        </p>

        <h3 className="section-label">The mark</h3>
        <div className="tiles-grid">
          <div className="tile tile--deep">
            <BrandMark primary="#F2EDE4" secondary="#DDB5A1" size={88} />
            <span className="tile__caption">Naseeb on deep</span>
          </div>
          <div className="tile tile--sakina">
            <BrandMark primary="#F2EDE4" secondary="#DDB5A1" size={88} />
            <span className="tile__caption">Sakina green</span>
          </div>
          <div className="tile tile--ivory">
            <BrandMark primary="#3E685B" secondary="#C4937C" size={88} />
            <span className="tile__caption">Ivory contrast</span>
          </div>
          <div className="tile tile--cream">
            <BrandMark primary="#1E2B27" secondary="#3E685B" size={88} />
            <span className="tile__caption">Cream surface</span>
          </div>
        </div>

        <h3 className="section-label">Colours</h3>
        <div className="swatch-grid">
          {SWATCHES.map((swatch) => (
            <div key={swatch.hex} className="swatch">
              <i
                className="swatch__chip"
                style={{ backgroundColor: swatch.hex }}
                aria-hidden="true"
              />
              <div className="swatch__meta">
                <span>{swatch.name}</span>
                <small className="tabular-nums">{swatch.hex}</small>
              </div>
            </div>
          ))}
        </div>

        <h3 className="section-label">Type</h3>
        <div className="type-grid">
          <div className="type-card">
            <p className="type-card__sample font-display">Written for you.</p>
            <p className="type-card__meta">
              Fraunces &middot; headlines and story lines
            </p>
          </div>
          <div className="type-card">
            <p
              className="type-card__sample"
              style={{ fontWeight: 700, letterSpacing: "-0.02em" }}
            >
              naseeb.one
            </p>
            <p className="type-card__meta">
              Plus Jakarta Sans &middot; name and interface
            </p>
          </div>
        </div>
      </section>

      <section
        id="preview"
        className="page-section"
        aria-labelledby="preview-heading"
      >
        <h2 id="preview-heading">Role shell previews</h2>
        <p className="lead">
          Non-destructive route placeholders for Chunk 1. No authentication, invite
          tokens, matching algorithms, or database writes are wired yet.
        </p>
        <div className="roles-grid">
          {ROLE_PREVIEWS.map((role) => (
            <Link key={role.href} href={role.href} className="role-card">
              <div>
                <p className="role-card__route tabular-nums">
                  Naseeb &middot; {role.routeLabel}
                </p>
                <h3 className="role-card__title">{role.title}</h3>
                <p className="role-card__desc">{role.description}</p>
              </div>
              <span className="status-chip">{role.status}</span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
