# Chunk 6 Notes — Secret Key Alignment, Live Smoke Check & Hardening

## Key Migration (`SUPABASE_SECRET_KEY`)
- Aligned server-side privileged Supabase config with Supabase's modern API key model ahead of the early-2027 retirement of legacy JWT keys (`anon` / `service_role`).
- Added `resolveServerSupabaseSecretKey(env)` in `src/lib/server/store.ts`:
  1. Checks `SUPABASE_SECRET_KEY` (`sb_secret_...`) first.
  2. Falls back to legacy `SUPABASE_SERVICE_ROLE_KEY` during transition.
  3. Returns `null` when neither is configured.
- `getSupabaseServerReadiness()` reports `hasSecretKey`, `secretKeySource` (`"secret_key" | "legacy_service_role" | "none"`), and retains `hasServiceRoleKey` for compatibility with `/api/health` without modifying `src/app/api/health/route.ts`.
- `createSupabaseServiceClient()` in `src/lib/supabase/server.ts` consumes `resolveServerSupabaseSecretKey(process.env)` and remains strictly server-only (`assertServerOnly()`).
- Updated `.env.example` to document `SUPABASE_SECRET_KEY` as primary and legacy `SUPABASE_SERVICE_ROLE_KEY` as commented fallback. `.env.local` was not touched.

## Hardening Changes
- **Auth fail-closed wrapper:** `resolveSupabaseSessionActor()` wraps SSR/auth/profile lookups in `try/catch`, rejects empty profile IDs, validates roles strictly via `isActorRole()`, and returns `null` on any error.
- **Malformed JSON object guard:** Added `isPlainObject()` guards in `handleCreateProposal`, `handleProposalDecision`, and `handleSendMessage` so JSON arrays (`[]`), `null`, strings, or numbers return `400 BAD_REQUEST` cleanly.
- **Audit head hash check:** `SupabaseNaseebStore.appendAuditEvent()` validates that the retrieved `prev_hash` matches `^[0-9a-f]{64}$` before computing/inserting the next hash-chained row.

## Live Smoke Check Script (`scripts/verify-supabase-smoke.mjs`)
- Read-only by default; skips cleanly with exit `0` unless `RUN_SUPABASE_SMOKE=1` is passed.
- Loads `.env.local` without printing any secret value.
- Checks unauthenticated publishable-key REST reachability across core tables and `security_invoker` views (`profiles`, `proposals`, `match_threads`, `messages`, `audit_events`, `v_seeker_profile_public`, `v_proposal_safe`, `v_messages_safe`) and fails if `audit_events`, `profiles`, or `messages` expose rows without auth.
- Checks `audit_events` with the server secret key when configured.
- Optional `SMOKE_APP_URL` check verifies `POST /api/proposals` returns `401` when unauthenticated in production.

## Live Smoke Check Findings (2026-12-28)
- Running `RUN_SUPABASE_SMOKE=1 node scripts/verify-supabase-smoke.mjs` against the live hosted Supabase project exposed two real issues:
  1. **`.env.local` on disk was last modified `12/27/2026 8:35:18 AM`:** `SUPABASE_SECRET_KEY` is not yet saved inside `C:\Users\amana\Documents\projects\naseeb-one\.env.local` (`server secret key: <empty>`).
  2. **Postgres RLS mutual recursion (`42P17`):** `profiles`, `proposals`, `match_threads`, `messages`, `v_seeker_profile_public`, `v_proposal_safe`, and `v_messages_safe` returned **HTTP 500 `42P17`** (`infinite recursion detected in policy for relation "profiles" / "proposals"`) because `profiles_select_proposal_counterparty` queried `proposals` while `proposals_select_wali` queried `profiles`. `audit_events` returned `HTTP 200 []` (no rows leaked).
- Added forward patch migration `supabase/migrations/0003_fix_rls_recursion.sql` moving RLS predicate helpers into a non-exposed `private` schema (`security definer`, locked `search_path = public, pg_temp`, `execute` revoked from `public`/`anon`, `to authenticated`).

## Remaining Uncertainties
- Re-run `RUN_SUPABASE_SMOKE=1 node scripts/verify-supabase-smoke.mjs` **after** applying `0003_fix_rls_recursion.sql` in the Supabase SQL Editor and saving `SUPABASE_SECRET_KEY` into `.env.local`.
- Full authenticated multi-user RLS negative tests (cross-seeker, cross-wali, and scholar-pair checks) still require seeded test users in a staging Supabase project.
- Live API routes still default to `InMemoryNaseebStore` for unauthenticated dev flows; switch live server routes to instantiate `SupabaseNaseebStore` once `SUPABASE_SECRET_KEY` and authenticated user accounts are provisioned.
