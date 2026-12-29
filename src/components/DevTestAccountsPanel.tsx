"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const TEST_ACCOUNTS = [
  {
    label: "Male Seeker",
    name: "Dawit K.",
    email: "male.seeker@naseeb.test",
    area: "Megenagna · Ustadh desk",
  },
  {
    label: "Female Seeker",
    name: "Sara M.",
    email: "female.seeker@naseeb.test",
    area: "Bole · Ustadhah desk",
  },
  {
    label: "Wali",
    name: "Uncle Abebe",
    email: "wali@naseeb.test",
    area: "Bole · Linked to Dawit & Sara",
  },
  {
    label: "Ustadh",
    name: "Ustadh Bilal",
    email: "ustadh@naseeb.test",
    area: "Megenagna / Bole / Kazanchis",
  },
  {
    label: "Ustadhah",
    name: "Ustadhah Amina",
    email: "ustadhah@naseeb.test",
    area: "CMC / Bole / Megenagna",
  },
  {
    label: "Admin",
    name: "Naseeb Admin",
    email: "admin@naseeb.test",
    area: "Piassa · Oversight & review",
  },
] as const;

export function DevTestAccountsPanel() {
  const router = useRouter();
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Never render local test account switcher in production builds.
  if (process.env.NODE_ENV === "production") {
    return null;
  }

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

  return (
    <section
      aria-label="Local testing accounts"
      style={{
        marginTop: 24,
        borderRadius: 20,
        border: "1px dashed rgba(62, 104, 91, 0.45)",
        backgroundColor: "var(--color-surface)",
        padding: 20,
      }}
    >
      <p className="eyebrow" style={{ marginBottom: 6 }}>
        Dev / Testing Only &middot; Switch Role Account
      </p>
      <p className="workspace-card__copy" style={{ marginBottom: 14 }}>
        One-click sign-in via real Supabase Auth (<code>signInWithPassword</code>).
        Hidden automatically in production builds. No passwords are stored in client code.
      </p>

      <div className="form-grid-2">
        {TEST_ACCOUNTS.map((acc) => (
          <button
            key={acc.email}
            type="button"
            disabled={busyEmail !== null}
            onClick={() => signInAs(acc.email)}
            style={{
              textAlign: "left",
              padding: "12px 14px",
              borderRadius: 14,
              border: "1px solid var(--border-hairline)",
              backgroundColor: "var(--color-canvas)",
              cursor: busyEmail ? "wait" : "pointer",
              fontFamily: "var(--font-sans)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <strong style={{ fontSize: 13.5, color: "var(--color-primary-deep)" }}>
                {acc.label} &middot; {acc.name}
              </strong>
              <span className="status-chip">
                {busyEmail === acc.email ? "Signing in..." : "Sign in"}
              </span>
            </div>
            <div style={{ fontSize: 12, color: "var(--color-ink-muted)", marginTop: 4 }}>
              <code>{acc.email}</code> &middot; {acc.area}
            </div>
          </button>
        ))}
      </div>

      {errorMsg && (
        <p className="notice notice--error" role="alert" style={{ marginTop: 12 }}>
          {errorMsg}
        </p>
      )}
    </section>
  );
}
