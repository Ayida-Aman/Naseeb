"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BrandLoaderMark } from "@/components/BrandLoader";

export type TestAccountPortal = "seeker" | "wali" | "scholar" | "admin" | "all";

const TEST_ACCOUNTS = [
  {
    portal: "seeker" as const,
    label: "Male Seeker",
    name: "Abdellah M.",
    email: "male.seeker@naseeb.test",
    area: "Megenagna · Ustadh desk",
  },
  {
    portal: "seeker" as const,
    label: "Female Seeker",
    name: "Ametullah H.",
    email: "female.seeker@naseeb.test",
    area: "Bole · Ustadhah desk",
  },
  {
    portal: "wali" as const,
    label: "Wali",
    name: "Uncle Hamza",
    email: "wali@naseeb.test",
    area: "Bole · Abdellah & Ametullah",
  },
  {
    portal: "scholar" as const,
    label: "Ustadh",
    name: "Ustadh Bilal",
    email: "ustadh@naseeb.test",
    area: "Megenagna / Bole / Kazanchis",
  },
  {
    portal: "scholar" as const,
    label: "Ustadhah",
    name: "Ustadhah Amina",
    email: "ustadhah@naseeb.test",
    area: "CMC / Bole / Megenagna",
  },
  {
    portal: "admin" as const,
    label: "Admin",
    name: "Naseeb Admin",
    email: "admin@naseeb.test",
    area: "Piassa · Oversight & audit",
  },
] as const;

interface DevTestAccountsPanelProps {
  portal?: TestAccountPortal;
  variant?: "inline" | "sidebar";
}

export function DevTestAccountsPanel({
  portal = "all",
  variant = "inline",
}: DevTestAccountsPanelProps) {
  const router = useRouter();
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Never render local test account switcher in production builds.
  if (process.env.NODE_ENV === "production") {
    return null;
  }

  const visibleAccounts =
    portal === "all"
      ? TEST_ACCOUNTS
      : TEST_ACCOUNTS.filter((acc) => acc.portal === portal);

  async function signInAs(email: string) {
    setBusyEmail(email);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/dev/test-signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const json = (await res.json()) as {
        redirectTo?: string;
        error?: { message: string };
      };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Test sign-in failed.");
        return;
      }
      router.push(json.redirectTo ?? "/seeker");
      router.refresh();
    } catch {
      setErrorMsg("Network error while switching test account.");
    } finally {
      setBusyEmail(null);
    }
  }

  if (variant === "sidebar") {
    return (
      <div className="dev-sidebar" aria-label="Local testing accounts">
        <div className="dev-sidebar__head">
          <span className="dev-sidebar__eyebrow">
            {visibleAccounts.length > 1
              ? "Local test accounts"
              : "Local test account"}
          </span>
          <span className="dev-sidebar__badge">Dev only</span>
        </div>
        <div className="dev-sidebar__list">
          {visibleAccounts.map((acc) => (
            <button
              key={acc.email}
              type="button"
              disabled={busyEmail !== null}
              onClick={() => signInAs(acc.email)}
              className="dev-sidebar__btn"
            >
              <div className="dev-sidebar__btn-top">
                <strong>
                  {acc.label} &middot; {acc.name}
                </strong>
                <span className="dev-sidebar__action" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  {busyEmail === acc.email ? (
                    <>
                      <BrandLoaderMark size={15} subtle />
                      <span>Signing in...</span>
                    </>
                  ) : (
                    "Enter →"
                  )}
                </span>
              </div>
              <span className="dev-sidebar__meta">
                {acc.email} &middot; {acc.area}
              </span>
            </button>
          ))}
        </div>
        {errorMsg && (
          <p className="dev-sidebar__error" role="alert">
            {errorMsg}
          </p>
        )}
      </div>
    );
  }

  return (
    <section
      aria-label="Local testing accounts"
      className="dev-inline"
    >
      <div className="dev-inline__head">
        <p className="eyebrow">Dev / Testing Only &middot; Quick Role Switch</p>
        <span className="status-chip">Real Supabase Auth</span>
      </div>
      <div className="dev-inline__grid">
        {visibleAccounts.map((acc) => (
          <button
            key={acc.email}
            type="button"
            disabled={busyEmail !== null}
            onClick={() => signInAs(acc.email)}
            className="dev-inline__btn"
          >
            <div className="dev-inline__btn-top">
              <strong>
                {acc.label} &middot; {acc.name}
              </strong>
              <span className="dev-inline__go" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                {busyEmail === acc.email ? (
                  <BrandLoaderMark size={14} subtle />
                ) : (
                  "Sign in →"
                )}
              </span>
            </div>
            <span className="dev-inline__meta">{acc.email}</span>
          </button>
        ))}
      </div>
      {errorMsg && (
        <p className="notice notice--error" role="alert" style={{ marginTop: 10 }}>
          {errorMsg}
        </p>
      )}
    </section>
  );
}
