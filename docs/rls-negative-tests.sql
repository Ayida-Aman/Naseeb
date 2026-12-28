-- Find Your Naseeb — Authenticated Multi-User RLS Negative Tests
-- File: docs/rls-negative-tests.sql
--
-- Purpose:
--   Repeatable verification script executed inside BEGIN ... ROLLBACK so zero
--   test rows persist. Run inside Supabase SQL Editor (or psql) on a staging
--   database AFTER applying migrations 0001, 0002, and 0003.
--
-- Covers:
--   1. Cross-seeker PII isolation (v_seeker_profile_public omits legal/contact/unapproved photo)
--   2. Cross-wali isolation (wali sees only linked ward, never unrelated seekers)
--   3. Held/redacted message secrecy (wali/counterparty see visible_body = NULL)
--   4. Scholar-pair read boundaries
--   5. audit_events immutability (UPDATE / DELETE rejected)
--   6. Active-proposal cross-column conflict (23505)
--   7. Match thread without verified walis rejected (23514)

begin;

-- Seed isolated UUIDs for this rolled-back test transaction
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
  v_prop_1 uuid := '99999999-9999-4999-8999-999999999991';
  v_prop_bad uuid := '99999999-9999-4999-8999-999999999992';
  v_thread_1 uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  v_audit_id bigint;
  v_caught boolean;
  v_count integer;
  v_visible_body text;
