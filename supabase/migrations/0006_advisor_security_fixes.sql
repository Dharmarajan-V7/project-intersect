-- Stage 6 (Advisor Fixes): Revoke PUBLIC EXECUTE on service-only SECURITY DEFINER RPCs
-- and pin search_path = public on all helper/trigger functions.

-- 1. Pin search_path on all mutable-search-path functions
ALTER FUNCTION public.get_current_billing_month() SET search_path = public;
ALTER FUNCTION public.guard_user_update() SET search_path = public;
ALTER FUNCTION public.enforce_visit_timestamps_insert() SET search_path = public;
ALTER FUNCTION public.enforce_visit_timestamps_update() SET search_path = public;
ALTER FUNCTION public.set_updated_at() SET search_path = public;
ALTER FUNCTION public.guard_outlet_update() SET search_path = public;
ALTER FUNCTION public.enforce_collection_timestamps() SET search_path = public;
ALTER FUNCTION public.enforce_order_timestamps() SET search_path = public;
ALTER FUNCTION public.enforce_max_5_checklist_items() SET search_path = public;
ALTER FUNCTION public.enforce_max_5_checklist_answers() SET search_path = public;
ALTER FUNCTION public.guard_action_update() SET search_path = public;

-- 2. Revoke default PUBLIC EXECUTE on privileged SECURITY DEFINER RPCs (service_role only)
REVOKE ALL ON FUNCTION public.advance_nfc_tag_counter(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.advance_nfc_tag_counter(UUID, INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.merge_outlets(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.merge_outlets(UUID, UUID, UUID, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.record_pin_login_failure(TEXT, TEXT, INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_pin_login_failure(TEXT, TEXT, INTEGER, INTEGER, INTEGER) TO service_role;

-- 3. Restrict RLS helper functions to authenticated & service_role (never anon/PUBLIC)
REVOKE ALL ON FUNCTION public.current_app_user_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_app_user_id() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_manager() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_manager() TO authenticated, service_role;
