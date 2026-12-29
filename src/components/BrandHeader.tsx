"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { getRoleHomePath } from "@/lib/ethiopia";

interface HeaderSession {
  authenticated: boolean;
  actor: { id: string; role: string } | null;
}

export function BrandHeader() {
  const pathname = usePathname();
  const [session, setSession] = useState<HeaderSession | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: HeaderSession | null) => {
        if (!active || !data) return;
        setSession(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pathname]);

  const isAuthed = Boolean(session?.authenticated && session.actor);
  const homeHref = session?.actor ? getRoleHomePath(session.actor.role) : "/seeker";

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
          {isAuthed && session?.actor ? (
            <>
              {session.actor.role === "seeker" && (
                <>
                  <Link href="/prepare" className="brand-header__anchor">
                    Prepare
                  </Link>
                  <Link href="/onboarding" className="brand-header__anchor">
                    Onboarding
                  </Link>
                </>
              )}
              <Link href={homeHref} className="cta cta--sm">
                My Workspace
              </Link>
            </>
          ) : (
            <Link href="/auth" className="cta cta--sm">
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
