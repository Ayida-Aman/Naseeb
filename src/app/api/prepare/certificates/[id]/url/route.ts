import { NextRequest, NextResponse } from "next/server";
import { apiError, resolveActorContext } from "@/lib/server/contracts";
import {
  createSupabaseServerClient,
  createSupabaseServiceClient,
  resolveSupabaseSessionActor,
} from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const actorRes = await resolveActorContext(request.headers, {
    getSessionActor: resolveSupabaseSessionActor,
  });
  if (!actorRes.ok) {
    return NextResponse.json(actorRes.response.body, {
      status: actorRes.response.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const { id } = await params;
  const client = await createSupabaseServerClient();
  const service = createSupabaseServiceClient();
  if (!client || !service) {
    const err = apiError(503, "INTERNAL_ERROR", "Supabase storage is not configured.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const { data: row } = await service
    .from("preparation_submissions")
    .select("id, seeker_id, storage_bucket, storage_path")
    .eq("id", id)
    .maybeSingle();

  if (!row) {
    const err = apiError(404, "NOT_FOUND", "Certificate submission not found.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const isOwner = String(row.seeker_id) === actorRes.actor.id;
  const isReviewer =
    actorRes.actor.role === "ustadh" ||
    actorRes.actor.role === "ustadhah" ||
    actorRes.actor.role === "board" ||
    actorRes.actor.role === "admin";

  if (!isOwner && !isReviewer) {
    const err = apiError(403, "FORBIDDEN", "You are not authorized to access this certificate.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const { data: signed, error } = await service.storage
    .from(String(row.storage_bucket))
    .createSignedUrl(String(row.storage_path), 120);

  if (error || !signed?.signedUrl) {
    const err = apiError(500, "INTERNAL_ERROR", "Could not generate private download link.");
    return NextResponse.json(err.body, { status: err.status });
  }

  return NextResponse.json(
    { signedUrl: signed.signedUrl, expiresInSeconds: 120 },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
