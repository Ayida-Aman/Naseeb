# Find Your Naseeb — Implementation Audit & Feature Matrix

> **Audit Scope:** Master Implementation Prompt — updated through **Chunk 3 + `0004`/`0005`/`0006` + Stage 2 Three-Path Pivot**.
> **Status:** Migrations `0004_product_foundation.sql`, `0005_search_path_hardening.sql`, and `0006_backfill_missing_profiles.sql` applied live on Supabase (`luekotqzfrpgslsoftww`, 27 base tables, 9 views, 0 tables without RLS, `missing_profiles = 0`). All 14 checks in `docs/rls-negative-tests.sql` passed live (rolled back). Stage labels aligned to the official 8-stage journey. **Stage 2 Pivot:** In-house course/quiz system replaced by the **Three-Path Preparation & Verification System** (Certificate Upload, External Course e.g. Zad Academy, Scholar Knowledge Check).
> **Religious Review Note:** This is a hackathon prototype. All proposed religious rulings, course content, policies, and hadith references are draft product content pending qualified scholar review. The platform is **not** Sharia-certified or officially scholar-approved.
> **Identity Verification Note:** Third-party Ethiopian ID verification (e.g., Fayda / eKYC) is **not** integrated. Any ID verification workflow must be labeled as a prototype / manual review workflow.

---

## 1. Verification Summary & Environment Reality Check

| Check | Status | Notes |
| --- | --- | --- |
| `npm run typecheck` (`tsc --noEmit`) | PASS (exit `0`) | Verified after Chunk 3 + `0006` self-heal (`task-746`). |
| `npm run lint` (`eslint`) | PASS (exit `0`) | 0 errors, 0 warnings (`task-746`). |
| Unit tests (compiled via `tsc` scratch dir + `node --test`) | PASS (exit `0`, **44/44 passed, 14 suites**, `402.1613ms`) | Tests run against `InMemoryNaseebStore` and mock `SupabaseLikeClient` (`task-721`). |
| `npm run build` (Next.js 16.5.3 Turbopack) | PASS (exit `0`) | 11 static routes + 11 dynamic API routes + `ƒ Proxy (Middleware)` (`task-721`). |
| Live read-only smoke check (`RUN_SUPABASE_SMOKE=1 node scripts/verify-supabase-smoke.mjs`) | PASS (exit `0`) | Tables/views `HTTP 200 (rows=0)`; `publishable:v_messages_safe` `HTTP 401` (fail-closed as expected). |
| `docs/rls-negative-tests.sql` live execution | PASS (exit `0`) | All 14 checks passed live in `BEGIN ... ROLLBACK` (`task-726`). |
| Interactive browser click-through | **PENDING** | User confirmed login/onboarding hit pre-`0004` missing profile `401` (now fixed by `0006` + self-heal). Full 6-role browser QA still pending. |

