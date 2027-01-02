// Find Your Naseeb — Local Testing Account Seeder (All 6 Roles)
// Run locally: node scripts/seed-test-accounts.mjs
//
// Security:
//   * Uses SUPABASE_SECRET_KEY and DEMO_SEED_PASSWORD from .env.local (never hardcoded).
//   * Refuses to run when NODE_ENV === "production" unless ALLOW_DEMO_SEED=1.
//   * Idempotent: safe to re-run to reset test profiles & assignments.

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";

function loadEnvLocal() {
  const envPath = resolve(process.cwd(), ".env.local");
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvLocal();

if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_SEED !== "1") {
  console.error("Refusing to seed test accounts in production without ALLOW_DEMO_SEED=1.");
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const secretKey =
  process.env.SUPABASE_SECRET_KEY?.trim() ||
  process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const password = process.env.DEMO_SEED_PASSWORD?.trim();

if (!url || !secretKey || !password) {
  console.error(
    "Missing required env vars in .env.local: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, DEMO_SEED_PASSWORD.",
  );
  process.exit(1);
}

const supabase = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const ACCOUNTS = [
  {
    key: "wali",
    email: "wali@naseeb.test",
    role: "wali",
    display_alias: "Uncle Hamza",
    gender: null,
    neighborhood: "Bole",
    service_areas: [],
    verification_status: "verified",
  },
  {
    key: "ustadh",
    email: "ustadh@naseeb.test",
    role: "ustadh",
    display_alias: "Ustadh Bilal",
    gender: "male",
    neighborhood: "Megenagna",
    service_areas: ["Megenagna", "Bole", "Kazanchis"],
    verification_status: "verified",
    accepting_knowledge_checks: true,
    accepting_assignments: true,
    scholar_credentials: "Islamic Studies · Addis Ababa Community Advisor",
    scholar_bio: "Guides male seekers through readiness interviews and scholar-led matchmaking.",
  },
  {
    key: "ustadhah",
    email: "ustadhah@naseeb.test",
    role: "ustadhah",
    display_alias: "Ustadhah Amina",
    gender: "female",
    neighborhood: "CMC",
    service_areas: ["CMC", "Bole", "Megenagna"],
    verification_status: "verified",
    accepting_knowledge_checks: true,
    accepting_assignments: true,
    scholar_credentials: "Islamic Studies · Family & Sisters Advisor",
    scholar_bio: "Guides female seekers privately through readiness interviews and thoughtful introductions.",
  },
  {
    key: "admin",
    email: "admin@naseeb.test",
    role: "admin",
    display_alias: "Naseeb Admin",
    gender: null,
    neighborhood: "Piassa",
    service_areas: [],
    verification_status: "verified",
  },
  {
    key: "male_seeker",
    email: "male.seeker@naseeb.test",
    role: "seeker",
    display_alias: "Abdellah M.",
    gender: "male",
    neighborhood: "Megenagna",
    service_areas: [],
    verification_status: "verified",
  },
  {
    key: "female_seeker",
    email: "female.seeker@naseeb.test",
    role: "seeker",
    display_alias: "Ametullah H.",
    gender: "female",
    neighborhood: "Bole",
    service_areas: [],
    verification_status: "verified",
  },
];

async function ensureUser(account) {
  const { data: listData, error: listErr } = await supabase.auth.admin.listUsers({
    perPage: 200,
  });
  if (listErr) throw listErr;

  const existing = listData.users.find(
    (u) => u.email?.toLowerCase() === account.email.toLowerCase(),
  );

  if (existing) {
    const { error: updErr } = await supabase.auth.admin.updateUserById(existing.id, {
      password,
      email_confirm: true,
      user_metadata: {
        display_alias: account.display_alias,
        ...(account.gender ? { gender: account.gender } : {}),
      },
    });
    if (updErr) throw updErr;
    return existing.id;
  }

  const { data: created, error: createErr } = await supabase.auth.admin.createUser({
    email: account.email,
    password,
    email_confirm: true,
    user_metadata: {
      display_alias: account.display_alias,
      ...(account.gender ? { gender: account.gender } : {}),
    },
  });
  if (createErr || !created.user) throw createErr ?? new Error("Failed to create user");
  return created.user.id;
}

async function main() {
  const ids = {};
  for (const acc of ACCOUNTS) {
    const id = await ensureUser(acc);
    ids[acc.key] = id;

    const profilePatch = {
      id,
      role: acc.role,
      display_alias: acc.display_alias,
      contact_email: acc.email,
      gender: acc.role === "seeker" ? acc.gender : null,
      city: "Addis Ababa",
      country: "Ethiopia",
      neighborhood: acc.neighborhood,
      service_areas: acc.service_areas,
      verification_status: acc.verification_status,
      identity_verification_status: acc.verification_status,
      accepting_knowledge_checks: Boolean(acc.accepting_knowledge_checks ?? true),
      accepting_assignments: Boolean(acc.accepting_assignments ?? true),
      ...(acc.scholar_bio ? { scholar_bio: acc.scholar_bio } : {}),
      ...(acc.scholar_credentials ? { scholar_credentials: acc.scholar_credentials } : {}),
    };

    const { error: profErr } = await supabase
      .from("profiles")
      .upsert(profilePatch, { onConflict: "id" });
    if (profErr) throw profErr;

    console.log(`[seed] OK ${acc.role.padEnd(9)} ${acc.email}`);
  }

  // Link verified wali & same-gender scholars to the two test seekers
  const nowIso = new Date().toISOString();
  await supabase
    .from("profiles")
    .update({
      wali_id: ids.wali,
      wali_relationship: "Uncle",
      wali_verified_at: nowIso,
      assigned_scholar_id: ids.ustadh,
      date_of_birth: "1996-05-10",
      education: "BSc Computer Science",
      occupation: "Software Engineer",
      languages: ["Amharic", "English"],
      marital_status: "never_married",
      has_children: false,
      preferred_age_min: 22,
      preferred_age_max: 30,
      preferred_locations: ["Addis Ababa"],
      religious_outlook: "Practicing Sunni",
      living_plan: "Independent apartment in Addis Ababa",
      marital_status_preferences: ["never_married"],
      children_preference: "yes",
      preparation_method: "certificate",
      preparation_verified_at: nowIso,
      course_completed_at: nowIso,
      pledge_accepted_at: nowIso,
    })
    .eq("id", ids.male_seeker);

  await supabase
    .from("profiles")
    .update({
      wali_id: ids.wali,
      wali_relationship: "Uncle",
      wali_verified_at: nowIso,
      assigned_scholar_id: ids.ustadhah,
      date_of_birth: "1999-03-14",
      education: "BSc Pharmacy",
      occupation: "Clinical Pharmacist",
      languages: ["Amharic", "English", "Arabic"],
      marital_status: "never_married",
      has_children: false,
      preferred_age_min: 26,
      preferred_age_max: 34,
      preferred_locations: ["Addis Ababa"],
      religious_outlook: "Practicing Sunni",
      living_plan: "Independent apartment in Addis Ababa",
      marital_status_preferences: ["never_married"],
      children_preference: "yes",
      preparation_method: "knowledge_check",
      preparation_verified_at: nowIso,
      course_completed_at: nowIso,
      pledge_accepted_at: nowIso,
    })
    .eq("id", ids.female_seeker);

  // Ensure active scholar_assignments rows exist
  for (const [seekerId, scholarId] of [
    [ids.male_seeker, ids.ustadh],
    [ids.female_seeker, ids.ustadhah],
  ]) {
    const { data: existingAssign } = await supabase
      .from("scholar_assignments")
      .select("id")
      .eq("seeker_id", seekerId)
      .eq("is_active", true)
      .maybeSingle();

    if (!existingAssign) {
      const { error: assignErr } = await supabase.from("scholar_assignments").insert({
        seeker_id: seekerId,
        scholar_id: scholarId,
        assigned_by: ids.admin,
        is_active: true,
      });
      if (assignErr) throw assignErr;
    }
  }

  // Ensure verified wali_links rows exist
  for (const seekerId of [ids.male_seeker, ids.female_seeker]) {
    const { data: existingLink } = await supabase
      .from("wali_links")
      .select("id")
      .eq("seeker_id", seekerId)
      .in("status", ["pending_wali", "confirmed_by_wali", "verified_by_scholar"])
      .maybeSingle();

    if (!existingLink) {
      await supabase.from("wali_links").insert({
        seeker_id: seekerId,
        wali_id: ids.wali,
        relationship: "Uncle",
        status: "verified_by_scholar",
        confirmed_at: nowIso,
        verified_by: ids.ustadh,
        verified_at: nowIso,
      });
    }
  }

  console.log("[seed] All 6 role test accounts, wali links, and scholar assignments are ready.");
}

main().catch((err) => {
  console.error("[seed] Failed:", err?.message ?? err);
  process.exit(1);
});
