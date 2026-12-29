import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { validateCertificateFile } from "@/lib/prepare";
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

export async function POST(request: NextRequest) {
  const actorRes = await resolveActorContext(request.headers, {
    getSessionActor: resolveSupabaseSessionActor,
  });
  if (!actorRes.ok) {
    return NextResponse.json(actorRes.response.body, {
      status: actorRes.response.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  if (actorRes.actor.role !== "seeker") {
    const err = apiError(403, "FORBIDDEN", "Only seekers may upload preparation certificates.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const idemRes = extractIdempotencyKey(request.headers);
  if (!idemRes.ok) {
    return NextResponse.json(idemRes.response.body, { status: idemRes.response.status });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    const err = apiError(400, "BAD_REQUEST", "Expected multipart form data.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const institutionName = String(form.get("institutionName") ?? "").trim();
  const courseName = String(form.get("courseName") ?? "").trim();
  const certificateNumber = String(form.get("certificateNumber") ?? "").trim() || null;
  const issuedDate = String(form.get("issuedDate") ?? "").trim();
  const file = form.get("file");

  if (institutionName.length < 2 || institutionName.length > 120) {
    const err = apiError(400, "BAD_REQUEST", "Institution name must be 2–120 characters.");
    return NextResponse.json(err.body, { status: err.status });
  }
  if (courseName.length < 2 || courseName.length > 160) {
    const err = apiError(400, "BAD_REQUEST", "Course name must be 2–160 characters.");
    return NextResponse.json(err.body, { status: err.status });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issuedDate) || issuedDate > new Date().toISOString().slice(0, 10)) {
    const err = apiError(400, "BAD_REQUEST", "Enter a valid completion date (today or earlier).");
    return NextResponse.json(err.body, { status: err.status });
  }
  if (!(file instanceof File)) {
    const err = apiError(400, "BAD_REQUEST", "Please attach your certificate file.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const fileCheck = validateCertificateFile({ type: file.type, size: file.size });
  if (!fileCheck.ok) {
    const err = apiError(400, "BAD_REQUEST", fileCheck.message);
    return NextResponse.json(err.body, { status: err.status });
  }

  const client = await createSupabaseServerClient();
  const service = createSupabaseServiceClient();
  if (!client || !service) {
    const err = apiError(503, "INTERNAL_ERROR", "Supabase storage is not configured.");
    return NextResponse.json(err.body, { status: err.status });
  }

  const storagePath = `${actorRes.actor.id}/${randomUUID()}.${fileCheck.ext}`;
  const bytes = Buffer.from(await file.arrayBuffer());

  const { error: uploadErr } = await service.storage
    .from("prep-certificates")
    .upload(storagePath, bytes, {
      contentType: fileCheck.mimeType,
      upsert: false,
    });

  if (uploadErr) {
    const err = apiError(500, "INTERNAL_ERROR", `Upload failed: ${uploadErr.message}`);
    return NextResponse.json(err.body, { status: err.status });
  }

  const { data: inserted, error: dbErr } = await client
    .from("preparation_submissions")
    .insert({
      seeker_id: actorRes.actor.id,
      institution_name: institutionName,
      course_name: courseName,
      certificate_number: certificateNumber,
      issued_date: issuedDate,
      storage_bucket: "prep-certificates",
      storage_path: storagePath,
      mime_type: fileCheck.mimeType,
      file_size_bytes: file.size,
      status: "pending_review",
    })
    .select("id, institution_name, course_name, certificate_number, issued_date, status, created_at")
    .single();

  if (dbErr || !inserted) {
    await service.storage.from("prep-certificates").remove([storagePath]);
    const status = dbErr?.code === "23505" ? 409 : 400;
    const err = apiError(
      status,
      status === 409 ? "CONFLICT_ACTIVE_PROPOSAL" : "BAD_REQUEST",
      dbErr?.code === "23505"
        ? "You already have a certificate pending review. Please wait for the scholar decision."
        : (dbErr?.message ?? "Failed to save certificate submission."),
    );
    return NextResponse.json(err.body, { status: err.status });
  }

  const adapter = new SupabaseNaseebStore(
    client as unknown as SupabaseLikeClient,
    service as unknown as SupabaseLikeClient,
  );
  await adapter.appendAuditEvent({
    actorId: actorRes.actor.id,
    actorRole: "seeker",
    eventType: "CERT_SUBMITTED",
    entityId: String(inserted.id),
    reasonCode: "PENDING_MANUAL_REVIEW",
    metadata: { institutionName, courseName, issuedDate },
    createdAt: new Date().toISOString(),
  });

  return NextResponse.json(
    { submission: inserted },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}