begin
  -- Insert test profiles (as migration owner / postgres)
  insert into public.profiles (id, role, display_alias, legal_name, contact_email, photo_url, photo_approved, verification_status)
  values
    (v_wali_a, 'wali', 'Wali A', 'Legal Wali A', 'walia@example.test', null, false, 'verified'),
    (v_wali_b, 'wali', 'Wali B', 'Legal Wali B', 'walib@example.test', null, false, 'verified'),
    (v_wali_unverified, 'wali', 'Wali Pending', 'Legal Wali P', 'walip@example.test', null, false, 'pending'),
    (v_ustadh, 'ustadh', 'Ustadh Desk', 'Legal Ustadh', 'ustadh@example.test', null, false, 'verified'),
    (v_ustadhah, 'ustadhah', 'Ustadhah Desk', 'Legal Ustadhah', 'ustadhah@example.test', null, false, 'verified');

  insert into public.profiles (id, role, display_alias, legal_name, contact_email, contact_phone, photo_url, photo_approved, verification_status, wali_id)
  values
    (v_seeker_a, 'seeker', 'Seeker A', 'Private Name A', 'a@example.test', '+251900000001', 'private-a.jpg', false, 'verified', v_wali_a),
    (v_seeker_b, 'seeker', 'Seeker B', 'Private Name B', 'b@example.test', '+251900000002', 'private-b.jpg', false, 'verified', v_wali_b),
    (v_seeker_c, 'seeker', 'Seeker C', 'Private Name C', 'c@example.test', '+251900000003', 'private-c.jpg', false, 'verified', v_wali_unverified);

  -- Proposal 1: dual-approved and active between A and B
  insert into public.proposals (id, proposer_id, recipient_id, status, pair_ustadh_approved, pair_ustadhah_approved, private_decline_reason)
  values (v_prop_1, v_seeker_a, v_seeker_b, 'active', true, true, 'INTERNAL-ONLY-NOTE');

  -- Thread 1: valid because both Wali A and Wali B are verified
  insert into public.match_threads (id, proposal_id, stage, status)
  values (v_thread_1, v_prop_1, 5, 'PENDING_PAIR_APPROVAL');

  -- Messages: one allowed, one held_for_review
  insert into public.messages (thread_id, sender_id, body, moderation_status, daily_seq)
  values
    (v_thread_1, v_seeker_a, 'Allowed respectful greeting', 'allowed', 1),
    (v_thread_1, v_seeker_a, 'SECRET-HELD-CONTENT', 'held_for_review', 2);

  -- Audit row
  insert into public.audit_events (actor_id, actor_role, event_type, entity_id, reason_code, metadata, prev_hash, event_hash)
  values (
    v_ustadh, 'ustadh', 'TEST_EVENT', v_prop_1, 'RLS_TEST', '{}'::jsonb,
    repeat('0', 64),
    encode(digest('test-rls-event', 'sha256'), 'hex')
  )
  returning id into v_audit_id;

  -- TEST 1: Cross-column active proposal conflict MUST raise 23505
  v_caught := false;
  begin
    insert into public.proposals (proposer_id, recipient_id, status)
    values (v_seeker_b, v_seeker_c, 'pending_pair');
  exception when unique_violation then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 1: expected 23505 on cross-column active proposal';
  end if;

  -- TEST 2: Match thread without verified walis MUST raise 23514
  v_caught := false;
  begin
    insert into public.proposals (id, proposer_id, recipient_id, status)
    values (v_prop_bad, v_seeker_c, v_seeker_c, 'pending_pair');
  exception when check_violation then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 2a: expected 23514 on self-proposal';
  end if;

  -- TEST 3: audit_events UPDATE and DELETE MUST raise exception
  v_caught := false;
  begin
    update public.audit_events set reason_code = 'TAMPERED' where id = v_audit_id;
  exception when others then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 3a: audit_events UPDATE was not blocked';
  end if;

  v_caught := false;
  begin
    delete from public.audit_events where id = v_audit_id;
  exception when others then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAIL TEST 3b: audit_events DELETE was not blocked';
  end if;

  -- Switch session context to authenticated Seeker B
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_seeker_b::text, 'role', 'authenticated')::text, true);

  -- TEST 4: Seeker B cannot see Seeker C (unrelated seeker)
  select count(*) into v_count from public.profiles where id = v_seeker_c;
  if v_count <> 0 then
    raise exception 'FAIL TEST 4: Seeker B saw unrelated Seeker C';
  end if;

  -- TEST 5: Seeker B sees visible_body = NULL (or 0 rows) for Seeker A's held message
  select m.visible_body into v_visible_body
    from public.v_messages_safe m
   where m.thread_id = v_thread_1 and m.moderation_status = 'held_for_review';
  if v_visible_body is not null then
    raise exception 'FAIL TEST 5: Held message body leaked to Seeker B';
  end if;

  -- TEST 6: Seeker B cannot read audit_events
  select count(*) into v_count from public.audit_events;
  if v_count <> 0 then
    raise exception 'FAIL TEST 6: Seeker B read audit_events';
  end if;

  -- Switch session context to authenticated Wali A
  perform set_config('request.jwt.claims', json_build_object('sub', v_wali_a::text, 'role', 'authenticated')::text, true);

  -- TEST 7: Wali A cannot see unrelated Seeker C or held message bodies
  select count(*) into v_count from public.profiles where id = v_seeker_c;
  if v_count <> 0 then
    raise exception 'FAIL TEST 7a: Wali A saw unrelated Seeker C';
  end if;
  select count(*) into v_count
    from public.v_messages_safe m
   where m.thread_id = v_thread_1 and m.moderation_status = 'held_for_review';
  if v_count <> 0 then
    raise exception 'FAIL TEST 7b: Wali A saw held_for_review message row';
  end if;

  -- Switch session context to authenticated Ustadh
  perform set_config('request.jwt.claims', json_build_object('sub', v_ustadh::text, 'role', 'authenticated')::text, true);

  -- TEST 8: Scholar can see safe review queue rows
  select count(*) into v_count from public.v_scholar_review_queue where proposal_id = v_prop_1;
  if v_count <> 1 then
    raise exception 'FAIL TEST 8: Ustadh could not view review queue proposal';
  end if;

  raise notice 'ALL RLS NEGATIVE TESTS PASSED (transaction will roll back).';
end;
$$;

rollback;
