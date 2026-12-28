# Find Your Naseeb — Pre-Release Checklist

Use this checklist before promoting **Find Your Naseeb** (`Naseeb`) from draft/dev preview to a live pilot.

## 1. Non-Fatwa Disclaimer & Governance
- [ ] Prominent **Draft spec · Non-fatwa** disclaimer renders on every route via `DisclaimerBanner`.
- [ ] Religious rulings, question bank, and polygyny / wali-absence escalation procedures have been formally reviewed and signed off by the qualified sharia board.
- [ ] Ethiopia personal data protection compliance (and legal counsel review of final disclaimer/privacy copy) is complete.
- [ ] Zero match percentages, compatibility scores, swipe feeds, or open-chat surfaces exist anywhere in the UI or API.

## 2. Branding & DOM Hygiene
- [ ] Full name `Find Your Naseeb` appears in titles, disclaimer, and footer sign-off.
- [ ] Short name `Naseeb` appears in header mark, badges, and compact switchers.
- [ ] Zero occurrences of `naseeb.one` or raw URLs appear in visible rendered `<body>` HTML across `/`, `/seeker`, `/wali`, `/scholar`, and `/closure`.
- [ ] `DemoFailureDrawer` is hidden in production (`NODE_ENV === "production"` returns `null`).
- [ ] Palette remains grounded in Sakina green (`#3E685B` / `#2C5247`) and crisp off-white (`#F7F5F0`), with `tabular-nums` on stage/sequence numbers.

## 3. Supabase Keys & Secret Hygiene
- [ ] `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`) are set in deployment environment.
- [ ] `SUPABASE_SECRET_KEY` (`sb_secret_...`) is set **server-only** (never `NEXT_PUBLIC_SUPABASE_SECRET_KEY`, never committed to git).
- [ ] Legacy `anon` and `service_role` keys are scheduled for deactivation prior to early-2027 retirement.
- [ ] Automated grep confirms zero references to `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or `supabase/server` inside `src/components/**` or client workspace bundles.

## 4. Database Migrations & RLS Negative Checks
- [ ] `supabase/migrations/0001_core_schema.sql` and `0002_rls_and_projections.sql` applied cleanly on staging/prod Postgres 15+.
- [ ] Unauthenticated publishable-key smoke check passes (`RUN_SUPABASE_SMOKE=1 node scripts/verify-supabase-smoke.mjs`) with `0` leaked rows on `profiles`, `messages`, and `audit_events`.
- [ ] Authenticated RLS negative tests confirm:
  - [ ] Seeker A cannot read Seeker B's `legal_name`, `contact_email`, `contact_phone`, `private_decline_reason`, or unapproved `photo_url`.
  - [ ] Wali cannot click `accept`/`decline` for a seeker or view held/redacted raw message bodies.
  - [ ] Unprivileged roles cannot `UPDATE` or `DELETE` rows in `audit_events` (revoked privileges + immutability trigger).
  - [ ] Cross-column active-proposal duplicates raise Postgres `23505`.
  - [ ] Inserting a `match_threads` row without verified walis on both parties raises Postgres `23514`.
- [ ] All projection views keep `with (security_invoker = true)`.

## 5. API Concurrency, Idempotency & Policy Guard
- [ ] Unauthenticated mutation calls return `401 UNAUTHORIZED` in production (`NODE_ENV === "production"`).
- [ ] Forged `x-naseeb-actor-*` headers are rejected with `401` in production.
- [ ] Missing/malformed `Idempotency-Key` returns `400`.
- [ ] Duplicate `Idempotency-Key` with identical payload replays cached response (`X-Idempotency-Replayed: true`); different payload returns `409 CONFLICT_IDEMPOTENCY_MISMATCH`.
- [ ] Second active proposal for either seeker (including proposer/recipient swap) returns `409 CONFLICT_ACTIVE_PROPOSAL`.
- [ ] Dual `ustadh` + `ustadhah` approval is required before `awaiting_response` / `active`.
- [ ] `COOLING_OFF_7D` rejects missing/past `coolingOffUntil` with `400 COOLING_OFF_REQUIRED`.
- [ ] `CLOSED_RESPECTFUL` and Stage `8` are terminal.
- [ ] `evaluateMessagePolicy` passes clean EN/AR/AM prose (`allow`), redacts plain literal contact leaks (`redact`, never persisting raw text), and holds obfuscated/zero-width/homoglyph/leetspeak/number-word leaks (`hold_for_review`, `visibleBody: null` to seekers, `audit_events` entry appended).

## 6. Build & Validator Gate
- [ ] `npm run typecheck` exits `0`.
- [ ] `npm run lint` exits `0`.
- [ ] All unit tests pass via `node --test` (`audit`, `state-machine`, `policy-guard`, `api-contracts`).
- [ ] `npm run build` exits `0` with no errors.
