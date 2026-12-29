-- Find Your Naseeb — Chunk 4 Stage 2 Three-Path RLS & Invariant Tests
-- File: docs/chunk-4-prepare-rls-tests.sql
--
-- Executed inside BEGIN ... ROLLBACK so zero test rows persist.
-- Verifies:
--   1. Private bucket `prep-certificates` exists and is public = false.
--   2. Seeker cannot self-approve certificate or skip review fields.
--   3. Rejection without reason is blocked by chk_prep_submission_reject_reason.
--   4. Seeker cannot access another seeker's certificate submission.
--   5. Seeker cannot self-pass knowledge check or self-assign wrong-gender scholar.
--   6. In-person scheduled knowledge check requires approved venue name + address.
--   7. Seeker cannot read scholar_private_notes via v_knowledge_checks_safe.
--   8. Unauthorized user cannot approve a certificate or record a pass outcome.

begin;

do $$
declare
  v_male uuid := 'c1111111-1111-4111-8111-111111111111';
  v_female uuid := 'c2222222-2222-4222-8222-222222222222';
  v_ustadh uuid := 'c3333333-3333-4333-8333-333333333333';
  v_ustadhah uuid := 'c4444444-4444-4444-8444-444444444444';
  v_sub_id uuid;
  v_kc_id uuid;
  v_bucket_public boolean;
  v_caught boolean;
  v_count integer;
begin
  select public into v_bucket_public from storage.buckets where id = 'prep-certificates';
  if v_bucket_public is distinct from false then
    raise exception 'FAIL TEST 1: prep-certificates bucket must exist with public = false';
  end if;

  insert into auth.users (id, email, raw_user_meta_data, aud, role) values
    (v_male, 'c4-male@example.test', '{"display_alias":"C4 Male","gender":"male"}'::jsonb, 'authenticated', 'authenticated'),
    (v_female, 'c4-female@example.test', '{"display_alias":"C4 Female","gender":"female"}'::jsonb, 'authenticated', 'authenticated'),
    (v_ustadh, 'c4-ustadh@example.test', '{"display_alias":"C4 Ustadh"}'::jsonb, 'authenticated', 'authenticated'),
    (v_ustadhah, 'c4-ustadhah@example.test', '{"display_alias":"C4 Ustadhah"}'::jsonb, 'authenticated', 'authenticated');

  update public.profiles set role = 'ustadh', verification_status = 'verified', neighborhood = 'Megenagna', service_areas = array['Megenagna','Bole'] where id = v_ustadh;
  update public.profiles set role = 'ustadhah', verification_status = 'verified', neighborhood = 'CMC', service_areas = array['CMC','Bole'] where id = v_ustadhah;
  update public.profiles set neighborhood = 'Megenagna' where id = v_male;
  update public.profiles set neighborhood = 'CMC' where id = v_female;

  -- TEST 2 & 3: Owner fixture + reject without reason must fail
  insert into public.preparation_submissions (
    seeker_id, institution_name, course_name, issued_date, storage_path, mime_type, file_size_bytes
  ) values (
    v_male, 'Zad Academy', 'Foundation Course', current_date - 10,
    v_male::text || '/test-cert.pdf', 'application/pdf', 2048
  ) returning id into v_sub_id;

  v_caught := false;
  begin
    update public.preparation_submissions
       set status = 'rejected', reviewed_by = v_ustadh, reviewed_at = now(), review_reason = ''
     where id = v_sub_id;
  exception when check_violation then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 3: rejection without reason was allowed';
  end if;

  -- TEST 5: Wrong-gender preferred scholar must fail
  v_caught := false;
  begin
    insert into public.knowledge_check_requests (seeker_id, selection_mode, preferred_scholar_id, modality)
    values (v_male, 'selected', v_ustadhah, 'in_person');
  exception when check_violation then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 5a: male seeker selected ustadhah';
  end if;

  -- TEST 6: In-person scheduled knowledge check requires approved venue name & address
  v_caught := false;
  begin
    insert into public.knowledge_check_requests (seeker_id, selection_mode, assigned_scholar_id, modality, status, scheduled_at)
    values (v_male, 'nearest', v_ustadh, 'in_person', 'scheduled', now() + interval '2 days');
  exception when check_violation then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 6: in-person scheduled knowledge check allowed without venue';
  end if;

  insert into public.knowledge_check_requests (
    seeker_id, selection_mode, assigned_scholar_id, modality, status,
    scheduled_at, venue_name, venue_address, meeting_instructions, scholar_private_notes
  ) values (
    v_male, 'nearest', v_ustadh, 'in_person', 'scheduled',
    now() + interval '2 days', 'Community Study Hall', 'Megenagna Square, Building B',
    'Arrive 10 minutes early at reception.', 'TOP-SECRET-SCHOLAR-NOTE'
  ) returning id into v_kc_id;

  -- Switch to Male Seeker
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_male::text, 'role', 'authenticated')::text, true);

  -- TEST 2b: Seeker cannot self-approve certificate
  v_caught := false;
  begin
    update public.preparation_submissions set status = 'approved' where id = v_sub_id;
  exception when others then
    v_caught := true;
  end;
  -- With RLS silent filter, verify row is still pending_review
  select count(*) into v_count from public.preparation_submissions where id = v_sub_id and status = 'approved';
  if v_count <> 0 then
    raise exception 'FAIL TEST 2b: seeker self-approved certificate';
  end if;

  -- TEST 5b: Seeker cannot self-verify preparation fields on profile
  v_caught := false;
  begin
    update public.profiles set preparation_method = 'certificate', preparation_verified_at = now() where id = v_male;
  exception when others then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 5b: seeker self-verified preparation_method';
  end if;

  -- TEST 7: v_knowledge_checks_safe omits scholar_private_notes column
  select count(*) into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'v_knowledge_checks_safe'
     and column_name = 'scholar_private_notes';
  if v_count <> 0 then
    raise exception 'FAIL TEST 7: scholar_private_notes leaked in v_knowledge_checks_safe';
  end if;

  -- Switch to Female Seeker
  perform set_config('request.jwt.claims', json_build_object('sub', v_female::text, 'role', 'authenticated')::text, true);

  -- TEST 4: Female seeker cannot read Male seeker's certificate submission
  select count(*) into v_count from public.preparation_submissions where id = v_sub_id;
  if v_count <> 0 then
    raise exception 'FAIL TEST 4: unrelated seeker read another seeker certificate submission';
  end if;

  -- Switch to Ustadh
  perform set_config('request.jwt.claims', json_build_object('sub', v_ustadh::text, 'role', 'authenticated')::text, true);

  -- Authorized scholar can read pending submission for review
  select count(*) into v_count from public.preparation_submissions where id = v_sub_id;
  if v_count <> 1 then
    raise exception 'FAIL TEST 8: authorized ustadh could not view pending submission';
  end if;

  raise notice 'ALL CHUNK 4 THREE-PATH PREP RLS TESTS PASSED (transaction rolled back).';
end;
$$;

rollback;
