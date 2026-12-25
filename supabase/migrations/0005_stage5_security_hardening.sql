-- Stage 5: Red-Team Security Hardening Migration
-- Fixes:
-- 1. Atomic PIN rate-limit failure counter RPC (prevents parallel brute-force race)
-- 2. Partial unique index preventing duplicate concurrent open visits on double taps
-- 3. Restrict closing company-owned actions to managers at DB level

-- ============================================================================
-- 1. ATOMIC PIN FAILURE RECORDING RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.record_pin_login_failure(
  p_bdm_code TEXT,
  p_client_ip TEXT,
  p_max_attempts INTEGER DEFAULT 5,
  p_window_minutes INTEGER DEFAULT 15,
  p_lockout_minutes INTEGER DEFAULT 15
)
RETURNS TABLE (
  failed_count INTEGER,
  locked_until TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_row public.pin_login_attempts%ROWTYPE;
BEGIN
  INSERT INTO public.pin_login_attempts (bdm_code, client_ip, failed_count, first_failed_at, last_failed_at, locked_until)
  VALUES (p_bdm_code, p_client_ip, 1, v_now, v_now, NULL)
  ON CONFLICT (bdm_code, client_ip) DO UPDATE SET
    failed_count = CASE
      WHEN (v_now - public.pin_login_attempts.first_failed_at) > make_interval(mins => p_window_minutes)
        OR (public.pin_login_attempts.locked_until IS NOT NULL AND public.pin_login_attempts.locked_until <= v_now)
      THEN 1
      ELSE public.pin_login_attempts.failed_count + 1
    END,
    first_failed_at = CASE
      WHEN (v_now - public.pin_login_attempts.first_failed_at) > make_interval(mins => p_window_minutes)
        OR (public.pin_login_attempts.locked_until IS NOT NULL AND public.pin_login_attempts.locked_until <= v_now)
      THEN v_now
      ELSE public.pin_login_attempts.first_failed_at
    END,
    last_failed_at = v_now,
    locked_until = CASE
      WHEN (
        CASE
          WHEN (v_now - public.pin_login_attempts.first_failed_at) > make_interval(mins => p_window_minutes)
            OR (public.pin_login_attempts.locked_until IS NOT NULL AND public.pin_login_attempts.locked_until <= v_now)
          THEN 1
          ELSE public.pin_login_attempts.failed_count + 1
        END
      ) >= p_max_attempts
      THEN v_now + make_interval(mins => p_lockout_minutes)
      ELSE NULL
    END
  RETURNING * INTO v_row;

  RETURN QUERY SELECT v_row.failed_count, v_row.locked_until;
END;
$$;

REVOKE ALL ON FUNCTION public.record_pin_login_failure(TEXT, TEXT, INTEGER, INTEGER, INTEGER) FROM anon, authenticated;

-- ============================================================================
-- 2. PREVENT TWO CONCURRENT OPEN VISITS (double-tap race on distinct counters)
-- ============================================================================
CREATE UNIQUE INDEX IF NOT EXISTS idx_visits_one_open_per_bdm_outlet
  ON public.visits (bdm_id, outlet_id)
  WHERE status = 'in_progress' AND ended_at IS NULL;

-- ============================================================================
-- 3. PREVENT BDMs FROM CLOSING COMPANY-OWNED ACTIONS
-- ============================================================================
CREATE OR REPLACE FUNCTION public.guard_action_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_manager() THEN
    IF OLD.owner_party = 'company' AND NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Only a manager can change status of a company-owned action';
    END IF;
    IF NEW.owner_party IS DISTINCT FROM OLD.owner_party THEN
      RAISE EXCEPTION 'Only a manager can reassign action owner party';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_actions_guard_update ON public.actions;
CREATE TRIGGER trg_actions_guard_update
  BEFORE UPDATE ON public.actions
  FOR EACH ROW EXECUTE FUNCTION public.guard_action_update();
