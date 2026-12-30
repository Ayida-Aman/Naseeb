"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { BrandLoader, BrandLoaderMark } from "@/components/BrandLoader";
import { DevTestAccountsPanel } from "@/components/DevTestAccountsPanel";
import { getRoleHomePath } from "@/lib/ethiopia";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type AuthMode = "signin" | "signup" | "forgot";

export interface RoleEntryFormProps {
  portalId: "seeker" | "wali" | "scholar" | "admin";
  eyebrow: string;
  title: string;
  subtitle: string;
  allowSignup?: boolean;
  allowedRoles: readonly string[];
  defaultRedirect: string;
  portalNote: string;
}

const PORTAL_HIGHLIGHTS: Record<
  RoleEntryFormProps["portalId"],
  { heading: string; points: readonly string[] }
> = {
  seeker: {
    heading: "A calmer way to marry",
    points: [
      "Private consent at every step — no swipe feeds",
      "Same-gender Ustadh or Ustadhah supervision",
      "Wali involvement before personal contact is shared",
    ],
  },
  wali: {
    heading: "Thoughtful family stewardship",
    points: [
      "Confirm ward links with clear boundaries",
      "Follow progress without reading private drafts",
      "Seekers always make proposal decisions themselves",
    ],
  },
  scholar: {
    heading: "Accountable scholar oversight",
    points: [
      "Manual review for certificates & knowledge checks",
      "In-person assessments at approved public venues",
      "Dual Ustadh & Ustadhah approval before proposals",
    ],
  },
  admin: {
    heading: "Integrity & audit oversight",
    points: [
      "Live role, verification, and report counts",
      "Append-only SHA-256 hash-chained audit ledger",
      "Zero vanity metrics — outcomes and safety only",
    ],
  },
};

