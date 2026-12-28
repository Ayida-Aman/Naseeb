"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

interface SessionState {
  authenticated: boolean;
  mode: string;
  actor: { id: string; role: string } | null;
}

export function AuthGateCard({
  onAuthChange,
}: {
  onAuthChange?: () => void;
}) {
  const [session, setSession] = useState<SessionState | null>(null);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: SessionState | null) => {
        if (!active || !data) return;
        setSession(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function refreshSession() {
    const res = await fetch("/api/auth/session", { cache: "no-store" });
    if (res.ok) {
      setSession((await res.json()) as SessionState);
    }
    onAuthChange?.();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setMessage("Supabase browser client is not configured.");
      return;
    }

    setBusy(true);
    setMessage(null);
    try {
      if (authMode === "signup") {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) {
          setMessage(error.message);
        } else {
          setMessage(
            "Account created. Confirm your email if required, then sign in.",
          );
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) {
          setMessage(error.message);
        } else {
          setMessage("Signed in via Supabase Auth.");
          setPassword("");
        }
      }
      await refreshSession();
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    try {
      const supabase = getSupabaseBrowserClient();
      if (supabase) {
        await supabase.auth.signOut();
      }
      await fetch("/api/auth/signout", { method: "POST" });
      setMessage("Signed out.");
      await refreshSession();
    } finally {
      setBusy(false);
    }
  }

  const isAuthed = Boolean(session?.authenticated && session.actor);

  return (
    <section
      aria-label="Account session"
      style={{
        marginBottom: 20,
        borderRadius: 20,
        border: "1px solid var(--border-hairline)",
        backgroundColor: "var(--color-surface)",
        padding: "18px 22px",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <div>
          <p className="eyebrow" style={{ marginBottom: 4 }}>
            Naseeb session &middot;{" "}
            {isAuthed ? "Supabase Auth" : session?.mode === "demo" ? "Non-persistent demo fallback" : "Sign in required"}
          </p>
          <p style={{ fontSize: 13.5, color: "var(--color-ink-secondary)" }}>
            {isAuthed
              ? `Signed in as role "${session?.actor?.role}". Mutations persist to Postgres when the server secret key is configured.`
              : "Sign in with your pilot account to persist changes to Supabase Postgres. Unauthenticated dev mode stays non-persistent."}
          </p>
        </div>

        {isAuthed && (
          <button
            type="button"
            className="cta cta--ghost cta--sm"
            disabled={busy}
            onClick={handleSignOut}
          >
            Sign out
          </button>
        )}
      </div>

      {!isAuthed && (
        <form
          onSubmit={handleSubmit}
          style={{
            marginTop: 14,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 8,
          }}
        >
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email address"
            aria-label="Email address"
            style={{
              flex: "1 1 200px",
              padding: "9px 12px",
              borderRadius: 12,
              border: "1px solid var(--border-strong)",
              fontFamily: "var(--font-sans)",
              fontSize: 13.5,
            }}
          />
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password (min 8 chars)"
            aria-label="Password"
            style={{
              flex: "1 1 180px",
              padding: "9px 12px",
              borderRadius: 12,
              border: "1px solid var(--border-strong)",
              fontFamily: "var(--font-sans)",
              fontSize: 13.5,
            }}
          />
          <button type="submit" className="cta cta--sm" disabled={busy}>
            {authMode === "signin" ? "Sign in" : "Create account"}
          </button>
          <button
            type="button"
            className="filter-pill"
            onClick={() =>
              setAuthMode((m) => (m === "signin" ? "signup" : "signin"))
            }
          >
            {authMode === "signin" ? "Need an account?" : "Have an account?"}
          </button>
        </form>
      )}

      {message && (
        <p
          role="status"
          style={{
            marginTop: 10,
            fontSize: 12.5,
            color: "var(--color-primary-deep)",
          }}
        >
          {message}
        </p>
      )}
    </section>
  );
}
