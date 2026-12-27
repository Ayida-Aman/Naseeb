# Chunk 2 Notes — Database Schema, Invariants & Audit Ledger

## Schema & Hard Invariants (`supabase/migrations/0001_core_schema.sql`)
- **`profiles`**: roles `seeker | wali | ustadh | ustadhah | board | admin`, `display_alias`, private PII columns (`legal_name`, `contact_email`, `contact_phone`), `photo_url` + `photo_approved` (default `false`), `verification_status`, and self-referential nullable `wali_id`. Trigger `trg_profiles_validate_wali` enforces that only seekers may link a `wali_id` and that the target profile has `role = 'wali'`.
- **`proposals`**: `proposer_id`, `recipient_id`, `status`, 72-hour default `expires_at`, `pair_ustadh_approved`, `pair_ustadhah_approved`, and private `private_decline_reason`.
  - Check constraint prevents `awaiting_response` or `active` unless both `pair_ustadh_approved` and `pair_ustadhah_approved` are `true`.
  - Two **partial unique indexes** (`uidx_proposals_active_proposer`, `uidx_proposals_active_recipient`) enforce at most one active proposal (`pending_pair`, `awaiting_response`, `active`) per proposer and per recipient.
  - Trigger `trg_proposals_enforce_invariants` additionally validates both parties are seekers and blocks cross-column active duplicates (e.g., seeker A active as proposer in one row and recipient in another).
- **`match_threads`**: unique `proposal_id`, `stage` constrained `1..8`, `status` aligned to `NASEEB_STATUS`, `cooling_off_until` required when `COOLING_OFF_7D`. Trigger `trg_match_threads_require_verified_walis` rejects inserts/updates unless **both** seekers link a profile with `role = 'wali'` and `verification_status = 'verified'`.
- **`messages`**: `moderation_status` in `allowed | held_for_review | redacted` (fail-closed default `'held_for_review'`), `daily_seq >= 1`, unique UTC daily index per `(thread_id, sender_id, utc_date, daily_seq)`.
- **`audit_events`**: append-only SHA-256 hash-chained ledger (`prev_hash`, unique `event_hash`, both checked for 64-char lowercase hex). `UPDATE`, `DELETE`, and `TRUNCATE` are revoked from `public`/`anon`/`authenticated` (plus `INSERT` revoked from `anon`), backed by immutability trigger `trg_audit_events_immutable`.
- Zero compatibility scores, match percentages, or feed ranking columns exist anywhere in the schema.

## RLS & Role-Scoped Projections (`supabase/migrations/0002_rls_and_projections.sql`)
- Row-Level Security enabled on all 5 tables (`profiles`, `proposals`, `match_threads`, `messages`, `audit_events`).
- All 6 projection views use `with (security_invoker = true)` (Postgres 15+) so caller RLS always applies:
  - `v_seeker_profile_public` (omits `legal_name`, `contact_email`, `contact_phone`, and unapproved `photo_url`)
  - `v_proposal_safe` (strips `private_decline_reason`)
  - `v_wali_ward_overview` (linked ward alias, verification, proposal/thread stage only)
  - `v_messages_safe` (hides held/redacted `body` from non-reviewers)
  - `v_scholar_review_queue` (aliases, statuses, approval flags — no contact details/legal names)
  - `v_board_audit_summary` (scoped to `board` and `admin`)

## Pure TypeScript Helpers & Tests
- `src/lib/audit.ts` — deterministic deep key-sorted `canonicalizeJson`, SHA-256 `computeEventHash` (`node:crypto`), `buildAuditEvent`, and `verifyAuditChain` (empty, genesis, link, and payload tamper checks).
- `src/lib/state-machine.ts` — imports `NASEEB_STATUS` from `src/lib/states.ts`, enforces valid transitions across all 5 statuses and Stages `1..8`, including verified-wali gating, dual scholar approval (`3 -> 4`), 7-day cooling-off enforcement, and terminal closure (`CLOSED_RESPECTFUL` / Stage `8`).
- `src/lib/__tests__/audit.test.ts` and `src/lib/__tests__/state-machine.test.ts` — Node built-in `node:test` + `node:assert/strict` suites.

## Remaining Uncertainties
- **No local Postgres / Supabase CLI:** Neither `psql` nor `supabase` is installed in this environment, so `0001_core_schema.sql` and `0002_rls_and_projections.sql` were reviewed statically only — they have **not** been executed against a live Postgres 15+ / Supabase instance.
- **Auth binding deferred:** `profiles.id` currently uses `default gen_random_uuid()` rather than a hard FK to `auth.users(id)` so the schema remains portable until Supabase auth provisioning is wired in a later chunk.
- **Test runner note:** Because `tsconfig.json` (`noEmit: true`, `moduleResolution: "bundler"`) and `package.json` are outside Chunk 2's Allowed Write Scope, unit tests are compiled with `tsc` into a scratch directory and executed via `node --test`.
