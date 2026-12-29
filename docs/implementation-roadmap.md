# Find Your Naseeb — Implementation Roadmap & Architecture Specs

> **Objective:** Transform the existing Find Your Naseeb application into a complete, live Supabase-backed, end-to-end hackathon prototype across all 6 roles and 8 stages — **without redesigning the UI or breaking existing security invariants**.
> **Design Preservation:** Keep `#F7F5F0`, `#3E685B` / `#2C5247`, `#0C1C17`, `Fraunces`, `Plus Jakarta Sans`, `src/styles/tokens.css`, and all brand SVG animations. Do **not** add Tailwind CSS.

---

## 1. Matching System Specification (To Implement in Chunk 5)

**Core Principle:** *Software suggests; only a scholar pair proposes.* Zero match percentages, zero swipe feeds, zero auto-proposals.

### Pipeline (`src/lib/matching.ts` — Pure, Deterministic, Testable)
1. **Hard Eligibility Filters (Must Pass All):**
   - Opposite gender (`male` ↔ `female`).
   - Both `role = 'seeker'`, `verification_status = 'verified'`, `interview_status = 'ready_for_match'`.
   - Both have `course_completed_at IS NOT NULL` and `pledge_accepted_at IS NOT NULL`.
   - Both have a linked `wali_id` whose profile has `role = 'wali'` and `verification_status = 'verified'`.
   - Neither has an active proposal (`pending_pair | awaiting_response | active`) or active `COOLING_OFF_7D`.
   - Pair does **not** exist in `do_not_match` (respectful declines, blocks, active closures).
   - Mutual hard deal-breakers satisfied (e.g., age range bounds, marital status/children preference, relocation compatibility).
2. **Structured Signal Grouping (No Numerical Score / No Percentage):**
   - **Strong Alignment:** shared city/Addis Ababa area (or relocation open), aligned deen practice summary, compatible life timeline/goals, compatible education/household expectations.
   - **Soft / Discussion Signals:** neighborhood distance (e.g., Megenagna vs Bole vs CMC), different academic/career pacing, language preference overlap (Amharic / Afaan Oromoo / English / Arabic).
   - **Attention Flags (For Scholar Review):** differing preference on living with extended family, age gap near outer preference edge, prior marriage/children context, unapproved photo.
3. **Explainable Output Shape:**
   - Returns `{ candidateId, displayAlias, area, education, occupation, strongSignals: string[], discussionPoints: string[], attentionFlags: string[] }`.
   - Explicitly **omits** `legal_name`, `contact_email`, `contact_phone`, `private_decline_reason`, unapproved `photo_url`, and any numeric score/rank percentage.
4. **Scholar Decision Flow:**
   - Assigned Ustadh/Ustadhah reviews shortlist → manually selects one candidate → submits proposal rationale → triggers dual Ustadh + Ustadhah approval (`pending_pair`).

---

## 2. Ethiopian & Addis Ababa Context Requirements

- **Initial Geography:** Addis Ababa pilot neighborhoods (configurable constant in `src/lib/ethiopia.ts`): `Megenagna`, `Bole`, `Kazanchis`, `Piassa`, `CMC`, `Sarbet`, `Gerji`, `Ayat`, `Lideta`, `Mexico`.
- **Phone Formatting & Validation:** Ethiopian format `+251 9XX XXX XXX` / `+251 7XX XXX XXX` (already covered by `policy-guard.ts` leak detection; add input validator for onboarding/wali linking).
- **Language-Ready Structure:** Keep UI English-first with a lightweight dictionary seam (`en` / `am`) for core navigation, stage names, consent banners, and respectful decline copy. Course modules support `en`, `am`, `om`, `ar` metadata.
- **Prototype Identity Verification:** Clearly labeled **"Prototype ID Verification — manual review only (not connected to Fayda/eKYC)"** on onboarding and admin/scholar review screens.
- **Religious & Legal Disclaimer:** All proposed rules, course lessons, and Ethiopian data protection notes (e.g., Proclamation 1321/2024 mentioned in the product PDF) remain labeled as draft prototype items pending qualified scholar and legal review.
- **Date & Time Display:** Use `Africa/Addis_Ababa` (EAT, UTC+3) formatting for interview slots, 72h proposal windows, and family meeting cards, with `tabular-nums`.

---

## 3. Phased Implementation Chunks (Small, Testable, Journey-First)

### Chunk 2 — Database Foundation Forward Patch (`0004` + `0005` + `0006`) [COMPLETE & LIVE]
- Applied `0004_product_foundation.sql`, `0005_search_path_hardening.sql`, and `0006_backfill_missing_profiles.sql` on live Supabase (`luekotqzfrpgslsoftww`). All 14 checks in `docs/rls-negative-tests.sql` passed live (rolled back). Stage labels aligned to official 8 stages.

### Chunk 3 — Live Auth, Multi-Step Onboarding & 6 Role Workspaces [COMPLETE — BROWSER QA PENDING]
- Implemented `/auth`, `/auth/reset`, `src/proxy.ts`, `/onboarding` (5-step wizard), real `/api/workspace`, `/api/wali/links/[id]`, live `GET /api/proposals`, persistent `idempotency_keys`, dual-seeker consent, privileged clean/redacted message inserts, and header-impersonation removal. All 6 role workspaces live (`/seeker`, `/wali`, `/scholar`, `/admin`, `/closure`).

