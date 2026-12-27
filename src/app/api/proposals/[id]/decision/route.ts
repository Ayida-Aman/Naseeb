import { NextRequest, NextResponse } from "next/server";
import {
  apiError,
  extractIdempotencyKey,
  resolveActorFromHeaders,
} from "@/lib/server/contracts";
import { getDefaultStore, handleProposalDecision } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const actorRes = resolveActorFromHeaders(request.headers);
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
  const result = handleProposalDecision(
    getDefaultStore(),
    actorRes.actor,
    id,
    idemRes.key,
    body,
  );

  return NextResponse.json(result.body, {
    status: result.status,
    headers: {
      "Cache-Control": "no-store",
      "X-Idempotency-Replayed": result.replayed ? "true" : "false",
    },
  });
}
