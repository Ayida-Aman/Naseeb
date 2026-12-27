-- Find Your Naseeb — Chunk 2 Row-Level Security & Role-Scoped Projections
-- Migration: 0002_rls_and_projections.sql
--
-- Security invariants:
--   * RLS enabled on every application table.
--   * Views use security_invoker = true (Postgres 15+) so caller RLS always applies.
--   * Cross-role projections omit legal_name, contact_email, contact_phone,
--     private_decline_reason, raw held/redacted message bodies, and unapproved photos.
--
-- Note: Assumes Supabase auth.uid() function in deployed environments.

begin;

-- ---------------------------------------------------------------------------
-- Helper: role lookup for current authenticated actor
-- ---------------------------------------------------------------------------
create or replace function public.current_actor_role()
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

-- ---------------------------------------------------------------------------
-- Enable Row-Level Security on all core tables
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.proposals enable row level security;
alter table public.match_threads enable row level security;
alter table public.messages enable row level security;
alter table public.audit_events enable row level security;

-- ---------------------------------------------------------------------------
-- profiles policies
-- ---------------------------------------------------------------------------
drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self
  on public.profiles
  for select
  using (id = auth.uid());

drop policy if exists profiles_select_wali_ward on public.profiles;
create policy profiles_select_wali_ward
  on public.profiles
  for select
  using (wali_id = auth.uid());

drop policy if exists profiles_select_reviewers on public.profiles;
create policy profiles_select_reviewers
  on public.profiles
  for select
  using (
    public.current_actor_role() in ('ustadh', 'ustadhah', 'board', 'admin')
  );

-- Counterparties inside an active/existing proposal may resolve safe fields via
-- v_seeker_profile_public only; direct table reads still require RLS match.
drop policy if exists profiles_select_proposal_counterparty on public.profiles;
create policy profiles_select_proposal_counterparty
  on public.profiles
  for select
  using (
    exists (
      select 1
        from public.proposals p
       where p.status in ('awaiting_response', 'active', 'closed_respectful')
         and (
           (p.proposer_id = auth.uid() and p.recipient_id = profiles.id)
           or (p.recipient_id = auth.uid() and p.proposer_id = profiles.id)
         )
    )
  );

