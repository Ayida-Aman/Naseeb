# Find Your Naseeb — Complete User Journey Map (6 Roles × 8 Stages)

> **Source of Truth:** Adapted from `find-your-naseeb.pdf` (FYN-PD-01 v0.1) and grounded in the existing repository (`src/app/api/**`, `src/lib/state-machine.ts`, `supabase/migrations/**`).
> **Stage Alignment Target:** Reconcile `src/lib/state-machine.ts` and `JourneyRail.tsx` to the canonical 8 product stages below during implementation.

---

## 1. Canonical 8-Stage Journey Overview

| Stage | Name | Primary Roles | Gate to Advance |
| --- | --- | --- | --- |
| 1 | **Join** | Seeker (M/F), Wali | Verified account + role + prototype ID check submitted |
| 2 | **Prepare** | Seeker (M/F), Ustadh / Ustadhah, Admin | **Three-Path System:** Certificate manually approved **OR** Knowledge Check manually passed (never auto-approved) |
| 3 | **Profile** | Seeker (M/F), Wali | Complete profile + wali linked & verified (gate: `LOCKED_NO_WALI` until satisfied) |
| 4 | **Meet Ustadh** | Ustadh / Ustadhah, Seeker | Scholar interview completed & seeker marked eligible (`ready_for_match`) |
| 5 | **Proposal** | Ustadh + Ustadhah, Both Seekers | Explainable shortlist → scholar picks → **dual scholar approval** → **independent consent from both seekers** (72h window) |
| 6 | **Guided Talk** | Both Seekers, Scholar Pair | Curated question bank (3/day, 30/match, 21d + 7d ext., 300-char answers, policy-guarded) |
| 7 | **Wali Escalation** | Both Seekers, Both Walis, Scholar Pair | Escalation unlocked at >=10 answered questions → supervised family meeting |
| 8 | **Nikah / Closure** | Both Seekers, Both Walis, Scholar Pair, Admin | Mutual Nikah confirmation OR respectful terminal closure (`CLOSED_RESPECTFUL`) + 7-day cooling-off (`COOLING_OFF_7D`) |

---

## 2. Stage-by-Stage Detailed Map

### Stage 1 — Join (Registration & Prototype ID Verification)
- **Initiator:** Prospective Male Seeker, Female Seeker, or Wali (Admin invites/provisions Ustadh & Ustadhah).
- **What User Sees:** Editorial sign-up/sign-in screen (`AuthGateCard` / `/onboarding`), non-fatwa draft disclaimer, clearly labeled **"Prototype Identity Verification (Not Live Fayda/eKYC)"**.
- **Information Provided:** Email, password, `+251` Ethiopian phone number, `display_alias`, `legal_name` (private), `gender` (`male` / `female` for seekers), requested role (`seeker` or `wali`), optional Addis Ababa neighborhood (starting area: Megenagna / Bole / Kazanchis / Piassa / CMC / Sarbet).
- **Database Changes (Target):**
  - `auth.users` row created via Supabase Auth.
  - Trigger creates `public.profiles` row (`role` defaults to `seeker` unless invite/wali flow, `verification_status = 'unverified'`).
  - `audit_events` appends `PROFILE_CREATED`.
- **API Endpoint:** Supabase Auth `signUp` + `POST /api/profile` (with `Idempotency-Key`, bootstrap-safe). *(Current gap: no auth trigger, no `profiles` `INSERT` policy, no `gender`/phone/area columns.)*
- **Permissions Required:** Authenticated session (`auth.getUser()`). Client may **never** set `verification_status = 'verified'`, `photo_approved = true`, or elevated roles (`ustadh`, `ustadhah`, `board`, `admin`).
- **Next Step:** Seeker → Stage 2 (Prepare). Wali → Wali verification checklist (waiting on scholar/admin approval).
- **Failure Paths:**
  - Missing/invalid `Idempotency-Key` → `400`.
  - Attempt to self-assign `role` or `verification_status` → `403 FORBIDDEN`.
  - Duplicate/weak email or password → Supabase Auth error shown inline.
  - Unauthenticated mutation → `401 UNAUTHORIZED` in production.

