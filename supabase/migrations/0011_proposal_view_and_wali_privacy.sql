-- Find Your Naseeb — Fix v_proposal_safe Missing Consent Columns & Draft Privacy
-- Migration: 0011_proposal_view_and_wali_privacy.sql
--
-- Two real defects caught during end-to-end Chunk 5 browser QA:
--   1. public.v_proposal_safe (created in 0002) lacked proposer_accepted_at and
--      recipient_accepted_at (added in 0004), causing PostgREST queries in
--      fetchAuthorizedSnapshot() to fail silently and return proposals: [].
--   2. public.v_wali_ward_overview (and proposals_select_parties/wali) exposed
--      pending_pair proposals before both Ustadh and Ustadhah approved.
--
-- Fix (additive, zero data loss):
--   * Recreate v_proposal_safe with consent timestamps (still omitting
--     private_decline_reason and scholar_rationale).
--   * Filter v_wali_ward_overview, proposals_select_wali, and
--     proposals_select_parties so pending_pair drafts remain scholar-only until
--     dual-scholar approval promotes them to awaiting_response.

begin;

create or replace view public.v_proposal_safe
with (security_invoker = true) as
select
  p.id,
  p.proposer_id,
  p.recipient_id,
  p.status,
  p.expires_at,
  p.pair_ustadh_approved,
  p.pair_ustadhah_approved,
  p.created_at,
  p.proposer_accepted_at,
  p.recipient_accepted_at
from public.proposals p;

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
 and pr.status in ('awaiting_response', 'active', 'closed_respectful')
left join public.match_threads t
  on t.proposal_id = pr.id
where w.role = 'seeker'
  and w.wali_id = (select auth.uid());

-- Ensure neither seekers nor walis can see pending_pair drafts via direct RLS.
drop policy if exists proposals_select_parties on public.proposals;
create policy proposals_select_parties
  on public.proposals
  for select
  to authenticated
  using (
    (proposer_id = (select auth.uid()) or recipient_id = (select auth.uid()))
    and status in ('awaiting_response', 'active', 'declined', 'closed_respectful', 'expired')
  );

drop policy if exists proposals_select_wali on public.proposals;
create policy proposals_select_wali
  on public.proposals
  for select
  to authenticated
  using (
    status in ('awaiting_response', 'active', 'closed_respectful')
    and (
      (select private.is_wali_of(proposals.proposer_id))
      or (select private.is_wali_of(proposals.recipient_id))
    )
  );

commit;