### Stack Discrepancy (Verified on Disk)
- **CSS Framework:** The Master Prompt assumes Tailwind CSS, but **Tailwind CSS is NOT installed** (`package.json`, no `tailwind.config.*`, no `postcss.config.*`). All styling lives in `src/styles/tokens.css` (custom CSS properties + component classes, `#F7F5F0` off-white canvas, `#3E685B` / `#2C5247` Sakina green accents, `#0C1C17` dark surfaces, `Fraunces` + `Plus Jakarta Sans`). **Do not install Tailwind or replace `src/styles/tokens.css`.**
- **Actual Stack:** Next.js `16.5.3` (App Router, Turbopack), React `19.3.1`, TypeScript `^5.8.0`, ESLint `^9.0.0`, `@supabase/supabase-js` `2.121.0`, `@supabase/ssr` `0.12.7`.
- **Environment Keys Present (names only, values not inspected):** `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `AUDIT_GENESIS_PREV_HASH` (empty).

---

## 2. Classification Legend

- **COMPLETE:** Implemented end-to-end, connected to persistent Supabase storage with working RLS, and tested.
- **PARTIAL:** Meaningful implementation exists, but key workflow steps, RLS write policies, or live persistence wiring are incomplete.
- **UI ONLY:** Visual interface exists, but backend/business workflow is missing.
- **MOCKED:** Works only against in-memory/hardcoded demo state (`InMemoryNaseebStore` or hardcoded dev actor headers).
- **MISSING:** Not implemented in schema, API, or UI.

---

## 3. Feature Implementation Matrix

### A. Authentication & Onboarding

| Feature | Status | Existing Location | Missing Functionality | DB Integration | Dependencies | Priority |
| --- | --- | --- | --- | --- | --- | --- |
| Registration (Email/Password) | PARTIAL | `src/components/AuthGateCard.tsx`, `src/lib/supabase/client.ts` | No dedicated `/signup` page; no `auth.users` → `public.profiles` trigger so new users have no profile row; no role selection/invite code flow; no Ethiopian phone verification. | `auth.users` exists in Supabase; `profiles.id` is **not** FK-bound to `auth.users(id)` yet (`0001_core_schema.sql`). | `0004` migration (trigger + FK), `proxy.ts` | P0 |
| Login | PARTIAL | `src/components/AuthGateCard.tsx`, `src/app/api/auth/callback/route.ts`, `src/app/api/auth/session/route.ts` | No `proxy.ts` (Next.js 16 replacement for `middleware.ts`) to refresh `@supabase/ssr` cookies across requests; workspaces still send hardcoded `x-naseeb-actor-*` dev headers. | Supabase Auth session check via `getUser()` exists in `src/lib/supabase/server.ts`. | `proxy.ts`, remove hardcoded dev headers | P0 |
| Logout | PARTIAL | `src/components/AuthGateCard.tsx`, `src/app/api/auth/signout/route.ts` | Works via browser + `POST /api/auth/signout`, but not verified interactively in a browser. | Clears Supabase cookies. | Browser smoke test | P1 |
| Role-based access | PARTIAL | `src/lib/server/contracts.ts`, `src/lib/supabase/server.ts`, `0003_fix_rls_recursion.sql` | Single `seeker` role with no `gender` column (cannot enforce Male vs Female Seeker or same-gender desk routing); `profiles` RLS lacks `INSERT` policy; `proposals` & `match_threads` lack `INSERT`/`UPDATE` policies. | `profiles.role` allows `seeker \| wali \| ustadh \| ustadhah \| board \| admin`. | `0004` migration (`gender`, write RLS policies) | P0 |
| Role-specific onboarding | PARTIAL | `src/app/seeker/page.tsx`, `src/app/api/profile/route.ts` | Only `displayAlias` and `waliId` are accepted; `prepPledgeAccepted` is in TS type but **ignored** by `validateProfileOnboardingInput()`; no Wali/Scholar/Admin onboarding flows; new Supabase users hit `401` on `POST /api/profile` because `resolveSupabaseSessionActor()` returns `null` when no `profiles` row exists. | Missing onboarding columns (`gender`, `area`, `age_band`/`date_of_birth`, `education`, `occupation`, `marital_status`, `pledge_accepted_at`, etc.). | `0004` migration + auth bootstrap | P0 |
| Identity verification workflow | MISSING | Only `verification_status` column exists on `profiles` | No ID document upload/submission UI, no prototype verification checklist, no scholar/admin approval endpoint, no clearly labeled prototype notice. | `profiles.verification_status` (`unverified \| pending \| verified \| rejected`) exists. | Prototype ID table/fields + admin/scholar action | P1 |
| Demo account access | MOCKED | `src/components/DemoFailureDrawer.tsx`, `src/lib/server/store.ts` (`InMemoryNaseebStore`) | Hardcoded headers (`seeker-2`, `wali-1`, `ustadh-1`, `ustadhah-1`) only work in non-production in-memory mode. No seeded 6-role Supabase demo accounts or safe role switcher instructions. | No seed script (`scripts/seed-demo.*`). | Seed script + `docs/demo-environment-plan.md` | P1 |

### B. Seeker Experience

| Feature | Status | Existing Location | Missing Functionality | DB Integration | Dependencies | Priority |
| --- | --- | --- | --- | --- | --- | --- |
| Seeker dashboard | PARTIAL | `src/app/seeker/page.tsx`, `src/app/api/proposals/route.ts` | Shows onboarding alias/wali + single latest proposal & thread. In live `supabase` mode, `GET /api/proposals` hardcodes `threads: []`, `messages: []`, `audit: { count: 0, latestHash: null, valid: true }`. No 8-stage progress indicator (uses `01`–`06` `JourneyRail`). | `proposals`, `match_threads`, `messages` exist; live reads incomplete. | Fix `GET /api/proposals` + align Stage 1–8 | P0 |
| Path 1: Certificate upload & manual review | MISSING (NEW STAGE 2) | None | Private Supabase Storage bucket (`prep-certificates`), upload form (institution, course name, optional cert number, date, file), status tracking, manual scholar/admin approve/reject with reason & audit trail. | New table `preparation_submissions` + private Storage bucket + RLS policies (`0007`). | `0007_three_path_prepare.sql` | P0 |
| Path 2: External course directory | MISSING (NEW STAGE 2) | None | External learning options featuring Zad Academy (`https://zad-academy.com`) and other recognized courses (**no official partnership implied**); return path to Path 1 or Path 3. | None (static/curated external link guidance, pending scholar review). | `/prepare` page | P0 |
| Path 3: Knowledge check request & assessment | MISSING (NEW STAGE 2) | None | Seeker request (known scholar or assignment), same-gender scholar assignment, scheduling, manual pass/fail + feedback by authorized scholar, reassessment cooldown on fail. | New table `knowledge_check_requests` (reuses `scholar_assignments` gender rule & `audit_events`). | `0007_three_path_prepare.sql` | P0 |
| ~~In-house course modules / lessons / quizzes~~ | **DEPRECATED (REPLACED)** | Tables created in `0004` (`course_modules`, `course_lessons`, `course_quiz_questions`, `course_quiz_options`, `course_progress`, `course_quiz_attempts`, `v_course_quiz_options_safe`) | **Do NOT build or drop destructively.** Kept dormant in DB to avoid destructive migrations. Replaced by the Three-Path Preparation & Verification System above. | Leave intact/unused. | None | N/A |
| Profile creation | PARTIAL | `src/app/seeker/page.tsx`, `src/app/api/profile/route.ts` | Only sets `display_alias` and `wali_id`. Missing `gender`, age/DOB, Addis Ababa neighborhood, relocation, education, occupation, marital status, children, religious practice summary, living plan, preferences, deal-breakers, references, pledge. | `profiles` has minimal fields only; missing `INSERT` RLS policy & auth bootstrap. | `0004` migration + `/profile` or expanded `/seeker` | P0 |
| Profile editing | PARTIAL | `src/app/seeker/page.tsx`, `src/app/api/profile/route.ts` | Editing only alias + waliId works in memory; in Supabase mode `upsertOwnOnboardingProfile` fails if no row exists (`INSERT` policy missing). No pause/visibility toggle. | Same as above. | `0004` migration | P0 |
| Wali registration (link) | PARTIAL | `src/app/seeker/page.tsx`, `src/app/api/profile/route.ts` | Seeker pastes a raw UUID (`waliId`); no invite token/email/phone flow (`+251`), no pending-wali consent confirmation, no lookup of wali name/alias. | `profiles.wali_id` FK + trigger `fn_profiles_validate_wali` exist (`0001`). | Invite/link flow table or endpoint | P0 |
| Ustadh assignment | MISSING | None | No scholar assignment record or same-gender desk routing (ustadh ↔ male, ustadhah ↔ female). | No `scholar_assignments` table or `assigned_ustadh_id` column. | `gender` + `scholar_assignments` | P1 |
| Interview scheduling | MISSING | None | No slot booking, status tracking, or scholar interview notes. | No `interviews` table. | `scholar_assignments` | P1 |
| Match proposals (receive & respond) | PARTIAL | `src/app/seeker/page.tsx`, `src/app/api/proposals/[id]/decision/route.ts` | Only `recipientId` can `accept`/`decline`; **no separate dual-seeker consent** (`proposerId` consent is not tracked). `accept` skips straight to `active`. In `supabase` mode, `proposals` lacks `UPDATE` policy and `match_threads` lacks `INSERT` policy (`42501`). | `proposals` + `match_threads` exist; write RLS missing; no `proposer_accepted`/`recipient_accepted` columns. | `0004` migration + decision route fix | P0 |
| Guided questions | MISSING | None (only free-text box in `src/app/seeker/page.tsx`) | No curated question bank, no question selection, no 3/day or 30/match enforcement, no 21-day (+7d) thread timer, no Istikhara pause prompt. | No `question_bank` or `thread_questions` tables. | Question bank migration + API | P1 |
| Open-text answers | PARTIAL | `src/app/seeker/page.tsx`, `src/app/api/threads/[id]/messages/route.ts`, `src/lib/policy-guard.ts` | UI enforces `maxLength={300}`, but `policy-guard.ts` allows up to 4000 chars and server route does not enforce 300-char or 3/day cap. **`messages_insert_seeker` RLS forces `moderation_status = 'held_for_review'`**, so clean (`allowed`) & `redacted` inserts fail with `42501` via SSR client. | `messages` table exists (`0001`). Needs privileged insert after server-side `evaluateMessagePolicy` (or server RPC). | Server insert fix + limits enforcement | P0 |
| Wali escalation | MISSING | None | No "Escalate to wali" action, no `>= 10` answered-question gate, no notification to wali/scholar. | No `wali_escalations` table. | Guided talk + `wali_escalations` | P1 |
| Marriage confirmation | MISSING | None | No mutual Nikah confirmation, date record, or 12-month follow-up placeholder. | No `marriage_confirmations` table. | `family_meetings` + Stage 8 | P2 |
| Account closure | PARTIAL | `src/app/closure/page.tsx`, `src/app/api/proposals/[id]/decision/route.ts` | Proposal/thread `close_respectful` and `cooling_off` exist; **no seeker account pause/leave/delete or data-export request**. In `supabase` mode, `cooling_off` skips updating `proposals.status` when no thread exists. | `CLOSED_RESPECTFUL` and `COOLING_OFF_7D` exist on `match_threads`. | Closure API + pause/leave status | P1 |

