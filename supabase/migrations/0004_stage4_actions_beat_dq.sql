-- Stage 4: Actions Ownership, Visit Reviews, Change Requests, Audit History, Duplicate Decisions & Safe Merge RPC
-- Never loses visits or billing during a merge. Never invents unknown values.

-- ============================================================================
-- 1. ACTIONS: add owner_party ('bdm' | 'company')
-- ============================================================================
ALTER TABLE public.actions
  ADD COLUMN IF NOT EXISTS owner_party TEXT NOT NULL DEFAULT 'bdm'
    CHECK (owner_party IN ('bdm', 'company'));

CREATE INDEX IF NOT EXISTS idx_actions_company_open
  ON public.actions (owner_party, status, due_date)
  WHERE owner_party = 'company' AND status IN ('open', 'in_progress');

-- ============================================================================
-- 2. VISITS: manager review approval/rejection metadata
-- ============================================================================
ALTER TABLE public.visits
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS review_note TEXT;

-- Also update guard trigger so only managers (or service_role) can set review decision
CREATE OR REPLACE FUNCTION public.enforce_visit_timestamps_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.bdm_id := OLD.bdm_id;
  NEW.outlet_id := OLD.outlet_id;
  NEW.nfc_tag_id := OLD.nfc_tag_id;
  NEW.checkin_method := OLD.checkin_method;
  NEW.started_at := OLD.started_at;
  NEW.visit_date_ist := OLD.visit_date_ist;
  NEW.start_read_counter := OLD.start_read_counter;
  NEW.created_at := OLD.created_at;

  IF OLD.ended_at IS NOT NULL THEN
    NEW.ended_at := OLD.ended_at;
    NEW.duration_seconds := OLD.duration_seconds;
    NEW.status := OLD.status;
  ELSIF NEW.status IN ('completed', 'abandoned') THEN
    NEW.ended_at := now();
    NEW.duration_seconds := GREATEST(0, floor(EXTRACT(EPOCH FROM (NEW.ended_at - OLD.started_at)))::integer);
  ELSE
    NEW.ended_at := NULL;
    NEW.duration_seconds := NULL;
  END IF;

  IF auth.uid() IS NOT NULL AND NOT public.is_manager() THEN
    IF NEW.verification_state IS DISTINCT FROM OLD.verification_state
       AND NEW.verification_state IN ('valid', 'rejected') THEN
      RAISE EXCEPTION 'Only server verification or a manager can mark a visit valid or rejected';
    END IF;
    NEW.reviewed_by := OLD.reviewed_by;
    NEW.reviewed_at := OLD.reviewed_at;
    NEW.review_note := OLD.review_note;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 3. OUTLETS: soft-merge pointer (never hard-delete merged outlets)
