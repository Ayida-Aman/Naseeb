import { NextRequest, NextResponse } from "next/server";
import {
  apiError,
  canSendMessage,
  extractIdempotencyKey,
  resolveActorContext,
} from "@/lib/server/contracts";
import {
  SupabaseNaseebStore,
  getDefaultStore,
  handleSendMessage,
  resolvePersistenceMode,
  type SupabaseLikeClient,
} from "@/lib/server/store";
import { NASEEB_STATUS } from "@/lib/states";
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

  const idemRes = extractIdempotencyKey(request.headers);
  if (!idemRes.ok) {
    return NextResponse.json(idemRes.response.body, {
      status: idemRes.response.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    const err = apiError(400, "BAD_REQUEST", "Request body must be valid JSON.");
    return NextResponse.json(err.body, {
      status: err.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const { id } = await params;
  const mode = resolvePersistenceMode(actorRes.source);

  if (mode === "supabase") {
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      const err = apiError(400, "BAD_REQUEST", "Request body must be a JSON object.");
      return NextResponse.json(err.body, {
        status: err.status,
        headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
      });
    }

    const rawBody = (body as { body?: unknown }).body;
    const client = await createSupabaseServerClient();
    const service = createSupabaseServiceClient();
    if (client) {
      const adapter = new SupabaseNaseebStore(
        client as unknown as SupabaseLikeClient,
        service as unknown as SupabaseLikeClient | null,
      );
      const thread = await adapter.getThreadById(id);
      if (!thread) {
        const err = apiError(404, "NOT_FOUND", "Match thread not found.");
        return NextResponse.json(err.body, {
          status: err.status,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        });
      }
      const proposal = await adapter.getProposalById(thread.proposalId);
      if (!proposal) {
        const err = apiError(404, "NOT_FOUND", "Associated proposal not found.");
        return NextResponse.json(err.body, {
          status: err.status,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        });
      }
      if (!canSendMessage(actorRes.actor, proposal)) {
        const err = apiError(
          403,
          "FORBIDDEN",
          "Only participating seekers may send messages in this thread.",
        );
        return NextResponse.json(err.body, {
          status: err.status,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        });
      }
      if (
        proposal.status !== "active" ||
        thread.status === NASEEB_STATUS.CLOSED_RESPECTFUL ||
        thread.status === NASEEB_STATUS.COOLING_OFF_7D
      ) {
        const err = apiError(
          409,
          "CONFLICT_INVALID_TRANSITION",
          "Messages cannot be sent while the thread is closed or cooling off.",
        );
        return NextResponse.json(err.body, {
          status: err.status,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        });
      }

      const existingMsgs = await adapter.listSafeMessagesForThread(
        thread.id,
        actorRes.actor.role,
      );
      const createdAt = new Date().toISOString();
      const dayKey = createdAt.slice(0, 10);
      const dailySeq =
        existingMsgs.filter(
          (m) =>
            m.senderId === actorRes.actor.id &&
            m.createdAt.slice(0, 10) === dayKey,
        ).length + 1;

      const sent = await adapter.createMessage({
        threadId: thread.id,
        senderId: actorRes.actor.id,
        rawBody: typeof rawBody === "string" ? rawBody : "",
        dailySeq,
        createdAt,
      });

      if (!sent.ok) {
        const err = apiError(sent.status, sent.code, sent.message);
        return NextResponse.json(err.body, {
          status: err.status,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        });
      }

      let auditEventHash: string | null = null;
      if (sent.policyDecision !== "allow") {
        const auditRes = await adapter.appendAuditEvent({
          actorId: actorRes.actor.id,
          actorRole: actorRes.actor.role,
          eventType:
            sent.policyDecision === "redact"
              ? "MESSAGE_REDACTED"
              : "MESSAGE_HELD_FOR_REVIEW",
          entityId: sent.message.id,
          reasonCode: sent.reasonCodes[0] ?? "POLICY_GUARD",
          metadata: {
            threadId: thread.id,
            moderationStatus: sent.message.moderationStatus,
            reasonCodes: sent.reasonCodes,
          },
          createdAt,
        });
        auditEventHash = auditRes.ok ? auditRes.event.eventHash : null;
      }

      return NextResponse.json(
        {
          persistence: "supabase",
          policyDecision: sent.policyDecision,
          reasonCodes: sent.reasonCodes,
          requiresScholarReview: sent.policyDecision === "hold_for_review",
          queuedForScholarReview: sent.policyDecision === "hold_for_review",
          message: {
            id: sent.message.id,
            threadId: sent.message.threadId,
            senderId: sent.message.senderId,
            visibleBody:
              sent.message.moderationStatus === "allowed"
                ? sent.message.body
                : null,
            moderationStatus: sent.message.moderationStatus,
            dailySeq: sent.message.dailySeq,
            createdAt: sent.message.createdAt,
          },
          auditEventHash,
        },
        {
          status: sent.policyDecision === "hold_for_review" ? 202 : 201,
          headers: {
            "Cache-Control": "no-store",
            "X-Auth-Source": actorRes.source,
            "X-Store-Mode": mode,
          },
        },
      );
    }
  }

  const result = handleSendMessage(
    getDefaultStore(),
    actorRes.actor,
    id,
    idemRes.key,
    body,
  );

  return NextResponse.json(
    result.status >= 200 && result.status < 300
      ? { persistence: "non-persistent-demo", ...result.body }
      : result.body,
    {
      status: result.status,
      headers: {
        "Cache-Control": "no-store",
        "X-Auth-Source": actorRes.source,
        "X-Store-Mode": "memory-demo",
        "X-Idempotency-Replayed": result.replayed ? "true" : "false",
      },
    },
  );
}
