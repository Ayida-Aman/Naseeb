-- Find Your Naseeb — Fix RLS-blocked trigger lookups on knowledge checks & wali links
-- Migration: 0008_trigger_rls_fix.sql
--
-- Root cause found during real interactive browser QA:
--   * POST /api/prepare/knowledge-check failed with HTTP 400 (23514):
--     "Male seekers must select an ustadh for knowledge checks"
--   * Because fn_knowledge_checks_enforce_gender() ran as the invoking seeker
--     (SECURITY INVOKER), public.profiles RLS hid the target scholar row,
--     returning NULL for v_scholar_role.
--
-- Fix:
--   * Move trigger validation functions into non-exposed `private` schema as
--     SECURITY DEFINER with locked `search_path = public, pg_temp`.
--   * Revoke EXECUTE from PUBLIC, anon, and authenticated (trigger-only).
--   * Preserve strict RLS on public.profiles (do NOT loosen SELECT policies).

begin;

create or replace function private.kc_enforce_gender()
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

create or replace function private.wali_links_validate()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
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

revoke all on function private.kc_enforce_gender() from public;
revoke all on function private.wali_links_validate() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function private.kc_enforce_gender() from anon';
    execute 'revoke all on function private.wali_links_validate() from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function private.kc_enforce_gender() from authenticated';
    execute 'revoke all on function private.wali_links_validate() from authenticated';
  end if;
end;
$$;

drop trigger if exists trg_kc_enforce_gender on public.knowledge_check_requests;
create trigger trg_kc_enforce_gender
  before insert or update of seeker_id, preferred_scholar_id, assigned_scholar_id, status
  on public.knowledge_check_requests
  for each row
  execute function private.kc_enforce_gender();

drop trigger if exists trg_wali_links_validate on public.wali_links;
create trigger trg_wali_links_validate
  before insert or update on public.wali_links
  for each row
  execute function private.wali_links_validate();

commit;
