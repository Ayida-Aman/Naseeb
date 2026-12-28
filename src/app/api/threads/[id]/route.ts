import { NextRequest, NextResponse } from "next/server";
import {
  apiError,
  canReadThread,
  resolveActorContext,
  toSafeProposalProjection,
} from "@/lib/server/contracts";
import {
  SupabaseNaseebStore,
  getDefaultStore,
  handleReadThread,
  resolvePersistenceMode,
  type SupabaseLikeClient,
} from "@/lib/server/store";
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
  const mode = resolvePersistenceMode(actorRes.source);

  if (mode === "supabase") {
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

      const proposer = await adapter.getProfile(proposal.proposerId);
      const recipient = await adapter.getProfile(proposal.recipientId);
      const isLinkedWali =
        proposer?.waliId === actorRes.actor.id ||
        recipient?.waliId === actorRes.actor.id;

      if (!canReadThread(actorRes.actor, proposal, isLinkedWali)) {
        const err = apiError(
          403,
          "FORBIDDEN",
          "Your role is not authorized to view this thread.",
        );
        return NextResponse.json(err.body, {
          status: err.status,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        });
      }

      const messages = await adapter.listSafeMessagesForThread(
        thread.id,
        actorRes.actor.role,
      );

      return NextResponse.json(
        {
          persistence: "supabase",
          proposal: toSafeProposalProjection(proposal),
          thread,
          messages,
        },
        {
          status: 200,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        },
      );
    }
  }

  const res = handleReadThread(getDefaultStore(), actorRes.actor, id);
  return NextResponse.json(
    res.status === 200
      ? { persistence: "non-persistent-demo", ...res.body }
      : res.body,
    {
      status: res.status,
      headers: { "Cache-Control": "no-store", "X-Store-Mode": "memory-demo" },
    },
  );
}
