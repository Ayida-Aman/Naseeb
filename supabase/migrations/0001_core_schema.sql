-- Find Your Naseeb — Chunk 2 Core Schema & Hard Invariants
-- Migration: 0001_core_schema.sql
--
-- Notes:
--   * No compatibility scores, match percentages, or feed-ranking columns.
--   * Unapplied local migration file; bind profiles.id to auth.users(id) during
--     Supabase environment provisioning when auth is introduced.

begin;

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. profiles
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  role text not null
    check (role in ('seeker', 'wali', 'ustadh', 'ustadhah', 'board', 'admin')),
  display_alias text not null
    check (char_length(btrim(display_alias)) between 2 and 64),
  -- Private fields — MUST NOT be exposed in cross-role views/projections.
  legal_name text,
  contact_email text,
  contact_phone text,
  -- Photo remains private until approved.
  photo_url text,
  photo_approved boolean not null default false,
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'pending', 'verified', 'rejected')),
  wali_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_profiles_not_own_wali check (wali_id is null or wali_id <> id)
);

create index if not exists idx_profiles_role on public.profiles (role);
create index if not exists idx_profiles_wali_id on public.profiles (wali_id)
  where wali_id is not null;

-- Ensure a linked wali_id points to a profile with role = 'wali'.
create or replace function public.fn_profiles_validate_wali()
returns trigger
language plpgsql
as $$
declare
  v_wali_role text;
begin
  if new.wali_id is not null then
    if new.role <> 'seeker' then
      raise exception 'Only seeker profiles may link a wali_id'
        using errcode = '23514';
    end if;

    select p.role
      into v_wali_role
      from public.profiles p
     where p.id = new.wali_id;

    if v_wali_role is distinct from 'wali' then
      raise exception 'Referenced wali_id (%) must have role = wali', new.wali_id
        using errcode = '23514';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_validate_wali on public.profiles;
create trigger trg_profiles_validate_wali
  before insert or update on public.profiles
  for each row
  execute function public.fn_profiles_validate_wali();

-- ---------------------------------------------------------------------------
-- 2. proposals
-- ---------------------------------------------------------------------------
create table if not exists public.proposals (
  id uuid primary key default gen_random_uuid(),
  proposer_id uuid not null references public.profiles(id) on delete restrict,
  recipient_id uuid not null references public.profiles(id) on delete restrict,
  status text not null default 'pending_pair'
    check (
      status in (
        'pending_pair',
        'awaiting_response',
        'active',
        'expired',
        'declined',
        'closed_respectful'
      )
    ),
  expires_at timestamptz not null default (now() + interval '72 hours'),
  pair_ustadh_approved boolean not null default false,
  pair_ustadhah_approved boolean not null default false,
  -- Private — MUST NOT leak to counterparty or wali projections.
  private_decline_reason text,
  created_at timestamptz not null default now(),
  constraint chk_proposals_distinct_parties check (proposer_id <> recipient_id),
  constraint chk_proposals_expiry_after_create check (expires_at > created_at),
  constraint chk_proposals_pair_approval_required check (
    status not in ('awaiting_response', 'active')
    or (pair_ustadh_approved and pair_ustadhah_approved)
  )
);

-- Hard invariant: at most one active proposal per proposer_id and per recipient_id.
create unique index if not exists uidx_proposals_active_proposer
  on public.proposals (proposer_id)
  where status in ('pending_pair', 'awaiting_response', 'active');

create unique index if not exists uidx_proposals_active_recipient
  on public.proposals (recipient_id)
  where status in ('pending_pair', 'awaiting_response', 'active');

-- Validate both parties are seekers and prevent cross-column active duplicates
-- (e.g., seeker A active as proposer in row 1 AND recipient in row 2).
create or replace function public.fn_proposals_enforce_invariants()
returns trigger
language plpgsql
as $$
declare
  v_proposer_role text;
  v_recipient_role text;
  v_conflict_exists boolean;
begin
  select p.role into v_proposer_role
    from public.profiles p
   where p.id = new.proposer_id;

  select p.role into v_recipient_role
    from public.profiles p
   where p.id = new.recipient_id;

  if v_proposer_role is distinct from 'seeker' or v_recipient_role is distinct from 'seeker' then
    raise exception 'Both proposer_id and recipient_id must have role = seeker'
      using errcode = '23514';
  end if;

  if new.status in ('pending_pair', 'awaiting_response', 'active') then
    select exists (
      select 1
        from public.proposals existing
       where existing.id <> new.id
         and existing.status in ('pending_pair', 'awaiting_response', 'active')
         and (
           existing.proposer_id in (new.proposer_id, new.recipient_id)
           or existing.recipient_id in (new.proposer_id, new.recipient_id)
         )
    ) into v_conflict_exists;

    if v_conflict_exists then
      raise exception 'Each seeker may participate in at most one active proposal'
        using errcode = '23505';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_proposals_enforce_invariants on public.proposals;
