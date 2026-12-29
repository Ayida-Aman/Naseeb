-- Find Your Naseeb — Chunk 4: Stage 2 Three-Path Preparation & Verification
-- Migration: 0007_three_path_prepare.sql
--
-- Additive migration on top of 0001-0006.
-- Replaces the planned in-house course/quiz workflow with the Three-Path system:
--   * Path 1: Manual certificate upload & scholar/admin review (private Storage)
--   * Path 2: External learning options (e.g. Zad Academy, no partnership implied)
--   * Path 3: Scholar-led knowledge check (in-person default, approved venue,
--             same-gender assignment, cancel/reschedule, scholar-chosen reassessment)
--
-- Existing course_* tables from 0004 are intentionally LEFT UNTOUCHED / DORMANT
-- (no destructive DROP TABLE operations).
--
-- Security invariants:
--   * Certificate approvals and knowledge-check pass/fail are NEVER automatic.
--   * Private Storage bucket `prep-certificates` (public = false, 10MB, PDF/images).
--   * All functions set explicit `search_path = public, pg_temp`.
--   * All RLS policies use `TO authenticated` + `(select auth.uid())`.
--   * All UPDATE policies declare both USING and WITH CHECK.

begin;

-- ===========================================================================
-- 1. MINIMAL ADDITIVE COLUMNS ON public.profiles
-- ===========================================================================
alter table public.profiles
  add column if not exists preparation_method text
    check (preparation_method is null or preparation_method in ('certificate', 'knowledge_check')),
  add column if not exists preparation_verified_at timestamptz,
  -- Scholar service-area discovery (public-safe neighborhood/area tags only;
  -- NEVER store private residential addresses here).
  add column if not exists service_areas text[] not null default '{}'::text[],
  add column if not exists accepting_knowledge_checks boolean not null default true;

create index if not exists idx_profiles_scholar_service_areas
  on public.profiles using gin (service_areas)
  where role in ('ustadh', 'ustadhah') and accepting_knowledge_checks = true;

-- Protect new preparation governance fields inside private.protect_profile_privileged_fields()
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
       or new.preparation_method is distinct from old.preparation_method
       or new.preparation_verified_at is distinct from old.preparation_verified_at
       or new.interview_completed_at is distinct from old.interview_completed_at
       or new.ready_for_match_at is distinct from old.ready_for_match_at
    then
      raise exception 'Only scholars or admins may modify privileged profile fields'
        using errcode = '42501';
    end if;
  elsif v_actor_role in ('ustadh', 'ustadhah') then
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

