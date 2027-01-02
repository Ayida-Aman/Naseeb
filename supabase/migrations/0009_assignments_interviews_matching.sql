-- Find Your Naseeb — Chunk 5: Scholar Assignment, Interviews & Explainable Matching
-- Migration: 0009_assignments_interviews_matching.sql
--
-- Additive forward migration on top of 0001-0008.
-- Do NOT modify migrations 0001-0008.
--
-- Security & Architecture Rules:
--   * Zero compatibility percentages, scores, or AI suitability columns.
--   * RLS preserved and tightened (cross-gender scholar & private-note isolation).
--   * Trigger validation functions live in non-exposed `private` schema as
--     SECURITY DEFINER with locked `search_path = public, pg_temp`.
--   * Private interview `scholar_notes` and `rubric_responses` are NEVER exposed
--     to seekers, walis, opposite-gender scholars, or admins via RLS/views.
--   * Configurable `interview_rubric_templates` ships with zero invented
--     religious assessment questions (awaiting qualified scholar review).

begin;

-- ===========================================================================
-- 1. ADDITIVE SCHOLAR METADATA ON public.profiles
-- ===========================================================================
alter table public.profiles
  add column if not exists scholar_bio text,
  add column if not exists scholar_credentials text,
  add column if not exists accepting_assignments boolean not null default true;

-- ===========================================================================
-- 2. EXTEND public.interviews FOR FULL APPROVED-VENUE & SEEKER WORKFLOW
-- ===========================================================================
alter table public.interviews
  add column if not exists venue_name text,
  add column if not exists venue_address text,
  add column if not exists meeting_instructions text,
  add column if not exists seeker_confirmed_at timestamptz,
  add column if not exists seeker_note text,
  add column if not exists reschedule_requested_at timestamptz,
  add column if not exists reschedule_note text,
  add column if not exists cancelled_by uuid references public.profiles(id) on delete set null,
  add column if not exists cancel_reason text,
  add column if not exists follow_up_of uuid references public.interviews(id) on delete set null,
  add column if not exists rubric_responses jsonb not null default '{}'::jsonb;

do $$
declare
  v_con text;
begin
  -- Replace interviews_status_check to allow 'reschedule_requested'
  for v_con in
    select c.conname
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace n on n.oid = t.relnamespace
     where n.nspname = 'public'
       and t.relname = 'interviews'
       and c.contype = 'c'
       and pg_get_constraintdef(c.oid) ilike '%status%'
       and pg_get_constraintdef(c.oid) ilike '%needs_followup%'
  loop
    execute format('alter table public.interviews drop constraint %I', v_con);
  end loop;

  alter table public.interviews
    add constraint interviews_status_check
    check (status in (
      'scheduled',
      'reschedule_requested',
      'completed',
      'cancelled',
      'no_show',
      'needs_followup'
    ));

  if not exists (
    select 1 from pg_constraint where conname = 'chk_interviews_in_person_venue'
  ) then
    alter table public.interviews
      add constraint chk_interviews_in_person_venue
      check (
        modality <> 'in_person'
        or status in ('cancelled', 'no_show')
        or (
          coalesce(char_length(btrim(venue_name)), 0) >= 2
          and coalesce(char_length(btrim(venue_address)), 0) >= 4
        )
        -- Allow pre-existing legacy rows lacking venue columns via location_label fallback
        or coalesce(char_length(btrim(location_label)), 0) >= 2
      );
  end if;
end;
$$;

-- ===========================================================================
-- 3. CONFIGURABLE INTERVIEW RUBRIC TEMPLATES (NO INVENTED RELIGIOUS CRITERIA)
-- ===========================================================================
create table if not exists public.interview_rubric_templates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  description text,
  -- Array of scholar-authored prompt objects: [{ key, label, guidance }]
  prompts jsonb not null default '[]'::jsonb,
  review_status text not null default 'draft'
    check (review_status in ('draft', 'pending_scholar_review', 'approved', 'retired')),
  created_by uuid references public.profiles(id) on delete set null,
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.interview_rubric_templates enable row level security;

drop policy if exists rubric_templates_select_reviewers on public.interview_rubric_templates;
create policy rubric_templates_select_reviewers
  on public.interview_rubric_templates
  for select
  to authenticated
  using ((select private.is_scholar_or_admin()));

