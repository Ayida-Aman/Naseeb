# Chunk 7 Notes — Closed-Pilot Readiness: Auth, Persistence & Seeker-to-Wali Flow

## Auth-to-Store Routing
- Added `resolvePersistenceMode(actorSource)` in `src/lib/server/store.ts`:
  - Returns `"supabase"` **only** when the actor was verified via Supabase Auth (`actorSource === "supabase"`) **and** `selectStoreMode() === "supabase"` (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY` / legacy fallback set).
  - Otherwise returns `"memory-demo"`, explicitly tagged in both `X-Store-Mode: memory-demo` and response JSON (`persistence: "non-persistent-demo"`).
- Wired `POST /api/proposals`, `GET /api/proposals`, `POST /api/proposals/[id]/decision`, `GET /api/threads/[id]`, `POST /api/threads/[id]/messages`, and `GET`/`POST`/`PATCH /api/profile` to instantiate `SupabaseNaseebStore` (SSR client for caller RLS + server-only secret client for append-only `audit_events` writes).

## Onboarding & Privilege Guardrails (`GET`/`POST`/`PATCH /api/profile`)
- `validateProfileOnboardingInput()` in `src/lib/server/contracts.ts`:
  - Allows updating only `displayAlias` (2–64 chars) and requesting a `waliId` link (`null` or non-self profile ID).
  - **Hard-rejects (`403 FORBIDDEN`)** any payload containing `role`, `verificationStatus` / `verification_status`, or `photoApproved` / `photo_approved`.
  - Rejects self-linking (`waliId === actor.id`, `400 BAD_REQUEST`).
- Safe response exposes `gatedStatus`: `"LOCKED_NO_WALI"` until the linked wali profile has `role = 'wali'` and `verification_status = 'verified'`, switching to `"PENDING_PAIR_APPROVAL"` once verified.

## Safe Thread Read (`GET /api/threads/[id]`)
- Requires authenticated actor (`401` in production if unauthenticated).
- Enforces `canReadThread()` (`403 FORBIDDEN` for unrelated seekers or unrelated walis).
- Projects safe proposal (`toSafeProposalProjection`, no `private_decline_reason`) and safe messages (`v_messages_safe` / `toSafeMessageProjection`, returning `visibleBody: null` for `held_for_review` and `redacted` rows to seekers/walis).

## UI Workspaces & Auth Gate
- Added `src/components/AuthGateCard.tsx` using public `getSupabaseBrowserClient()` only (`NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) for email/password sign-in, sign-up, sign-out, and session/persistence display.
- Mounted `<AuthGateCard />` on `/seeker`, `/wali`, `/scholar`, and `/closure`, plus an interactive **Onboarding & Wali Link** panel on `/seeker` wired to `/api/profile` (`LOCKED_NO_WALI` badge).
- Kept zero `naseeb.one` occurrences in visible DOM text, zero match percentages, zero swipe/feed UI, and Sakina green (`#3E685B` / `#2C5247`) + `#F7F5F0` styling.

## Authenticated RLS Negative Tests (`docs/rls-negative-tests.sql`)
- Repeatable `BEGIN; ... ROLLBACK;` SQL test script covering cross-column `23505` active-proposal conflict, self-proposal `23514`, `audit_events` `UPDATE`/`DELETE` rejection, cross-seeker isolation, held-message secrecy for counterparties and walis, `audit_events` denial for seekers, and scholar review-queue access.

## Remaining Uncertainties
- **Database `idempotency_keys` table not yet added:** In Supabase mode, mutation routes pass `Idempotency-Key` validation and rely on Postgres unique/check constraints (`23505`/`23514`) for active-proposal and thread invariants; persistent cross-instance HTTP response replay caching requires a future `0004_idempotency_keys.sql` table.
- **`docs/rls-negative-tests.sql` has not been executed live here:** Run it inside your Supabase SQL Editor (it rolls back automatically) to verify every policy assertion against your live Postgres 15+ project.
- **Email confirmation flow:** Sign-up behavior depends on your Supabase Auth project setting ("Confirm email" enabled/disabled) and allowed redirect URLs pointing to `/api/auth/callback`.
