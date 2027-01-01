<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./public/brand/lockup-horizontal-on-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./public/brand/lockup-horizontal.svg" />
    <img src="./public/brand/lockup-horizontal.svg" alt="Find Your Naseeb" width="380" />
  </picture>
</p>

<p align="center">
  A scholar-led Muslim marriage platform prototype built around privacy, consent, and auditability &mdash; not a dating app.
</p>

<p align="center">
  <em>Built to help single people finally get a wife (and give the aunties a well-deserved break from WhatsApp matchmaking), inshaAllah.</em>
</p>

---

**Find Your Naseeb** is a scholar-led Muslim marriage platform prototype designed around traditional matchmaking with modern privacy, consent, and auditability — **not** a dating app, swipe feed, or compatibility-score service.

Initial product context targets **Addis Ababa, Ethiopia** (`+251` phone normalization, local neighborhoods, EAT appointment timestamps, and English/Arabic/Amharic contact-leak moderation).

> **Draft specification & non-fatwa notice:** Find Your Naseeb is a hackathon prototype — not a fatwa, legal opinion, or Sharia-certified service. All religious policies, rules, and preparation criteria require formal review by qualified scholars. Identity verification is currently a manual prototype workflow (no third-party ID provider is integrated).

---

## Brand & Visual Assets

All brand marks, icons, and animated SVGs live under `public/brand/` and `public/logo-motion/`.

### Marks & Lockups

<table>
  <tr>
    <td align="center" width="33%">
      <img src="./public/brand/app-icon.svg" alt="Find Your Naseeb App Icon" width="120" /><br />
      <sub><strong>App Icon</strong><br /><code>public/brand/app-icon.svg</code></sub>
    </td>
    <td align="center" width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="./public/brand/lockup-stacked-on-dark.svg" />
        <source media="(prefers-color-scheme: light)" srcset="./public/brand/lockup-stacked.svg" />
        <img src="./public/brand/lockup-stacked.svg" alt="Find Your Naseeb Stacked Lockup" width="120" />
      </picture><br />
      <sub><strong>Stacked Lockup</strong><br /><code>lockup-stacked.svg</code></sub>
    </td>
    <td align="center" width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="./public/brand/mark-on-dark.svg" />
        <source media="(prefers-color-scheme: light)" srcset="./public/brand/mark-on-light.svg" />
        <img src="./public/brand/mark-on-light.svg" alt="Naseeb Mark" width="108" />
      </picture><br />
      <sub><strong>The Mark</strong><br /><code>mark-on-light / on-dark.svg</code></sub>
    </td>
  </tr>
</table>

### Logo in Motion

<table>
  <tr>
    <td align="center" width="25%">
      <img src="./public/logo-motion/01-two-paths.svg" alt="Two Paths Animation" width="150" /><br />
      <sub><strong>Two Paths</strong></sub>
    </td>
    <td align="center" width="25%">
      <img src="./public/logo-motion/05-nur.svg" alt="Nūr Animation" width="150" /><br />
      <sub><strong>Nūr</strong></sub>
    </td>
    <td align="center" width="25%">
      <img src="./public/logo-motion/06-meeting.svg" alt="The Meeting Animation" width="150" /><br />
      <sub><strong>The Meeting</strong></sub>
    </td>
    <td align="center" width="25%">
      <img src="./public/logo-motion/09-loader.svg" alt="App Loader Animation" width="150" /><br />
      <sub><strong>Loader</strong> (<code>BrandLoader</code>)</sub>
    </td>
  </tr>
</table>

### Brand Sheet

<p align="center">
  <img src="./public/brand/brand-sheet.svg" alt="Find Your Naseeb Brand Sheet" width="100%" />
</p>

---

## Core Product Design

### Six Roles & Four Dedicated Portals

