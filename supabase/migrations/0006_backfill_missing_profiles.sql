-- Find Your Naseeb — Backfill Pre-0004 Auth Users Missing public.profiles
-- Migration: 0006_backfill_missing_profiles.sql
--
-- Fixes users who registered in Supabase Auth BEFORE migration 0004 installed
-- trg_on_auth_user_created. Safe & idempotent: only creates default unverified
-- seeker profiles and NEVER trusts role/verification/wali from user_metadata.

begin;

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
)
select
  u.id,
  'seeker',
  case
    when char_length(btrim(left(coalesce(
      u.raw_user_meta_data ->> 'display_alias',
      u.raw_user_meta_data ->> 'display_name',
      split_part(coalesce(u.email, ''), '@', 1),
      'New Seeker'
    ), 64))) >= 2
    then btrim(left(coalesce(
      u.raw_user_meta_data ->> 'display_alias',
      u.raw_user_meta_data ->> 'display_name',
      split_part(coalesce(u.email, ''), '@', 1),
      'New Seeker'
    ), 64))
    else 'New Seeker'
  end,
  u.email,
  case
    when lower(btrim(coalesce(u.raw_user_meta_data ->> 'gender', ''))) in ('male', 'female')
    then lower(btrim(u.raw_user_meta_data ->> 'gender'))
    else null
  end,
  'unverified',
  'unverified',
  false,
  null,
  null
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
on conflict (id) do nothing;

commit;
