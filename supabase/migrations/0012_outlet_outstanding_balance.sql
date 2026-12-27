-- Stage 12: Per-outlet opening outstanding balance & as-of date
-- Rule:
--   - Balance left = outstanding_opening_inr - SUM(collections where collected_date_ist > outstanding_as_of_date
--     AND status IN ('recorded', 'verified') AND not simulated).
--   - Billing value (monthly_billing.value_inr) is NEVER treated as outstanding.
--   - When outstanding_opening_inr is NULL, the UI shows "Balance not available" (never ₹0).
--   - Only managers (or service_role) can set or change the opening figure; BDMs can only read own outlets.

ALTER TABLE public.outlets
  ADD COLUMN IF NOT EXISTS outstanding_opening_inr NUMERIC(14,2)
    CHECK (outstanding_opening_inr IS NULL OR outstanding_opening_inr >= 0),
  ADD COLUMN IF NOT EXISTS outstanding_as_of_date DATE,
  ADD COLUMN IF NOT EXISTS outstanding_updated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS outstanding_updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE public.outlets
  DROP CONSTRAINT IF EXISTS outlets_outstanding_pair;
ALTER TABLE public.outlets
  ADD CONSTRAINT outlets_outstanding_pair CHECK (
    (outstanding_opening_inr IS NULL) = (outstanding_as_of_date IS NULL)
  );

-- Guard trigger: prevent non-managers (BDMs) from editing opening outstanding fields
-- even though outlets_update RLS allows BDMs to update other fields on their own outlets.
CREATE OR REPLACE FUNCTION public.enforce_outlet_outstanding_manager_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_manager() THEN
    IF NEW.outstanding_opening_inr IS DISTINCT FROM OLD.outstanding_opening_inr
       OR NEW.outstanding_as_of_date IS DISTINCT FROM OLD.outstanding_as_of_date
       OR NEW.outstanding_updated_at IS DISTINCT FROM OLD.outstanding_updated_at
       OR NEW.outstanding_updated_by IS DISTINCT FROM OLD.outstanding_updated_by THEN
      RAISE EXCEPTION 'Only a manager can edit an outlet opening outstanding balance';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_outlet_outstanding_manager_only() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_enforce_outlet_outstanding_manager_only ON public.outlets;
CREATE TRIGGER trg_enforce_outlet_outstanding_manager_only
  BEFORE UPDATE ON public.outlets
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_outlet_outstanding_manager_only();

-- Helpful index for summing collections recorded after an outlet's as-of date
CREATE INDEX IF NOT EXISTS idx_collections_outlet_date_status
  ON public.collections (outlet_id, collected_date_ist)
  WHERE status IN ('recorded', 'verified');
