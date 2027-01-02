-- Find Your Naseeb — Restore Dual-Scholar Review Queue Visibility Safely
-- Migration: 0010_scholar_review_queue_rls_fix.sql
--
-- Root cause caught by docs/rls-negative-tests.sql after 0009:
--   * Tightening profiles_select_reviewers blocked ustadh from reading the
--     female recipient's alias inside v_scholar_review_queue (and vice versa
--     for ustadhah), causing dual-approval review queue rows to vanish.
--
-- Fix (zero weakening of unassigned cross-gender isolation):
--   * Create private.is_in_reviewable_proposal(uuid) (SECURITY DEFINER,
--     locked search_path = public, pg_temp).
--   * Allow ustadh/ustadhah to read opposite-gender seeker profiles ONLY when
--     that seeker is part of a proposal row under scholar review.
--   * Unmatched / unassigned opposite-gender seekers stay hidden from direct
--     cross-gender scholar SELECTs (e.g. C5-7b still returns 0 rows).

begin;

create or replace function private.is_in_reviewable_proposal(target_profile_id uuid)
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
       and p.status in ('pending_pair', 'awaiting_response', 'active')
       and target_profile_id in (p.proposer_id, p.recipient_id)
  );
$$;

revoke all on function private.is_in_reviewable_proposal(uuid) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function private.is_in_reviewable_proposal(uuid) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function private.is_in_reviewable_proposal(uuid) to authenticated';
  end if;
end;
$$;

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
        or (role = 'seeker' and (select private.is_in_reviewable_proposal(profiles.id)))
      )
    )
    or (
      (select private.current_actor_role()) = 'ustadhah'
      and (
        role in ('ustadh', 'ustadhah')
        or (role = 'seeker' and gender = 'female')
        or (role = 'seeker' and (select private.is_in_reviewable_proposal(profiles.id)))
      )
    )
  );

commit;
