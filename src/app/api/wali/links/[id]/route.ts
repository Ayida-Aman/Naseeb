import { NextRequest, NextResponse } from "next/server";
import {
  apiError,
  extractIdempotencyKey,
  resolveActorContext,
} from "@/lib/server/contracts";
import {
  SupabaseNaseebStore,
  type SupabaseLikeClient,
} from "@/lib/server/store";
import {
  createSupabaseServerClient,
  createSupabaseServiceClient,
  resolveSupabaseSessionActor,
} from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function POST(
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

  if (actorRes.actor.role !== "wali") {
    const err = apiError(403, "FORBIDDEN", "Only the linked wali may confirm or reject this request.");
    return NextResponse.json(err.body, {
      status: err.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const idemRes = extractIdempotencyKey(request.headers);
  if (!idemRes.ok) {
    return NextResponse.json(idemRes.response.body, {
      status: idemRes.response.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  let body: { decision?: string };
  try {
    body = (await request.json()) as { decision?: string };
  } catch {
    const err = apiError(400, "BAD_REQUEST", "Invalid JSON body.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const decision = body.decision;
  if (decision !== "confirm" && decision !== "reject") {
    const err = apiError(400, "BAD_REQUEST", "Decision must be confirm or reject.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const { id } = await params;
  const client = await createSupabaseServerClient();
  const service = createSupabaseServiceClient();
  if (!client || !service) {
    const err = apiError(503, "INTERNAL_ERROR", "Supabase is not configured.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const nextStatus = decision === "confirm" ? "confirmed_by_wali" : "rejected";
  const nowIso = new Date().toISOString();

  const { data: updated, error } = await client
    .from("wali_links")
    .update({
      status: nextStatus,
      confirmed_at: decision === "confirm" ? nowIso : null,
    })
    .eq("id", id)
    .eq("wali_id", actorRes.actor.id)
    .eq("status", "pending_wali")
    .select("id, seeker_id, wali_id, status, relationship")
    .maybeSingle();

  if (error || !updated) {
    const err = apiError(
      404,
      "NOT_FOUND",
      error?.message ?? "Pending wali link request not found for your account.",
    );
    return NextResponse.json(err.body, { status: err.status });
  }

  const adapter = new SupabaseNaseebStore(
    client as unknown as SupabaseLikeClient,
    service as unknown as SupabaseLikeClient,
  );
  await adapter.appendAuditEvent({
    actorId: actorRes.actor.id,
    actorRole: "wali",
    eventType: decision === "confirm" ? "WALI_LINK_CONFIRMED" : "WALI_LINK_REJECTED",
    entityId: String(updated.id),
    reasonCode: decision === "confirm" ? "WALI_CONFIRMED" : "WALI_REJECTED",
    metadata: { seekerId: String(updated.seeker_id) },
    createdAt: nowIso,
  });

  return NextResponse.json(
    { waliLink: updated },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
