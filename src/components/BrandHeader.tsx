import Link from "next/link";
import { DemoSwitcher } from "@/components/DemoSwitcher";

export function BrandHeader() {
  return (
    <header className="brand-header">
      <div className="wrap brand-header__inner">
        <Link
          href="/"
          className="brand-mark-link"
          aria-label="Find Your Naseeb home"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/mark-on-light.svg"
            alt=""
            width={26}
            height={26}
            className="brand-mark-img"
            aria-hidden="true"
          />
          <span className="brand-mark-name">Naseeb</span>
        </Link>

        <div className="brand-header__nav">
          <Link href="/#stages" className="brand-header__anchor">
            Stages
          </Link>
          <Link href="/#principles" className="brand-header__anchor">
            Principles
          </Link>
          <DemoSwitcher />
          <Link href="/seeker" className="cta cta--sm">
            Preview Shells
          </Link>
        </div>
      </div>
    </header>
  );
}
