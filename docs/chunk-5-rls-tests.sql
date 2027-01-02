-- Find Your Naseeb — Chunk 5 RLS & Invariant Negative Tests
-- File: docs/chunk-5-rls-tests.sql
-- Executed inside BEGIN ... ROLLBACK so zero test rows persist.

begin;

do $$
declare
  v_wali uuid := 'c5000000-0000-4000-8000-000000000001';
  v_ustadh uuid := 'c5000000-0000-4000-8000-000000000002';
  v_ustadhah uuid := 'c5000000-0000-4000-8000-000000000003';
  v_admin uuid := 'c5000000-0000-4000-8000-000000000004';
  v_male uuid := 'c5000000-0000-4000-8000-000000000005';
  v_female uuid := 'c5000000-0000-4000-8000-000000000006';
  v_iv uuid;
  v_caught boolean;
  v_count integer;
begin
  insert into auth.users (id, email, raw_user_meta_data, aud, role)
  values
    (v_wali, 'c5.wali@example.test', '{"display_alias":"C5 Wali"}'::jsonb, 'authenticated', 'authenticated'),
    (v_ustadh, 'c5.ustadh@example.test', '{"display_alias":"C5 Ustadh"}'::jsonb, 'authenticated', 'authenticated'),
    (v_ustadhah, 'c5.ustadhah@example.test', '{"display_alias":"C5 Ustadhah"}'::jsonb, 'authenticated', 'authenticated'),
    (v_admin, 'c5.admin@example.test', '{"display_alias":"C5 Admin"}'::jsonb, 'authenticated', 'authenticated'),
    (v_male, 'c5.male@example.test', '{"display_alias":"C5 Male","gender":"male"}'::jsonb, 'authenticated', 'authenticated'),
    (v_female, 'c5.female@example.test', '{"display_alias":"C5 Female","gender":"female"}'::jsonb, 'authenticated', 'authenticated');

  update public.profiles set role = 'wali', verification_status = 'verified' where id = v_wali;
  update public.profiles set role = 'ustadh', verification_status = 'verified' where id = v_ustadh;
  update public.profiles set role = 'ustadhah', verification_status = 'verified' where id = v_ustadhah;
  update public.profiles set role = 'admin', verification_status = 'verified' where id = v_admin;
  update public.profiles set gender = 'male', verification_status = 'verified', wali_id = v_wali, wali_verified_at = now() where id = v_male;
  update public.profiles set gender = 'female', verification_status = 'verified', wali_id = v_wali, wali_verified_at = now() where id = v_female;

  -- TEST 1: Cross-gender scholar assignment blocked
  v_caught := false;
  begin
    insert into public.scholar_assignments (seeker_id, scholar_id) values (v_male, v_ustadhah);
  exception when check_violation then
    v_caught := true;
  end;
  if not v_caught then raise exception 'FAIL C5-1: cross-gender assignment allowed'; end if;

  insert into public.scholar_assignments (seeker_id, scholar_id) values (v_male, v_ustadh);
  insert into public.scholar_assignments (seeker_id, scholar_id) values (v_female, v_ustadhah);

  -- TEST 2: Duplicate active scholar assignment blocked
  v_caught := false;
  begin
    insert into public.scholar_assignments (seeker_id, scholar_id) values (v_male, v_ustadh);
  exception when unique_violation then
    v_caught := true;
  end;
  if not v_caught then raise exception 'FAIL C5-2: duplicate active assignment allowed'; end if;

  -- TEST 3: Cross-gender interview blocked
  v_caught := false;
  begin
    insert into public.interviews (seeker_id, scholar_id, scheduled_at, modality)
    values (v_male, v_ustadhah, now() + interval '2 days', 'online');
  exception when check_violation then
    v_caught := true;
  end;
  if not v_caught then raise exception 'FAIL C5-3: cross-gender interview allowed'; end if;

  -- Valid male interview with private scholar note
  insert into public.interviews (seeker_id, scholar_id, scheduled_at, modality, venue_name, venue_address, scholar_notes)
  values (v_male, v_ustadh, now() + interval '2 days', 'in_person', 'Bole Center', 'Bole Sub-city', 'SUPER-PRIVATE-NOTE')
  returning id into v_iv;

  -- TEST 4: Duplicate active recommendation blocked
  insert into public.match_recommendations (for_seeker_id, candidate_id, status)
  values (v_male, v_female, 'shortlisted');
  v_caught := false;
  begin
    insert into public.match_recommendations (for_seeker_id, candidate_id, status)
    values (v_male, v_female, 'needs_review');
  exception when unique_violation then
    v_caught := true;
  end;
  if not v_caught then raise exception 'FAIL C5-4: duplicate active recommendation allowed'; end if;

  -- TEST 5: do_not_match blocks proposal creation
  insert into public.do_not_match (seeker_a_id, seeker_b_id, reason_category)
  values (least(v_male, v_female), greatest(v_male, v_female), 'admin_hold');
  v_caught := false;
  begin
    insert into public.proposals (proposer_id, recipient_id, status)
    values (v_male, v_female, 'pending_pair');
  exception when check_violation then
    v_caught := true;
  end;
  if not v_caught then raise exception 'FAIL C5-5: do_not_match did not block proposal'; end if;

  -- Switch to authenticated role checks
  perform set_config('role', 'authenticated', true);

  -- TEST 6: Seeker cannot read direct interviews row (private scholar_notes hidden!)
  perform set_config('request.jwt.claim.sub', v_male::text, true);
  select count(*) into v_count from public.interviews where id = v_iv;
  if v_count <> 0 then raise exception 'FAIL C5-6: seeker read direct interviews row'; end if;

  -- TEST 7: Opposite-gender scholar cannot read male interview or male profile directly
  perform set_config('request.jwt.claim.sub', v_ustadhah::text, true);
  select count(*) into v_count from public.interviews where id = v_iv;
  if v_count <> 0 then raise exception 'FAIL C5-7a: ustadhah read male interview'; end if;
  select count(*) into v_count from public.profiles where id = v_male;
  if v_count <> 0 then raise exception 'FAIL C5-7b: ustadhah read male profile directly'; end if;

  -- TEST 8: Admin cannot read direct private interview notes
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  select count(*) into v_count from public.interviews where id = v_iv;
  if v_count <> 0 then raise exception 'FAIL C5-8: admin read direct private interview notes'; end if;

  -- TEST 9: Wali cannot read interviews, match_recommendations, or do_not_match
  perform set_config('request.jwt.claim.sub', v_wali::text, true);
  select count(*) into v_count from public.interviews where id = v_iv;
  if v_count <> 0 then raise exception 'FAIL C5-9a: wali read interview'; end if;
  select count(*) into v_count from public.match_recommendations;
  if v_count <> 0 then raise exception 'FAIL C5-9b: wali read match_recommendations'; end if;
  select count(*) into v_count from public.do_not_match;
  if v_count <> 0 then raise exception 'FAIL C5-9c: wali read do_not_match'; end if;

  -- TEST 10: Assigned scholar CAN read own interview
  perform set_config('request.jwt.claim.sub', v_ustadh::text, true);
  select count(*) into v_count from public.interviews where id = v_iv;
  if v_count <> 1 then raise exception 'FAIL C5-10: assigned ustadh could not read own interview'; end if;

  raise notice 'ALL 10 CHUNK 5 RLS & INVARIANT NEGATIVE TESTS PASSED';
end;
$$;

rollback;
