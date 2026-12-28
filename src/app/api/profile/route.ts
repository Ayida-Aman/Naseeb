import { NextRequest, NextResponse } from "next/server";
import {
  apiError,
  extractIdempotencyKey,
  resolveActorContext,
  validateProfileOnboardingInput,
} from "@/lib/server/contracts";
import {
  SupabaseNaseebStore,
  getDefaultStore,
  handleGetOwnProfile,
  handleUpsertOwnProfile,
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

export async function GET(request: NextRequest) {
  const actorRes = await resolveActorContext(request.headers, {
    getSessionActor: resolveSupabaseSessionActor,
  });
  if (!actorRes.ok) {
    return NextResponse.json(actorRes.response.body, {
      status: actorRes.response.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const mode = resolvePersistenceMode(actorRes.source);
  if (mode === "supabase") {
    const client = await createSupabaseServerClient();
    const service = createSupabaseServiceClient();
    if (client) {
      const adapter = new SupabaseNaseebStore(
        client as unknown as SupabaseLikeClient,
        service as unknown as SupabaseLikeClient | null,
      );
      const profile = await adapter.getProfile(actorRes.actor.id);
      if (!profile) {
        const err = apiError(404, "NOT_FOUND", "Profile not found.");
        return NextResponse.json(err.body, {
          status: err.status,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        });
      }
      const wali = profile.waliId ? await adapter.getProfile(profile.waliId) : null;
      const hasVerifiedWali =
        wali?.role === "wali" && wali.verificationStatus === "verified";
      return NextResponse.json(
        {
          persistence: "supabase",
          profile: {
            id: profile.id,
            role: profile.role,
            displayAlias: profile.displayAlias,
            verificationStatus: profile.verificationStatus,
            waliId: profile.waliId,
            hasVerifiedWali,
            gatedStatus: hasVerifiedWali
              ? NASEEB_STATUS.PENDING_PAIR_APPROVAL
              : NASEEB_STATUS.LOCKED_NO_WALI,
          },
        },
        {
          status: 200,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        },
      );
    }
  }

  const res = handleGetOwnProfile(getDefaultStore(), actorRes.actor);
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

async function handleWrite(request: NextRequest) {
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

  const mode = resolvePersistenceMode(actorRes.source);
  if (mode === "supabase") {
    const parsed = validateProfileOnboardingInput(actorRes.actor.id, body);
    if (!parsed.ok) {
      return NextResponse.json(parsed.response.body, {
        status: parsed.response.status,
        headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
      });
    }

    const client = await createSupabaseServerClient();
    const service = createSupabaseServiceClient();
    if (client) {
      const adapter = new SupabaseNaseebStore(
        client as unknown as SupabaseLikeClient,
        service as unknown as SupabaseLikeClient | null,
      );
      const saved = await adapter.upsertOwnOnboardingProfile(actorRes.actor.id, {
        displayAlias: parsed.displayAlias,
        waliId: parsed.waliId,
        hasWaliField: parsed.hasWaliField,
      });
      if (!saved.ok) {
        const err = apiError(saved.status, saved.code, saved.message);
        return NextResponse.json(err.body, {
          status: err.status,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        });
      }
      const wali = saved.profile.waliId
        ? await adapter.getProfile(saved.profile.waliId)
        : null;
      const hasVerifiedWali =
        wali?.role === "wali" && wali.verificationStatus === "verified";

      await adapter.appendAuditEvent({
        actorId: actorRes.actor.id,
        actorRole: actorRes.actor.role,
        eventType: "PROFILE_ONBOARDING_UPDATED",
        entityId: saved.profile.id,
        reasonCode: parsed.hasWaliField ? "WALI_LINK_UPDATED" : "ALIAS_UPDATED",
        metadata: { hasWaliId: saved.profile.waliId !== null },
        createdAt: new Date().toISOString(),
      });

      return NextResponse.json(
        {
          persistence: "supabase",
          profile: {
            id: saved.profile.id,
            role: saved.profile.role,
            displayAlias: saved.profile.displayAlias,
            verificationStatus: saved.profile.verificationStatus,
            waliId: saved.profile.waliId,
            hasVerifiedWali,
            gatedStatus: hasVerifiedWali
              ? NASEEB_STATUS.PENDING_PAIR_APPROVAL
              : NASEEB_STATUS.LOCKED_NO_WALI,
          },
        },
        {
          status: 200,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        },
      );
    }
  }

  const res = handleUpsertOwnProfile(
    getDefaultStore(),
    actorRes.actor,
    idemRes.key,
    body,
  );
  return NextResponse.json(
    res.status >= 200 && res.status < 300
      ? { persistence: "non-persistent-demo", ...res.body }
      : res.body,
    {
      status: res.status,
      headers: {
        "Cache-Control": "no-store",
        "X-Store-Mode": "memory-demo",
        "X-Idempotency-Replayed": res.replayed ? "true" : "false",
      },
    },
  );
}

export async function POST(request: NextRequest) {
  return handleWrite(request);
}

export async function PATCH(request: NextRequest) {
  return handleWrite(request);
}
