-- Find Your Naseeb — Chunk 2 Database Foundation, Auth Bootstrap & RLS Hardening
-- Migration: 0004_product_foundation.sql
--
-- Additive forward migration on top of 0001_core_schema.sql,
-- 0002_rls_and_projections.sql, and 0003_fix_rls_recursion.sql.
-- Do NOT modify migrations 0001-0003.
--
-- Security & Architecture Rules:
--   * No compatibility score, match percentage, or feed ranking columns.
--   * RLS enabled on every table in `public`.
--   * All policies use `TO authenticated` + `(select auth.uid())` + ownership/role checks.
--   * All UPDATE policies declare both USING and WITH CHECK.
--   * SECURITY DEFINER helpers live only in non-exposed `private` schema with
--     locked search_path and revoked PUBLIC/anon execute privileges.
--   * Signup metadata can NEVER grant elevated roles, verification, or wali_id.
--   * Official 8 stages:
--       1 Join, 2 Prepare, 3 Profile, 4 Meet Ustadh,
--       5 Proposal, 6 Guided Talk, 7 Wali Escalation, 8 Nikah.

begin;

-- ===========================================================================
-- 1. PRIVATE SECURITY HELPERS (non-exposed schema, locked search_path)
-- ===========================================================================
create schema if not exists private;
revoke all on schema private from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema private from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant usage on schema private to authenticated';
  end if;
end;
$$;

create or replace function private.is_reviewer()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
     and coalesce(private.current_actor_role(), '') in ('ustadh', 'ustadhah', 'board', 'admin');
$$;

create or replace function private.is_scholar_or_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
     and coalesce(private.current_actor_role(), '') in ('ustadh', 'ustadhah', 'admin');
$$;

create or replace function private.is_oversight()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
     and coalesce(private.current_actor_role(), '') in ('board', 'admin');
$$;

create or replace function private.is_thread_party(target_thread_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.match_threads t
      join public.proposals p on p.id = t.proposal_id
     where t.id = target_thread_id
       and auth.uid() is not null
       and auth.uid() in (p.proposer_id, p.recipient_id)
  );
$$;

create or replace function private.is_thread_wali(target_thread_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.match_threads t
      join public.proposals p on p.id = t.proposal_id
      join public.profiles s on s.id in (p.proposer_id, p.recipient_id)
     where t.id = target_thread_id
       and auth.uid() is not null
       and s.wali_id = auth.uid()
  );
$$;

-- Lock down execute privileges on existing and new private helpers
revoke all on all functions in schema private from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all functions in schema private from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on all functions in schema private to authenticated';
  end if;
end;
$$;

-- Revoke public exposure of legacy public.current_actor_role() defined in 0002.
do $$
begin
  if exists (
    select 1
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = 'current_actor_role'
       and pg_get_function_identity_arguments(p.oid) = ''
  ) then
    execute 'revoke all on function public.current_actor_role() from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute 'revoke all on function public.current_actor_role() from anon';
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute 'revoke all on function public.current_actor_role() from authenticated';
    end if;
  end if;
end;
$$;

-- ===========================================================================
-- 2. EXPAND public.profiles & BIND SAFELY TO auth.users
-- ===========================================================================
alter table public.profiles
  add column if not exists gender text
    check (gender is null or gender in ('male', 'female')),
  add column if not exists date_of_birth date,
  add column if not exists country text not null default 'Ethiopia',
  add column if not exists city text not null default 'Addis Ababa',
  add column if not exists neighborhood text,
  add column if not exists relocation_open boolean not null default false,
  add column if not exists education text,
  add column if not exists occupation text,
  add column if not exists languages text[] not null default '{}'::text[],
  add column if not exists marital_status text
    check (marital_status is null or marital_status in ('never_married', 'divorced', 'widowed')),
  add column if not exists has_children boolean not null default false,
  add column if not exists children_count smallint not null default 0
    check (children_count >= 0),
  -- Marriage preferences (no percentage weights)
  add column if not exists preferred_age_min smallint
    check (preferred_age_min is null or preferred_age_min between 18 and 99),
  add column if not exists preferred_age_max smallint
    check (preferred_age_max is null or preferred_age_max between 18 and 99),
  add column if not exists preferred_education text,
  add column if not exists preferred_locations text[] not null default '{}'::text[],
  add column if not exists religious_outlook text,
  add column if not exists living_plan text,
  add column if not exists marital_status_preferences text[] not null default '{}'::text[],
  add column if not exists children_preference text
    check (children_preference is null or children_preference in ('open', 'yes', 'no', 'discuss')),
  add column if not exists lifestyle_preferences jsonb not null default '{}'::jsonb,
  add column if not exists deal_breakers jsonb not null default '[]'::jsonb,
  add column if not exists character_references jsonb not null default '[]'::jsonb,
  -- Preparation milestones
  add column if not exists course_completed_at timestamptz,
  add column if not exists pledge_accepted_at timestamptz,
  add column if not exists interview_completed_at timestamptz,
  add column if not exists ready_for_match_at timestamptz,
  add column if not exists paused_at timestamptz,
  add column if not exists interview_status text not null default 'not_scheduled'
    check (interview_status in ('not_scheduled', 'scheduled', 'completed', 'needs_followup', 'ready_for_match')),
  -- Identity verification (prototype manual workflow; not live eKYC/Fayda)
  add column if not exists identity_verification_status text not null default 'unverified'
    check (identity_verification_status in ('unverified', 'pending', 'verified', 'rejected')),
  add column if not exists identity_verified_at timestamptz,
  add column if not exists identity_verification_note text,
  -- Wali & scholar summary references (canonical history in wali_links & scholar_assignments)
  add column if not exists wali_relationship text,
  add column if not exists wali_verified_at timestamptz,
  add column if not exists assigned_scholar_id uuid references public.profiles(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'chk_profiles_preferred_age_range'
  ) then
    alter table public.profiles
      add constraint chk_profiles_preferred_age_range
      check (
        preferred_age_min is null
        or preferred_age_max is null
        or preferred_age_min <= preferred_age_max
      );
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'chk_profiles_adult_dob'
  ) then
    alter table public.profiles
      add constraint chk_profiles_adult_dob
      check (
        date_of_birth is null
        or date_of_birth <= (current_date - interval '18 years')::date
      );
  end if;

  -- Bind profiles.id -> auth.users(id) when running in Supabase with auth schema.
  if exists (
    select 1
      from information_schema.tables
     where table_schema = 'auth' and table_name = 'users'
  ) and not exists (
    select 1 from pg_constraint where conname = 'profiles_id_auth_users_fkey'
  ) then
    alter table public.profiles
      add constraint profiles_id_auth_users_fkey
      foreign key (id) references auth.users(id) on delete cascade not valid;
  end if;
end;
$$;

create index if not exists idx_profiles_gender_city on public.profiles (gender, city)
  where role = 'seeker';
create index if not exists idx_profiles_neighborhood on public.profiles (neighborhood)
  where role = 'seeker' and neighborhood is not null;
create index if not exists idx_profiles_assigned_scholar on public.profiles (assigned_scholar_id)
  where assigned_scholar_id is not null;