drop policy if exists rubric_templates_insert_admin on public.interview_rubric_templates;
create policy rubric_templates_insert_admin
  on public.interview_rubric_templates
  for insert
  to authenticated
  with check ((select private.current_actor_role()) = 'admin');

drop policy if exists rubric_templates_update_admin on public.interview_rubric_templates;
create policy rubric_templates_update_admin
  on public.interview_rubric_templates
  for update
  to authenticated
  using ((select private.current_actor_role()) = 'admin')
  with check ((select private.current_actor_role()) = 'admin');

-- ===========================================================================
-- 4. EXTEND public.match_recommendations (MISSING INFO & REVIEW STATE)
-- ===========================================================================
alter table public.match_recommendations
  add column if not exists missing_info text[] not null default '{}'::text[],
  add column if not exists decided_by uuid references public.profiles(id) on delete set null,
  add column if not exists decided_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

do $$
declare
  v_con text;
begin
  for v_con in
    select c.conname
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace n on n.oid = t.relnamespace
     where n.nspname = 'public'
       and t.relname = 'match_recommendations'
       and c.contype = 'c'
       and pg_get_constraintdef(c.oid) ilike '%status%'
       and pg_get_constraintdef(c.oid) ilike '%shortlisted%'
  loop
    execute format('alter table public.match_recommendations drop constraint %I', v_con);
  end loop;

  alter table public.match_recommendations
    add constraint match_recommendations_status_check
    check (status in ('shortlisted', 'needs_review', 'selected', 'dismissed'));
end;
$$;

create unique index if not exists uidx_match_recommendations_active_pair
  on public.match_recommendations (for_seeker_id, candidate_id)
  where status in ('shortlisted', 'needs_review', 'selected');

-- ===========================================================================
-- 5. HARDENED PRIVATE SECURITY DEFINER TRIGGERS (SAME-GENDER ENFORCEMENT)
-- ===========================================================================
create or replace function private.scholar_assignments_enforce_gender()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_seeker_role text;
  v_seeker_gender text;
  v_scholar_role text;
begin
  select p.role, p.gender into v_seeker_role, v_seeker_gender
    from public.profiles p where p.id = new.seeker_id;
  select p.role into v_scholar_role
    from public.profiles p where p.id = new.scholar_id;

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

create or replace function private.interviews_enforce_same_gender()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_seeker_role text;
  v_seeker_gender text;
  v_scholar_role text;
begin
  select p.role, p.gender into v_seeker_role, v_seeker_gender
    from public.profiles p where p.id = new.seeker_id;
  select p.role into v_scholar_role
    from public.profiles p where p.id = new.scholar_id;

  if v_seeker_role is distinct from 'seeker' then
    raise exception 'interviews.seeker_id must have role = seeker'
      using errcode = '23514';
  end if;
  if v_seeker_gender = 'male' and v_scholar_role is distinct from 'ustadh' then
    raise exception 'Male seeker interviews must be conducted by an ustadh'
      using errcode = '23514';
  end if;
  if v_seeker_gender = 'female' and v_scholar_role is distinct from 'ustadhah' then
    raise exception 'Female seeker interviews must be conducted by an ustadhah'
      using errcode = '23514';
  end if;
  if v_seeker_gender is null then
    raise exception 'Seeker gender must be set before scheduling an interview'
      using errcode = '23514';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.proposals_check_do_not_match()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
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

revoke all on function private.scholar_assignments_enforce_gender() from public;
revoke all on function private.interviews_enforce_same_gender() from public;
revoke all on function private.proposals_check_do_not_match() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function private.scholar_assignments_enforce_gender() from anon';
    execute 'revoke all on function private.interviews_enforce_same_gender() from anon';
    execute 'revoke all on function private.proposals_check_do_not_match() from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function private.scholar_assignments_enforce_gender() from authenticated';
    execute 'revoke all on function private.interviews_enforce_same_gender() from authenticated';
    execute 'revoke all on function private.proposals_check_do_not_match() from authenticated';
  end if;
end;
$$;

drop trigger if exists trg_scholar_assignments_enforce_gender on public.scholar_assignments;
create trigger trg_scholar_assignments_enforce_gender
  before insert or update of seeker_id, scholar_id on public.scholar_assignments
  for each row
  execute function private.scholar_assignments_enforce_gender();

