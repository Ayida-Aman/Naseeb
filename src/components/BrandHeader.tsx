import Link from "next/link";
import { DemoSwitcher } from "@/components/DemoSwitcher";

const MARK_PATH_D =
  "M297,597 L297,393 A91,91 0 0 1 452.35,328.65 L565,441.3 C615,491.3 625,535 580,585 C590,548 590,525.7 560,495.7 L422.65,358.35 A49,49 0 0 0 339,393 L339,597 Z M276,682 A54,54 0 1 1 349,751 A51,51 0 0 0 276,682 Z";

export function BrandHeader() {
  return (
    <header className="brand-header">
      <div className="wrap brand-header__inner">
        <Link href="/" className="brand-mark-link" aria-label="Find Your Naseeb home">
          <svg
            className="brand-mark-svg"
            viewBox="262 262 500 500"
            width="28"
            height="28"
            aria-hidden="true"
          >
            <path fill="#F2EDE4" d={MARK_PATH_D} />
            <path fill="#DDB5A1" d={MARK_PATH_D} transform="rotate(180 512 512)" />
          </svg>
          <span className="brand-mark-name">Naseeb</span>
          <span className="brand-mark-domain">naseeb.one</span>
        </Link>

        <div className="brand-header__nav">
          <Link href="/#how" className="brand-header__anchor">
            How it works
          </Link>
          <Link href="/#identity" className="brand-header__anchor">
            Identity
          </Link>
          <DemoSwitcher />
        </div>
      </div>
    </header>
  );
}