### C. Wali Experience

| Feature | Status | Existing Location | Missing Functionality | DB Integration | Dependencies | Priority |
| --- | --- | --- | --- | --- | --- | --- |
| Wali registration & verification | MISSING | Only `profiles.role = 'wali'` allowed in schema | No wali onboarding flow, relationship-to-ward declaration, or scholar verification action. | `profiles.verification_status` exists. | Onboarding + scholar verify API | P0 |
| Ward information | PARTIAL | `src/app/wali/page.tsx`, `v_wali_ward_overview` (`0002`) | `/wali` page fetches `/api/proposals` with hardcoded `wali-1` header and does **not** query `v_wali_ward_overview`. Cannot list multiple wards or show ward alias/verification clearly. | `v_wali_ward_overview` view exists (`0002`), tested `HTTP 200 (rows=0)`. | `/api/wali/wards` or extend read API | P0 |
| Ward's progress | PARTIAL | `src/app/wali/page.tsx` | Shows proposal status & thread stage only in demo mode (`GET /api/proposals` returns `threads: []` in `supabase` mode). No course/interview milestone summary. | `v_wali_ward_overview` exists. | Fix live reads + milestones | P1 |
| Proposal & escalation notifications | MISSING | None | No notification table, feed, or email/SMS placeholder. | No `notifications` or `wali_escalations` table. | `wali_escalations` + in-app notices | P1 |
| Family meeting information | MISSING | None | No meeting details view (date, place/online link, attendees, notes). | No `family_meetings` table. | `family_meetings` | P2 |
| Family meeting scheduling | MISSING | None | No meeting proposal/confirm/reschedule endpoint or UI. | No `family_meetings` table. | `wali_escalations` | P2 |

