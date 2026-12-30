# Find Your Naseeb — Demo Environment & Seeding Plan

> **Purpose:** Provide a safe, repeatable, realistic **Addis Ababa** demo environment so hackathon judges can log in across all 6 roles and experience the complete connected workflow against live Supabase Postgres.
> **Security Rule:** Demo seeding runs **only** from a server/CLI script using `SUPABASE_SECRET_KEY` (never `NEXT_PUBLIC_*`, never committed passwords or secrets in client-side code).

---

## 1. Seeded Demo Accounts (All 6 Roles)

Use synthetic `.example` / reserved demo addresses and pass demo passwords via environment variable (`DEMO_SEED_PASSWORD`, set locally only — never committed to git).

| Handle / Alias | Role | Gender | Area (Addis Ababa) | Verification | Assigned Scholar / Link | Purpose in Demo |
| --- | --- | --- | --- | --- | --- | --- |
| `abdellah-m` ("Abdellah M.") | `seeker` | `male` | Megenagna | `verified` | Wali: `hamza-w`; Ustadh: `ustadh-bilal` | Completed course & interview; active guided-talk thread with **10 answered questions** (ready to escalate to wali). |
| `ametullah-h` ("Ametullah H.") | `seeker` | `female` | Bole | `verified` | Wali: `hamza-w` (or separate female ward wali); Ustadhah: `ustadhah-amina` | Counterparty to `abdellah-m` in active Stage 6 thread containing **1 held message** (zero-width obfuscation). |
| `hamza-w` ("Uncle Hamza") | `wali` | `male` | Bole | `verified` | Linked to `ametullah-h` (and/or second ward) | Views ward progress, sees escalation unlock notice, schedules family meeting — cannot click accept/decline for ward. |
| `ustadh-bilal` ("Ustadh Bilal") | `ustadh` | `male` | Kazanchis | `verified` | Pair with `ustadhah-amina` | Male seeker interviews, matching desk shortlist, male-side pair approval, held-message moderation. |
| `ustadhah-amina` ("Ustadhah Amina") | `ustadhah` | `female` | CMC | `verified` | Pair with `ustadh-bilal` | Female seeker interviews, female-side pair approval, profile/photo review. |
| `admin-ops` ("Naseeb Admin") | `admin` | — | Piassa | `verified` | Oversight | Role/verification approvals, complaints/reports queue, live `audit_events` hash-chain verifier, outcome metrics. |

---

## 2. Additional Interconnected Addis Ababa Seekers (For Rich Matching Desk Demo)

To make the explainable shortlist realistic (filtering, deal-breakers, and non-percentage reasons), seed 6 extra seekers alongside `abdellah-m` and `ametullah-h`:

| Alias | Gender | Area | Age Band | Education / Occupation | Marital Status | Readiness State | Purpose |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `yusuf-t` | `male` | CMC | 27–30 | MSc / Civil Engineer | Never married | `ready_for_match` | Eligible shortlist candidate; strong match on deen/goals, open to relocation. |
| `ibrahim-h` | `male` | Gerji | 31–35 | BSc / Accountant | Divorced, 1 child | `ready_for_match` | Tests attention flags & deal-breaker filtering (children preference). |
| `omar-a` | `male` | Ayat | 25–28 | BSc / Software Developer | Never married | `pending_prepare` | Demonstrates Stage 2 gate with a **pending certificate upload** awaiting manual scholar review (excluded from shortlist). |
| `hana-b` | `female` | Megenagna | 25–28 | BSc / Pharmacist | Never married | `ready_for_match` | Eligible shortlist candidate paired in a **pending_pair** proposal awaiting Ustadhah approval. |
| `meriem-s` | `female` | Sarbet | 26–29 | MSc / Architect | Never married | `ready_for_match` | Eligible shortlist candidate; demonstrates unapproved photo privacy & deal-breaker check. |
| `fatima-n` | `female` | Lideta | 24–27 | BA / Teacher | Never married | `unverified` (`LOCKED_NO_WALI`) | Demonstrates verified-wali gate and unverified profile state. |

Plus a second verified wali (`wali-hassan`, Piassa) linked to `hana-b` and `meriem-s` so two families appear cleanly in cross-wali isolation tests.

---

