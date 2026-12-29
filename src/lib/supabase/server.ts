import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isActorRole, type ActorContext } from "@/lib/server/contracts";
import { resolveServerSupabaseSecretKey } from "@/lib/server/store";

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
 * and server-verified invariants.
 * Prefers `SUPABASE_SECRET_KEY` (`sb_secret_...`), falling back to legacy
 * `SUPABASE_SERVICE_ROLE_KEY` during migration. Returns null when neither is set.
 */
export function createSupabaseServiceClient(): SupabaseClient | null {
  assertServerOnly();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const secretKey = resolveServerSupabaseSecretKey(process.env);

  if (!url || !secretKey) {
    return null;
  }

  return createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

/**
 * Resolves the authenticated actor strictly from verified Supabase Auth (`getUser()`)
 * and the authoritative `public.profiles.role` column (never `user_metadata`).
 * Fails closed (returns null) on any auth or lookup error.
 */
export async function resolveSupabaseSessionActor(): Promise<ActorContext | null> {
  assertServerOnly();

  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      return null;
    }

    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user?.id) {
      return null;
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("id, role")
      .eq("id", userData.user.id)
      .maybeSingle();

    if (profileError) {
      return null;
    }

    // Self-heal pre-trigger Auth users who have a valid session but no profiles row yet.
    // Strictly creates a safe default unverified 'seeker' — never trusts role/verification metadata.
    if (!profile) {
      const service = createSupabaseServiceClient();
      if (!service) {
        return null;
      }

      const meta = (userData.user.user_metadata ?? {}) as Record<string, unknown>;
      const rawAlias =
        typeof meta.display_alias === "string"
          ? meta.display_alias
          : typeof meta.display_name === "string"
            ? meta.display_name
            : (userData.user.email?.split("@")[0] ?? "New Seeker");
      const trimmedAlias = rawAlias.trim().slice(0, 64);
      const displayAlias = trimmedAlias.length >= 2 ? trimmedAlias : "New Seeker";
      const rawGender =
        typeof meta.gender === "string" ? meta.gender.trim().toLowerCase() : "";
      const gender =
        rawGender === "male" || rawGender === "female" ? rawGender : null;

      const { data: created, error: createErr } = await service
        .from("profiles")
        .upsert(
          {
            id: userData.user.id,
            role: "seeker",
            display_alias: displayAlias,
            contact_email: userData.user.email ?? null,
            gender,
            verification_status: "unverified",
            identity_verification_status: "unverified",
            photo_approved: false,
            wali_id: null,
            assigned_scholar_id: null,
          },
          { onConflict: "id" },
        )
        .select("id, role")
        .single();

      if (createErr || !created || typeof created.role !== "string" || !isActorRole(created.role)) {
        return null;
      }

      return { id: String(created.id).trim(), role: created.role };
    }

    if (typeof profile.role !== "string") {
      return null;
    }

    const id = typeof profile.id === "string" ? profile.id.trim() : "";
    if (!id || !isActorRole(profile.role)) {
      return null;
    }

    return {
      id,
      role: profile.role,
    };
  } catch {
    return null;
  }
}