### D. Scholar Experience

| Feature | Status | Existing Location | Missing Functionality | DB Integration | Dependencies | Priority |
| --- | --- | --- | --- | --- | --- | --- |
| Ustadh dashboard | PARTIAL | `src/app/scholar/page.tsx` | Single combined page with hardcoded `ustadh-1` / `ustadhah-1` headers; can only initiate hardcoded `seeker-1` & `seeker-2` proposal and click approve/hold. No queue list, no filters, no live `audit` summary in `supabase` mode. | `v_scholar_review_queue` view exists (`0002`). | Live scholar read API + dynamic selection | P0 |
| Ustadhah dashboard | MISSING | None (shared button on `src/app/scholar/page.tsx`) | No dedicated Ustadhah queue view scoped to female seekers / paired proposals. | Same role (`ustadhah`) in `profiles`. | Role-aware `/scholar` tabs or view | P1 |
| Assigned seekers | MISSING | None | No list of assigned seekers, readiness status, or stage filter. | No `scholar_assignments` table. | `scholar_assignments` | P1 |
| Interview management | MISSING | None | No interview schedule, rubric/checklist, pass/needs-prep decision, or notes. | No `interviews` table. | `interviews` | P1 |
| Profile review | MISSING | None | No profile inspection/approval UI or verification action for seekers/walis. | `profiles.verification_status` / `photo_approved` exist; no admin/scholar update policy. | Privileged/RLS review endpoint | P0 |
| Matching desk | MISSING | None | No candidate comparison workspace or shortlist screen. | None. | Matching engine + eligible seekers | P1 |
| Match recommendations | MISSING | None | No `src/lib/matching.ts` engine (eligibility filters, explainable non-percentage reasons, attention flags). | None. | Profile attributes + `do_not_match` | P1 |
| Scholar pair approval | PARTIAL | `src/app/scholar/page.tsx`, `src/app/api/proposals/[id]/decision/route.ts` | Logic exists for `approve_ustadh` + `approve_ustadhah`, plus DB check constraint `chk_proposals_pair_approval_required` (`0001`). Blocked live by missing `proposals` `UPDATE` RLS policy and missing `idempotency_keys`. | `proposals.pair_ustadh_approved`, `pair_ustadhah_approved` exist. | `0004` migration | P0 |
| Proposal management | PARTIAL | `src/app/scholar/page.tsx`, `src/app/api/proposals/route.ts` | Hardcodes `seeker-1`/`seeker-2`; no list of multiple proposals, no 72h expiry job, no `hold_for_review` branch in `supabase` mode of `/decision` route (**silent no-op bug!**). | `proposals` table exists; `INSERT`/`UPDATE` RLS missing. | Fix `/decision` route + `0004` | P0 |
| Conversation moderation | PARTIAL | `src/lib/policy-guard.ts`, `src/app/api/threads/[id]/route.ts`, `src/app/api/threads/[id]/messages/route.ts` | Automated policy engine works well (Unicode/homoglyph/leetspeak/EN-AR-AM numbers). No scholar UI to view threads or approve/redact/reject flagged messages. | `v_messages_safe` exists (`0002`), still uses `public.current_actor_role()`. | Moderation UI + action API | P0 |
| Held message review | MISSING | Only backend `queuedForScholarReview` flag & `v_messages_safe` | No held-message inbox/queue UI and no approve/keep-redacted/escalate decision endpoint. | `messages.moderation_status` exists; no `UPDATE` policy for reviewers. | Moderation queue API + UI | P1 |
| Wali escalation management | MISSING | None | No queue to accept/coordinate escalated threads with both walis. | No `wali_escalations` table. | `wali_escalations` | P1 |
| Family meeting management | MISSING | None | No meeting creation/outcome tracking for supervised sit-down. | No `family_meetings` table. | `family_meetings` | P2 |
| Case closure | PARTIAL | `src/app/closure/page.tsx`, `src/app/api/proposals/[id]/decision/route.ts` | Cooling-off and respectful closure UI/API exist for one latest proposal. Missing closure reason taxonomy, `do_not_match` insertion, and live `proposals` update on `cooling_off` when no thread exists. | `CLOSED_RESPECTFUL` and `COOLING_OFF_7D` exist. | Fix `/decision` + `do_not_match` | P1 |

