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
    return NextResponse.json(actorRes.response.body, { status: actorRes.response.status });
  }

  const idemRes = extractIdempotencyKey(request.headers);
  if (!idemRes.ok) {
    return NextResponse.json(idemRes.response.body, { status: idemRes.response.status });
  }

  let body: { action?: string; reason?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    const err = apiError(400, "BAD_REQUEST", "Invalid JSON body.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const action = body.action;
  if (action !== "request_reschedule" && action !== "cancel") {
    const err = apiError(400, "BAD_REQUEST", "Action must be request_reschedule or cancel.");
    return NextResponse.json(err.body, { status: err.status });
  }
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 400) || null : null;

  const { id } = await params;
  const client = await createSupabaseServerClient();
  const service = createSupabaseServiceClient();
  if (!client || !service) {
    const err = apiError(503, "INTERNAL_ERROR", "Supabase is not configured.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const { data: existing } = await service
    .from("knowledge_check_requests")
    .select("id, seeker_id, status")
    .eq("id", id)
    .maybeSingle();

  if (!existing) {
    const err = apiError(404, "NOT_FOUND", "Knowledge check request not found.");
    return NextResponse.json(err.body, { status: err.status });
  }

  if (String(existing.seeker_id) !== actorRes.actor.id) {
    const err = apiError(403, "FORBIDDEN", "You may manage only your own knowledge check request.");
    return NextResponse.json(err.body, { status: err.status });
  }

  if (!["requested", "scheduled", "reschedule_requested"].includes(String(existing.status))) {
    const err = apiError(409, "CONFLICT_INVALID_TRANSITION", "This knowledge check is already closed.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const nowIso = new Date().toISOString();
  const patch =
    action === "cancel"
      ? {
          status: "cancelled",
          cancellation_reason: reason,
          cancelled_by: actorRes.actor.id,
          cancelled_at: nowIso,
        }
      : {
          status: "reschedule_requested",
          reschedule_reason: reason ?? "Seeker requested a different appointment time.",
        };

  const { data: updated, error } = await service
    .from("knowledge_check_requests")
    .update(patch)
    .eq("id", id)
    .select("id, status, reschedule_reason, cancellation_reason, cancelled_at")
    .single();

  if (error || !updated) {
    const err = apiError(500, "INTERNAL_ERROR", error?.message ?? "Update failed.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const adapter = new SupabaseNaseebStore(
    client as unknown as SupabaseLikeClient,
    service as unknown as SupabaseLikeClient,
  );
  await adapter.appendAuditEvent({
    actorId: actorRes.actor.id,
    actorRole: actorRes.actor.role,
    eventType:
      action === "cancel"
        ? "KNOWLEDGE_CHECK_CANCELLED_BY_SEEKER"
        : "KNOWLEDGE_CHECK_RESCHEDULE_REQUESTED",
    entityId: id,
    reasonCode: action.toUpperCase(),
    metadata: { reason },
    createdAt: nowIso,
  });

  return NextResponse.json({ knowledgeCheck: updated }, { status: 200 });
}