### Stage 2 — Prepare (Three-Path Preparation & Verification System)
- **Official Product Direction:** **No in-house video course, lesson system, or quiz platform.** Seekers choose one of three paths on `/prepare`:
  1. **Path 1 — Upload an Existing Certificate:** For seekers who already completed Zad Academy or another recognized marriage/Islamic course. Submit institution/course name, optional certificate number, issuance/completion date, and file (PDF/JPEG/PNG/WebP) uploaded to a **private Supabase Storage bucket (`prep-certificates`)**. Approval is **never automatic** — an authorized scholar or admin manually approves or rejects with a recorded reason.
  2. **Path 2 — Complete an External Course:** For seekers who have not yet studied marriage preparation. Features **Zad Academy** (`https://zad-academy.com`) and makes clear that other recognized courses are welcome (**no official partnership implied**). Seekers return afterward to upload a certificate (Path 1) or request a knowledge check (Path 3).
  3. **Path 3 — Request a Knowledge Check:** For seekers with prior knowledge but no certificate. Seeker requests an assessment (choosing a known scholar or requesting assignment), respecting **same-gender scholar assignment** (male → Ustadh, female → Ustadhah). The scholar reviews, schedules, and manually records **pass/fail** and feedback. Passing verifies preparation; failing directs the seeker to external learning options and allows reassessment after a defined waiting period.
- **Initiator:** Male or Female Seeker initiates; Ustadh / Ustadhah / Admin reviews & records outcomes.
- **Database Changes (Target — `0007_three_path_prepare.sql`):**
  - Path 1: `public.preparation_submissions` row (`status = 'pending_review'`, private `storage_path`) → reviewer sets `approved` or `rejected` with `review_reason`, `reviewed_by`, `reviewed_at`.
  - Path 3: `public.knowledge_check_requests` row (`status = 'requested'`) → scholar schedules (`scheduled`) → records `passed` or `failed` with `feedback` (seeker-visible) and `scholar_private_notes` (hidden via safe view).
  - On **approved** or **passed**: sets `profiles.preparation_method` (`'certificate' | 'knowledge_check'`), `profiles.preparation_verified_at`, and mirrors `profiles.course_completed_at` for backward compatibility.
  - `audit_events` logs every submission, scheduling, approval, rejection, pass, and fail (reviewer, timestamp, outcome, reason).
- **API Endpoints (Planned):** `GET /api/prepare`, `POST /api/prepare/certificate`, `POST /api/prepare/knowledge-check`, `GET /api/prepare/certificates/[id]/url` (short-lived signed URL for authorized owner/reviewer only), `POST /api/scholar/prepare/certificates/[id]/review`, `POST /api/scholar/prepare/knowledge-checks/[id]/update`.
- **Permissions Required:**
  - Seeker uploads/reads **only** own submissions and creates knowledge-check requests; **never** sets `approved`, `passed`, `reviewed_by`, or `preparation_verified_at`.
  - Only authorized `ustadh`, `ustadhah`, or `admin` can review certificates, generate reviewer signed URLs, schedule assessments, and record pass/fail outcomes.
  - Same-gender scholar enforcement on knowledge check assignments (male → `ustadh`, female → `ustadhah`).
- **Next Step:** Only **manually approved certificate** OR **manually passed knowledge check** unlocks Stage 3 progression toward interview/matching readiness.
- **Failure / Rejection Paths:**
  - Rejected certificate → shows recorded reason + option to re-upload a corrected certificate (Path 1), study via external courses (Path 2), or request a knowledge check (Path 3).
  - Failed knowledge check → shows scholar feedback, directs seeker to external learning options (Path 2), and allows reassessment later (`reassessment_allowed_after`).
  - Unauthorized self-approval / wrong-gender scholar → `403 FORBIDDEN` / `23514`.
  - Note: Recognition criteria for external institutions and knowledge-check assessment topics are **not** invented by engineering — they remain configurable placeholders pending qualified scholar input.

### Stage 3 — Profile (Seeker Details & Verified Wali Gate)
- **Initiator:** Male or Female Seeker; Wali confirms link; Scholar/Admin verifies identity.
- **What User Sees:**
  - **Seeker:** Structured profile form (neighborhood, age band, relocation, education, occupation, marital status, children, religious outlook summary, living plan, preferences, deal-breakers, character references, optional private photo) + Wali invitation/link panel showing `LOCKED_NO_WALI` until verified.
  - **Wali:** Pending ward link confirmation request + ward verification status.
- **Information Provided:**
  - Seeker profile attributes (no match score weights).
  - Wali details (`+251` phone, relationship to ward).
