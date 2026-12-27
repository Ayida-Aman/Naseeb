import { NextResponse } from "next/server";
import { getSupabaseServerReadiness } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const readiness = getSupabaseServerReadiness();

  return NextResponse.json(
    {
      status: "ok",
      service: "naseeb",
      config: {
        supabase_configured: readiness.supabaseConfigured,
        has_url: readiness.hasUrl,
        has_publishable_key: readiness.hasPublishableKey,
        has_service_role_key: readiness.hasServiceRoleKey,
      },
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
