-- Find Your Naseeb — Chunk 3 Security Advisor Polish
-- Migration: 0005_search_path_hardening.sql
--
-- Additive hardening patch:
--   * Fixes all 10 `function_search_path_mutable` advisor warnings on
--     public.fn_* trigger functions created in 0001 and 0004.
--   * Does NOT modify previously applied migrations (0001-0004).
--   * Does NOT alter platform-managed `public.rls_auto_enable()`
--     (which is a Supabase event trigger already locked to pg_catalog, pg_temp).

begin;

alter function public.fn_audit_events_immutable()
  set search_path = public, pg_temp;

alter function public.fn_match_threads_require_verified_walis()
  set search_path = public, pg_temp;

alter function public.fn_match_threads_terminal_guard()
  set search_path = public, pg_temp;

alter function public.fn_profiles_validate_wali()
  set search_path = public, pg_temp;

alter function public.fn_proposals_check_do_not_match()
  set search_path = public, pg_temp;

alter function public.fn_proposals_enforce_invariants()
  set search_path = public, pg_temp;

alter function public.fn_scholar_assignments_enforce_gender()
  set search_path = public, pg_temp;

alter function public.fn_thread_questions_enforce_limits()
  set search_path = public, pg_temp;

alter function public.fn_wali_escalations_min_answers()
  set search_path = public, pg_temp;

alter function public.fn_wali_links_validate()
  set search_path = public, pg_temp;

commit;