drop trigger if exists trg_interviews_enforce_same_gender on public.interviews;
create trigger trg_interviews_enforce_same_gender
  before insert or update of seeker_id, scholar_id, status on public.interviews
  for each row
  execute function private.interviews_enforce_same_gender();

drop trigger if exists trg_proposals_check_do_not_match on public.proposals;
create trigger trg_proposals_check_do_not_match
  before insert or update of proposer_id, recipient_id, status on public.proposals
  for each row
  execute function private.proposals_check_do_not_match();

-- ===========================================================================
-- 6. TIGHTEN RLS: CROSS-GENDER ISOLATION & PRIVATE INTERVIEW NOTES
-- ===========================================================================

-- interviews: ONLY the assigned scholar can SELECT direct rows (hides scholar_notes
-- & rubric_responses from seekers, walis, opposite-gender scholars, and admins!).
-- Seekers and admins read safe projections via trusted server API routes.
drop policy if exists interviews_select on public.interviews;
create policy interviews_select
  on public.interviews
  for select
  to authenticated
  using (scholar_id = (select auth.uid()));

drop policy if exists interviews_insert_scholar on public.interviews;
create policy interviews_insert_scholar
  on public.interviews
  for insert
  to authenticated
  with check (
    (select private.current_actor_role()) in ('ustadh', 'ustadhah')
    and scholar_id = (select auth.uid())
  );

drop policy if exists interviews_update_scholar on public.interviews;
create policy interviews_update_scholar
  on public.interviews
  for update
  to authenticated
  using (scholar_id = (select auth.uid()))
  with check (scholar_id = (select auth.uid()));

-- profiles: scope scholar direct reads to same-gender seekers + scholar peers + oversight.
-- Admin/board keep full oversight reads. Opposite-gender shortlist evaluation runs
-- strictly through trusted server API routes returning non-PII summaries only.
drop policy if exists profiles_select_reviewers on public.profiles;
create policy profiles_select_reviewers
  on public.profiles
  for select
  to authenticated
  using (
    (select private.current_actor_role()) in ('admin', 'board')
    or (
      (select private.current_actor_role()) = 'ustadh'
      and (
        role in ('ustadh', 'ustadhah')
        or (role = 'seeker' and gender = 'male')
      )
    )
    or (
      (select private.current_actor_role()) = 'ustadhah'
      and (
        role in ('ustadh', 'ustadhah')
        or (role = 'seeker' and gender = 'female')
      )
    )
  );

-- match_recommendations & do_not_match: restrict to ustadh / ustadhah / admin.
drop policy if exists match_recommendations_reviewer_all on public.match_recommendations;
create policy match_recommendations_reviewer_all
  on public.match_recommendations
  for select
  to authenticated
  using ((select private.is_scholar_or_admin()));

drop policy if exists do_not_match_select_reviewer on public.do_not_match;
create policy do_not_match_select_reviewer
  on public.do_not_match
  for select
  to authenticated
  using ((select private.is_scholar_or_admin()));

-- ===========================================================================
-- 7. SAFE PROJECTION VIEWS (NO PRIVATE NOTES OR RUBRIC RESPONSES)
-- ===========================================================================
drop view if exists public.v_seeker_interviews_safe;
create view public.v_seeker_interviews_safe
with (security_invoker = true) as
select
  i.id,
  i.seeker_id,
  i.scholar_id,
  i.scheduled_at,
  i.modality,
  i.location_label,
  i.venue_name,
  i.venue_address,
  i.meeting_instructions,
  i.status,
  i.outcome,
  i.seeker_confirmed_at,
  i.seeker_note,
  i.reschedule_requested_at,
  i.reschedule_note,
  i.follow_up_of,
  i.completed_at,
  i.created_at
from public.interviews i;

drop view if exists public.v_interviews_oversight;
create view public.v_interviews_oversight
with (security_invoker = true) as
select
  i.id,
  i.seeker_id,
  i.scholar_id,
  i.scheduled_at,
  i.modality,
  i.venue_name,
  i.status,
  i.outcome,
  i.follow_up_of,
  i.completed_at,
  i.created_at,
  i.updated_at
from public.interviews i
where (select private.current_actor_role()) in ('admin', 'board');

commit;