- **Database Changes (Target):**
  - `profiles` updated (non-privileged fields + `wali_id` link).
  - `wali_links` (or pending link state) confirmed by Wali.
  - Scholar/Admin sets `verification_status = 'verified'` on Seeker & Wali.
  - `audit_events` appends `WALI_LINK_UPDATED` / `PROFILE_VERIFIED`.
- **API Endpoint:** `GET/PATCH /api/profile` (exists, needs extended fields + RLS write fix); planned `POST /api/wali/confirm`, `POST /api/admin/verifications/[id]`.
- **Permissions Required:**
  - Seeker updates only own safe fields.
  - Wali views only linked ward (`private.is_wali_of`).
  - Only `ustadh`, `ustadhah`, or `admin` can transition `verification_status` → `'verified'`.
- **Next Step:** Once course passed + profile complete + wali verified → assigned to same-gender scholar (Male → Ustadh, Female → Ustadhah) for Stage 4.
- **Failure Paths:**
  - Seeker tries to link self as own wali → `400 BAD_REQUEST`.
  - Linked profile is not `role = 'wali'` → DB trigger `fn_profiles_validate_wali` rejects (`23514` → `409`).
  - Unverified wali → stays `LOCKED_NO_WALI`; match thread creation blocked by DB trigger `fn_match_threads_require_verified_walis`.

### Stage 4 — Meet Ustadh (Scholar Assignment & Interview)
- **Initiator:** System/Admin assigns scholar; Ustadh (male seekers) or Ustadhah (female seekers) conducts interview.
- **What User Sees:**
  - **Seeker:** Assigned scholar alias, interview slot/status (`scheduled | completed | needs_prep`).
  - **Ustadh / Ustadhah:** Assigned seeker list, profile review summary (private fields visible only to assigned/reviewing scholars), interview checklist & readiness toggle.
- **Information Provided:** Preferred meeting time, interview rubric notes (scholar-private), readiness decision (`ready_for_match` / `needs_followup`).
- **Database Changes (Target):**
  - `scholar_assignments` links seeker ↔ ustadh / ustadhah.
  - `interviews` records slot, status, private notes, outcome.
  - `profiles.interview_status` updated; `audit_events` appends `INTERVIEW_COMPLETED`.
- **API Endpoint (Planned):** `GET /api/scholar/assigned`, `POST /api/interviews`, `PATCH /api/interviews/[id]`. *(Current status: MISSING.)*
- **Permissions Required:** Assigned `ustadh`/`ustadhah` or `admin` for write; seeker sees own status (never scholar-private notes).
- **Next Step:** Seeker enters eligible pool for Stage 5 matching desk.
- **Failure Paths:** Interview flagged `needs_followup` → seeker remains paused from matching with respectful guidance; cannot receive proposals.

### Stage 5 — Proposal (Explainable Shortlist, Pair Approval & Dual Seeker Consent)
- **Initiator:** Assigned Scholar selects a candidate from shortlist; **both** Ustadh and Ustadhah approve; **both** Seekers independently consent.
- **What User Sees:**
  - **Scholar Pair:** Matching desk with hard-filter shortlist, plain-language compatibility signals and attention flags (**ZERO percentage scores**), proposal initiation form, separate Ustadh & Ustadhah approval buttons, 72h expiry countdown.
  - **Both Seekers:** Proposal card showing safe alias/summary (no `legal_name`, `contact_phone`, `contact_email`, or unapproved photo), **Accept** or **Decline respectfully** (optional private decline reason seen by scholar only), optional **Istikhara pause** / **7-day cooling-off**.
  - **Both Walis:** Read-only notification that a pair-approved proposal is active/pending (never able to click accept/decline for ward).
- **Information Provided:** Scholar selection + rationale, pair approvals, independent seeker accept/decline, optional private decline note.
- **Database Changes (Target):**
  - `proposals` insert (`status = 'pending_pair'`, `expires_at = +72h`). Partial unique indexes `uidx_proposals_active_proposer` / `uidx_proposals_active_recipient` + trigger `fn_proposals_enforce_invariants` guarantee **at most 1 active proposal per seeker**.
  - `pair_ustadh_approved` & `pair_ustadhah_approved` both `true` → `status = 'awaiting_response'` (enforced by `chk_proposals_pair_approval_required`).
  - Independent consent (`proposer_accepted`, `recipient_accepted` — *new columns recommended in `0004`*) both `true` → `status = 'active'` + `match_threads` created (verified-wali trigger checked!).
  - `idempotency_keys` persisted for safe retries.
  - `audit_events` appends `PROPOSAL_CREATED`, `PROPOSAL_DECISION`.
