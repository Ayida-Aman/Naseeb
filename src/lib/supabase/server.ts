import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isActorRole, type ActorContext } from "@/lib/server/contracts";

function assertServerOnly() {
  if (typeof window !== "undefined") {
    throw new Error("Server Supabase helpers must never run in the browser.");
  }
}

/**
 * Cookie-aware SSR Supabase client using the publishable key.
 * Always validates user identity via `supabase.auth.getUser()` (never `getSession()`).
 */
export async function createSupabaseServerClient(): Promise<SupabaseClient | null> {
  assertServerOnly();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!url || !publishableKey) {
    return null;
  }

  const cookieStore = await cookies();

  return createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a read-only Server Component render; Route Handlers/Proxy handle writes.
        }
      },
    },
  });
}

/**
 * Server-only privileged Supabase client for append-only `audit_events` writes
 * and server-verified invariants. Returns null when SUPABASE_SERVICE_ROLE_KEY is unset.
 */
export function createSupabaseServiceClient(): SupabaseClient | null {
  assertServerOnly();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !serviceRoleKey) {
    return null;
  }

  return createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

/**
 * Resolves the authenticated actor strictly from verified Supabase Auth (`getUser()`)
 * and the authoritative `public.profiles.role` column (never `user_metadata`).
 */
export async function resolveSupabaseSessionActor(): Promise<ActorContext | null> {
  assertServerOnly();

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return null;
  }

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return null;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, role")
    .eq("id", userData.user.id)
    .maybeSingle();

  if (profileError || !profile || typeof profile.role !== "string") {
    return null;
  }

  if (!isActorRole(profile.role)) {
    return null;
  }

  return {
    id: String(profile.id),
    role: profile.role,
  };
}
