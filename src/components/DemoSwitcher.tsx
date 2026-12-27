"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const DEMO_ROUTES = [
  { href: "/", label: "Overview" },
  { href: "/seeker", label: "Seeker" },
  { href: "/wali", label: "Wali" },
  { href: "/scholar", label: "Scholar" },
  { href: "/closure", label: "Closure" },
] as const;

export function DemoSwitcher() {
  const pathname = usePathname();

  return (
    <nav className="demo-switcher" aria-label="Naseeb route preview switcher">
      <span className="demo-switcher__label">Naseeb Demo</span>
      {DEMO_ROUTES.map((route) => {
        const isActive =
          route.href === "/"
            ? pathname === "/"
            : pathname === route.href || pathname.startsWith(`${route.href}/`);

        return (
          <Link
            key={route.href}
            href={route.href}
            className="demo-switcher__link"
            aria-current={isActive ? "page" : undefined}
          >
            {route.label}
          </Link>
        );
      })}
    </nav>
  );
}