create index if not exists idx_profiles_ready_for_match on public.profiles (ready_for_match_at)
  where role = 'seeker' and ready_for_match_at is not null and paused_at is null;

-- Prevent self-escalation / self-verification / self-scholar-assignment on UPDATE.
create or replace function private.protect_profile_privileged_fields()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_role text;
begin
  -- Trusted DB owner / service_role paths (auth.uid() is null) are permitted.
  if auth.uid() is null then
    return new;
  end if;

  select p.role into v_actor_role
    from public.profiles p
   where p.id = auth.uid();

  -- Ordinary users (seeker / wali) cannot alter governance or verification fields.
  if coalesce(v_actor_role, '') not in ('ustadh', 'ustadhah', 'admin') then
    if new.role is distinct from old.role
       or new.verification_status is distinct from old.verification_status
       or new.identity_verification_status is distinct from old.identity_verification_status
       or new.identity_verified_at is distinct from old.identity_verified_at
       or new.photo_approved is distinct from old.photo_approved
       or new.assigned_scholar_id is distinct from old.assigned_scholar_id
       or new.wali_id is distinct from old.wali_id
       or new.wali_verified_at is distinct from old.wali_verified_at
       or new.course_completed_at is distinct from old.course_completed_at
       or new.interview_completed_at is distinct from old.interview_completed_at
       or new.ready_for_match_at is distinct from old.ready_for_match_at
    then
      raise exception 'Only scholars or admins may modify privileged profile fields'
        using errcode = '42501';
    end if;
  elsif v_actor_role in ('ustadh', 'ustadhah') then
    -- Scholars cannot promote anyone to admin/board/ustadh/ustadhah.
    if new.role is distinct from old.role then
      raise exception 'Only admins may change user roles'
        using errcode = '42501';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.protect_profile_privileged_fields() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function private.protect_profile_privileged_fields() from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function private.protect_profile_privileged_fields() from authenticated';
  end if;
end;
$$;

drop trigger if exists trg_profiles_protect_privileged on public.profiles;
create trigger trg_profiles_protect_privileged
  before update on public.profiles
  for each row
  execute function private.protect_profile_privileged_fields();

-- Helper functions to lock privileged fields in profiles_update_self WITH CHECK
create or replace function private.current_identity_verification_status()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.identity_verification_status
    from public.profiles p
   where p.id = auth.uid();
$$;

create or replace function private.current_wali_id()
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.wali_id
    from public.profiles p
   where p.id = auth.uid();
$$;

create or replace function private.current_assigned_scholar_id()
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.assigned_scholar_id
    from public.profiles p
   where p.id = auth.uid();
$$;

revoke all on function private.current_identity_verification_status() from public;
revoke all on function private.current_wali_id() from public;
revoke all on function private.current_assigned_scholar_id() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function private.current_identity_verification_status() from anon';
    execute 'revoke all on function private.current_wali_id() from anon';
    execute 'revoke all on function private.current_assigned_scholar_id() from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function private.current_identity_verification_status() to authenticated';
    execute 'grant execute on function private.current_wali_id() to authenticated';
    execute 'grant execute on function private.current_assigned_scholar_id() to authenticated';
  end if;
end;
$$;

-- ===========================================================================
-- 3. AUTHENTICATION BOOTSTRAP (auth.users -> public.profiles trigger)
-- ===========================================================================
create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_raw_alias text;
  v_alias text;
  v_raw_gender text;
  v_gender text;
