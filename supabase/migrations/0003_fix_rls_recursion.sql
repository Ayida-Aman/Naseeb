-- Find Your Naseeb — Fix Mutual RLS Recursion (42P17)
-- Migration: 0003_fix_rls_recursion.sql
--
-- Concrete defect discovered by live read-only smoke check against Supabase:
--   * profiles_select_proposal_counterparty queried public.proposals
--   * proposals_select_wali queried public.profiles
--   * Postgres returned HTTP 500 / 42P17 ("infinite recursion detected in policy")
--     on profiles, proposals, match_threads, messages, and security_invoker views.
--
-- Fix:
--   * Move privileged RLS predicate helpers into a non-exposed `private` schema.
--   * Mark helpers SECURITY DEFINER with locked `search_path = public, pg_temp`.
--   * Revoke EXECUTE from PUBLIC and anon; grant only to authenticated.
--   * Restrict policies with `TO authenticated` and `(select auth.uid())`.

begin;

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

-- 1. Helper: authoritative role of current authenticated user (never user_metadata)
create or replace function private.current_actor_role()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.role
    from public.profiles p
   where p.id = auth.uid();
$$;

-- 2. Helper: verification status & photo_approved lock checks for self-update guard
create or replace function private.current_verification_status()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.verification_status
    from public.profiles p
   where p.id = auth.uid();
$$;

create or replace function private.current_photo_approved()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.photo_approved
    from public.profiles p
   where p.id = auth.uid();
$$;

-- 3. Helper: is auth.uid() the wali linked to target_seeker_id?
create or replace function private.is_wali_of(target_seeker_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.profiles s
     where s.id = target_seeker_id
       and s.wali_id = auth.uid()
       and auth.uid() is not null
  );
$$;

-- 4. Helper: does auth.uid() share a visible proposal with target_profile_id?
create or replace function private.is_counterparty_of(target_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.proposals p
     where auth.uid() is not null
       and p.status in ('awaiting_response', 'active', 'closed_respectful')
       and (
         (p.proposer_id = auth.uid() and p.recipient_id = target_profile_id)
         or (p.recipient_id = auth.uid() and p.proposer_id = target_profile_id)
       )
  );
$$;

-- 5. Helper: is auth.uid() a participant seeker in target_proposal_id?
create or replace function private.is_proposal_party(target_proposal_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.proposals p
     where p.id = target_proposal_id
       and auth.uid() is not null
       and auth.uid() in (p.proposer_id, p.recipient_id)
  );
$$;

-- 6. Helper: is auth.uid() a linked wali for either seeker in target_proposal_id?
create or replace function private.is_proposal_wali(target_proposal_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.proposals p
      join public.profiles s on s.id in (p.proposer_id, p.recipient_id)
     where p.id = target_proposal_id
       and auth.uid() is not null
       and s.wali_id = auth.uid()
  );
$$;

-- Lock down execute privileges on private helper functions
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

-- ---------------------------------------------------------------------------
-- Replace recursive policies on public.profiles
-- ---------------------------------------------------------------------------
drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self
  on public.profiles
  for select
  to authenticated
  using (id = (select auth.uid()));

drop policy if exists profiles_select_wali_ward on public.profiles;
create policy profiles_select_wali_ward
  on public.profiles
  for select
  to authenticated
  using (wali_id = (select auth.uid()));

drop policy if exists profiles_select_reviewers on public.profiles;
create policy profiles_select_reviewers
  on public.profiles
  for select
  to authenticated
  using ((select private.current_actor_role()) in ('ustadh', 'ustadhah', 'board', 'admin'));

drop policy if exists profiles_select_proposal_counterparty on public.profiles;
create policy profiles_select_proposal_counterparty
  on public.profiles
  for select
  to authenticated
  using ((select private.is_counterparty_of(profiles.id)));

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
    and photo_approved = (select private.current_photo_approved())
  );

-- ---------------------------------------------------------------------------
-- Replace recursive policies on public.proposals
-- ---------------------------------------------------------------------------
drop policy if exists proposals_select_parties on public.proposals;
create policy proposals_select_parties
  on public.proposals
  for select
  to authenticated
  using (
    proposer_id = (select auth.uid())
    or recipient_id = (select auth.uid())
  );

drop policy if exists proposals_select_wali on public.proposals;
create policy proposals_select_wali
  on public.proposals
  for select
  to authenticated
  using (
    (select private.is_wali_of(proposals.proposer_id))
    or (select private.is_wali_of(proposals.recipient_id))
  );

drop policy if exists proposals_select_reviewers on public.proposals;
create policy proposals_select_reviewers
  on public.proposals
  for select
  to authenticated
  using ((select private.current_actor_role()) in ('ustadh', 'ustadhah', 'board', 'admin'));

-- ---------------------------------------------------------------------------
-- Replace policies on public.match_threads
-- ---------------------------------------------------------------------------
drop policy if exists match_threads_select_parties on public.match_threads;
create policy match_threads_select_parties
  on public.match_threads
  for select
  to authenticated
  using ((select private.is_proposal_party(match_threads.proposal_id)));

drop policy if exists match_threads_select_wali on public.match_threads;
create policy match_threads_select_wali
  on public.match_threads
  for select
  to authenticated
  using ((select private.is_proposal_wali(match_threads.proposal_id)));

drop policy if exists match_threads_select_reviewers on public.match_threads;
create policy match_threads_select_reviewers
  on public.match_threads
  for select
  to authenticated
  using ((select private.current_actor_role()) in ('ustadh', 'ustadhah', 'board', 'admin'));

-- ---------------------------------------------------------------------------
-- Replace policies on public.messages
-- ---------------------------------------------------------------------------
drop policy if exists messages_select_parties on public.messages;
create policy messages_select_parties
  on public.messages
  for select
  to authenticated
  using (
    exists (
      select 1
        from public.match_threads t
       where t.id = messages.thread_id
         and (select private.is_proposal_party(t.proposal_id))
         and (
           messages.moderation_status = 'allowed'
           or messages.sender_id = (select auth.uid())
         )
    )
  );

drop policy if exists messages_select_wali_allowed on public.messages;
create policy messages_select_wali_allowed
  on public.messages
  for select
  to authenticated
  using (
    messages.moderation_status = 'allowed'
    and exists (
      select 1
        from public.match_threads t
       where t.id = messages.thread_id
         and (select private.is_proposal_wali(t.proposal_id))
    )
  );

drop policy if exists messages_select_reviewers on public.messages;
create policy messages_select_reviewers
  on public.messages
  for select
  to authenticated
  using ((select private.current_actor_role()) in ('ustadh', 'ustadhah', 'board', 'admin'));

drop policy if exists messages_insert_seeker on public.messages;
create policy messages_insert_seeker
  on public.messages
  for insert
  to authenticated
  with check (
    sender_id = (select auth.uid())
    and moderation_status = 'held_for_review'
    and exists (
      select 1
        from public.match_threads t
        join public.proposals p on p.id = t.proposal_id
       where t.id = messages.thread_id
         and p.status = 'active'
         and t.status <> 'CLOSED_RESPECTFUL'
         and (select auth.uid()) in (p.proposer_id, p.recipient_id)
    )
  );

-- ---------------------------------------------------------------------------
-- Replace policy on public.audit_events
-- ---------------------------------------------------------------------------
drop policy if exists audit_events_select_oversight on public.audit_events;
create policy audit_events_select_oversight
  on public.audit_events
  for select
  to authenticated
  using ((select private.current_actor_role()) in ('board', 'admin'));

commit;
