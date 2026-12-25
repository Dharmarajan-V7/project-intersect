-- Stage 7: Explicit Postgres table/column grants for Supabase Data API (Postgres 17 defaults)
-- Never grants table access to anon. Revokes pin_hash from authenticated. RLS controls row visibility.

-- 1. Service role (server-side APIs, CSV import, provisioning, rate limiting)
GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- 2. Authenticated role (all row access enforced strictly by RLS policies + guard triggers)
GRANT USAGE ON SCHEMA public TO authenticated;

-- Users: explicitly exclude pin_hash from SELECT
REVOKE ALL ON public.users FROM anon, authenticated;
GRANT SELECT (
  id, auth_user_id, bdm_code, full_name, role, territory, phone,
  joined_date, is_active, created_at, updated_at, pin_updated_at, disabled_at
) ON public.users TO authenticated;
GRANT UPDATE (full_name, phone) ON public.users TO authenticated;

-- Read-only / historical / audit tables for authenticated (RLS scopes rows)
GRANT SELECT ON public.legacy_visits TO authenticated;
GRANT SELECT ON public.tap_events TO authenticated;
GRANT SELECT ON public.v_valid_visits TO authenticated;

-- Operational tables (RLS enforces BDM ownership vs Manager access)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.outlets TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.monthly_billing TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.nfc_tags TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.visits TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.checklist_templates TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.checklist_answers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.actions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.collections TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.orders TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.beat_plans TO authenticated;
GRANT SELECT, UPDATE ON public.app_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.outlet_change_requests TO authenticated;
GRANT SELECT, INSERT ON public.outlet_change_history TO authenticated;

-- Rate-limit table strictly locked to service_role only
REVOKE ALL ON public.pin_login_attempts FROM PUBLIC, anon, authenticated;