## 3. Interconnected Seeded Records

1. **Stage 2 Preparation Records & Question Bank:**
   - **No in-house course modules or quizzes** (replaced by the Three-Path Preparation & Verification System).
   - Seed realistic Stage 2 examples: 1 **approved** certificate (`abdellah-m`, placeholder synthetic PDF in private `prep-certificates` bucket), 1 **passed** knowledge check (`ametullah-h`, assessed by `ustadhah-amina`), 1 **pending_review** certificate (`omar-a`, ready for live manual approve/reject demo), 1 **rejected** certificate example with recorded reason, and 1 **requested** knowledge check awaiting scheduling.
   - 18 curated guided-talk questions across 5 topics (`Faith & Worship`, `Family & Wali`, `Finances & Living`, `Communication & Conflict`, `Children & Future`).
2. **Proposals (Showing Every State):**
   - **Active (`status = 'active'`):** `abdellah-m` ↔ `ametullah-h` (both scholars approved, both seekers consented, `match_threads` at Stage 6).
   - **Pending Pair (`status = 'pending_pair'`):** `yusuf-t` ↔ `hana-b` (`pair_ustadh_approved = true`, `pair_ustadhah_approved = false`, 72h window open — ready for live Ustadhah approval click!).
   - **Closed Respectful (`status = 'closed_respectful'`):** Historical pair (`ibrahim-h` ↔ `meriem-s`, private decline reason visible to scholars only, recorded in `do_not_match`).
3. **Guided Talk Thread (`abdellah-m` ↔ `ametullah-h`):**
   - 10 answered curated questions (`allowed`), unlocking the **"Escalate to wali"** button immediately in demos.
   - **1 held message** (`moderation_status = 'held_for_review'`, e.g., obfuscated `t\u200B.\u200Bme/demo_handle`) queued for scholar moderation review, with body hidden (`null`) from counterparty and wali projections.
   - **1 redacted message** (`moderation_status = 'redacted'`) demonstrating sanitized phone-number removal (`+251 9XX...` never persisted raw).
4. **Pending Wali Escalation Case:**
   - `abdellah-m` ↔ `ametullah-h` can be escalated live during the judge demo, OR optionally include a second escalated sample record awaiting family meeting scheduling.
5. **Audit Trail:**
   - Seed script appends deterministic hash-chained `audit_events` rows using `computeEventHash()` from `src/lib/audit.ts` so `/admin` displays a verified green chain immediately.

---

## 4. Safe Repeatable Seeding & Reset Workflow

### Scripts (To Be Built in Chunk 8)
- `scripts/seed-demo.mjs`
  - **Refuses to run** if `NODE_ENV === "production"` unless `ALLOW_DEMO_SEED=1` is explicitly set.
  - Requires `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY`, and `DEMO_SEED_PASSWORD` (read from env; never logged or hardcoded).
  - Creates/updates demo Auth users via Supabase Admin API (`auth.admin.createUser` with `email_confirm: true`), tagging rows with deterministic UUIDs or `demo_batch` metadata so re-running is **idempotent**.
  - Inserts profiles, walis, preparation submissions / knowledge check examples (no in-house course modules), interviews, question bank, proposals, thread, messages (passed through `evaluateMessagePolicy()`), `do_not_match`, and hash-chained `audit_events`.
- `scripts/reset-demo.mjs`
  - **Requires explicit confirmation flag:** `CONFIRM_DEMO_RESET=1`.
  - Deletes **only** records belonging to the deterministic demo UUID set in reverse FK order (respecting `audit_events` immutability — either keeps demo audit history clearly marked or resets in a dedicated non-production Supabase branch/project).
  - Re-runs `scripts/seed-demo.mjs` to restore a clean judge-ready baseline.

### Judge Switching UX
- Keep the existing `AuthGateCard` login form clean and free of hardcoded secrets or production credentials.
- Document demo email addresses in a **non-production README/demo guide** (never embed service-role keys or auto-admin bypass buttons in the browser bundle).
- In non-production builds only (`process.env.NODE_ENV !== "production"`), an optional sign-in email quick-fill helper (requiring the judge to enter `DEMO_SEED_PASSWORD` or sign in normally) may be used — **never** bypassing Supabase Auth or RLS.