### E. Admin Experience

| Feature | Status | Existing Location | Missing Functionality | DB Integration | Dependencies | Priority |
| --- | --- | --- | --- | --- | --- | --- |
| User management | MISSING | None | No `/admin` route, no user directory, search, pause, or ban actions. | `profiles` exists; no admin write policies/endpoints. | `/admin` + privileged API | P2 |
| Scholar management | MISSING | None | No Ustadh/Ustadhah onboarding, pairing, or handover tool. | None. | `scholar_assignments` | P2 |
| Role & verification management | MISSING | None | No API/UI to assign `wali`/`ustadh`/`ustadhah`/`board`/`admin` roles or approve `verification_status`. | `profiles` columns exist. | Admin RPC / service route + audit | P1 |
| Reports & complaints | MISSING | None | No block/report/appeal submission or resolution workflow. | No `reports` table. | `reports` + `/admin` | P1 |
| Platform overview (metrics) | MISSING | None | No outcome-only metrics view (nikahs, days ready→proposal, accepted, respectful close vs expired, safety reports & resolution time). | None. | Read-only SQL aggregates | P2 |
| Audit logs | PARTIAL | `src/lib/audit.ts`, `audit_events` (`0001`), `v_board_audit_summary` (`0002`) | Hash-chain build/verify & immutable trigger work cleanly (`42/42` unit tests; `secret:audit_events` `HTTP 200`). No `/admin` viewer UI; `GET /api/proposals` returns empty `audit` in `supabase` mode; `v_board_audit_summary` still calls `public.current_actor_role()`. | `audit_events` exists and revokes `UPDATE`/`DELETE`/`TRUNCATE`. | `/admin` audit viewer + `0004` view fix | P1 |
| System configuration | MISSING | None | No configurable question bank editor, proposal TTL, daily question cap, or city/area list. | None. | Config table or seed constants | P3 |

