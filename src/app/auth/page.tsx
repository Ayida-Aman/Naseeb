"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { DevTestAccountsPanel } from "@/components/DevTestAccountsPanel";
import { getRoleHomePath } from "@/lib/ethiopia";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type AuthMode = "signin" | "signup" | "forgot";

function AuthFormInner() {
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
        const redirectTo = `${window.location.origin}/auth/reset`;
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo,
        });
        if (error) {
          setErrorMsg(error.message);
        } else {
          setMessage(
            "If an account exists for that email, a password reset link has been sent.",
          );
        }
        return;
      }

      if (mode === "signup") {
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
            data: {
              display_alias: alias,
              gender,
            },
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
            "Account created. Please confirm your email address, then sign in to begin onboarding.",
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
      if (sessRes.ok) {
        const sess = (await sessRes.json()) as {
          actor?: { role: string } | null;
        };
        const target =
          safeNext ??
          (sess.actor?.role ? getRoleHomePath(sess.actor.role) : "/onboarding");
        router.push(target);
        router.refresh();
      } else {
        router.push(safeNext ?? "/seeker");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap auth-shell">
      <div className="auth-card">
        <p className="eyebrow">Find Your Naseeb &middot; Stage 01 Join</p>
        <h1 className="auth-card__heading">
          {mode === "signin"
            ? "Welcome back"
            : mode === "signup"
              ? "Begin with intention"
              : "Reset your password"}
        </h1>
        <p className="workspace-card__copy">
          {mode === "signin"
            ? "Sign in to access your role workspace. Every account is protected by server-verified sessions and row-level security."
            : mode === "signup"
              ? "New accounts start as unverified seekers. Roles, scholar access, and verification status are always granted by scholars or administrators."
              : "Enter your account email and we will send you a secure reset link."}
        </p>

        <div className="auth-tabs" role="group" aria-label="Authentication mode">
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

        <form onSubmit={handleSubmit} className="auth-form">
          {mode === "signup" && (
            <>
              <label className="field">
                <span className="field__label">Display alias</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={64}
                  value={displayAlias}
                  onChange={(e) => setDisplayAlias(e.target.value)}
                  placeholder="How you appear inside proposals (e.g. Dawit K.)"
                  className="field__input"
                />
              </label>

              <label className="field">
                <span className="field__label">Gender (routes you to Ustadh or Ustadhah)</span>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value as "male" | "female")}
                  className="field__input"
                >
                  <option value="male">Male (assigned to Ustadh)</option>
                  <option value="female">Female (assigned to Ustadhah)</option>
                </select>
              </label>
            </>
          )}

          <label className="field">
            <span className="field__label">Email address</span>
            <input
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
            <label className="field">
              <span className="field__label">Password</span>
              <input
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
            <p className="notice notice--error" role="alert">
              {errorMsg}
            </p>
          )}
          {message && (
            <p className="notice" role="status">
              {message}
            </p>
          )}

          <button type="submit" className="cta" disabled={busy}>
            {busy
              ? "Please wait..."
              : mode === "signin"
                ? "Sign in"
                : mode === "signup"
                  ? "Create seeker account"
                  : "Send reset link"}
          </button>
        </form>

        <div className="auth-card__note">
          <strong>Prototype verification notice:</strong> Identity verification
          in this build is a manual prototype review workflow. It is not
          connected to Fayda or any external eKYC service.
        </div>

        <p style={{ marginTop: 18, fontSize: 13.5, color: "var(--color-ink-muted)" }}>
          <Link href="/" style={{ textDecoration: "underline" }}>
            &larr; Return to Find Your Naseeb overview
          </Link>
        </p>

        <DevTestAccountsPanel />
      </div>
    </div>
  );
}

export default function AuthPage() {
  return (
    <Suspense
      fallback={
        <div className="wrap auth-shell">
          <div className="auth-card">
            <p className="eyebrow">Loading authentication...</p>
          </div>
        </div>
      }
    >
      <AuthFormInner />
    </Suspense>
  );
}