- **API Endpoint:** `GET/POST /api/proposals`, `POST /api/proposals/[id]/decision`, planned `GET /api/scholar/shortlist`.
- **Permissions Required:**
  - Create: `ustadh`, `ustadhah`, `admin`.
  - Pair approval: `ustadh` (`approve_ustadh`), `ustadhah` (`approve_ustadhah`), `admin`.
  - Accept/Decline: each participating `seeker` independently (wali explicitly denied `403`).
- **Next Step:** Active `match_threads` row opens Stage 6 (Guided Talk).
- **Failure Paths:**
  - Concurrent/second active proposal for either seeker → `409 CONFLICT_ACTIVE_PROPOSAL` (`23505`).
  - Accept before both scholars approve → `409 MISSING_PAIR_SCHOLAR_APPROVAL`.
  - Thread create without verified walis → `409 MISSING_VERIFIED_WALI` (`23514`).
  - Duplicate `Idempotency-Key` with different payload → `409 CONFLICT_IDEMPOTENCY_MISMATCH`.
  - Seeker tries scholar approval or wali tries seeker accept → `403 FORBIDDEN`.
  - Decline → private reason stored only for scholar; counterparty sees respectful neutral wording; pair added to `do_not_match` cooldown if requested.
  - 72h expiry → status moves to `expired`.

### Stage 6 — Guided Talk (Curated Q&A & Policy-Guarded Messaging)
- **Initiator:** Both participating Seekers exchange structured answers; Scholar Pair monitors and moderates held messages.
- **What User Sees:**
  - **Seekers:** Active thread showing curated question prompts (3/day, 30/match, 21-day window + optional 7-day extension), 300-character answer box with banner **"Your ustadh can read this"**, delivery state (`allowed` / `redacted` / `held_for_review`), answered-question counter toward `10` needed for Stage 7.
  - **Scholar Pair:** Moderation queue listing `held_for_review` (and optionally `redacted`) messages with `reason_codes` (`PHONE_DETECTED`, `LEETSPEAK_OBFUSCATION`, `AMHARIC_NUMBER_WORDS`, etc.) and approve/keep-redacted/escalate controls.
  - **Wali:** Read-only `allowed` messages / progress count (`v_messages_safe` hides held/redacted bodies).
- **Information Provided:** Selected question ID, answer text (<= 300 chars).
- **Database Changes (Target):**
  - `thread_questions` tracks asked/answered curated prompts per thread.
  - `messages` inserted via privileged server path after `evaluateMessagePolicy()` so `'allowed'` and `'redacted'` persist cleanly while raw leaked text is **never** stored for redacted/held rows.
  - `audit_events` appends `MESSAGE_REDACTED` or `MESSAGE_HELD_FOR_REVIEW`.
- **API Endpoint:** `GET /api/threads/[id]`, `POST /api/threads/[id]/messages`, planned `GET /api/scholar/moderation`, `POST /api/scholar/messages/[id]/moderate`.
- **Permissions Required:**
  - Send: only participating `seeker` on an `active` thread (not `COOLING_OFF_7D` or `CLOSED_RESPECTFUL`).
  - Moderate: `ustadh`, `ustadhah`, `board`, `admin`.
- **Next Step:** After `>= 10` answered questions, either seeker may request **Stage 7 (Wali Escalation)**.
- **Failure Paths:**
  - Contact leak (phone `+251`/`09`/`07`, handle, `t.me/`, `wa.me/`, homoglyph, leetspeak, EN/AR/AM number words) → redacted or `202 held_for_review`, raw body omitted from recipient projection, scholar review queued.
  - Daily cap (3/day) or match cap (30/match) exceeded → `429` / `409` cap reached.
  - Length > 300 chars → `400 BAD_REQUEST`.
  - Send while closed/cooling off → `409 CONFLICT_INVALID_TRANSITION`.

### Stage 7 — Wali Escalation (Family Involvement & Supervised Meeting)
- **Initiator:** Either Seeker (once >=10 guided answers completed) or Scholar Pair (for special review).
- **What User Sees:**
  - **Seekers:** "Escalate to wali" button (enabled at >=10 answered questions), meeting confirmation card.
  - **Both Walis:** Escalation notification, safe thread summary (no held message bodies or private decline reasons), family meeting scheduler.
  - **Scholar Pair:** Escalation queue and meeting facilitation controls.