### Chunk 4 — Stage 2: Three-Path Preparation & Verification System (`/prepare`) [PROPOSED NEXT — REPLACES IN-HOUSE COURSE]
- **Official Pivot:** No in-house video course, lessons, or quiz engine. Existing `course_*` tables from `0004` remain untouched/dormant (no destructive drops).
- **Additive Migration `0007_three_path_prepare.sql`:**
  - `public.preparation_submissions` (Path 1 certificate metadata, private storage path, manual review fields).
  - `public.knowledge_check_requests` (Path 3 request, same-gender scholar assignment trigger, scheduling, pass/fail, seeker-visible feedback vs scholar-private notes, reassessment date).
  - Minimal `profiles` additions: `preparation_method` (`'certificate' | 'knowledge_check'`), `preparation_verified_at` (mirrors `course_completed_at` for compatibility).
  - Private Supabase Storage bucket `prep-certificates` (`public = false`, 10 MB limit, PDF/JPEG/PNG/WebP allowlist) with strict `<seeker_id>/...` `storage.objects` RLS policies.
- **UI & APIs:**
  - `/prepare` hub (Path 1 upload + status, Path 2 external courses featuring Zad Academy `https://zad-academy.com` with no official partnership implied, Path 3 knowledge check request + status).
  - Scholar/Admin review queue inside `/scholar` (and oversight read in `/admin`): signed URL viewer, manual approve/reject with reason, knowledge check schedule & pass/fail recording.
  - All transitions logged in `audit_events` (`CERT_SUBMITTED`, `CERT_APPROVED`, `CERT_REJECTED`, `KNOWLEDGE_CHECK_REQUESTED`, `KNOWLEDGE_CHECK_SCHEDULED`, `KNOWLEDGE_CHECK_PASSED`, `KNOWLEDGE_CHECK_FAILED`).
  - Gate Stage 3 readiness progression strictly on approved certificate OR passed knowledge check.

### Chunk 5 — Scholar Assignment, Interviews & Explainable Matching Desk
- **Goal:** Complete Stage 4 (Meet Ustadh) and the scholar-assisted Stage 5 shortlist.
- **Key Changes:**
  - Implement pure `src/lib/matching.ts` + unit tests (verifying hard filters, deal-breakers, `do_not_match`, and **zero** numeric compatibility score).
  - Add `/api/scholar/assigned`, `/api/interviews`, `/api/scholar/shortlist`, and profile/wali verification API.
  - Expand `/scholar` into role-aware tabs (`Ustadh` / `Ustadhah` views): Assigned Seekers, Interviews, Profile & Wali Review, Matching Desk, Active Proposals.

### Chunk 6 — Curated Guided Talk, Caps & Held-Message Moderation Queue
- **Goal:** Complete Stage 6 (Guided Talk) per PDF rules.
- **Key Changes:**
  - Seed curated `question_bank` prompts (faith, family, finance, communication, household).
  - Enforce `3` questions/day, `30` questions/match, `21`-day window (+7d extension), `300`-char answer cap server-side in `/api/threads/[id]/messages`.
  - Add Istikhara pause toggle and answered-question progress bar toward `10`.
  - Add Scholar held-message review queue (`GET /api/scholar/moderation`, `POST /api/scholar/messages/[id]/moderate`).
  - Align `JourneyRail` to display stages `01` through `08`.

### Chunk 7 — Wali Escalation, Family Meetings, Nikah, Closure & Admin Console
- **Goal:** Complete Stages 7–8 and Admin oversight.
- **Key Changes:**
  - Add `/api/threads/[id]/escalate` (enforcing `>= 10` answered questions), `/api/meetings`, and `/api/threads/[id]/nikah`.
  - Update `/wali` to query `v_wali_ward_overview`, display multiple wards, notifications, and family meeting scheduling.
  - Update `/closure` with respectful neutral decline copy, `do_not_match` recording, and seeker pause/leave controls.
  - Add `/admin` workspace (using existing design tokens): user/role/verification management, reports/complaints/appeals, read-only outcome metrics, and live `audit_events` hash-chain verifier UI.

### Chunk 8 — Seeded 6-Role Demo Environment, Reset Script & Full E2E Verification
- **Goal:** Hackathon-ready repeatable demo across all 6 roles with verified live behavior.
- **Key Changes:**
  - Implement `scripts/seed-demo.mjs` and `scripts/reset-demo.mjs` (server-only using `SUPABASE_SECRET_KEY`, never in client bundle; see `docs/demo-environment-plan.md`).
  - Add `npm test` script in `package.json` compiling and running all unit tests cleanly.
  - Execute `docs/rls-negative-tests.sql` against live Supabase.
  - Run full browser click-through across all 6 accounts, checking DOM hygiene (zero visible `naseeb.one` text), mobile responsiveness, and fresh `typecheck`/`lint`/`test`/`build`.

---

## 4. What We Explicitly Defer (Post-Hackathon)
- Real Fayda / eKYC government ID API integration.
- Automated SMS/WhatsApp/email gateway delivery (use in-app notifications + logged stub events in hackathon prototype).
- Official Sharia board certification & finalized multilingual legal/privacy review (Proclamation 1321/2024).
- Automated cron workers for 72h expiry / 12-month marriage check-in (handle lazily or via manual admin trigger in demo).
