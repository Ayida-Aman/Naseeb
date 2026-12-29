import { NextRequest, NextResponse } from "next/server";
import {
  apiError,
  extractIdempotencyKey,
  resolveActorContext,
  validateFullOnboardingInput,
} from "@/lib/server/contracts";
import {
  SupabaseNaseebStore,
  getDefaultStore,
  handleGetOwnProfile,
  handleUpsertOwnProfile,
  resolvePersistenceMode,
  type SupabaseLikeClient,
} from "@/lib/server/store";
import {
  computeOnboardingProgress,
  mapFullProfileRow,
  onboardingPatchToRow,
} from "@/lib/server/supabase-queries";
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
    if (client) {
      const { data: row, error } = await client
        .from("profiles")
        .select("*")
        .eq("id", actorRes.actor.id)
        .maybeSingle();

      if (error || !row) {
        const err = apiError(404, "NOT_FOUND", "Profile not found.");
        return NextResponse.json(err.body, {
          status: err.status,
          headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
        });
      }

      const profile = mapFullProfileRow(row as Record<string, unknown>);
      const { data: waliLinkRow } = await client
        .from("wali_links")
        .select("id, wali_id, relationship, status, confirmed_at, verified_at, created_at")
        .eq("seeker_id", profile.id)
        .in("status", ["pending_wali", "confirmed_by_wali", "verified_by_scholar"])
        .maybeSingle();

      let hasVerifiedWali = false;
      if (profile.waliId) {
        const service = createSupabaseServiceClient();
        const checker = service ?? client;
        const { data: waliRow } = await checker
          .from("profiles")
          .select("role, verification_status")
          .eq("id", profile.waliId)
          .maybeSingle();
        hasVerifiedWali =
          waliRow?.role === "wali" && waliRow?.verification_status === "verified";
      }

      const onboarding = computeOnboardingProgress(profile, Boolean(waliLinkRow));
      return NextResponse.json(
        {
          persistence: "supabase",
          profile: {
            ...profile,
            hasVerifiedWali,
            gatedStatus: hasVerifiedWali
              ? NASEEB_STATUS.PENDING_PAIR_APPROVAL
              : NASEEB_STATUS.LOCKED_NO_WALI,
          },
          waliLink: waliLinkRow
            ? {
                id: String(waliLinkRow.id),
                waliId: String(waliLinkRow.wali_id),
                relationship: String(waliLinkRow.relationship),
                status: String(waliLinkRow.status),
                confirmedAt: waliLinkRow.confirmed_at ? String(waliLinkRow.confirmed_at) : null,
                verifiedAt: waliLinkRow.verified_at ? String(waliLinkRow.verified_at) : null,
              }
            : null,
          onboarding,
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
    const rawObj =
      typeof body === "object" && body !== null && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : {};
    const waliLinkEmail =
      typeof rawObj.waliEmail === "string" ? rawObj.waliEmail.trim().toLowerCase() : "";
    const waliLinkId =
      typeof rawObj.waliId === "string" ? rawObj.waliId.trim() : "";

    // Strip waliEmail/waliId from profile update body so profile validator stays clean.
    const profileBody = { ...rawObj };
    delete profileBody.waliEmail;
    delete profileBody.waliId;

    const parsed = validateFullOnboardingInput(profileBody);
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

      const updateRow = onboardingPatchToRow(parsed.patch);
      if (Object.keys(updateRow).length > 0) {
        const { error: updErr } = await client
          .from("profiles")
          .update(updateRow)
          .eq("id", actorRes.actor.id);

        if (updErr) {
          const status = updErr.code === "42501" ? 403 : 400;
          const err = apiError(
            status,
            status === 403 ? "FORBIDDEN" : "BAD_REQUEST",
            updErr.message,
          );
          return NextResponse.json(err.body, {
            status: err.status,
            headers: { "Cache-Control": "no-store", "X-Store-Mode": mode },
          });
        }
      }

      // Optional relational wali link request (by wali profile UUID or email lookup).
      let waliLinkMessage: string | null = null;
      if ((waliLinkId || waliLinkEmail) && actorRes.actor.role === "seeker") {
        let resolvedWaliId: string | null = waliLinkId || null;
        if (!resolvedWaliId && waliLinkEmail && service) {
          const { data: matchWali } = await service
            .from("profiles")
            .select("id, role")
            .eq("contact_email", waliLinkEmail)
            .eq("role", "wali")
            .maybeSingle();
          if (matchWali?.id) {
            resolvedWaliId = String(matchWali.id);
          } else {
            waliLinkMessage =
              "No registered wali account matched that email yet. Ask your wali to register first.";
          }
        }

        if (resolvedWaliId && resolvedWaliId !== actorRes.actor.id) {
          const { error: linkErr } = await client.from("wali_links").insert({
            seeker_id: actorRes.actor.id,
            wali_id: resolvedWaliId,
            relationship: parsed.patch.waliRelationship?.trim() || "Wali",
            status: "pending_wali",
          });
          if (linkErr) {
            if (linkErr.code === "23505") {
              waliLinkMessage = "You already have an active wali link request.";
            } else {
              waliLinkMessage = linkErr.message;
            }
          } else {
            waliLinkMessage = "Wali link request sent for confirmation.";
          }
        }
      }

      const { data: updatedRow } = await client
        .from("profiles")
        .select("*")
        .eq("id", actorRes.actor.id)
        .single();

      const profile = mapFullProfileRow(updatedRow as Record<string, unknown>);
      const { data: waliLinkRow } = await client
        .from("wali_links")
        .select("id, wali_id, relationship, status, confirmed_at, verified_at")
        .eq("seeker_id", profile.id)
        .in("status", ["pending_wali", "confirmed_by_wali", "verified_by_scholar"])
        .maybeSingle();

      await adapter.appendAuditEvent({
        actorId: actorRes.actor.id,
        actorRole: actorRes.actor.role,
        eventType: "PROFILE_ONBOARDING_UPDATED",
        entityId: profile.id,
        reasonCode: "ONBOARDING_SAVED",
        metadata: {
          updatedFields: Object.keys(updateRow),
          pledgeAccepted: Boolean(profile.pledgeAcceptedAt),
        },
        createdAt: new Date().toISOString(),
      });

      const onboarding = computeOnboardingProgress(profile, Boolean(waliLinkRow));
      return NextResponse.json(
        {
          persistence: "supabase",
          profile: {
            ...profile,
            hasVerifiedWali: Boolean(profile.waliVerifiedAt),
            gatedStatus: profile.waliVerifiedAt
              ? NASEEB_STATUS.PENDING_PAIR_APPROVAL
              : NASEEB_STATUS.LOCKED_NO_WALI,
          },
          waliLink: waliLinkRow
            ? {
                id: String(waliLinkRow.id),
                waliId: String(waliLinkRow.wali_id),
                relationship: String(waliLinkRow.relationship),
                status: String(waliLinkRow.status),
              }
            : null,
          waliLinkMessage,
          onboarding,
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
