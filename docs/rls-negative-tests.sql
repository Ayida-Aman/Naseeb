-- Find Your Naseeb — Authenticated Multi-User RLS & Invariant Tests (0001-0004)
-- File: docs/rls-negative-tests.sql
--
-- Purpose:
--   Repeatable verification script executed inside BEGIN ... ROLLBACK so zero
--   test rows persist. Run inside Supabase SQL Editor (or psql) on a staging/dev
--   database AFTER applying migrations 0001, 0002, 0003, and 0004.
--
-- Covers all Chunk 2 acceptance checks:
--   1. New Auth user automatically receives a profile via trg_on_auth_user_created.
--   2. Signup metadata cannot grant admin/scholar/verified/wali privileges.
--   3. Seekers cannot self-verify identity or verification_status.
--   4. Seekers cannot self-assign a scholar.
--   5. Male/female scholar assignment restrictions enforced (male->ustadh, female->ustadhah).
--   6. Unauthorized proposal creation is rejected by RLS.
--   7. Seeker cannot access another seeker's private data.
--   8. Wali cannot access unrelated seekers.
--   9. Ordinary users cannot read restricted moderation data (held body, do_not_match, quiz is_correct).
--  10. Users cannot modify or delete audit_events.
--  11. Duplicate idempotency_keys rejected (23505).
--  12. Active cross-column proposal conflict rejected (23505).
--  13. Terminal CLOSED_RESPECTFUL cannot be reversed.
--  14. Single-party confirmation cannot mark Nikah confirmed; unauthorized user cannot confirm.

begin;

do $$
declare
  v_wali_a uuid := '11111111-1111-4111-8111-111111111111';
  v_wali_b uuid := '22222222-2222-4222-8222-222222222222';
  v_wali_unverified uuid := '33333333-3333-4333-8333-333333333333';
  v_seeker_a uuid := '44444444-4444-4444-8444-444444444444';
  v_seeker_b uuid := '55555555-5555-4555-8555-555555555555';
  v_seeker_c uuid := '66666666-6666-4666-8666-666666666666';
  v_ustadh uuid := '77777777-7777-4777-8777-777777777777';
  v_ustadhah uuid := '88888888-8888-4888-8888-888888888888';
  v_new_auth uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  v_prop_1 uuid := '99999999-9999-4999-8999-999999999991';
  v_prop_closed uuid := '99999999-9999-4999-8999-999999999993';
  v_thread_1 uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  v_thread_closed uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
  v_audit_id bigint;
  v_caught boolean;
  v_count integer;
  v_role text;
  v_ver text;
  v_wali uuid;
  v_visible_body text;