- **Information Provided:** Escalation confirmation, proposed meeting date/time, modality (in-person Addis Ababa neighborhood / supervised online), post-meeting status.
- **Database Changes (Target):**
  - `wali_escalations` insert (`requested_by`, `answered_count`, `status`).
  - `family_meetings` insert/update (`scheduled_at`, `location_label`, `modality`, `status`, `notes`).
  - `match_threads.stage` moves to `7`.
  - `audit_events` appends `WALI_ESCALATED` / `FAMILY_MEETING_SCHEDULED`.
- **API Endpoint (Planned):** `POST /api/threads/[id]/escalate`, `GET/POST/PATCH /api/meetings`. *(Current status: MISSING.)*
- **Permissions Required:** Participating seekers (`>=10` answers), linked walis, scholar pair, admin.
- **Next Step:** Both families proceed to **Stage 8 (Nikah Confirmation)** or request **Cooling-Off / Respectful Closure**.
- **Failure Paths:**
  - Escalation attempted with `< 10` answered questions → `409` explaining remaining count.
  - Unverified wali → blocked until wali verification is current.

### Stage 8 — Nikah & Respectful Closure (Terminal Outcomes & Oversight)
- **Initiator:** Both Seekers + Both Walis + Scholar Pair (Nikah) OR any authorized party (Cooling-Off / Respectful Closure).
- **What User Sees:**
  - **All parties:** Mutual Nikah confirmation form OR dignified closure message (neutral wording, zero blame), optional **7-day cooling-off (`COOLING_OFF_7D`)** before re-entering queue.
  - **Admin / Board:** Read-only hash-chained audit ledger (`v_board_audit_summary`), outcome metrics (no daily-active-use metrics), safety reports/appeals queue.
- **Information Provided:** Confirmation toggle, nikah date (optional), closure reason code (private to scholars/admin).
- **Database Changes (Target):**
  - `marriage_confirmations` (when Nikah confirmed by both parties + scholar).
  - `match_threads.status = 'CLOSED_RESPECTFUL'`, `stage = 8` (terminal — blocked from further transitions by `state-machine.ts`).
  - `do_not_match` pair entry when declined/closed (prevents immediate re-proposal).
  - `audit_events` appends `CLOSURE_RECORDED` / `COOLING_OFF_STARTED` / `NIKAH_CONFIRMED`.
- **API Endpoint:** `POST /api/proposals/[id]/decision` (`cooling_off`, `close_respectful`), planned `POST /api/threads/[id]/nikah`, `POST /api/reports`, `GET /api/admin/audit`.
- **Permissions Required:** Seekers, linked walis, scholar pair, board/admin (per action matrix in `src/lib/server/contracts.ts`).
- **Failure Paths:**
  - `cooling_off` without valid future ISO `coolingOffUntil` → `400 COOLING_OFF_REQUIRED`.
  - Any transition out of `CLOSED_RESPECTFUL` → `409 TERMINAL_STATE`.
  - Resume before `coolingOffUntil` expires → `409 COOLING_OFF_ACTIVE`.

---

## 3. Cross-Role Handoff Diagram

```text
[Male Seeker]   ──┐                                        ┌── [Wali (Male)]
  (Stage 1-3)     ├─► [Ustadh] ──► Explainable Shortlist   │     (verifies link,
                  │   (Stage 4)    (No % scores!)          │      follows stage,
[Female Seeker] ──┘       │             │                  │      joins Stage 7)
  (Stage 1-3)             ▼             ▼                  │
                   [Ustadhah] ◄── Pair Proposal Created ───┘
                   (Stage 4)      (pending_pair, 72h)
                                        │
                        Dual approval (Ustadh + Ustadhah)
                                        ▼
                            Independent Consent (Both Seekers)
                                        │
                             Active Match Thread (Stage 6)
                           [Policy Guard + Held Message Queue]
                                        │
                             >= 10 Guided Answers Completed
                                        ▼
                          Wali Escalation & Meeting (Stage 7)
                                        │
                          ┌─────────────┴─────────────┐
                          ▼                           ▼
                    Nikah Confirmed           Respectful Closure
                      (Stage 8)          (Terminal + 7d Cooling-Off)
                                        │
                                        ▼
                            [Admin / Board Oversight]
                    (Audit Chain + Reports + Outcome Metrics)
```