---

## 4. Key Architecture & Code Bugs Found During Audit

1. **Missing Write RLS Policies (`42501` in live Supabase):** `0002_rls_and_projections.sql` and `0003_fix_rls_recursion.sql` only define `SELECT` policies on `proposals` and `match_threads`, and only `SELECT`/`UPDATE` on `profiles`. `SupabaseNaseebStore` mutations (`upsertOwnOnboardingProfile`, `createProposal`, `updateProposal`, `createThread`, `updateThread`) using the caller's SSR client will be blocked by Postgres RLS in live authenticated mode.
2. **`messages_insert_seeker` Blocks Clean & Redacted Messages:** Policy requires `moderation_status = 'held_for_review'`, but `SupabaseNaseebStore.createMessage()` inserts `'allowed'` / `'redacted'` directly via the caller's SSR client → clean and redacted messages fail with `42501`.
3. **Auth Bootstrap Chicken-and-Egg:** `resolveSupabaseSessionActor()` (`src/lib/supabase/server.ts`) returns `null` if an authenticated `auth.users` row has no matching `public.profiles` row. Newly registered users therefore get `401 UNAUTHORIZED` from `POST /api/profile` in production.
4. **No `proxy.ts`:** Next.js 16 uses `proxy.ts` instead of `middleware.ts` to refresh `@supabase/ssr` session cookies on requests; currently absent.
5. **Hardcoded Empty Data in Live `GET /api/proposals`:** `src/app/api/proposals/route.ts` lines 55–58 return `threads: []`, `messages: []`, and `audit: { count: 0, latestHash: null, valid: true }` when `mode === "supabase"`.
6. **Silent No-Op & Gaps in `POST /api/proposals/[id]/decision` (`supabase` mode):**
   - `hold_for_review` is in `VALID_ACTIONS` and `canDecideProposal`, yet has no `else if` branch in `supabase` mode.
   - `cooling_off` only updates `thread` (skips updating `proposal` if no thread exists).
   - `close_respectful` skips `canTransitionStatus`.
   - `accept` only checks `recipientId` (no dual-seeker consent).
   - Persistent `idempotency_keys` table does not exist, so retries collide with `23505` instead of replaying responses.
7. **`public.current_actor_role()` Still Exposed:** `0002` defined `public.current_actor_role()` as `SECURITY DEFINER` in `public` without revoking `PUBLIC`/`anon`, and views (`v_messages_safe`, `v_scholar_review_queue`, `v_board_audit_summary`) still call it instead of `private.current_actor_role()`.
8. **Stage Label Drift (3 different maps):**
   - Product Design PDF (`find-your-naseeb.pdf`): 1 Join, 2 Prepare, 3 Profile, 4 Meet Ustadh, 5 Proposal, 6 Guided Talk, 7 Wali Escalation, 8 Nikah.
   - `src/lib/state-machine.ts`: 1 Preparation & Wali Link, 2 Profile Readiness, 3 Pair Scholar Approval, 4 Proposal Response, 5 Guided Questions, 6 Wali Introduction, 7 Family Decision & Nikah, 8 Post-Outcome Closure.
   - `src/components/JourneyRail.tsx`: renders stages `01` through `06` only.
9. **Hardcoded Dev Headers in All 4 Workspaces:** `seeker/page.tsx`, `wali/page.tsx`, `scholar/page.tsx`, `closure/page.tsx`, and `DemoFailureDrawer.tsx` hardcode `x-naseeb-actor-id` / `x-naseeb-actor-role` on every `fetch()`.
10. **Open Policy-Guard Nuance:** `src/lib/policy-guard.ts` sets `requires_scholar_review: false` on literal `redact` matches without evasion; confirm whether redacted messages should also appear in the scholar review queue.
