import { NextResponse } from "next/server";
import { getSupabaseServerReadiness } from "@/lib/server/store";
import { resolveSupabaseSessionActor } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const readiness = getSupabaseServerReadiness();
  const actor = await resolveSupabaseSessionActor();

  return NextResponse.json(
    {
      authenticated: actor !== null,
      actor,
      mode: actor ? "supabase" : process.env.NODE_ENV === "production" ? "locked" : "demo",
      supabaseConfigured: readiness.supabaseConfigured,
      hasServiceRoleKey: readiness.hasServiceRoleKey,
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
