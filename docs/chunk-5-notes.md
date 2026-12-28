# Chunk 5 Notes — Supabase Auth, Postgres Adapter & Interactive Workspaces

## Product Spec Grounding (`find-your-naseeb.pdf`)
Read FYN-PD-01 v0.1 (pages 1–12) to align workspace rules and copy:
- One active proposal per person on both sides; two verified walis before guided talk.
- Separate private consent at every step (*"no wali can click accept or decline for the seeker"*).
- Guided answers (300-char limit, monitored) carry the explicit notice: *"Your ustadh can read this."*
- Private decline reasons go to the ustadh only (never shown to counterparty or wali).
- Paired `ustadh` + `ustadhah` desk must both approve before a proposal moves to `awaiting_response`.

## Dependencies Installed (Pinned)
- `@supabase/supabase-js@2.121.0`
- `@supabase/ssr@0.12.7`
*(0 npm vulnerabilities reported during install.)*

## Auth & Client/Server Separation
- **`src/lib/supabase/client.ts`**: Browser client (`createBrowserClient`) using only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Zero service-role references.
- **`src/lib/supabase/server.ts`**:
  - `createSupabaseServerClient()` — cookie-aware SSR client using Next.js 16 `await cookies()` with `getAll`/`setAll`.
  - `createSupabaseServiceClient()` — server-only client reading `SUPABASE_SERVICE_ROLE_KEY` (returns `null` when unset; guarded against browser execution).
  - `resolveSupabaseSessionActor()` — validates session with `supabase.auth.getUser()` (never `getSession()`) and reads authoritative `public.profiles.role` (never `user_metadata`).
- **`src/lib/server/contracts.ts`**: `resolveActorContext()` checks verified Supabase sessions first (cannot be spoofed by headers), fails closed (`401 UNAUTHORIZED`) in `production` when unauthenticated, and accepts `x-naseeb-actor-*` stubs strictly in non-production (`dev`/`test`).
- **Auth routes**: `GET /api/auth/session`, `GET /api/auth/callback` (code exchange with safe relative redirect), `POST /api/auth/signout`.

## Store Adapter & API Routes
- **`SupabaseNaseebStore`** (`src/lib/server/store.ts`): Implements `getProfile`, `hasVerifiedWaliBothParties`, `getProposalById`, `getThreadByProposalId`, `createProposal`, `createThread`, policy-guarded `createMessage` (never storing raw leaked contact text), and hash-chained `audit_events` appends strictly via the server-only service-role client (returning `503 SERVICE_ROLE_NOT_CONFIGURED` if unset). Maps Postgres error codes (`23505` → `409 CONFLICT_ACTIVE_PROPOSAL`, `23514` → `409 MISSING_VERIFIED_WALI`, `42501` → `403 FORBIDDEN`).
- **`selectStoreMode()` factory**: Returns `"supabase"` only when `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are all set; otherwise returns `"memory"`.
- **`InMemoryNaseebStore`**: Retained for deterministic offline unit tests and seeded strictly outside production so local `npm run dev` workspaces and `DemoFailureDrawer` function end-to-end against real API routes even before `SUPABASE_SERVICE_ROLE_KEY` is populated.
- **Added `GET /api/proposals`**: Returns safe non-PII proposal projections, threads, viewer-scoped message projections, and live `verifyAuditChain` status for the workspace dashboards.

## Interactive Workspaces & Demo Drawer
- **`src/components/DemoFailureDrawer.tsx`**: Dev/demo-only drawer (`returns null` when `NODE_ENV === "production"`) with 1-click triggers for **409 Active-Proposal Race**, **Held Message (zero-width policy guard)**, **403 Role Denial**, and **Cooling-Off validation** against the live API route handlers.
- **Interactive routes**: `/seeker`, `/wali`, `/scholar`, `/closure` — all send fresh `Idempotency-Key` headers, enforce zero match-percentage/feed UI, preserve the Sakina green (`#3E685B` / `#2C5247`) + crisp off-white (`#F7F5F0`) design system, and contain zero visible `naseeb.one` copy.

## Remaining Uncertainties
- **`SUPABASE_SERVICE_ROLE_KEY` is currently empty in `.env.local`:** Server-only `audit_events` writes via `SupabaseNaseebStore` require this key before switching live route persistence from `InMemoryNaseebStore` to `SupabaseNaseebStore`.
- **Live DB round-trip not executed here:** All `SupabaseNaseebStore` unit tests run against typed mock query builders (`SupabaseLikeClient`). Run an authenticated end-to-end smoke test against your hosted Supabase project once `SUPABASE_SERVICE_ROLE_KEY` and seeded auth users exist.
- **Metadata titles on interactive role pages:** Because `/seeker`, `/wali`, `/scholar`, and `/closure` were converted to `"use client"` interactive pages within Allowed Write Scope, they inherit the root layout `<title>` (`Find Your Naseeb`).
