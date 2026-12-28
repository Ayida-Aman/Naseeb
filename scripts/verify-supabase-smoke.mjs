/**
 * Read-only-by-default Supabase smoke & RLS verification script for Find Your Naseeb.
 *
 * Requires explicit opt-in: `RUN_SUPABASE_SMOKE=1 node scripts/verify-supabase-smoke.mjs`
 * Never prints secret values or raw tokens.
 * Never mutates database rows (read-only schema/RLS reachability checks only).
 */

import fs from "node:fs";
import path from "node:path";

function loadEnvLocalIfPresent() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    if (!process.env[key] && val.length > 0) {
      process.env[key] = val;
    }
  }
}

loadEnvLocalIfPresent();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() || "";
const secretKey =
  process.env.SUPABASE_SECRET_KEY?.trim() ||
  process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
  "";
const secretSource = process.env.SUPABASE_SECRET_KEY?.trim()
  ? "SUPABASE_SECRET_KEY"
  : process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    ? "SUPABASE_SERVICE_ROLE_KEY (legacy)"
    : "none";

console.log("[naseeb-smoke] env readiness:");
console.log(`  NEXT_PUBLIC_SUPABASE_URL: ${url ? "<set>" : "<empty>"}`);
console.log(
  `  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: ${publishableKey ? "<set>" : "<empty>"}`,
);
console.log(
  `  server secret key: ${secretKey ? `<set via ${secretSource}>` : "<empty>"}`,
);

if (process.env.RUN_SUPABASE_SMOKE !== "1") {
  console.log(
    "[naseeb-smoke] SKIPPED (set RUN_SUPABASE_SMOKE=1 to run live read-only network checks).",
  );
  process.exit(0);
}

if (!url || !publishableKey) {
  console.error(
    "[naseeb-smoke] MISSING_ENV: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are required.",
  );
  process.exit(1);
}

async function checkRestEndpoint(resource, apiKey, label) {
  const endpoint = `${url.replace(/\/$/, "")}/rest/v1/${resource}?select=*&limit=1`;
  const res = await fetch(endpoint, {
    method: "GET",
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${apiKey}`,
    },
  });

  if (res.status >= 500) {
    throw new Error(`${label} returned HTTP ${res.status}`);
  }

  let rowCount = 0;
  if (res.ok) {
    const data = await res.json();
    rowCount = Array.isArray(data) ? data.length : 0;
  }

  console.log(
    `[naseeb-smoke] ${label} -> HTTP ${res.status} (rows=${rowCount})`,
  );
  return { status: res.status, rowCount };
}

async function main() {
  const baseViews = [
    "profiles",
    "proposals",
    "match_threads",
    "messages",
    "audit_events",
    "v_seeker_profile_public",
    "v_proposal_safe",
    "v_messages_safe",
  ];

  // 1. Unauthenticated publishable-key checks (RLS should block private rows)
  for (const resource of baseViews) {
    const res = await checkRestEndpoint(
      resource,
      publishableKey,
      `publishable:${resource}`,
    );
    if (
      (resource === "audit_events" ||
        resource === "profiles" ||
        resource === "messages") &&
      res.rowCount > 0
    ) {
      throw new Error(
        `RLS_LEAK_RISK: unauthenticated publishable key read ${res.rowCount} row(s) from ${resource}.`,
      );
    }
  }

  // 2. Optional server-secret read-only check when configured
  if (secretKey) {
    await checkRestEndpoint("audit_events", secretKey, "secret:audit_events");
  } else {
    console.log(
      "[naseeb-smoke] Skipping server-secret check (SUPABASE_SECRET_KEY not set).",
    );
  }

  // 3. Optional running-app fail-closed 401 check
  const appUrl = process.env.SMOKE_APP_URL?.trim();
  if (appUrl) {
    const res = await fetch(`${appUrl.replace(/\/$/, "")}/api/proposals`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": "smoke-unauth-check-01",
      },
      body: JSON.stringify({ proposerId: "s1", recipientId: "s2" }),
    });
    console.log(
      `[naseeb-smoke] app fail-closed POST /api/proposals -> HTTP ${res.status}`,
    );
    if (res.status !== 401) {
      console.warn(
        `[naseeb-smoke] NOTE: expected 401 in production mode, received HTTP ${res.status}.`,
      );
    }
  }

  console.log("[naseeb-smoke] PASS (read-only checks complete).");
}

main().catch((err) => {
  console.error("[naseeb-smoke] FAIL:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