function RoleEntryFormInner({
  portalId,
  eyebrow,
  title,
  subtitle,
  allowSignup = false,
  allowedRoles,
  defaultRedirect,
  portalNote,
}: RoleEntryFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawNext = searchParams.get("next");
  const safeNext =
    rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//")
      ? rawNext
      : null;

  const [mode, setMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayAlias, setDisplayAlias] = useState("");
  const [gender, setGender] = useState<"male" | "female">("male");
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const highlight = PORTAL_HIGHLIGHTS[portalId];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setErrorMsg("Authentication service is not configured yet.");
      return;
    }

    setBusy(true);
    setMessage(null);
    setErrorMsg(null);

    try {
      if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/auth/reset`,
        });
        if (error) {
          setErrorMsg(error.message);
        } else {
          setMessage(
            "If an account exists for that email, a password recovery link has been sent.",
          );
        }
        return;
      }

      if (mode === "signup" && allowSignup) {
        const alias = displayAlias.trim();
        if (alias.length < 2) {
          setErrorMsg("Please enter a display alias (at least 2 characters).");
          return;
        }
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/api/auth/callback?next=/onboarding`,
            data: { display_alias: alias, gender },
          },
        });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        if (data.session) {
          router.push("/onboarding");
          router.refresh();
        } else {
          setMessage(
            "Account created. Please confirm your email, then sign in to continue.",
          );
          setMode("signin");
          setPassword("");
        }
        return;
      }

      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        setErrorMsg(error.message);
        return;
      }

      const sessRes = await fetch("/api/auth/session", { cache: "no-store" });
      if (!sessRes.ok) {
        router.push(safeNext ?? defaultRedirect);
        router.refresh();
        return;
      }

      const sess = (await sessRes.json()) as {
        actor?: { id: string; role: string } | null;
      };
      const actualRole = sess.actor?.role ?? "seeker";
      const actualHome = getRoleHomePath(actualRole);

      if (!allowedRoles.includes(actualRole)) {
        router.push(`${actualHome}?notice=portal_redirect&from=${portalId}`);
        router.refresh();
        return;
      }

      router.push(safeNext ?? defaultRedirect);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap auth-split-wrap">
      <div className="auth-split">
        <div className="auth-split__form">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h1 className="auth-split__heading">
              {mode === "forgot" ? "Reset password" : title}
            </h1>
            <p className="auth-split__sub">
              {mode === "forgot"
                ? "Enter your account email and we will send a recovery link."
                : subtitle}
            </p>
          </div>

          <div className="auth-tabs auth-tabs--compact" role="group" aria-label="Authentication mode">
            <button
              type="button"
              className="filter-pill"
              aria-pressed={mode === "signin"}
              onClick={() => {
                setMode("signin");
                setErrorMsg(null);
                setMessage(null);
              }}
            >
              Sign in
            </button>
            {allowSignup && (
              <button
                type="button"
                className="filter-pill"
                aria-pressed={mode === "signup"}
                onClick={() => {
                  setMode("signup");
                  setErrorMsg(null);
                  setMessage(null);
                }}
              >
                Create account
              </button>
            )}
            <button
              type="button"
              className="filter-pill"
              aria-pressed={mode === "forgot"}
              onClick={() => {
                setMode("forgot");
                setErrorMsg(null);
                setMessage(null);
              }}
            >
              Forgot password
            </button>
          </div>

          <form onSubmit={handleSubmit} className="auth-form auth-form--compact">
            {mode === "signup" && allowSignup && (
              <div className="form-grid-2">
                <label className="field" htmlFor={`${portalId}-alias`}>
                  <span className="field__label">Display alias</span>
                  <input
                    id={`${portalId}-alias`}
                    name="displayAlias"
                    type="text"
                    required
                    minLength={2}
                    maxLength={64}
                    value={displayAlias}
                    onChange={(e) => setDisplayAlias(e.target.value)}
                    placeholder="e.g. Abdellah M."
                    className="field__input"
                  />
                </label>

                <label className="field" htmlFor={`${portalId}-gender`}>
                  <span className="field__label">Gender</span>
                  <select
                    id={`${portalId}-gender`}
                    name="gender"
                    value={gender}
                    onChange={(e) => setGender(e.target.value as "male" | "female")}
                    className="field__input"
                  >
                    <option value="male">Male (Ustadh desk)</option>
                    <option value="female">Female (Ustadhah desk)</option>
                  </select>
                </label>
              </div>
            )}

            <label className="field" htmlFor={`${portalId}-email`}>
              <span className="field__label">Email address</span>
              <input
                id={`${portalId}-email`}
                name="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="field__input"
                autoComplete="email"
              />
            </label>

            {mode !== "forgot" && (
              <label className="field" htmlFor={`${portalId}-password`}>
                <span className="field__label">Password</span>
                <input
                  id={`${portalId}-password`}
                  name="password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="field__input"
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                />
              </label>
            )}

            {errorMsg && (
              <p className="notice notice--error notice--compact" role="alert">
                {errorMsg}
              </p>
            )}
            {message && (
              <p className="notice notice--compact" role="status">
                {message}
              </p>
            )}

            <button type="submit" className="cta" disabled={busy} aria-busy={busy}>
              {busy ? (
                <>
                  <BrandLoaderMark size={18} subtle />
                  <span>Please wait...</span>
                </>
              ) : mode === "signin" ? (
                "Sign in"
              ) : mode === "signup" ? (
                "Create seeker account"
              ) : (
                "Send recovery link"
              )}
            </button>
          </form>

          <div className="auth-portal-footer">
            <Link href="/auth">&larr; All portals</Link>
            <Link href="/">Home</Link>
          </div>
        </div>

        <aside className="auth-aside" aria-label="Portal guide and quick testing">
          <div className="auth-aside__top">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand/mark-on-dark.svg"
              alt=""
              width={36}
              height={36}
              className="auth-aside__mark"
              aria-hidden="true"
            />
            <h2 className="auth-aside__title">{highlight.heading}</h2>
            <ul className="auth-aside__points">
              {highlight.points.map((pt) => (
                <li key={pt}>{pt}</li>
              ))}
            </ul>
            <p className="auth-aside__note">{portalNote}</p>
          </div>

          <DevTestAccountsPanel portal={portalId} variant="sidebar" />
        </aside>
      </div>
    </div>
  );
}

export function RoleEntryForm(props: RoleEntryFormProps) {
  return (
    <Suspense
      fallback={
        <div className="wrap auth-split-wrap">
          <BrandLoader label="Loading portal..." size="md" />
        </div>
      }
    >
      <RoleEntryFormInner {...props} />
    </Suspense>
  );
}