begin
  -- Read ONLY safe, non-privileged signup metadata.
  -- role, verification_status, identity_verification_status, photo_approved,
  -- assigned_scholar_id, and wali_id are ALWAYS ignored from signup metadata.
  v_raw_alias := coalesce(
    new.raw_user_meta_data ->> 'display_alias',
    new.raw_user_meta_data ->> 'display_name',
    split_part(coalesce(new.email, ''), '@', 1),
    'New Seeker'
  );
  v_alias := btrim(left(v_raw_alias, 64));
  if char_length(v_alias) < 2 then
    v_alias := 'New Seeker';
  end if;

  v_raw_gender := lower(btrim(coalesce(new.raw_user_meta_data ->> 'gender', '')));
  if v_raw_gender in ('male', 'female') then
    v_gender := v_raw_gender;
  else
    v_gender := null;
  end if;

  insert into public.profiles (
    id,
    role,
    display_alias,
    contact_email,
    gender,
    verification_status,
    identity_verification_status,
    photo_approved,
    wali_id,
    assigned_scholar_id
  ) values (
    new.id,
    'seeker',
    v_alias,
    new.email,
    v_gender,
    'unverified',
    'unverified',
    false,
    null,
    null
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

-- Trigger function must NOT be callable directly by API roles.
revoke all on function private.handle_new_auth_user() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function private.handle_new_auth_user() from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function private.handle_new_auth_user() from authenticated';
  end if;
end;
$$;

do $$
begin
  if exists (
    select 1
      from information_schema.tables
     where table_schema = 'auth' and table_name = 'users'
  ) then
    drop trigger if exists trg_on_auth_user_created on auth.users;
    create trigger trg_on_auth_user_created
      after insert on auth.users
      for each row
      execute function private.handle_new_auth_user();
  end if;
end;
$$;

-- ===========================================================================
-- 4. SECURE RELATIONAL WALI LINKS
-- ===========================================================================
create table if not exists public.wali_links (
  id uuid primary key default gen_random_uuid(),
  seeker_id uuid not null references public.profiles(id) on delete cascade,
  wali_id uuid not null references public.profiles(id) on delete cascade,
  relationship text not null check (char_length(btrim(relationship)) between 2 and 64),
  status text not null default 'pending_wali'
    check (status in ('pending_wali', 'confirmed_by_wali', 'verified_by_scholar', 'rejected', 'revoked')),
  confirmed_at timestamptz,
  verified_by uuid references public.profiles(id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_wali_links_distinct check (seeker_id <> wali_id)
);

create unique index if not exists uidx_wali_links_active_seeker
  on public.wali_links (seeker_id)
  where status in ('pending_wali', 'confirmed_by_wali', 'verified_by_scholar');
create index if not exists idx_wali_links_wali on public.wali_links (wali_id);

create or replace function public.fn_wali_links_validate()
returns trigger
language plpgsql
as $$
declare
  v_seeker_role text;
  v_wali_role text;
begin
  select role into v_seeker_role from public.profiles where id = new.seeker_id;
  select role into v_wali_role from public.profiles where id = new.wali_id;

  if v_seeker_role is distinct from 'seeker' then
    raise exception 'wali_links.seeker_id must have role = seeker'
      using errcode = '23514';
  end if;
  if v_wali_role is distinct from 'wali' then
    raise exception 'wali_links.wali_id must have role = wali'
      using errcode = '23514';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_wali_links_validate on public.wali_links;
create trigger trg_wali_links_validate
  before insert or update on public.wali_links
  for each row
  execute function public.fn_wali_links_validate();

-- ===========================================================================
-- 5. SCHOLAR ASSIGNMENTS & INTERVIEWS (gender-matched desk enforcement)
-- ===========================================================================
create table if not exists public.scholar_assignments (
  id uuid primary key default gen_random_uuid(),
  seeker_id uuid not null references public.profiles(id) on delete cascade,
  scholar_id uuid not null references public.profiles(id) on delete restrict,
  assigned_by uuid references public.profiles(id) on delete set null,
  is_active boolean not null default true,
  handover_reason text,
  assigned_at timestamptz not null default now(),
  ended_at timestamptz,
  constraint chk_scholar_assignments_distinct check (seeker_id <> scholar_id),
  constraint chk_scholar_assignments_end_time check (is_active or ended_at is not null)
);

create unique index if not exists uidx_scholar_assignments_active_seeker
  on public.scholar_assignments (seeker_id)
  where is_active = true;
create index if not exists idx_scholar_assignments_scholar
  on public.scholar_assignments (scholar_id)
  where is_active = true;

-- Hard invariant: male seekers -> ustadh, female seekers -> ustadhah.
create or replace function public.fn_scholar_assignments_enforce_gender()
returns trigger
language plpgsql
as $$
declare
  v_seeker_role text;
  v_seeker_gender text;
  v_scholar_role text;
begin
  select role, gender into v_seeker_role, v_seeker_gender
    from public.profiles where id = new.seeker_id;
  select role into v_scholar_role
    from public.profiles where id = new.scholar_id;

  if v_seeker_role is distinct from 'seeker' then
    raise exception 'scholar_assignments.seeker_id must have role = seeker'
      using errcode = '23514';
  end if;

  if v_seeker_gender is null then
    raise exception 'Seeker gender must be set before assigning a scholar'
      using errcode = '23514';
  end if;

  if v_seeker_gender = 'male' and v_scholar_role is distinct from 'ustadh' then
    raise exception 'Male seekers must be assigned to an ustadh'
      using errcode = '23514';
  end if;

  if v_seeker_gender = 'female' and v_scholar_role is distinct from 'ustadhah' then
    raise exception 'Female seekers must be assigned to an ustadhah'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_scholar_assignments_enforce_gender on public.scholar_assignments;
create trigger trg_scholar_assignments_enforce_gender
  before insert or update of seeker_id, scholar_id on public.scholar_assignments
  for each row
  execute function public.fn_scholar_assignments_enforce_gender();

create table if not exists public.interviews (
  id uuid primary key default gen_random_uuid(),
  seeker_id uuid not null references public.profiles(id) on delete cascade,
  scholar_id uuid not null references public.profiles(id) on delete restrict,
  assignment_id uuid references public.scholar_assignments(id) on delete set null,
  scheduled_at timestamptz not null,
  modality text not null default 'online'
    check (modality in ('in_person', 'online', 'phone')),
  location_label text,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'completed', 'cancelled', 'no_show', 'needs_followup')),
  outcome text not null default 'pending'
    check (outcome in ('pending', 'ready_for_match', 'needs_followup', 'deferred')),
  -- Scholar-private note: omitted from v_seeker_interviews_safe.
  scholar_notes text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_interviews_seeker on public.interviews (seeker_id, scheduled_at desc);
create index if not exists idx_interviews_scholar on public.interviews (scholar_id, scheduled_at desc);

-- ===========================================================================
-- 6. COURSE & PREPARATION SYSTEM
-- ===========================================================================
create table if not exists public.course_modules (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  title text not null,
  summary text not null,
  language text not null default 'en' check (language in ('en', 'am', 'om', 'ar')),
  display_order smallint not null check (display_order >= 1),
  passing_score_pct smallint not null default 70 check (passing_score_pct between 1 and 100),
  review_status text not null default 'draft'
    check (review_status in ('draft', 'pending_scholar_review', 'approved', 'retired')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.course_lessons (
  id uuid primary key default gen_random_uuid(),
  module_id uuid not null references public.course_modules(id) on delete cascade,
  title text not null,
  content_md text not null,
  estimated_minutes smallint not null default 5 check (estimated_minutes >= 1),
  display_order smallint not null check (display_order >= 1),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (module_id, display_order)
);

create table if not exists public.course_quiz_questions (
  id uuid primary key default gen_random_uuid(),
  module_id uuid not null references public.course_modules(id) on delete cascade,
  prompt text not null,
  explanation text,
  display_order smallint not null check (display_order >= 1),
  is_active boolean not null default true,
  unique (module_id, display_order)
);

create table if not exists public.course_quiz_options (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.course_quiz_questions(id) on delete cascade,
  option_text text not null,
  -- Protected: seekers read v_course_quiz_options_safe which omits is_correct.
  is_correct boolean not null default false,
  display_order smallint not null check (display_order >= 1),
  unique (question_id, display_order)
);

create table if not exists public.course_progress (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  module_id uuid not null references public.course_modules(id) on delete cascade,
  lesson_id uuid not null references public.course_lessons(id) on delete cascade,
  status text not null default 'completed' check (status in ('in_progress', 'completed')),
  completed_at timestamptz not null default now(),
  unique (profile_id, lesson_id)
);

create index if not exists idx_course_progress_profile on public.course_progress (profile_id, module_id);

create table if not exists public.course_quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  module_id uuid not null references public.course_modules(id) on delete cascade,
  attempt_number integer not null default 1 check (attempt_number >= 1),
  score_pct smallint not null check (score_pct between 0 and 100),
  passed boolean not null,
  submitted_answers jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_course_quiz_attempts_profile on public.course_quiz_attempts (profile_id, module_id, created_at desc);

-- ===========================================================================
-- 7. MATCH RECOMMENDATIONS, DO-NOT-MATCH & PROPOSAL/THREAD EXTENSIONS
-- ===========================================================================
create table if not exists public.match_recommendations (
  id uuid primary key default gen_random_uuid(),
  for_seeker_id uuid not null references public.profiles(id) on delete cascade,
  candidate_id uuid not null references public.profiles(id) on delete cascade,
  generated_by uuid references public.profiles(id) on delete set null,
  -- Explainable non-percentage signals only. ZERO compatibility score columns.
  strong_signals text[] not null default '{}'::text[],
  discussion_points text[] not null default '{}'::text[],
  attention_flags text[] not null default '{}'::text[],
  status text not null default 'shortlisted'
    check (status in ('shortlisted', 'selected', 'dismissed')),
  scholar_note text,
  created_at timestamptz not null default now(),
  constraint chk_match_recommendations_distinct check (for_seeker_id <> candidate_id)
);

create index if not exists idx_match_recommendations_seeker on public.match_recommendations (for_seeker_id, status);

create table if not exists public.do_not_match (
  id uuid primary key default gen_random_uuid(),
  seeker_a_id uuid not null references public.profiles(id) on delete cascade,
  seeker_b_id uuid not null references public.profiles(id) on delete cascade,
  reason_category text not null
    check (reason_category in ('respectful_decline', 'closed_thread', 'safety_block', 'admin_hold')),
  -- Private: never exposed to seekers or walis.
  private_note text,
  created_by uuid references public.profiles(id) on delete set null,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  constraint chk_do_not_match_order check (seeker_a_id < seeker_b_id),
  unique (seeker_a_id, seeker_b_id)
);

alter table public.proposals
  add column if not exists recommendation_id uuid references public.match_recommendations(id) on delete set null,
  add column if not exists proposed_by_scholar_id uuid references public.profiles(id) on delete set null,
  add column if not exists pair_ustadh_id uuid references public.profiles(id) on delete set null,
  add column if not exists pair_ustadh_approved_at timestamptz,
  add column if not exists pair_ustadhah_id uuid references public.profiles(id) on delete set null,
  add column if not exists pair_ustadhah_approved_at timestamptz,
  add column if not exists scholar_rationale text,
  add column if not exists proposer_accepted_at timestamptz,
  add column if not exists recipient_accepted_at timestamptz,
  add column if not exists declined_by_id uuid references public.profiles(id) on delete set null,
  add column if not exists declined_at timestamptz,
  add column if not exists closed_at timestamptz;

alter table public.match_threads
  add column if not exists started_at timestamptz not null default now(),
  add column if not exists expires_at timestamptz not null default (now() + interval '21 days'),
  add column if not exists extension_used boolean not null default false,
  add column if not exists extended_until timestamptz,
  add column if not exists answered_questions_count integer not null default 0 check (answered_questions_count >= 0),
  add column if not exists istikhara_paused_until timestamptz,
  add column if not exists closed_at timestamptz,
  add column if not exists closure_reason_code text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'chk_match_threads_extension_once'
  ) then
    alter table public.match_threads
      add constraint chk_match_threads_extension_once
      check (not extension_used or extended_until is not null);
  end if;
end;
$$;

-- Block creating an active/pending proposal if pair is on do_not_match.
create or replace function public.fn_proposals_check_do_not_match()
returns trigger
language plpgsql
as $$
declare
  v_a uuid := least(new.proposer_id, new.recipient_id);
  v_b uuid := greatest(new.proposer_id, new.recipient_id);
  v_blocked boolean;
begin
  if new.status in ('pending_pair', 'awaiting_response', 'active') then
    select exists (
      select 1
        from public.do_not_match d
       where d.seeker_a_id = v_a
         and d.seeker_b_id = v_b
         and (d.expires_at is null or d.expires_at > now())
    ) into v_blocked;

    if v_blocked then
      raise exception 'Pairing is blocked by do_not_match policy'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_proposals_check_do_not_match on public.proposals;
create trigger trg_proposals_check_do_not_match
  before insert or update of proposer_id, recipient_id, status on public.proposals
  for each row
  execute function public.fn_proposals_check_do_not_match();

-- Enforce terminal CLOSED_RESPECTFUL immutability on match_threads.
create or replace function public.fn_match_threads_terminal_guard()
returns trigger
language plpgsql
as $$
begin
  if old.status = 'CLOSED_RESPECTFUL' and new.status is distinct from 'CLOSED_RESPECTFUL' then
    raise exception 'CLOSED_RESPECTFUL is terminal and cannot transition'
      using errcode = '23514';
  end if;
  if old.extension_used = true and new.extended_until is distinct from old.extended_until then
    raise exception 'Only one 7-day extension is permitted per match thread'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_match_threads_terminal_guard on public.match_threads;
create trigger trg_match_threads_terminal_guard
  before update on public.match_threads
  for each row
  execute function public.fn_match_threads_terminal_guard();

-- ===========================================================================
-- 8. GUIDED CONVERSATION SYSTEM (CURATED QUESTION BANK + OPEN ANSWERS)
-- ===========================================================================
create table if not exists public.question_bank (
  id uuid primary key default gen_random_uuid(),
  category text not null
    check (category in ('faith', 'family', 'finances', 'communication', 'living', 'children', 'values', 'other')),
  prompt text not null check (char_length(btrim(prompt)) between 5 and 300),
  applies_to text not null default 'both'
    check (applies_to in ('both', 'male_seeker', 'female_seeker')),
  display_order integer not null default 1 check (display_order >= 1),
  review_status text not null default 'draft'
    check (review_status in ('draft', 'pending_scholar_review', 'approved', 'retired')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_question_bank_active on public.question_bank (is_active, category, display_order);

create table if not exists public.thread_questions (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.match_threads(id) on delete restrict,
  question_id uuid not null references public.question_bank(id) on delete restrict,
  asked_by uuid not null references public.profiles(id) on delete restrict,
  asked_at timestamptz not null default now(),
  day_bucket date not null default ((now() at time zone 'UTC')::date),
  seq_in_thread smallint not null check (seq_in_thread between 1 and 30),
  seq_in_day smallint not null check (seq_in_day between 1 and 3),
  unique (thread_id, question_id),
  unique (thread_id, seq_in_thread),
  unique (thread_id, day_bucket, seq_in_day)
);

create index if not exists idx_thread_questions_thread on public.thread_questions (thread_id, asked_at);

create table if not exists public.thread_answers (
  id uuid primary key default gen_random_uuid(),
  thread_question_id uuid not null references public.thread_questions(id) on delete restrict,
  thread_id uuid not null references public.match_threads(id) on delete restrict,
  responder_id uuid not null references public.profiles(id) on delete restrict,
  body text not null check (char_length(btrim(body)) between 1 and 300),
  -- Fail-closed default: policy engine/scholar sets allowed or redacted server-side.
  moderation_status text not null default 'held_for_review'
    check (moderation_status in ('allowed', 'held_for_review', 'redacted')),
  reason_codes text[] not null default '{}'::text[],
  moderated_by uuid references public.profiles(id) on delete set null,
  moderated_at timestamptz,
  moderation_note text,
  answered_at timestamptz not null default now(),
  unique (thread_question_id, responder_id)
);

create index if not exists idx_thread_answers_thread on public.thread_answers (thread_id, answered_at);

-- Enforce thread window (21d + optional single 7d extension) & open status before asking.
create or replace function public.fn_thread_questions_enforce_limits()
returns trigger
language plpgsql
as $$
declare
  v_status text;
  v_deadline timestamptz;
  v_total_count integer;
  v_day_count integer;
begin
  select t.status, coalesce(t.extended_until, t.expires_at)
    into v_status, v_deadline
    from public.match_threads t
   where t.id = new.thread_id;

  if v_status in ('CLOSED_RESPECTFUL', 'COOLING_OFF_7D') then
    raise exception 'Questions cannot be asked while thread is closed or cooling off'
      using errcode = '23514';
  end if;

  if now() > v_deadline then
    raise exception 'Guided talk period has expired for this thread'
      using errcode = '23514';
  end if;

  select count(*) into v_total_count
    from public.thread_questions
   where thread_id = new.thread_id;

  if v_total_count >= 30 then
    raise exception 'Maximum 30 questions per match reached'
      using errcode = '23514';
  end if;

  select count(*) into v_day_count
    from public.thread_questions
   where thread_id = new.thread_id
     and day_bucket = new.day_bucket;

  if v_day_count >= 3 then
    raise exception 'Maximum 3 questions per day reached'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_thread_questions_enforce_limits on public.thread_questions;
create trigger trg_thread_questions_enforce_limits
  before insert on public.thread_questions
  for each row
  execute function public.fn_thread_questions_enforce_limits();

-- Maintain answered_questions_count when allowed answers are saved/approved.
create or replace function private.refresh_thread_answered_count()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_thread_id uuid := coalesce(new.thread_id, old.thread_id);
  v_count integer;
begin
  select count(distinct tq.id) into v_count
    from public.thread_questions tq
    join public.thread_answers ta on ta.thread_question_id = tq.id
   where tq.thread_id = v_thread_id
     and ta.moderation_status = 'allowed';

  update public.match_threads
     set answered_questions_count = v_count
   where id = v_thread_id;

  return coalesce(new, old);
end;
$$;

revoke all on function private.refresh_thread_answered_count() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function private.refresh_thread_answered_count() from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function private.refresh_thread_answered_count() from authenticated';
  end if;
end;
$$;

drop trigger if exists trg_thread_answers_refresh_count on public.thread_answers;
create trigger trg_thread_answers_refresh_count
  after insert or update of moderation_status or delete on public.thread_answers
  for each row
  execute function private.refresh_thread_answered_count();

-- ===========================================================================
-- 9. MESSAGE MODERATION COLUMNS (fail-closed INSERT policy preserved!)
-- ===========================================================================
alter table public.messages
  add column if not exists policy_decision text
    check (policy_decision is null or policy_decision in ('allow', 'redact', 'hold_for_review')),
  add column if not exists reason_codes text[] not null default '{}'::text[],
  add column if not exists moderated_by uuid references public.profiles(id) on delete set null,
  add column if not exists moderated_at timestamptz,
  add column if not exists moderation_note text,
  add column if not exists redacted_at timestamptz;

create index if not exists idx_messages_held_queue
  on public.messages (moderation_status, created_at)
  where moderation_status = 'held_for_review';

-- ===========================================================================
-- 10. WALI ESCALATIONS, FAMILY MEETINGS & SAFE NOTIFICATIONS
-- ===========================================================================
create table if not exists public.wali_escalations (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.match_threads(id) on delete restrict,
  requested_by uuid not null references public.profiles(id) on delete restrict,
  answered_count_at_request integer not null check (answered_count_at_request >= 0),
  scholar_override boolean not null default false,
  status text not null default 'pending_scholar'
    check (status in ('pending_scholar', 'notified_walis', 'meeting_scheduled', 'resolved', 'cancelled')),
  scholar_reviewed_by uuid references public.profiles(id) on delete set null,
  wali_notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_wali_escalations_thread on public.wali_escalations (thread_id, status);

create or replace function public.fn_wali_escalations_min_answers()
returns trigger
language plpgsql
as $$
declare
  v_answered integer;
  v_role text;
begin
  select answered_questions_count into v_answered
    from public.match_threads where id = new.thread_id;

  select role into v_role
    from public.profiles where id = new.requested_by;

  if not new.scholar_override and coalesce(v_answered, 0) < 10 then
    raise exception 'At least 10 answered guided questions are required before wali escalation'
      using errcode = '23514';
  end if;

  if new.scholar_override and coalesce(v_role, '') not in ('ustadh', 'ustadhah', 'admin') then
    raise exception 'Only scholars or admins may override the 10-question escalation gate'
      using errcode = '42501';
  end if;

  new.answered_count_at_request := coalesce(v_answered, 0);
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_wali_escalations_min_answers on public.wali_escalations;
create trigger trg_wali_escalations_min_answers
  before insert on public.wali_escalations
  for each row
  execute function public.fn_wali_escalations_min_answers();

create table if not exists public.family_meetings (
  id uuid primary key default gen_random_uuid(),
  escalation_id uuid references public.wali_escalations(id) on delete set null,
  thread_id uuid not null references public.match_threads(id) on delete restrict,
  scheduled_at timestamptz not null,
  modality text not null default 'in_person'
    check (modality in ('in_person', 'online')),
  location_label text,
  meeting_link_private text,
  status text not null default 'proposed'
    check (status in ('proposed', 'confirmed', 'completed', 'rescheduled', 'cancelled')),
  supervised_by uuid references public.profiles(id) on delete set null,
  outcome_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_family_meetings_thread on public.family_meetings (thread_id, scheduled_at desc);

create table if not exists public.family_meeting_participants (
  meeting_id uuid not null references public.family_meetings(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  participant_role text not null
    check (participant_role in ('seeker', 'wali', 'ustadh', 'ustadhah', 'admin')),
  rsvp_status text not null default 'invited'
    check (rsvp_status in ('invited', 'accepted', 'declined')),
  primary key (meeting_id, profile_id)
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  category text not null,
  title text not null,
  -- Safe summary only — never include PII or held message text.
  body_safe text not null,
  entity_type text,
  entity_id uuid,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_recipient on public.notifications (recipient_id, read_at, created_at desc);

-- ===========================================================================
-- 11. NIKAH CONFIRMATIONS (mutual + scholar required)
-- ===========================================================================
create table if not exists public.marriage_confirmations (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null unique references public.match_threads(id) on delete restrict,
  proposal_id uuid not null unique references public.proposals(id) on delete restrict,
  proposer_confirmed_at timestamptz,
  recipient_confirmed_at timestamptz,
  proposer_wali_confirmed_at timestamptz,
  recipient_wali_confirmed_at timestamptz,
  scholar_confirmed_by uuid references public.profiles(id) on delete set null,
  scholar_confirmed_at timestamptz,
  nikah_date date,
  status text not null default 'pending_confirmations'
    check (status in ('pending_confirmations', 'confirmed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_marriage_confirmed_mutual check (
    status <> 'confirmed'
    or (
      proposer_confirmed_at is not null
      and recipient_confirmed_at is not null
      and scholar_confirmed_at is not null
    )
  )
);

-- ===========================================================================
-- 12. REPORTS & APPEALS
-- ===========================================================================
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete restrict,
  reported_profile_id uuid references public.profiles(id) on delete set null,
  thread_id uuid references public.match_threads(id) on delete set null,
  message_id uuid references public.messages(id) on delete set null,
  category text not null
    check (category in ('harassment', 'contact_leak', 'misrepresentation', 'wali_issue', 'safety', 'other')),
  details text not null check (char_length(btrim(details)) between 10 and 2000),
  status text not null default 'open'
    check (status in ('open', 'under_review', 'resolved', 'dismissed')),
  assigned_to uuid references public.profiles(id) on delete set null,
  resolution_note text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_reports_status on public.reports (status, created_at desc);

create table if not exists public.report_appeals (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports(id) on delete restrict,
  appellant_id uuid not null references public.profiles(id) on delete restrict,
  reason text not null check (char_length(btrim(reason)) between 10 and 2000),
  status text not null default 'open'
    check (status in ('open', 'under_review', 'upheld', 'overturned')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  resolution_note text,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

-- ===========================================================================
-- 13. PERSISTENT IDEMPOTENCY KEYS
-- ===========================================================================
create table if not exists public.idempotency_keys (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,128}$'),
  actor_id uuid references public.profiles(id) on delete cascade,
  action_type text not null check (char_length(btrim(action_type)) between 2 and 64),
  request_fingerprint text not null check (request_fingerprint ~ '^[0-9a-f]{64}$'),
  status_code integer not null check (status_code between 100 and 599),
  response_body jsonb not null default '{}'::jsonb,
  entity_id uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

create index if not exists idx_idempotency_keys_expires on public.idempotency_keys (expires_at);

-- ===========================================================================
-- 14. ENABLE RLS ON EVERY NEW TABLE
-- ===========================================================================
alter table public.wali_links enable row level security;
alter table public.scholar_assignments enable row level security;
alter table public.interviews enable row level security;
alter table public.course_modules enable row level security;
alter table public.course_lessons enable row level security;
alter table public.course_quiz_questions enable row level security;
alter table public.course_quiz_options enable row level security;
alter table public.course_progress enable row level security;
alter table public.course_quiz_attempts enable row level security;
alter table public.match_recommendations enable row level security;
alter table public.do_not_match enable row level security;
alter table public.question_bank enable row level security;
alter table public.thread_questions enable row level security;
alter table public.thread_answers enable row level security;
alter table public.wali_escalations enable row level security;
alter table public.family_meetings enable row level security;
alter table public.family_meeting_participants enable row level security;
alter table public.notifications enable row level security;
alter table public.marriage_confirmations enable row level security;
alter table public.reports enable row level security;
alter table public.report_appeals enable row level security;
alter table public.idempotency_keys enable row level security;

-- ===========================================================================
-- 15. RLS POLICIES (role-scoped, TO authenticated, USING + WITH CHECK)
-- ===========================================================================

-- Create SQL helpers that reference newly added tables (validated at create time).
create or replace function private.is_meeting_participant(target_meeting_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.family_meeting_participants mp
     where mp.meeting_id = target_meeting_id
       and auth.uid() is not null
       and mp.profile_id = auth.uid()
  );
$$;

create or replace function private.is_assigned_scholar_of(target_seeker_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.scholar_assignments sa
     where sa.seeker_id = target_seeker_id
       and sa.scholar_id = auth.uid()
       and sa.is_active = true
       and auth.uid() is not null
  );
$$;

revoke all on function private.is_meeting_participant(uuid) from public;
revoke all on function private.is_assigned_scholar_of(uuid) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function private.is_meeting_participant(uuid) from anon';
    execute 'revoke all on function private.is_assigned_scholar_of(uuid) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function private.is_meeting_participant(uuid) to authenticated';
    execute 'grant execute on function private.is_assigned_scholar_of(uuid) to authenticated';
  end if;
end;
$$;

-- --- profiles ---
drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self
  on public.profiles
  for insert
  to authenticated
  with check (
    id = (select auth.uid())
    and role = 'seeker'
    and verification_status = 'unverified'
    and identity_verification_status = 'unverified'
    and photo_approved = false
    and wali_id is null
    and assigned_scholar_id is null
  );

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self
  on public.profiles
  for update
  to authenticated
  using (id = (select auth.uid()))
  with check (
    id = (select auth.uid())
    and role = (select private.current_actor_role())
    and verification_status = (select private.current_verification_status())
    and identity_verification_status = (select private.current_identity_verification_status())
    and photo_approved = (select private.current_photo_approved())
    and wali_id is not distinct from (select private.current_wali_id())
    and assigned_scholar_id is not distinct from (select private.current_assigned_scholar_id())
  );

drop policy if exists profiles_update_scholar_admin on public.profiles;
create policy profiles_update_scholar_admin
  on public.profiles
  for update
  to authenticated
  using ((select private.is_scholar_or_admin()))
  with check ((select private.is_scholar_or_admin()));

-- --- wali_links ---
drop policy if exists wali_links_select on public.wali_links;
create policy wali_links_select
  on public.wali_links
  for select
  to authenticated
  using (
    seeker_id = (select auth.uid())
    or wali_id = (select auth.uid())
    or (select private.is_reviewer())
  );

drop policy if exists wali_links_insert_seeker on public.wali_links;
create policy wali_links_insert_seeker
  on public.wali_links
  for insert
  to authenticated
  with check (
    seeker_id = (select auth.uid())
    and status = 'pending_wali'
    and verified_by is null
    and verified_at is null
  );

drop policy if exists wali_links_update_wali on public.wali_links;
create policy wali_links_update_wali
  on public.wali_links
  for update
  to authenticated
  using (wali_id = (select auth.uid()) and status = 'pending_wali')
  with check (wali_id = (select auth.uid()) and status in ('confirmed_by_wali', 'rejected'));

drop policy if exists wali_links_update_scholar on public.wali_links;
create policy wali_links_update_scholar
  on public.wali_links
  for update
  to authenticated
  using ((select private.is_scholar_or_admin()))
  with check ((select private.is_scholar_or_admin()));

-- --- scholar_assignments ---
drop policy if exists scholar_assignments_select on public.scholar_assignments;
create policy scholar_assignments_select
  on public.scholar_assignments
  for select
  to authenticated
  using (
    seeker_id = (select auth.uid())
    or scholar_id = (select auth.uid())
    or (select private.is_reviewer())
  );

drop policy if exists scholar_assignments_write_admin on public.scholar_assignments;
create policy scholar_assignments_write_admin
  on public.scholar_assignments
  for insert
  to authenticated
  with check ((select private.current_actor_role()) = 'admin');

drop policy if exists scholar_assignments_update_admin on public.scholar_assignments;
create policy scholar_assignments_update_admin
  on public.scholar_assignments
  for update
  to authenticated
  using ((select private.current_actor_role()) = 'admin')
  with check ((select private.current_actor_role()) = 'admin');

-- --- interviews ---
drop policy if exists interviews_select on public.interviews;
create policy interviews_select
  on public.interviews
  for select
  to authenticated
  using (
    seeker_id = (select auth.uid())
    or scholar_id = (select auth.uid())
    or (select private.is_reviewer())
  );

drop policy if exists interviews_insert_scholar on public.interviews;
create policy interviews_insert_scholar
  on public.interviews
  for insert
  to authenticated
  with check ((select private.is_scholar_or_admin()));

drop policy if exists interviews_update_scholar on public.interviews;
create policy interviews_update_scholar
  on public.interviews
  for update
  to authenticated
  using (
    scholar_id = (select auth.uid())
    or (select private.current_actor_role()) = 'admin'
  )
  with check (
    scholar_id = (select auth.uid())
    or (select private.current_actor_role()) = 'admin'
  );

-- --- course catalog (read-only for authenticated; quiz options hide is_correct via view) ---
drop policy if exists course_modules_select on public.course_modules;
create policy course_modules_select
  on public.course_modules
  for select
  to authenticated
  using (is_active = true or (select private.is_scholar_or_admin()));

drop policy if exists course_lessons_select on public.course_lessons;
create policy course_lessons_select
  on public.course_lessons
  for select
  to authenticated
  using (is_active = true or (select private.is_scholar_or_admin()));

drop policy if exists course_quiz_questions_select on public.course_quiz_questions;
create policy course_quiz_questions_select
  on public.course_quiz_questions
  for select
  to authenticated
  using (is_active = true or (select private.is_scholar_or_admin()));

drop policy if exists course_quiz_options_select_admin on public.course_quiz_options;
create policy course_quiz_options_select_admin
  on public.course_quiz_options
  for select
  to authenticated
  using ((select private.is_scholar_or_admin()));

-- --- course progress & quiz attempts ---
drop policy if exists course_progress_select on public.course_progress;
create policy course_progress_select
  on public.course_progress
  for select
  to authenticated
  using (
    profile_id = (select auth.uid())
    or (select private.is_wali_of(course_progress.profile_id))
    or (select private.is_reviewer())
  );

drop policy if exists course_progress_insert_self on public.course_progress;
create policy course_progress_insert_self
  on public.course_progress
  for insert
  to authenticated
  with check (profile_id = (select auth.uid()));

drop policy if exists course_progress_update_self on public.course_progress;
create policy course_progress_update_self
  on public.course_progress
  for update
  to authenticated
  using (profile_id = (select auth.uid()))
  with check (profile_id = (select auth.uid()));

drop policy if exists course_quiz_attempts_select on public.course_quiz_attempts;
create policy course_quiz_attempts_select
  on public.course_quiz_attempts
  for select
  to authenticated
  using (
    profile_id = (select auth.uid())
    or (select private.is_reviewer())
  );

-- Quiz grading inserts are performed server-side (service_role) so clients cannot forge passed=true.

-- --- match_recommendations & do_not_match (reviewers/scholars only) ---
drop policy if exists match_recommendations_reviewer_all on public.match_recommendations;
create policy match_recommendations_reviewer_all
  on public.match_recommendations
  for select
  to authenticated
  using ((select private.is_reviewer()));

drop policy if exists match_recommendations_insert_scholar on public.match_recommendations;
create policy match_recommendations_insert_scholar
  on public.match_recommendations
  for insert
  to authenticated
  with check ((select private.is_scholar_or_admin()));

drop policy if exists match_recommendations_update_scholar on public.match_recommendations;
create policy match_recommendations_update_scholar
  on public.match_recommendations
  for update
  to authenticated
  using ((select private.is_scholar_or_admin()))
  with check ((select private.is_scholar_or_admin()));

drop policy if exists do_not_match_select_reviewer on public.do_not_match;
create policy do_not_match_select_reviewer
  on public.do_not_match
  for select
  to authenticated
  using ((select private.is_reviewer()));

drop policy if exists do_not_match_insert_scholar on public.do_not_match;
create policy do_not_match_insert_scholar
  on public.do_not_match
  for insert
  to authenticated
  with check ((select private.is_scholar_or_admin()));

-- --- proposals (write policies) ---
drop policy if exists proposals_insert_scholar on public.proposals;
create policy proposals_insert_scholar
  on public.proposals
  for insert
  to authenticated
  with check ((select private.is_scholar_or_admin()));

drop policy if exists proposals_update_scholar on public.proposals;
create policy proposals_update_scholar
  on public.proposals
  for update
  to authenticated
  using ((select private.is_scholar_or_admin()))
  with check ((select private.is_scholar_or_admin()));

-- --- match_threads (write policies) ---
drop policy if exists match_threads_insert_scholar on public.match_threads;
create policy match_threads_insert_scholar
  on public.match_threads
  for insert
  to authenticated
  with check ((select private.is_scholar_or_admin()));

drop policy if exists match_threads_update_reviewer on public.match_threads;
create policy match_threads_update_reviewer
  on public.match_threads
  for update
  to authenticated
  using ((select private.is_reviewer()))
  with check ((select private.is_reviewer()));

-- --- messages (moderation update policy; INSERT stays fail-closed held_for_review) ---
drop policy if exists messages_update_reviewers on public.messages;
create policy messages_update_reviewers
  on public.messages
  for update
  to authenticated
  using ((select private.is_reviewer()))
  with check ((select private.is_reviewer()));

-- --- question_bank ---
drop policy if exists question_bank_select on public.question_bank;
create policy question_bank_select
  on public.question_bank
  for select
  to authenticated
  using (is_active = true or (select private.is_scholar_or_admin()));

drop policy if exists question_bank_write_admin on public.question_bank;
create policy question_bank_write_admin
  on public.question_bank
  for insert
  to authenticated
  with check ((select private.current_actor_role()) = 'admin');

drop policy if exists question_bank_update_admin on public.question_bank;
create policy question_bank_update_admin
  on public.question_bank
  for update
  to authenticated
  using ((select private.current_actor_role()) = 'admin')
  with check ((select private.current_actor_role()) = 'admin');

-- --- thread_questions ---
drop policy if exists thread_questions_select on public.thread_questions;
create policy thread_questions_select
  on public.thread_questions
  for select
  to authenticated
  using (
    (select private.is_thread_party(thread_questions.thread_id))
    or (select private.is_reviewer())
  );

drop policy if exists thread_questions_insert_party on public.thread_questions;
create policy thread_questions_insert_party
  on public.thread_questions
  for insert
  to authenticated
  with check (
    asked_by = (select auth.uid())
    and (select private.is_thread_party(thread_questions.thread_id))
  );

-- --- thread_answers ---
drop policy if exists thread_answers_select on public.thread_answers;
create policy thread_answers_select
  on public.thread_answers
  for select
  to authenticated
  using (
    (select private.is_reviewer())
    or (
      (select private.is_thread_party(thread_answers.thread_id))
      and (
        moderation_status = 'allowed'
        or responder_id = (select auth.uid())
      )
    )
  );

drop policy if exists thread_answers_insert_party on public.thread_answers;
create policy thread_answers_insert_party
  on public.thread_answers
  for insert
  to authenticated
  with check (
    responder_id = (select auth.uid())
    and moderation_status = 'held_for_review'
    and (select private.is_thread_party(thread_answers.thread_id))
  );

drop policy if exists thread_answers_update_reviewer on public.thread_answers;
create policy thread_answers_update_reviewer
  on public.thread_answers
  for update
  to authenticated
  using ((select private.is_reviewer()))
  with check ((select private.is_reviewer()));

-- --- wali_escalations ---
drop policy if exists wali_escalations_select on public.wali_escalations;
create policy wali_escalations_select
  on public.wali_escalations
  for select
  to authenticated
  using (
    (select private.is_thread_party(wali_escalations.thread_id))
    or (select private.is_thread_wali(wali_escalations.thread_id))
    or (select private.is_reviewer())
  );

drop policy if exists wali_escalations_insert on public.wali_escalations;
create policy wali_escalations_insert
  on public.wali_escalations
  for insert
  to authenticated
  with check (
    requested_by = (select auth.uid())
    and (
      (
        scholar_override = false
        and (select private.is_thread_party(wali_escalations.thread_id))
      )
      or (select private.is_scholar_or_admin())
    )
  );

drop policy if exists wali_escalations_update_scholar on public.wali_escalations;
create policy wali_escalations_update_scholar
  on public.wali_escalations
  for update
  to authenticated
  using ((select private.is_scholar_or_admin()))
  with check ((select private.is_scholar_or_admin()));

-- --- family_meetings & participants ---
drop policy if exists family_meetings_select on public.family_meetings;
create policy family_meetings_select
  on public.family_meetings
  for select
  to authenticated
  using (
    (select private.is_meeting_participant(family_meetings.id))
    or (select private.is_thread_wali(family_meetings.thread_id))
    or (select private.is_thread_party(family_meetings.thread_id))
    or (select private.is_reviewer())
  );

drop policy if exists family_meetings_insert_allowed on public.family_meetings;
create policy family_meetings_insert_allowed
  on public.family_meetings
  for insert
  to authenticated
  with check (
    (select private.is_thread_wali(family_meetings.thread_id))
    or (select private.is_scholar_or_admin())
  );

drop policy if exists family_meetings_update_allowed on public.family_meetings;
create policy family_meetings_update_allowed
  on public.family_meetings
  for update
  to authenticated
  using (
    (select private.is_thread_wali(family_meetings.thread_id))
    or (select private.is_scholar_or_admin())
  )
  with check (
    (select private.is_thread_wali(family_meetings.thread_id))
    or (select private.is_scholar_or_admin())
  );

drop policy if exists family_meeting_participants_select on public.family_meeting_participants;
create policy family_meeting_participants_select
  on public.family_meeting_participants
  for select
  to authenticated
  using (
    profile_id = (select auth.uid())
    or (select private.is_meeting_participant(family_meeting_participants.meeting_id))
    or (select private.is_reviewer())
  );

drop policy if exists family_meeting_participants_update_self on public.family_meeting_participants;
create policy family_meeting_participants_update_self
  on public.family_meeting_participants
  for update
  to authenticated
  using (profile_id = (select auth.uid()))
  with check (profile_id = (select auth.uid()));

-- --- notifications ---
drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own
  on public.notifications
  for select
  to authenticated
  using (recipient_id = (select auth.uid()));

drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own
  on public.notifications
  for update
  to authenticated
  using (recipient_id = (select auth.uid()))
  with check (recipient_id = (select auth.uid()));

-- --- marriage_confirmations ---
drop policy if exists marriage_confirmations_select on public.marriage_confirmations;
create policy marriage_confirmations_select
  on public.marriage_confirmations
  for select
  to authenticated
  using (
    (select private.is_thread_party(marriage_confirmations.thread_id))
    or (select private.is_thread_wali(marriage_confirmations.thread_id))
    or (select private.is_reviewer())
  );

drop policy if exists marriage_confirmations_write_scholar on public.marriage_confirmations;
create policy marriage_confirmations_write_scholar
  on public.marriage_confirmations
  for insert
  to authenticated
  with check ((select private.is_scholar_or_admin()));

drop policy if exists marriage_confirmations_update_scholar on public.marriage_confirmations;
create policy marriage_confirmations_update_scholar
  on public.marriage_confirmations
  for update
  to authenticated
  using ((select private.is_scholar_or_admin()))
  with check ((select private.is_scholar_or_admin()));

-- --- reports & appeals ---
drop policy if exists reports_select on public.reports;
create policy reports_select
  on public.reports
  for select
  to authenticated
  using (
    reporter_id = (select auth.uid())
    or (select private.is_oversight())
    or assigned_to = (select auth.uid())
  );

drop policy if exists reports_insert_self on public.reports;
create policy reports_insert_self
  on public.reports
  for insert
  to authenticated
  with check (
    reporter_id = (select auth.uid())
    and status = 'open'
    and assigned_to is null
  );

drop policy if exists reports_update_oversight on public.reports;
create policy reports_update_oversight
  on public.reports
  for update
  to authenticated
  using ((select private.is_oversight()))
  with check ((select private.is_oversight()));

drop policy if exists report_appeals_select on public.report_appeals;
create policy report_appeals_select
  on public.report_appeals
  for select
  to authenticated
  using (
    appellant_id = (select auth.uid())
    or (select private.is_oversight())
  );

drop policy if exists report_appeals_insert_self on public.report_appeals;
create policy report_appeals_insert_self
  on public.report_appeals
  for insert
  to authenticated
  with check (
    appellant_id = (select auth.uid())
    and status = 'open'
    and reviewed_by is null
  );

drop policy if exists report_appeals_update_oversight on public.report_appeals;
create policy report_appeals_update_oversight
  on public.report_appeals
  for update
  to authenticated
  using ((select private.is_oversight()))
  with check ((select private.is_oversight()));

-- --- idempotency_keys (read own only; server writes via service_role) ---
drop policy if exists idempotency_keys_select_own on public.idempotency_keys;
create policy idempotency_keys_select_own
  on public.idempotency_keys
  for select
  to authenticated
  using (actor_id = (select auth.uid()));

-- ===========================================================================
-- 16. HARDENED PROJECTION VIEWS (security_invoker = true, private helpers)
-- ===========================================================================
create or replace view public.v_wali_ward_overview
with (security_invoker = true) as
select
  w.id as ward_id,
  w.display_alias as ward_alias,
  w.verification_status as ward_verification_status,
  pr.id as proposal_id,
  pr.status as proposal_status,
  pr.expires_at as proposal_expires_at,
  t.id as thread_id,
  t.stage as thread_stage,
  t.status as thread_status,
  t.cooling_off_until,
  t.answered_questions_count
from public.profiles w
left join public.proposals pr
  on w.id in (pr.proposer_id, pr.recipient_id)
left join public.match_threads t
  on t.proposal_id = pr.id
where w.role = 'seeker'
  and w.wali_id = (select auth.uid());

create or replace view public.v_messages_safe
with (security_invoker = true) as
select
  m.id,
  m.thread_id,
  m.sender_id,
  case
    when m.moderation_status = 'allowed' then m.body
    when (select private.current_actor_role()) in ('ustadh', 'ustadhah', 'board', 'admin') then m.body
    else null
  end as visible_body,
  m.moderation_status,
  m.daily_seq,
  m.created_at
from public.messages m;

create or replace view public.v_scholar_review_queue
with (security_invoker = true) as
select
  pr.id as proposal_id,
  prop.display_alias as proposer_alias,
  rec.display_alias as recipient_alias,
  pr.status as proposal_status,
  pr.expires_at,
  pr.pair_ustadh_approved,
  pr.pair_ustadhah_approved,
  t.id as thread_id,
  t.stage as thread_stage,
  t.status as thread_status,
  t.cooling_off_until
from public.proposals pr
join public.profiles prop on prop.id = pr.proposer_id
join public.profiles rec on rec.id = pr.recipient_id
left join public.match_threads t on t.proposal_id = pr.id
where (select private.current_actor_role()) in ('ustadh', 'ustadhah', 'board', 'admin');

create or replace view public.v_board_audit_summary
with (security_invoker = true) as
select
  a.id,
  a.actor_id,
  a.actor_role,
  a.event_type,
  a.entity_id,
  a.reason_code,
  a.metadata,
  a.prev_hash,
  a.event_hash,
  a.created_at
from public.audit_events a
where (select private.current_actor_role()) in ('board', 'admin');

create or replace view public.v_seeker_interviews_safe
with (security_invoker = true) as
select
  i.id,
  i.seeker_id,
  i.scholar_id,
  i.scheduled_at,
  i.modality,
  i.location_label,
  i.status,
  i.outcome,
  i.completed_at,
  i.created_at
from public.interviews i;

create or replace view public.v_course_quiz_options_safe
with (security_invoker = true) as
select
  o.id,
  o.question_id,
  o.option_text,
  o.display_order
from public.course_quiz_options o;

create or replace view public.v_thread_answers_safe
with (security_invoker = true) as
select
  a.id,
  a.thread_question_id,
  a.thread_id,
  a.responder_id,
  case
    when a.moderation_status = 'allowed' then a.body
    when (select private.current_actor_role()) in ('ustadh', 'ustadhah', 'board', 'admin') then a.body
    else null
  end as visible_body,
  a.moderation_status,
  a.answered_at
from public.thread_answers a;

commit;
