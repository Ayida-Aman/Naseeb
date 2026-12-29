"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

export interface WorkspaceNavItem {
  label: string;
  href: string;
  badge?: number;
}

interface WorkspaceShellProps {
  roleLabel: string;
  heading: string;
  subtitle: string;
  navItems: readonly WorkspaceNavItem[];
  onSignOutRedirect?: string;
  children: ReactNode;
}

function PortalRedirectBanner() {
  const searchParams = useSearchParams();
  const notice = searchParams.get("notice");
  const from = searchParams.get("from");

  if (notice !== "portal_redirect") return null;

  return (
    <div className="notice" role="status" style={{ marginBottom: 20 }}>
      You signed in through the <strong>{from ?? "another"}</strong> portal, so we
      brought you safely to your assigned workspace.
    </div>
  );
}

export function WorkspaceShell({
  roleLabel,
  heading,
  subtitle,
  navItems,
  onSignOutRedirect = "/auth",
  children,
}: WorkspaceShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  async function handleSignOut() {
    const supabase = getSupabaseBrowserClient();
    if (supabase) await supabase.auth.signOut();
    await fetch("/api/auth/signout", { method: "POST" });
    router.push(onSignOutRedirect);
    router.refresh();
  }

  return (
    <div className="wrap workspace-shell">
      <div className="workspace-shell__top">
        <div>
          <p className="eyebrow">{roleLabel}</p>
          <h1 className="workspace-shell__heading">{heading}</h1>
          <p className="workspace-shell__subtitle">{subtitle}</p>
        </div>
        <button
          type="button"
          className="cta cta--ghost cta--sm"
          onClick={handleSignOut}
        >
          Sign out
        </button>
      </div>

      {navItems.length > 0 && (
        <nav className="workspace-subnav" aria-label={`${roleLabel} navigation`}>
          {navItems.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className="workspace-subnav__link"
                aria-current={isActive ? "page" : undefined}
              >
                <span>{item.label}</span>
                {typeof item.badge === "number" && item.badge > 0 && (
                  <span className="workspace-subnav__badge tabular-nums">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      )}

      <Suspense fallback={null}>
        <PortalRedirectBanner />
      </Suspense>

      <div className="workspace-shell__body">{children}</div>
    </div>
  );
}