create trigger trg_proposals_enforce_invariants
  before insert or update of proposer_id, recipient_id, status on public.proposals
  for each row
  execute function public.fn_proposals_enforce_invariants();

-- ---------------------------------------------------------------------------
-- 3. match_threads
-- ---------------------------------------------------------------------------
create table if not exists public.match_threads (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null unique references public.proposals(id) on delete restrict,
  stage smallint not null default 1 check (stage between 1 and 8),
  status text not null default 'PENDING_PAIR_APPROVAL'
    check (
      status in (
        'LOCKED_NO_WALI',
        'PENDING_PAIR_APPROVAL',
        'HELD_FOR_REVIEW',
        'COOLING_OFF_7D',
        'CLOSED_RESPECTFUL'
      )
    ),
  cooling_off_until timestamptz,
  created_at timestamptz not null default now(),
  constraint chk_match_threads_cooling_off check (
    status <> 'COOLING_OFF_7D' or cooling_off_until is not null
  )
);

-- Hard invariant: both parties must have a verified wali_id before a thread exists.
create or replace function public.fn_match_threads_require_verified_walis()
returns trigger
language plpgsql
as $$
declare
  v_proposer_wali_id uuid;
  v_recipient_wali_id uuid;
  v_proposer_wali_ok boolean := false;
  v_recipient_wali_ok boolean := false;
begin
  select prop.wali_id, rec.wali_id
    into v_proposer_wali_id, v_recipient_wali_id
    from public.proposals p
    join public.profiles prop on prop.id = p.proposer_id
    join public.profiles rec on rec.id = p.recipient_id
   where p.id = new.proposal_id;

  if v_proposer_wali_id is null or v_recipient_wali_id is null then
    raise exception 'Both seekers must have a linked wali_id before creating a match thread'
      using errcode = '23514';
  end if;

  select exists (
    select 1
      from public.profiles w
     where w.id = v_proposer_wali_id
       and w.role = 'wali'
       and w.verification_status = 'verified'
  ) into v_proposer_wali_ok;

  select exists (
    select 1
      from public.profiles w
     where w.id = v_recipient_wali_id
       and w.role = 'wali'
       and w.verification_status = 'verified'
  ) into v_recipient_wali_ok;

  if not (v_proposer_wali_ok and v_recipient_wali_ok) then
    raise exception 'Both seekers must have a verified wali before creating a match thread'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_match_threads_require_verified_walis on public.match_threads;
create trigger trg_match_threads_require_verified_walis
  before insert or update of proposal_id on public.match_threads
  for each row
  execute function public.fn_match_threads_require_verified_walis();

-- ---------------------------------------------------------------------------
-- 4. messages
-- ---------------------------------------------------------------------------
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.match_threads(id) on delete restrict,
  sender_id uuid not null references public.profiles(id) on delete restrict,
  body text not null check (char_length(btrim(body)) >= 1),
  -- Fail-closed default: unreviewed messages stay held until moderated.
  moderation_status text not null default 'held_for_review'
    check (moderation_status in ('allowed', 'held_for_review', 'redacted')),
  daily_seq integer not null check (daily_seq >= 1),
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_thread_created
  on public.messages (thread_id, created_at);

create unique index if not exists uidx_messages_daily_seq_utc
  on public.messages (
    thread_id,
    sender_id,
    ((created_at at time zone 'UTC')::date),
    daily_seq
  );

-- ---------------------------------------------------------------------------
-- 5. audit_events (append-only hash-chained ledger)
-- ---------------------------------------------------------------------------
create table if not exists public.audit_events (
  id bigserial primary key,
  actor_id uuid references public.profiles(id) on delete restrict,
  actor_role text not null
    check (actor_role in ('seeker', 'wali', 'ustadh', 'ustadhah', 'board', 'admin', 'system')),
  event_type text not null check (char_length(btrim(event_type)) >= 1),
  entity_id uuid not null,
  reason_code text,
  metadata jsonb not null default '{}'::jsonb,
  prev_hash text not null
    check (prev_hash ~ '^[0-9a-f]{64}$'),
  event_hash text not null unique
    check (event_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_events_entity
  on public.audit_events (entity_id, created_at);

create or replace function public.fn_audit_events_immutable()
returns trigger
language plpgsql
as $$
begin
  raise exception 'audit_events is append-only; % is prohibited', tg_op
    using errcode = '42501';
end;
$$;

drop trigger if exists trg_audit_events_immutable on public.audit_events;
create trigger trg_audit_events_immutable
  before update or delete on public.audit_events
  for each row
  execute function public.fn_audit_events_immutable();

-- Revoke mutation privileges from application roles (Supabase defaults: public, anon, authenticated).
revoke update, delete, truncate on public.audit_events from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke insert, update, delete, truncate on public.audit_events from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke update, delete, truncate on public.audit_events from authenticated';
  end if;
end;
$$;

commit;