-- ===========================================================================
-- 2. PATH 1: public.preparation_submissions (Certificate Upload & Review)
-- ===========================================================================
create table if not exists public.preparation_submissions (
  id uuid primary key default gen_random_uuid(),
  seeker_id uuid not null references public.profiles(id) on delete cascade,
  institution_name text not null check (char_length(btrim(institution_name)) between 2 and 120),
  course_name text not null check (char_length(btrim(course_name)) between 2 and 160),
  certificate_number text check (certificate_number is null or char_length(btrim(certificate_number)) between 1 and 80),
  issued_date date not null check (issued_date <= current_date),
  storage_bucket text not null default 'prep-certificates'
    check (storage_bucket = 'prep-certificates'),
  storage_path text not null unique
    check (char_length(btrim(storage_path)) between 5 and 300),
  mime_type text not null
    check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  file_size_bytes integer not null check (file_size_bytes between 1 and 10485760),
  status text not null default 'pending_review'
    check (status in ('pending_review', 'approved', 'rejected', 'superseded')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_prep_submission_reject_reason check (
    status <> 'rejected'
    or (review_reason is not null and char_length(btrim(review_reason)) >= 3)
  ),
  constraint chk_prep_submission_reviewed_fields check (
    status not in ('approved', 'rejected')
    or (reviewed_by is not null and reviewed_at is not null)
  )
);

-- At most one active pending certificate submission per seeker.
create unique index if not exists uidx_prep_submissions_pending_seeker
  on public.preparation_submissions (seeker_id)
  where status = 'pending_review';

create index if not exists idx_prep_submissions_status
  on public.preparation_submissions (status, created_at desc);

create index if not exists idx_prep_submissions_seeker
  on public.preparation_submissions (seeker_id, created_at desc);

create or replace function public.fn_prep_submissions_touch_updated()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_prep_submissions_touch_updated on public.preparation_submissions;
create trigger trg_prep_submissions_touch_updated
  before update on public.preparation_submissions
  for each row
  execute function public.fn_prep_submissions_touch_updated();

-- ===========================================================================
-- 3. PATH 3: public.knowledge_check_requests (In-person default + Approved Venue)
-- ===========================================================================
create table if not exists public.knowledge_check_requests (
  id uuid primary key default gen_random_uuid(),
  seeker_id uuid not null references public.profiles(id) on delete cascade,
  selection_mode text not null default 'nearest'
    check (selection_mode in ('nearest', 'selected', 'assign_for_me')),
  preferred_scholar_id uuid references public.profiles(id) on delete set null,
  assigned_scholar_id uuid references public.profiles(id) on delete set null,
  seeker_neighborhood text,
  seeker_note text check (seeker_note is null or char_length(seeker_note) <= 500),
  -- In-person is the official default; online and phone are optional alternatives.
  modality text not null default 'in_person'
    check (modality in ('in_person', 'online', 'phone')),
  scheduled_at timestamptz,
  -- Approved public/community meeting venue ONLY — never private residential addresses.
  venue_name text check (venue_name is null or char_length(venue_name) <= 160),
  venue_address text check (venue_address is null or char_length(venue_address) <= 240),
  meeting_instructions text check (meeting_instructions is null or char_length(meeting_instructions) <= 600),
  status text not null default 'requested'
    check (status in ('requested', 'scheduled', 'reschedule_requested', 'passed', 'failed', 'cancelled')),
  reschedule_reason text check (reschedule_reason is null or char_length(reschedule_reason) <= 400),
  cancellation_reason text check (cancellation_reason is null or char_length(cancellation_reason) <= 400),
  cancelled_by uuid references public.profiles(id) on delete set null,
  cancelled_at timestamptz,
  -- Outcome fields (authorized scholar/admin ONLY)
  feedback text check (feedback is null or char_length(feedback) <= 1000),
  scholar_private_notes text check (scholar_private_notes is null or char_length(scholar_private_notes) <= 1500),
  assessed_by uuid references public.profiles(id) on delete set null,
  assessed_at timestamptz,
  -- Scholar-chosen per case (NO universal default waiting period).
  reassessment_allowed_after timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_kc_distinct_preferred check (preferred_scholar_id is null or preferred_scholar_id <> seeker_id),
  constraint chk_kc_distinct_assigned check (assigned_scholar_id is null or assigned_scholar_id <> seeker_id),
  constraint chk_kc_in_person_venue check (
    status <> 'scheduled'
    or modality <> 'in_person'
    or (
      scheduled_at is not null
      and venue_name is not null and char_length(btrim(venue_name)) >= 2
      and venue_address is not null and char_length(btrim(venue_address)) >= 4
    )
  ),
  constraint chk_kc_assessed_fields check (
    status not in ('passed', 'failed')
    or (assessed_by is not null and assessed_at is not null)
  )
);

-- At most one active (open) knowledge check request per seeker.
create unique index if not exists uidx_kc_active_seeker
  on public.knowledge_check_requests (seeker_id)
  where status in ('requested', 'scheduled', 'reschedule_requested');

create index if not exists idx_kc_assigned_status
  on public.knowledge_check_requests (assigned_scholar_id, status, scheduled_at);

create index if not exists idx_kc_seeker_created
  on public.knowledge_check_requests (seeker_id, created_at desc);

-- Enforce same-gender scholar assignment (male -> ustadh, female -> ustadhah).
create or replace function public.fn_knowledge_checks_enforce_gender()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_seeker_role text;
  v_seeker_gender text;
  v_scholar_role text;
begin
  select p.role, p.gender
    into v_seeker_role, v_seeker_gender
    from public.profiles p
   where p.id = new.seeker_id;

  if v_seeker_role is distinct from 'seeker' then
    raise exception 'knowledge_check_requests.seeker_id must have role = seeker'
      using errcode = '23514';
  end if;

  if new.preferred_scholar_id is not null then
    select p.role into v_scholar_role
      from public.profiles p
     where p.id = new.preferred_scholar_id;
    if v_seeker_gender is null then
      raise exception 'Seeker gender must be set before selecting a scholar'
        using errcode = '23514';
    end if;
    if v_seeker_gender = 'male' and v_scholar_role is distinct from 'ustadh' then
      raise exception 'Male seekers must select an ustadh for knowledge checks'
        using errcode = '23514';
    end if;
    if v_seeker_gender = 'female' and v_scholar_role is distinct from 'ustadhah' then
      raise exception 'Female seekers must select an ustadhah for knowledge checks'
        using errcode = '23514';
    end if;
  end if;

  if new.assigned_scholar_id is not null then
    select p.role into v_scholar_role
      from public.profiles p
     where p.id = new.assigned_scholar_id;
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
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_kc_enforce_gender on public.knowledge_check_requests;
create trigger trg_kc_enforce_gender
  before insert or update of seeker_id, preferred_scholar_id, assigned_scholar_id, status
  on public.knowledge_check_requests
  for each row
  execute function public.fn_knowledge_checks_enforce_gender();

-- ===========================================================================
-- 4. ENABLE RLS & DEFINE STRICT ROLE-SCOPED POLICIES
-- ===========================================================================
alter table public.preparation_submissions enable row level security;
alter table public.knowledge_check_requests enable row level security;

-- preparation_submissions: seekers can read/insert own pending row only; never approve/reject.
drop policy if exists prep_submissions_select on public.preparation_submissions;
create policy prep_submissions_select
  on public.preparation_submissions
  for select
  to authenticated
  using (
    seeker_id = (select auth.uid())
    or (select private.is_reviewer())
  );

drop policy if exists prep_submissions_insert_self on public.preparation_submissions;
create policy prep_submissions_insert_self
  on public.preparation_submissions
  for insert
  to authenticated
  with check (
    seeker_id = (select auth.uid())
    and status = 'pending_review'
    and reviewed_by is null
    and reviewed_at is null
    and review_reason is null
  );

drop policy if exists prep_submissions_update_scholar on public.preparation_submissions;
create policy prep_submissions_update_scholar
  on public.preparation_submissions
  for update
  to authenticated
  using ((select private.is_scholar_or_admin()))
  with check ((select private.is_scholar_or_admin()));

-- knowledge_check_requests: seekers insert own requested row; never self-pass/self-assign.
drop policy if exists kc_requests_select on public.knowledge_check_requests;
create policy kc_requests_select
  on public.knowledge_check_requests
  for select
  to authenticated
  using (
    seeker_id = (select auth.uid())
    or assigned_scholar_id = (select auth.uid())
    or preferred_scholar_id = (select auth.uid())
    or (select private.is_reviewer())
  );

drop policy if exists kc_requests_insert_self on public.knowledge_check_requests;
create policy kc_requests_insert_self
  on public.knowledge_check_requests
  for insert
  to authenticated
  with check (
    seeker_id = (select auth.uid())
    and status = 'requested'
    and assigned_scholar_id is null
    and assessed_by is null
    and assessed_at is null
    and feedback is null
    and scholar_private_notes is null
  );

drop policy if exists kc_requests_update_scholar on public.knowledge_check_requests;
create policy kc_requests_update_scholar
  on public.knowledge_check_requests
  for update
  to authenticated
  using ((select private.is_scholar_or_admin()))
  with check ((select private.is_scholar_or_admin()));

-- ===========================================================================
-- 5. SAFE PROJECTION VIEWS (security_invoker = true)
-- ===========================================================================
-- Excludes scholar_private_notes from seeker reads.
create or replace view public.v_knowledge_checks_safe
with (security_invoker = true) as
select
  kc.id,
  kc.seeker_id,
  kc.selection_mode,
  kc.preferred_scholar_id,
  kc.assigned_scholar_id,
  kc.seeker_neighborhood,
  kc.seeker_note,
  kc.modality,
  kc.scheduled_at,
  kc.venue_name,
  kc.venue_address,
  kc.meeting_instructions,
  kc.status,
  kc.reschedule_reason,
  kc.cancellation_reason,
  kc.cancelled_at,
  kc.feedback,
  kc.assessed_at,
  kc.reassessment_allowed_after,
  kc.created_at,
  kc.updated_at
from public.knowledge_check_requests kc;

-- Safe public-to-seekers scholar directory (display alias, role, service areas ONLY).
create or replace view public.v_available_scholars_safe
with (security_invoker = true) as
select
  p.id,
  p.role,
  p.display_alias,
  p.neighborhood,
  p.service_areas,
  p.city,
  p.verification_status,
  p.accepting_knowledge_checks
from public.profiles p
where p.role in ('ustadh', 'ustadhah')
  and p.verification_status = 'verified'
  and p.accepting_knowledge_checks = true;

-- ===========================================================================
-- 6. PRIVATE SUPABASE STORAGE BUCKET & STRICT OBJECT POLICIES
-- ===========================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'prep-certificates',
  'prep-certificates',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Seekers may upload ONLY into their own `<auth.uid()>/...` prefix.
drop policy if exists prep_certs_insert_own on storage.objects;
create policy prep_certs_insert_own
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'prep-certificates'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Seekers read own files; authorized reviewers (ustadh/ustadhah/board/admin) read for review.
drop policy if exists prep_certs_select_authorized on storage.objects;
create policy prep_certs_select_authorized
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'prep-certificates'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (select private.is_reviewer())
    )
  );

commit;