-- Self updates allowed only for non-privileged fields (enforced server-side + check below).
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self
  on public.profiles
  for update
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and role = (select p.role from public.profiles p where p.id = auth.uid())
    and verification_status = (
      select p.verification_status from public.profiles p where p.id = auth.uid()
    )
    and photo_approved = (
      select p.photo_approved from public.profiles p where p.id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- proposals policies
-- ---------------------------------------------------------------------------
drop policy if exists proposals_select_parties on public.proposals;
create policy proposals_select_parties
  on public.proposals
  for select
  using (
    proposer_id = auth.uid()
    or recipient_id = auth.uid()
  );

drop policy if exists proposals_select_wali on public.proposals;
create policy proposals_select_wali
  on public.proposals
  for select
  using (
    exists (
      select 1
        from public.profiles s
       where s.wali_id = auth.uid()
         and s.id in (proposals.proposer_id, proposals.recipient_id)
    )
  );

drop policy if exists proposals_select_reviewers on public.proposals;
create policy proposals_select_reviewers
  on public.proposals
  for select
  using (
    public.current_actor_role() in ('ustadh', 'ustadhah', 'board', 'admin')
  );

-- ---------------------------------------------------------------------------
-- match_threads policies
-- ---------------------------------------------------------------------------
drop policy if exists match_threads_select_parties on public.match_threads;
create policy match_threads_select_parties
  on public.match_threads
  for select
  using (
    exists (
      select 1
        from public.proposals p
       where p.id = match_threads.proposal_id
         and auth.uid() in (p.proposer_id, p.recipient_id)
    )
  );

drop policy if exists match_threads_select_wali on public.match_threads;
create policy match_threads_select_wali
  on public.match_threads
  for select
  using (
    exists (
      select 1
        from public.proposals p
        join public.profiles s
          on s.id in (p.proposer_id, p.recipient_id)
       where p.id = match_threads.proposal_id
         and s.wali_id = auth.uid()
    )
  );

drop policy if exists match_threads_select_reviewers on public.match_threads;
create policy match_threads_select_reviewers
  on public.match_threads
  for select
  using (
    public.current_actor_role() in ('ustadh', 'ustadhah', 'board', 'admin')
  );

-- ---------------------------------------------------------------------------
-- messages policies
-- ---------------------------------------------------------------------------
-- Seekers see allowed messages in their own thread, plus their own unredacted drafts.
drop policy if exists messages_select_parties on public.messages;
create policy messages_select_parties
  on public.messages
  for select
  using (
    exists (
      select 1
        from public.match_threads t
        join public.proposals p on p.id = t.proposal_id
       where t.id = messages.thread_id
         and auth.uid() in (p.proposer_id, p.recipient_id)
         and (
           messages.moderation_status = 'allowed'
           or messages.sender_id = auth.uid()
         )
    )
  );

drop policy if exists messages_select_wali_allowed on public.messages;
create policy messages_select_wali_allowed
  on public.messages
  for select
  using (
    messages.moderation_status = 'allowed'
    and exists (
      select 1
        from public.match_threads t
        join public.proposals p on p.id = t.proposal_id
        join public.profiles s on s.id in (p.proposer_id, p.recipient_id)
       where t.id = messages.thread_id
         and s.wali_id = auth.uid()
    )
  );

drop policy if exists messages_select_reviewers on public.messages;
create policy messages_select_reviewers
  on public.messages
  for select
  using (
    public.current_actor_role() in ('ustadh', 'ustadhah', 'board', 'admin')
  );

-- Seekers may insert only as themselves into an active thread, fail-closed as held_for_review.
drop policy if exists messages_insert_seeker on public.messages;
create policy messages_insert_seeker
  on public.messages
  for insert
  with check (
    sender_id = auth.uid()
    and moderation_status = 'held_for_review'
    and exists (
      select 1
        from public.match_threads t
        join public.proposals p on p.id = t.proposal_id
       where t.id = messages.thread_id
         and p.status = 'active'
         and t.status <> 'CLOSED_RESPECTFUL'
         and auth.uid() in (p.proposer_id, p.recipient_id)
    )
  );

-- ---------------------------------------------------------------------------
-- audit_events policies (read limited to board & admin; writes server-only)
-- ---------------------------------------------------------------------------
drop policy if exists audit_events_select_oversight on public.audit_events;
create policy audit_events_select_oversight
  on public.audit_events
  for select
  using (public.current_actor_role() in ('board', 'admin'));

-- ---------------------------------------------------------------------------
-- Role-scoped projection views (security_invoker = true)
-- Explicitly exclude legal_name, contact_email, contact_phone,
-- private_decline_reason, and unapproved photo_url.
-- ---------------------------------------------------------------------------

-- Safe public seeker projection (counterparties & general UI).
create or replace view public.v_seeker_profile_public
with (security_invoker = true) as
select
  p.id,
  p.display_alias,
  p.verification_status,
  (p.wali_id is not null) as has_wali,
  case when p.photo_approved then p.photo_url else null end as approved_photo_url,
  p.created_at
from public.profiles p
where p.role = 'seeker';

-- Safe proposal projection — strips private_decline_reason for all cross-role consumers.
create or replace view public.v_proposal_safe
with (security_invoker = true) as
select
  pr.id,
  pr.proposer_id,
  pr.recipient_id,
  pr.status,
  pr.expires_at,
  pr.pair_ustadh_approved,
  pr.pair_ustadhah_approved,
  pr.created_at
from public.proposals pr;

-- Wali ward overview — shows linked ward alias, verification, and thread stage without private PII.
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
  t.cooling_off_until
from public.profiles w
left join public.proposals pr
  on w.id in (pr.proposer_id, pr.recipient_id)
left join public.match_threads t
  on t.proposal_id = pr.id
where w.role = 'seeker'
  and w.wali_id = auth.uid();

-- Safe message projection — never exposes held/redacted body content to non-reviewers.
create or replace view public.v_messages_safe
with (security_invoker = true) as
select
  m.id,
  m.thread_id,
  m.sender_id,
  case
    when m.moderation_status = 'allowed' then m.body
    when public.current_actor_role() in ('ustadh', 'ustadhah', 'board', 'admin') then m.body
    else null
  end as visible_body,
  m.moderation_status,
  m.daily_seq,
  m.created_at
from public.messages m;

-- Scholar review queue projection — aliases & approval flags only (no contact info or legal names).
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
where public.current_actor_role() in ('ustadh', 'ustadhah', 'board', 'admin');

-- Board / Admin audit projection for chain verification.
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
where public.current_actor_role() in ('board', 'admin');

commit;