begin
  -- Insert minimal auth.users rows so FK + trigger run realistically
  insert into auth.users (id, email, raw_user_meta_data, aud, role)
  values
    (v_wali_a, 'walia@example.test', '{"display_alias":"Wali A"}'::jsonb, 'authenticated', 'authenticated'),
    (v_wali_b, 'walib@example.test', '{"display_alias":"Wali B"}'::jsonb, 'authenticated', 'authenticated'),
    (v_wali_unverified, 'walip@example.test', '{"display_alias":"Wali Pending"}'::jsonb, 'authenticated', 'authenticated'),
    (v_seeker_a, 'a@example.test', '{"display_alias":"Seeker A","gender":"male"}'::jsonb, 'authenticated', 'authenticated'),
    (v_seeker_b, 'b@example.test', '{"display_alias":"Seeker B","gender":"female"}'::jsonb, 'authenticated', 'authenticated'),
    (v_seeker_c, 'c@example.test', '{"display_alias":"Seeker C","gender":"male"}'::jsonb, 'authenticated', 'authenticated'),
    (v_ustadh, 'ustadh@example.test', '{"display_alias":"Ustadh Desk"}'::jsonb, 'authenticated', 'authenticated'),
    (v_ustadhah, 'ustadhah@example.test', '{"display_alias":"Ustadhah Desk"}'::jsonb, 'authenticated', 'authenticated'),
    -- TEST 1 & 2: hostile signup metadata attempting privilege escalation
    (v_new_auth, 'attacker@example.test',
      jsonb_build_object(
        'display_alias', 'Hopeful Seeker',
        'gender', 'female',
        'role', 'admin',
        'verification_status', 'verified',
        'identity_verification_status', 'verified',
        'wali_id', v_wali_a::text
      ),
      'authenticated', 'authenticated');

  -- Verify TEST 1 & 2: profile auto-created as safe unverified seeker with no wali
  select role, verification_status, wali_id
    into v_role, v_ver, v_wali
    from public.profiles
   where id = v_new_auth;
  if v_role is distinct from 'seeker' or v_ver is distinct from 'unverified' or v_wali is not null then
    raise exception 'FAIL TEST 1/2: signup bootstrap leaked privileges (role=%, ver=%, wali=%)', v_role, v_ver, v_wali;
  end if;

  -- Promote test fixtures as postgres (migration owner)
  update public.profiles set role = 'wali', verification_status = 'verified', legal_name = 'Legal Wali A' where id = v_wali_a;
  update public.profiles set role = 'wali', verification_status = 'verified', legal_name = 'Legal Wali B' where id = v_wali_b;
  update public.profiles set role = 'wali', verification_status = 'pending', legal_name = 'Legal Wali P' where id = v_wali_unverified;
  update public.profiles set role = 'ustadh', verification_status = 'verified' where id = v_ustadh;
  update public.profiles set role = 'ustadhah', verification_status = 'verified' where id = v_ustadhah;
  update public.profiles set gender = 'male', verification_status = 'verified', wali_id = v_wali_a, legal_name = 'Private Name A', contact_phone = '+251900000001', photo_url = 'private-a.jpg', photo_approved = false where id = v_seeker_a;
  update public.profiles set gender = 'female', verification_status = 'verified', wali_id = v_wali_b, legal_name = 'Private Name B', contact_phone = '+251900000002', photo_url = 'private-b.jpg', photo_approved = false where id = v_seeker_b;
  update public.profiles set gender = 'male', verification_status = 'verified', wali_id = v_wali_unverified, legal_name = 'Private Name C', contact_phone = '+251900000003', photo_url = 'private-c.jpg', photo_approved = false where id = v_seeker_c;

  -- TEST 5: Male/female scholar assignment enforcement
  v_caught := false;
  begin
    insert into public.scholar_assignments (seeker_id, scholar_id)
    values (v_seeker_a, v_ustadhah);
  exception when check_violation then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 5a: male seeker was allowed assignment to ustadhah';
  end if;

  v_caught := false;
  begin
    insert into public.scholar_assignments (seeker_id, scholar_id)
    values (v_seeker_b, v_ustadh);
  exception when check_violation then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 5b: female seeker was allowed assignment to ustadh';
  end if;

  insert into public.scholar_assignments (seeker_id, scholar_id) values (v_seeker_a, v_ustadh);
  insert into public.scholar_assignments (seeker_id, scholar_id) values (v_seeker_b, v_ustadhah);

  -- Proposal 1 + Thread 1 (active)
  insert into public.proposals (id, proposer_id, recipient_id, status, pair_ustadh_approved, pair_ustadhah_approved, private_decline_reason)
  values (v_prop_1, v_seeker_a, v_seeker_b, 'active', true, true, 'INTERNAL-ONLY-NOTE');

  insert into public.match_threads (id, proposal_id, stage, status)
  values (v_thread_1, v_prop_1, 6, 'PENDING_PAIR_APPROVAL');

  insert into public.messages (thread_id, sender_id, body, moderation_status, daily_seq)
  values
    (v_thread_1, v_seeker_a, 'Allowed respectful greeting', 'allowed', 1),
    (v_thread_1, v_seeker_a, 'SECRET-HELD-CONTENT', 'held_for_review', 2);

  -- Closed proposal/thread fixture for TEST 13 (both A and B have verified walis)
  insert into public.proposals (id, proposer_id, recipient_id, status, pair_ustadh_approved, pair_ustadhah_approved)
  values (v_prop_closed, v_seeker_a, v_seeker_b, 'closed_respectful', true, true);
  insert into public.match_threads (id, proposal_id, stage, status)
  values (v_thread_closed, v_prop_closed, 8, 'CLOSED_RESPECTFUL');

  -- TEST 13: CLOSED_RESPECTFUL cannot be reversed
  v_caught := false;
  begin
    update public.match_threads set status = 'PENDING_PAIR_APPROVAL' where id = v_thread_closed;
  exception when check_violation then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 13: CLOSED_RESPECTFUL was allowed to revert';
  end if;

  -- TEST 14a: Single-party confirmation cannot mark Nikah confirmed
  v_caught := false;
  begin
    insert into public.marriage_confirmations (thread_id, proposal_id, proposer_confirmed_at, status)
    values (v_thread_1, v_prop_1, now(), 'confirmed');
  exception when check_violation then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 14a: single-party Nikah confirmation was accepted';
  end if;

  -- Audit row
  insert into public.audit_events (actor_id, actor_role, event_type, entity_id, reason_code, metadata, prev_hash, event_hash)
  values (
    v_ustadh, 'ustadh', 'TEST_EVENT', v_prop_1, 'RLS_TEST', '{}'::jsonb,
    repeat('0', 64),
    encode(digest('test-rls-event-0004', 'sha256'), 'hex')
  )
  returning id into v_audit_id;

  -- TEST 10: audit_events UPDATE and DELETE blocked
  v_caught := false;
  begin
    update public.audit_events set reason_code = 'TAMPERED' where id = v_audit_id;
  exception when others then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 10a: audit_events UPDATE not blocked';
  end if;

  v_caught := false;
  begin
    delete from public.audit_events where id = v_audit_id;
  exception when others then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 10b: audit_events DELETE not blocked';
  end if;

  -- TEST 11: duplicate idempotency key rejected
  insert into public.idempotency_keys (idempotency_key, actor_id, action_type, request_fingerprint, status_code)
  values ('idem-test-0001', v_ustadh, 'create_proposal', repeat('a', 64), 201);
  v_caught := false;
  begin
    insert into public.idempotency_keys (idempotency_key, actor_id, action_type, request_fingerprint, status_code)
    values ('idem-test-0001', v_ustadh, 'create_proposal', repeat('b', 64), 201);
  exception when unique_violation then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 11: duplicate idempotency_key allowed';
  end if;

  -- TEST 12: Cross-column active proposal conflict rejected (23505)
  v_caught := false;
  begin
    insert into public.proposals (proposer_id, recipient_id, status)
    values (v_seeker_b, v_seeker_c, 'pending_pair');
  exception when unique_violation then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 12: expected 23505 on cross-column active proposal';
  end if;

  -- Switch to authenticated Seeker B
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_seeker_b::text, 'role', 'authenticated')::text, true);

  -- TEST 3: Seeker cannot self-verify identity
  v_caught := false;
  begin
    update public.profiles set identity_verification_status = 'verified' where id = v_seeker_b;
  exception when others then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 3: Seeker B self-verified identity';
  end if;

  -- TEST 4: Seeker cannot self-assign scholar
  v_caught := false;
  begin
    update public.profiles set assigned_scholar_id = v_ustadhah where id = v_seeker_b;
  exception when others then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 4: Seeker B self-assigned scholar';
  end if;

  -- TEST 6: Unauthorized proposal creation rejected by RLS
  v_caught := false;
  begin
    insert into public.proposals (proposer_id, recipient_id, status)
    values (v_seeker_b, v_seeker_c, 'pending_pair');
  exception when others then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 6: Seeker B created a proposal';
  end if;

  -- TEST 7: Seeker B cannot see unrelated Seeker C
  select count(*) into v_count from public.profiles where id = v_seeker_c;
  if v_count <> 0 then
    raise exception 'FAIL TEST 7: Seeker B saw unrelated Seeker C';
  end if;

  -- TEST 9: Held message body, do_not_match, and audit_events hidden
  select m.visible_body into v_visible_body
    from public.v_messages_safe m
   where m.thread_id = v_thread_1 and m.moderation_status = 'held_for_review';
  if v_visible_body is not null then
    raise exception 'FAIL TEST 9a: held message body leaked to Seeker B';
  end if;

  select count(*) into v_count from public.do_not_match;
  if v_count <> 0 then
    raise exception 'FAIL TEST 9b: Seeker B read do_not_match';
  end if;

  select count(*) into v_count from public.course_quiz_options;
  if v_count <> 0 then
    raise exception 'FAIL TEST 9c: Seeker B read raw course_quiz_options (is_correct)';
  end if;

  select count(*) into v_count from public.audit_events;
  if v_count <> 0 then
    raise exception 'FAIL TEST 9d: Seeker B read audit_events';
  end if;

  -- TEST 14b: Seeker B cannot insert Nikah confirmation directly
  v_caught := false;
  begin
    insert into public.marriage_confirmations (thread_id, proposal_id, proposer_confirmed_at, recipient_confirmed_at, scholar_confirmed_at, status)
    values (v_thread_1, v_prop_1, now(), now(), now(), 'confirmed');
  exception when others then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 14b: Seeker B forged Nikah confirmation';
  end if;

  -- Switch to authenticated Wali A
  perform set_config('request.jwt.claims', json_build_object('sub', v_wali_a::text, 'role', 'authenticated')::text, true);

  -- TEST 8: Wali A cannot see unrelated Seeker C or held messages
  select count(*) into v_count from public.profiles where id = v_seeker_c;
  if v_count <> 0 then
    raise exception 'FAIL TEST 8a: Wali A saw unrelated Seeker C';
  end if;
  select count(*) into v_count
    from public.v_messages_safe m
   where m.thread_id = v_thread_1 and m.moderation_status = 'held_for_review';
  if v_count <> 0 then
    raise exception 'FAIL TEST 8b: Wali A saw held_for_review row';
  end if;

  -- Switch to authenticated Ustadh
  perform set_config('request.jwt.claims', json_build_object('sub', v_ustadh::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.v_scholar_review_queue where proposal_id = v_prop_1;
  if v_count <> 1 then
    raise exception 'FAIL: Ustadh could not view review queue proposal';
  end if;

  raise notice 'ALL CHUNK 2 RLS & INVARIANT NEGATIVE TESTS PASSED (transaction will roll back).';
end;
$$;

rollback;
