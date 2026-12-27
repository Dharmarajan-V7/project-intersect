-- Stage 8: Demo Mode isolation columns, trigger, view exclusion, and column grants
-- Strictly marks demo BDM, dummy outlets, dummy NFC tags, and demo visits so they
-- can never pollute real totals, reports, exports, or v_valid_visits.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

ALTER TABLE public.outlets
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

ALTER TABLE public.visits
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

ALTER TABLE public.nfc_tags
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

-- Allow authenticated clients (RLS-scoped) to read users.is_demo (never pin_hash)
GRANT SELECT (is_demo) ON public.users TO authenticated;

-- Enforce at DB level that any visit on a demo outlet or by a demo BDM is always marked is_demo = true
CREATE OR REPLACE FUNCTION public.mark_demo_visit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_outlet_demo boolean := false;
  v_bdm_demo boolean := false;
BEGIN
  SELECT COALESCE(is_demo, false) INTO v_outlet_demo FROM public.outlets WHERE id = NEW.outlet_id;
  SELECT COALESCE(is_demo, false) INTO v_bdm_demo FROM public.users WHERE id = NEW.bdm_id;

  IF v_outlet_demo OR v_bdm_demo THEN
    NEW.is_demo := true;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_demo_visit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_mark_demo_visit ON public.visits;
CREATE TRIGGER trg_mark_demo_visit
  BEFORE INSERT OR UPDATE OF outlet_id, bdm_id ON public.visits
  FOR EACH ROW
  EXECUTE FUNCTION public.mark_demo_visit();

-- Exclude demo visits from the canonical valid-visits reporting view
CREATE OR REPLACE VIEW public.v_valid_visits AS
  SELECT
    id,
    bdm_id,
    outlet_id,
    nfc_tag_id,
    checkin_method,
    started_at,
    visit_date_ist,
    ended_at,
    duration_seconds,
    status,
    purpose,
    notes,
    checkin_lat,
    checkin_lng,
    verification_state,
    visit_outcome
  FROM public.visits
  WHERE status = 'completed'::text
    AND verification_state = 'valid'::text
    AND visit_outcome = 'met'::text
    AND is_demo = false;

GRANT SELECT ON public.v_valid_visits TO authenticated;