| Portal | Roles | Purpose |
| --- | --- | --- |
| `/auth/seeker` | Male Seeker, Female Seeker | Registration, sign-in, password recovery, calm guided journey |
| `/auth/wali` | Wali | Ward link confirmations and family involvement (never decides proposals on a ward's behalf) |
| `/auth/scholar` | Ustadh, Ustadhah | Same-gender supervision, Stage 02 preparation reviews, dual proposal approval |
| `/auth/admin` | Admin | Live platform counts, preparation oversight, reports placeholder, immutable audit ledger |

### Official Eight-Stage Journey

| Stage | Label | Description |
| --- | --- | --- |
| `01` | Join | Supabase Auth registration and safe default profile bootstrap |
| `02` | Prepare | **Three-Path Preparation & Verification** (no in-house video course/quiz) |
| `03` | Profile | Five-step seeker onboarding, preferences, and wali invitation |
| `04` | Meet Ustadh | Same-gender scholar assignment and interview readiness |
| `05` | Proposal | Dual `ustadh` + `ustadhah` approval before independent seeker consent |
| `06` | Guided Talk | Curated Q&A and policy-guarded messaging |
| `07` | Wali Escalation | Supervised family involvement and meeting coordination |
| `08` | Nikah | Mutual confirmation or dignified closure |

Lifecycle statuses (`LOCKED_NO_WALI`, `PENDING_PAIR_APPROVAL`, `HELD_FOR_REVIEW`, `COOLING_OFF_7D`, `CLOSED_RESPECTFUL`) and message moderation statuses (`allowed`, `held_for_review`, `redacted`) are strictly separated from the 8 journey stages.

### Stage 02: Three-Path Preparation System

1. **Upload an existing certificate** — private Supabase Storage bucket (`prep-certificates`) with manual scholar/admin approval or rejection with a recorded reason.
2. **Complete an external course** — features external learning options such as [Zad Academy](https://zad-academy.com) (no official partnership implied), then return to submit a certificate or request a knowledge check.
3. **Request a knowledge check** — same-gender Ustadh/Ustadhah assessment (defaulting to in-person at an approved public venue, with online/phone alternatives and scholar-chosen reassessment timing).

### Key Technical & Safety Invariants

- **Database-enforced invariants:** partial unique indexes limit each seeker to at most one active proposal; verified wali gates apply before threads proceed; `audit_events` is append-only (`UPDATE`/`DELETE` revoked from application roles) with SHA-256 hash chaining.
- **Role-scoped RLS & views:** Row Level Security is enabled across application tables with `security_invoker = true` projection views (`private.current_actor_role()`).
- **Deterministic policy guard (`src/lib/policy-guard.ts`):** normalizes Unicode confusables, zero-width characters, leetspeak, and whitespace to detect phones (`+251`/`09`/`07`), emails, URLs, handles, and spelled-out number words in English, Arabic, and Amharic. Fail-closed defaults hold ambiguous/malformed inputs for review.
- **Persistent idempotency:** mutation API routes require an `Idempotency-Key` header and replay matching requests or return `409 Conflict` on mismatched payloads.
- **Zero match percentages or swipe feeds.**

---

## Tech Stack

- **Framework:** Next.js `16.5.3` (App Router, Turbopack, `src/proxy.ts` session refresh)
- **UI:** React `19.3.1`, TypeScript `5.8`, custom CSS design system in `src/styles/tokens.css` (**no Tailwind CSS**)
- **Typography & Brand:** `Fraunces`, `Plus Jakarta Sans`, off-white canvas (`#F7F5F0`), Sakina green (`#3E685B` / `#2C5247`), dark canvas (`#0C1C17`), blush accent (`#DDB5A1`), animated brand loader (`/logo-motion/09-loader.svg`)
- **Backend / Database:** Supabase (`@supabase/supabase-js` `2.121.0`, `@supabase/ssr` `0.12.7`, Supabase CLI `3.8.0`), PostgreSQL, Supabase Auth, private Supabase Storage
- **Testing & Linting:** Node.js built-in test runner (`node --test`), ESLint `9` (`eslint-config-next`)

---

## Prerequisites

- **Node.js** `22+` and **npm**
- A **Supabase** project (hosted or local) with Email Auth enabled
- Optional: PostgreSQL `psql` client (or Supabase SQL Editor / bundled `npx supabase` CLI) for running migrations

---

## Local Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy the template and fill in your Supabase project values (never commit `.env.local`):

```bash
cp .env.example .env.local
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env.local
```

Required variables in `.env.local`:

| Variable | Description |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Base URL for redirects (use `http://localhost:3000` locally) |
| `NEXT_PUBLIC_SUPABASE_URL` | Your Supabase project URL (**Settings → API Keys**) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Modern public key (`sb_publishable_...`), safe for browser/SSR, enforces RLS |
| `SUPABASE_SECRET_KEY` | Modern server-only secret key (`sb_secret_...`). **Never prefix with `NEXT_PUBLIC_`.** |

Optional variables:

| Variable | Description |
| --- | --- |
| `DATABASE_URL` | Direct Postgres connection string for applying SQL migrations via CLI |
| `AUDIT_GENESIS_PREV_HASH` | Optional SHA-256 genesis hash (defaults to 64 zeros) |
| `DEMO_SEED_PASSWORD` | Password used locally by `scripts/seed-test-accounts.mjs` and dev-only quick sign-in |
| `SUPABASE_SERVICE_ROLE_KEY` | Deprecated legacy fallback (Supabase retires legacy JWT keys in early 2027) |

### 3. Apply database migrations

Apply all migrations in `supabase/migrations/` in numeric order:

1. `0001_core_schema.sql`
2. `0002_rls_and_projections.sql`
3. `0003_fix_rls_recursion.sql`
4. `0004_product_foundation.sql`
5. `0005_search_path_hardening.sql`
6. `0006_backfill_missing_profiles.sql`
7. `0007_three_path_prepare.sql`
8. `0008_trigger_rls_fix.sql`

You can run them via the Supabase CLI (after `npx supabase login` and `npx supabase link --project-ref <your-project-ref>`) or paste each file sequentially into the **Supabase SQL Editor**.

> Verify that the private Storage bucket `prep-certificates` was created by `0007_three_path_prepare.sql` with `public = false`.

### 4. Seed local test accounts (development only)

Add a strong local-only password to `.env.local`:

```env
DEMO_SEED_PASSWORD=your-local-dev-password
```

Then run the idempotent seed script:

```bash
node scripts/seed-test-accounts.mjs
```

This creates/updates all 6 role accounts, links verified walis, and sets active same-gender scholar assignments:

| Role | Display Alias | Email | Portal |
| --- | --- | --- | --- |
| Male Seeker | `Abdellah M.` | `male.seeker@naseeb.test` | `/auth/seeker` |
| Female Seeker | `Ametullah H.` | `female.seeker@naseeb.test` | `/auth/seeker` |
| Wali | `Uncle Hamza` | `wali@naseeb.test` | `/auth/wali` |
| Ustadh | `Ustadh Bilal` | `ustadh@naseeb.test` | `/auth/scholar` |
| Ustadhah | `Ustadhah Amina` | `ustadhah@naseeb.test` | `/auth/scholar` |
| Admin | `Naseeb Admin` | `admin@naseeb.test` | `/auth/admin` |

> **Production safety:** `DevTestAccountsPanel` returns `null` and `POST /api/dev/test-signin` returns `404` when `NODE_ENV === "production"`. `scripts/seed-test-accounts.mjs` also refuses to run in production unless `ALLOW_DEMO_SEED=1` is explicitly set.

### 5. Start the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Use `/auth` (or any dedicated role portal) to sign in.

Check readiness at [http://localhost:3000/api/health](http://localhost:3000/api/health) — it returns non-sensitive boolean flags confirming Supabase configuration without exposing keys.

---

## Verification & Checks

### Typecheck, lint, and production build

```bash
npm run typecheck
npm run lint
npm run build
```

### Unit tests

Unit tests live in `src/lib/__tests__/*.test.ts` (covering API contracts, idempotency, state machine, audit hash chaining, policy guard, and Stage 02 preparation rules).

**macOS / Linux (bash):**

```bash
npx tsc --outDir /tmp/naseeb-tests --module commonjs --moduleResolution node --target ES2022 --esModuleInterop true --strict true --skipLibCheck true src/lib/__tests__/*.test.ts && node --test $(find /tmp/naseeb-tests -name '*.test.js')
```

**Windows (PowerShell):**

```powershell
$tmp = Join-Path $env:TEMP 'naseeb-tests'
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
$tests = (Get-ChildItem 'src\lib\__tests__' -Filter '*.test.ts' | ForEach-Object { $_.FullName })
npx tsc --outDir $tmp --module commonjs --moduleResolution node --target ES2022 --esModuleInterop true --strict true --skipLibCheck true $tests
$files = (Get-ChildItem $tmp -Recurse -Filter '*.test.js' | ForEach-Object { $_.FullName })
node --test $files
```

### Read-only Supabase smoke check

Requires explicit opt-in and never mutates database rows:

```bash
RUN_SUPABASE_SMOKE=1 node scripts/verify-supabase-smoke.mjs
```

```powershell
$env:RUN_SUPABASE_SMOKE="1"; node scripts/verify-supabase-smoke.mjs
```

### RLS negative test scripts

Run inside a transaction (`BEGIN ... ROLLBACK`) against a non-production/dev database:

- `docs/rls-negative-tests.sql` — cross-seeker, cross-wali, scholar-pair, privilege escalation, and `audit_events` immutability checks
- `docs/chunk-4-prepare-rls-tests.sql` — Stage 02 certificate submission, storage privacy, and knowledge-check authorization checks

---

## Route Map

- **Public & Auth:** `/`, `/auth`, `/auth/seeker`, `/auth/wali`, `/auth/scholar`, `/auth/admin`, `/auth/reset`
- **Seeker:** `/seeker`, `/seeker/proposals`, `/seeker/talk`, `/onboarding`, `/prepare`, `/closure`
- **Wali:** `/wali`, `/wali/requests`, `/wali/meetings`
- **Scholar:** `/scholar`, `/scholar/prepare`, `/scholar/seekers`, `/scholar/proposals`
- **Admin:** `/admin`, `/admin/users`, `/admin/prepare`, `/admin/reports`, `/admin/audit`
- **API routes (`src/app/api/`):**
  - Auth: `callback`, `session`, `signout`, plus dev-only `dev/test-signin`
  - Core: `health`, `profile`, `workspace`, `wali/links/[id]`
  - Preparation: `prepare`, `prepare/certificate`, `prepare/certificates/[id]/url`, `prepare/knowledge-check`, `prepare/knowledge-checks/[id]/manage`, `scholar/prepare`, `scholar/prepare/certificates/[id]/review`, `scholar/prepare/knowledge-checks/[id]/update`
  - Proposals & Messaging: `proposals`, `proposals/[id]/decision`, `threads/[id]`, `threads/[id]/messages`

---

## Project Structure

```text
src/
  app/                 App Router pages, loading.tsx, and API route handlers
  components/          Shared shell, auth portals, BrandLoader, wizards, review queues
  lib/                 states, state-machine, audit, policy-guard, prepare, ethiopia
    __tests__/         Node built-in unit test suites
    server/            API contracts, store adapters, Supabase queries
    supabase/          Browser and cookie-aware SSR / server-only clients
  styles/tokens.css    Editorial design system & responsive layouts (no Tailwind)
  proxy.ts             Next.js 16 session refresh & role portal redirects
supabase/
  migrations/          Ordered additive SQL migrations (0001–0008)
scripts/
  seed-test-accounts.mjs
  verify-supabase-smoke.mjs
public/
  brand/               Logos, favicons, and lockups
  logo-motion/         Animated brand SVGs (including 09-loader.svg)
docs/                  Audit, journey map, roadmap, demo plan, chunk notes, RLS SQL tests
```

---

## Current Implementation Status

**Working today (connected to Supabase):**
- Role-specific authentication portals, password recovery, session refresh (`src/proxy.ts`), and server-verified role-mismatch redirects
- 5-step seeker onboarding wizard with Addis Ababa neighborhoods, `+251` validation, and wali linking
- Stage 02 Three-Path Preparation end-to-end (private certificate uploads, manual review queue, scholar-matched in-person knowledge checks)
- Live role-scoped workspaces, proposal/thread APIs with idempotency, policy-guarded messaging engine, and SHA-256 hash-chained audit ledger verification

**Planned / upcoming placeholders (explicitly labeled in the UI):**
- Explainable non-percentage scholar matching desk UI
- Full Stage 04 interview scheduling and notes workflow
- Full Stage 06 curated guided-talk question bank UI
- Stage 07 family meeting scheduling & notifications UI
- Admin user directory management, role promotion controls, and complaints/appeals resolution UI

For detailed architecture and roadmap docs, see [docs/implementation-roadmap.md](docs/implementation-roadmap.md), [docs/user-journey-map.md](docs/user-journey-map.md), [docs/demo-environment-plan.md](docs/demo-environment-plan.md), and [docs/release-checklist.md](docs/release-checklist.md).
