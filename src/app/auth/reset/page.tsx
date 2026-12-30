"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BrandLoaderMark } from "@/components/BrandLoader";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function handleReset(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) {
      setErrorMsg("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setErrorMsg("Passwords do not match.");
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setErrorMsg("Authentication service is not configured.");
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setMessage(null);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        setErrorMsg(error.message);
      } else {
        setMessage("Password updated. Redirecting to sign in...");
        setTimeout(() => {
          router.push("/auth");
        }, 1200);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap auth-shell">
      <div className="auth-card">
        <p className="eyebrow">Account recovery</p>
        <h1 className="auth-card__heading">Choose a new password</h1>
        <form onSubmit={handleReset} className="auth-form">
          <label className="field">
            <span className="field__label">New password</span>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="field__input"
              autoComplete="new-password"
            />
          </label>
          <label className="field">
            <span className="field__label">Confirm new password</span>
            <input
              type="password"
              required
              minLength={8}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="field__input"
              autoComplete="new-password"
            />
          </label>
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
          <button type="submit" className="cta" disabled={busy} aria-busy={busy}>
            {busy ? (
              <>
                <BrandLoaderMark size={18} subtle />
                <span>Updating...</span>
              </>
            ) : (
              "Update password"
            )}
          </button>
        </form>
        <div className="auth-portal-footer">
          <Link href="/auth">&larr; Back to sign in</Link>
          <Link href="/">Home</Link>
        </div>
      </div>
    </div>
  );
}
