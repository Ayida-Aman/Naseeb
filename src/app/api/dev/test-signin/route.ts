import { NextRequest, NextResponse } from "next/server";
import { getRoleHomePath } from "@/lib/ethiopia";
import {
  createSupabaseServerClient,
  resolveSupabaseSessionActor,
} from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const ALLOWED_TEST_EMAILS = new Set([
  "male.seeker@naseeb.test",
  "female.seeker@naseeb.test",
  "wali@naseeb.test",
  "ustadh@naseeb.test",
  "ustadhah@naseeb.test",
  "admin@naseeb.test",
]);

/**
 * Dev-only convenience sign-in route using real Supabase Auth signInWithPassword().
 * Hard disabled (404) in production builds. Never leaks passwords or secret keys.
 */
export async function POST(request: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  let body: { email?: unknown };
  try {
    body = (await request.json()) as { email?: unknown };
  } catch {
    return NextResponse.json(
      { error: { message: "Invalid JSON body." } },
      { status: 400 },
    );
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!ALLOWED_TEST_EMAILS.has(email)) {
    return NextResponse.json(
      { error: { message: "Email is not an allowlisted local test account." } },
      { status: 403 },
    );
  }

  const password = process.env.DEMO_SEED_PASSWORD?.trim();
  if (!password) {
    return NextResponse.json(
      { error: { message: "DEMO_SEED_PASSWORD is not configured in .env.local." } },
      { status: 503 },
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: { message: "Supabase is not configured." } },
      { status: 503 },
    );
  }

  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    return NextResponse.json(
      { error: { message: `Test sign-in failed: ${error.message}. Run node scripts/seed-test-accounts.mjs first.` } },
      { status: 401 },
    );
  }

  const actor = await resolveSupabaseSessionActor();
  return NextResponse.json(
    {
      signedIn: true,
      email,
      role: actor?.role ?? "seeker",
      redirectTo: actor ? getRoleHomePath(actor.role) : "/seeker",
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
