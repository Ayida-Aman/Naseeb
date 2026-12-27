# Chunk 4 Notes — Server-Side API Routes, Idempotency & Audit Wiring

## Route Contracts Implemented
- **`GET /api/health`** (`src/app/api/health/route.ts`): Returns non-sensitive readiness flags (`supabase_configured`, `has_url`, `has_publishable_key`, `has_service_role_key`) with zero secret values or raw URLs.
- **`POST /api/proposals`** (`src/app/api/proposals/route.ts`): Requires `Idempotency-Key`, checks scholar/admin role, enforces at most one active proposal per `proposerId` and per `recipientId` (plus cross-column conflicts → `409 CONFLICT_ACTIVE_PROPOSAL`), and appends a hash-chained `PROPOSAL_CREATED` audit event.
- **`POST /api/proposals/[id]/decision`** (`src/app/api/proposals/[id]/decision/route.ts`): Validates actor role (`403 FORBIDDEN`), checks transitions via `src/lib/state-machine.ts`, requires both `ustadh` and `ustadhah` approvals before `awaiting_response`/`active`, requires verified walis for both parties before opening a `match_threads` row (`409 MISSING_VERIFIED_WALI`), requires a future ISO `coolingOffUntil` timestamp for `COOLING_OFF_7D` (`400 COOLING_OFF_REQUIRED`), strips `privateDeclineReason` from responses, and appends hash-chained audit events.
- **`POST /api/threads/[id]/messages`** (`src/app/api/threads/[id]/messages/route.ts`): Restricts sends to participating seekers on active threads, runs `evaluateMessagePolicy` server-side:
  - `allow`: persists deliverable message (`moderation_status: "allowed"`).
  - `redact`: persists `redacted_body` (`moderation_status: "redacted"`) — raw leaked contact text is never stored or returned — and appends `MESSAGE_REDACTED`.
  - `hold_for_review`: persists held sanitized record (`moderation_status: "held_for_review"`, `queuedForScholarReview: true`), returns `202` with `visibleBody: null` in seeker projections, and appends `MESSAGE_HELD_FOR_REVIEW`.

## Auth & Idempotency Assumptions
- **Actor resolution seam (`resolveActorFromHeaders`):** Fails closed (`401 UNAUTHORIZED`) whenever `NODE_ENV === "production"`. Header-based actor stubs (`x-naseeb-actor-id` / `x-naseeb-actor-role`) are accepted **only** in non-production environments until real Supabase Auth session verification (`@supabase/ssr`) is installed and wired.
- **Idempotency:** Every mutation requires `Idempotency-Key` (`8–128` safe ASCII characters). Scoped per `METHOD:ROUTE:ACTOR_ID`. Payload fingerprints use canonical SHA-256 JSON (`canonicalizeJson` from `src/lib/audit.ts`): matching duplicates replay the cached response (`X-Idempotency-Replayed: true`), while key reuse with a different payload returns `409 CONFLICT_IDEMPOTENCY_MISMATCH`.
- **Supabase env seam:** `getSupabaseServerReadiness()` reads `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and server-only `SUPABASE_SERVICE_ROLE_KEY` without ever returning secret values or importing them in client components.

## Audit-Chain Wiring
- All state-changing mutations and non-`allow` message policy outcomes call `store.appendAuditEvent(...)`, which chains from the previous event's `eventHash` (or `GENESIS_HASH`) using `buildAuditEvent` from `src/lib/audit.ts`.

## Remaining Uncertainties
- **Persistence adapter is currently in-memory (`InMemoryNaseebStore`):** `@supabase/supabase-js` and `@supabase/ssr` are not installed yet because `package.json` is outside Chunk 4's Allowed Write Scope. Data resets across cold starts/restarts until the Supabase Postgres adapter is wired against the applied migrations.
- **Auth session middleware deferred:** Production requests to mutation routes intentionally return `401 UNAUTHORIZED` until real Supabase Auth cookies/JWT verification replace the non-production header stub.
- **Cross-request concurrency:** `InMemoryNaseebStore` is single-process; once backed by Supabase Postgres, database partial unique indexes (`uidx_proposals_active_proposer`, `uidx_proposals_active_recipient`), triggers, and transactional RPCs will provide multi-instance ACID concurrency guarantees.