-- ============================================================================
ALTER TABLE public.outlets
  ADD COLUMN IF NOT EXISTS merged_into_outlet_id UUID REFERENCES public.outlets(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS merged_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS duplicate_resolution TEXT
    CHECK (duplicate_resolution IS NULL OR duplicate_resolution IN ('kept_separate', 'merged'));

CREATE INDEX IF NOT EXISTS idx_outlets_not_merged
  ON public.outlets (assigned_bdm_id)
  WHERE merged_into_outlet_id IS NULL;

-- ============================================================================
-- 4. OUTLET_CHANGE_REQUESTS (BDM suggests 1 missing phone or shop name; manager approves)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.outlet_change_requests (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id       UUID NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  visit_id        UUID REFERENCES public.visits(id) ON DELETE SET NULL,
  requested_by    UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  field_name      TEXT NOT NULL CHECK (field_name IN ('phone', 'outlet_name')),
  old_value       TEXT,
  proposed_value  TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by     UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at     TIMESTAMPTZ,
  review_note     TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_outlet_change_requests_pending
  ON public.outlet_change_requests (status, created_at DESC);

ALTER TABLE public.outlet_change_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ocr_select ON public.outlet_change_requests;
CREATE POLICY ocr_select ON public.outlet_change_requests
  FOR SELECT USING (public.is_manager() OR requested_by = public.current_app_user_id());

DROP POLICY IF EXISTS ocr_insert_bdm ON public.outlet_change_requests;
CREATE POLICY ocr_insert_bdm ON public.outlet_change_requests
  FOR INSERT WITH CHECK (
    requested_by = public.current_app_user_id()
    AND EXISTS (
      SELECT 1 FROM public.outlets o
      WHERE o.id = outlet_change_requests.outlet_id
        AND o.assigned_bdm_id = public.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS ocr_update_manager ON public.outlet_change_requests;
CREATE POLICY ocr_update_manager ON public.outlet_change_requests
  FOR UPDATE USING (public.is_manager()) WITH CHECK (public.is_manager());

-- ============================================================================
-- 5. OUTLET_CHANGE_HISTORY (immutable audit log of every edit, approval, merge)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.outlet_change_history (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id       UUID NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  change_type     TEXT NOT NULL CHECK (change_type IN (
                    'field_update', 'change_request_approved', 'change_request_rejected',
                    'merge_source', 'merge_target', 'duplicate_kept_separate'
                  )),
  before_data     JSONB,
  after_data      JSONB,
  reason          TEXT,
  changed_by      UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_outlet_change_history_outlet
  ON public.outlet_change_history (outlet_id, created_at DESC);

ALTER TABLE public.outlet_change_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS och_select_manager ON public.outlet_change_history;
CREATE POLICY och_select_manager ON public.outlet_change_history
  FOR SELECT USING (public.is_manager());

DROP POLICY IF EXISTS och_insert_manager ON public.outlet_change_history;
CREATE POLICY och_insert_manager ON public.outlet_change_history
  FOR INSERT WITH CHECK (public.is_manager());

-- ============================================================================
-- 6. SAFE ATOMIC OUTLET MERGE RPC (never loses visits, billing, actions, orders, collections)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.merge_outlets(
  p_keep_id UUID,
  p_merge_id UUID,
  p_manager_id UUID,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_keep public.outlets%ROWTYPE;
  v_merge public.outlets%ROWTYPE;
  v_moved_visits INTEGER := 0;
  v_moved_legacy INTEGER := 0;
  v_moved_actions INTEGER := 0;
  v_moved_collections INTEGER := 0;
  v_moved_orders INTEGER := 0;
  v_merged_billing INTEGER := 0;
  v_keep_has_active_tag BOOLEAN := false;
BEGIN
  IF p_keep_id = p_merge_id THEN
    RAISE EXCEPTION 'Cannot merge an outlet into itself';
  END IF;

  SELECT * INTO v_keep FROM public.outlets WHERE id = p_keep_id FOR UPDATE;
  SELECT * INTO v_merge FROM public.outlets WHERE id = p_merge_id FOR UPDATE;

  IF v_keep.id IS NULL OR v_merge.id IS NULL THEN
    RAISE EXCEPTION 'One or both outlets not found';
  END IF;
  IF v_merge.merged_into_outlet_id IS NOT NULL THEN
    RAISE EXCEPTION 'Source outlet is already merged';
  END IF;

  -- Backfill ONLY genuinely NULL fields on keep from merge (never overwrite non-null!)
  UPDATE public.outlets
  SET outlet_name = COALESCE(outlet_name, v_merge.outlet_name),
      phone = COALESCE(phone, v_merge.phone),
      owner_name = COALESCE(owner_name, v_merge.owner_name),
      latitude = COALESCE(latitude, v_merge.latitude),
      longitude = COALESCE(longitude, v_merge.longitude),
      onboarded_date = COALESCE(onboarded_date, v_merge.onboarded_date),
      duplicate_resolution = 'merged',
      updated_at = now()
  WHERE id = p_keep_id;

  -- Move visits, legacy_visits, actions, collections, orders
  UPDATE public.visits SET outlet_id = p_keep_id WHERE outlet_id = p_merge_id;
  GET DIAGNOSTICS v_moved_visits = ROW_COUNT;

  UPDATE public.legacy_visits SET outlet_id = p_keep_id WHERE outlet_id = p_merge_id;
  GET DIAGNOSTICS v_moved_legacy = ROW_COUNT;

  UPDATE public.actions SET outlet_id = p_keep_id WHERE outlet_id = p_merge_id;
  GET DIAGNOSTICS v_moved_actions = ROW_COUNT;

  UPDATE public.collections SET outlet_id = p_keep_id WHERE outlet_id = p_merge_id;
  GET DIAGNOSTICS v_moved_collections = ROW_COUNT;

  UPDATE public.orders SET outlet_id = p_keep_id WHERE outlet_id = p_merge_id;
  GET DIAGNOSTICS v_moved_orders = ROW_COUNT;

  -- Move non-conflicting beat_plans
  DELETE FROM public.beat_plans bp_old
  WHERE bp_old.outlet_id = p_merge_id
    AND EXISTS (
      SELECT 1 FROM public.beat_plans bp_keep
      WHERE bp_keep.outlet_id = p_keep_id
        AND bp_keep.bdm_id = bp_old.bdm_id
        AND bp_keep.planned_date = bp_old.planned_date
    );
  UPDATE public.beat_plans SET outlet_id = p_keep_id WHERE outlet_id = p_merge_id;

  -- Move NFC tags safely (if keep already has an active tag, deactivate merge's active tag first)
  SELECT EXISTS (
    SELECT 1 FROM public.nfc_tags WHERE outlet_id = p_keep_id AND is_active = true
  ) INTO v_keep_has_active_tag;
  IF v_keep_has_active_tag THEN
    UPDATE public.nfc_tags
    SET is_active = false, revoked_at = now(), outlet_id = p_keep_id
    WHERE outlet_id = p_merge_id AND is_active = true;
  END IF;
  UPDATE public.nfc_tags SET outlet_id = p_keep_id WHERE outlet_id = p_merge_id;

  -- Merge monthly_billing cleanly (SUM units and value_inr on colliding months; never lose rows!)
  INSERT INTO public.monthly_billing (outlet_id, billing_month, units, value_inr)
  SELECT p_keep_id, billing_month, units, value_inr
  FROM public.monthly_billing
  WHERE outlet_id = p_merge_id
  ON CONFLICT (outlet_id, billing_month) DO UPDATE SET
    units = public.monthly_billing.units + EXCLUDED.units,
    value_inr = public.monthly_billing.value_inr + EXCLUDED.value_inr,
    updated_at = now();
  GET DIAGNOSTICS v_merged_billing = ROW_COUNT;

  DELETE FROM public.monthly_billing WHERE outlet_id = p_merge_id;

  -- Soft-close source outlet (preserve full record for audit history)
  UPDATE public.outlets
  SET merged_into_outlet_id = p_keep_id,
      merged_at = now(),
      duplicate_resolution = 'merged',
      status = 'inactive',
      updated_at = now()
  WHERE id = p_merge_id;

  INSERT INTO public.outlet_change_history (outlet_id, change_type, before_data, after_data, reason, changed_by)
  VALUES
    (p_merge_id, 'merge_source', to_jsonb(v_merge), jsonb_build_object('merged_into', p_keep_id), p_note, p_manager_id),
    (p_keep_id, 'merge_target', to_jsonb(v_keep), jsonb_build_object(
      'merged_from', p_merge_id,
      'moved_visits', v_moved_visits,
      'moved_legacy_visits', v_moved_legacy,
      'moved_actions', v_moved_actions,
      'moved_collections', v_moved_collections,
      'moved_orders', v_moved_orders,
      'merged_billing_rows', v_merged_billing
    ), p_note, p_manager_id);

  RETURN jsonb_build_object(
    'kept_id', p_keep_id,
    'merged_id', p_merge_id,
    'moved_visits', v_moved_visits,
    'moved_legacy_visits', v_moved_legacy,
    'moved_actions', v_moved_actions,
    'moved_collections', v_moved_collections,
    'moved_orders', v_moved_orders,
    'merged_billing_rows', v_merged_billing
  );
END;
$$;

REVOKE ALL ON FUNCTION public.merge_outlets(UUID, UUID, UUID, TEXT) FROM anon, authenticated;

-- Allow BDM to delete own planned beat stops when editing weekly planner
DROP POLICY IF EXISTS beat_plans_delete_own ON public.beat_plans;
CREATE POLICY beat_plans_delete_own ON public.beat_plans
  FOR DELETE USING (bdm_id = public.current_app_user_id() OR public.is_manager());
