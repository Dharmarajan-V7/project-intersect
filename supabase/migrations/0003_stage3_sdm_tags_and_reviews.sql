-- Stage 3: NTAG 424 DNA SDM Verification, Threshold Settings, Tap Audit, Couldn't Meet & Offline Review
-- Timezone: Asia/Kolkata. Never uses Web NFC API; server verifies AN12196 signed links.

-- ============================================================================
-- 1. APP_SETTINGS (manager-configurable thresholds: 10 min, 200 m)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.app_settings (
  id                  SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  min_visit_minutes   INTEGER NOT NULL DEFAULT 10 CHECK (min_visit_minutes BETWEEN 1 AND 120),
  max_distance_meters INTEGER NOT NULL DEFAULT 200 CHECK (max_distance_meters BETWEEN 10 AND 5000),
  updated_by          UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.app_settings (id, min_visit_minutes, max_distance_meters)
VALUES (1, 10, 200)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS app_settings_select ON public.app_settings;
CREATE POLICY app_settings_select ON public.app_settings
  FOR SELECT USING (public.current_app_user_id() IS NOT NULL);

DROP POLICY IF EXISTS app_settings_manager_write ON public.app_settings;
CREATE POLICY app_settings_manager_write ON public.app_settings
  FOR UPDATE USING (public.is_manager())
  WITH CHECK (public.is_manager());

-- ============================================================================
-- 2. NFC_TAGS: NTAG 424 DNA UID, monotonic SDMReadCtr, installation GPS
-- ============================================================================
ALTER TABLE public.nfc_tags
  ADD COLUMN IF NOT EXISTS uid_hex TEXT,
  ADD COLUMN IF NOT EXISTS key_version SMALLINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS last_read_counter INTEGER NOT NULL DEFAULT -1 CHECK (last_read_counter >= -1),
  ADD COLUMN IF NOT EXISTS installed_lat NUMERIC(9,6) CHECK (installed_lat IS NULL OR installed_lat BETWEEN -90 AND 90),
  ADD COLUMN IF NOT EXISTS installed_lng NUMERIC(9,6) CHECK (installed_lng IS NULL OR installed_lng BETWEEN -180 AND 180),
  ADD COLUMN IF NOT EXISTS installed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_tapped_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_nfc_tags_uid_hex_unique
  ON public.nfc_tags (upper(uid_hex))
  WHERE uid_hex IS NOT NULL;

-- Atomic counter advance (prevents concurrent replay races)
CREATE OR REPLACE FUNCTION public.advance_nfc_tag_counter(
  p_tag_id UUID,
  p_new_counter INTEGER
)
RETURNS TABLE (
  id UUID,
  outlet_id UUID,
  tag_code TEXT,
  uid_hex TEXT,
  is_active BOOLEAN,
  installed_lat NUMERIC,
  installed_lng NUMERIC,
  last_read_counter INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  UPDATE public.nfc_tags t
  SET last_read_counter = p_new_counter,
      last_tapped_at = now(),
      updated_at = now()
  WHERE t.id = p_tag_id
    AND t.is_active = true
    AND p_new_counter > t.last_read_counter
  RETURNING t.id, t.outlet_id, t.tag_code, t.uid_hex, t.is_active,
            t.installed_lat, t.installed_lng, t.last_read_counter;
END;
$$;

REVOKE ALL ON FUNCTION public.advance_nfc_tag_counter(UUID, INTEGER) FROM anon, authenticated;

-- ============================================================================
-- 3. VISITS: verification classification, tap counters, GPS distances, couldn't meet
-- ============================================================================
ALTER TABLE public.visits
  ADD COLUMN IF NOT EXISTS start_read_counter INTEGER,
  ADD COLUMN IF NOT EXISTS end_read_counter INTEGER,
  ADD COLUMN IF NOT EXISTS end_nfc_tag_id UUID REFERENCES public.nfc_tags(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS start_distance_m INTEGER CHECK (start_distance_m IS NULL OR start_distance_m >= 0),
  ADD COLUMN IF NOT EXISTS end_lat NUMERIC(9,6) CHECK (end_lat IS NULL OR end_lat BETWEEN -90 AND 90),
  ADD COLUMN IF NOT EXISTS end_lng NUMERIC(9,6) CHECK (end_lng IS NULL OR end_lng BETWEEN -180 AND 180),
  ADD COLUMN IF NOT EXISTS end_distance_m INTEGER CHECK (end_distance_m IS NULL OR end_distance_m >= 0),
  ADD COLUMN IF NOT EXISTS verification_state TEXT NOT NULL DEFAULT 'in_progress'
    CHECK (verification_state IN ('in_progress', 'valid', 'needs_review', 'rejected')),
  ADD COLUMN IF NOT EXISTS review_reasons TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS visit_outcome TEXT NOT NULL DEFAULT 'met'
    CHECK (visit_outcome IN ('met', 'could_not_meet')),
  ADD COLUMN IF NOT EXISTS could_not_meet_reason TEXT
    CHECK (could_not_meet_reason IS NULL OR could_not_meet_reason IN ('shop_closed', 'owner_not_available', 'damaged_tag')),
  ADD COLUMN IF NOT EXISTS photo_path TEXT,
  ADD COLUMN IF NOT EXISTS saved_offline BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS client_temp_id TEXT UNIQUE;

CREATE INDEX IF NOT EXISTS idx_visits_verification_state
  ON public.visits (verification_state, visit_date_ist DESC);

-- Prevent BDMs from spoofing verification_state, counters, or review fields directly
CREATE OR REPLACE FUNCTION public.enforce_visit_timestamps_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.started_at := now();
  NEW.visit_date_ist := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  NEW.ended_at := NULL;
  NEW.duration_seconds := NULL;
  NEW.status := 'in_progress';
  NEW.created_at := now();
  NEW.updated_at := now();

  -- If called via client JWT (not service role), force unverified/review defaults
  IF auth.uid() IS NOT NULL AND NOT public.is_manager() THEN
    NEW.verification_state := CASE
      WHEN NEW.visit_outcome = 'could_not_meet' OR NEW.saved_offline = true THEN 'needs_review'
      ELSE 'in_progress'
    END;
    NEW.start_read_counter := NULL;
    NEW.end_read_counter := NULL;
  END IF;

  RETURN NEW;
END;
$$;

-- Re-define update trigger so service-role tap verification can close & classify visits
CREATE OR REPLACE FUNCTION public.enforce_visit_timestamps_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  -- Immutable identity and start time
  NEW.bdm_id := OLD.bdm_id;
  NEW.outlet_id := OLD.outlet_id;
  NEW.nfc_tag_id := OLD.nfc_tag_id;
  NEW.checkin_method := OLD.checkin_method;
  NEW.started_at := OLD.started_at;
  NEW.visit_date_ist := OLD.visit_date_ist;
  NEW.start_read_counter := OLD.start_read_counter;
  NEW.created_at := OLD.created_at;

  IF OLD.ended_at IS NOT NULL THEN
    -- Once closed, timestamps and duration are permanently locked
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

  -- Clients cannot self-promote a visit to 'valid'
  IF auth.uid() IS NOT NULL AND NOT public.is_manager() THEN
    IF NEW.verification_state = 'valid' AND OLD.verification_state <> 'valid' THEN
      RAISE EXCEPTION 'Only server tap verification can mark a visit valid';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- Only truly VALID completed visits count in v_valid_visits (excludes needs_review, rejected, could_not_meet, legacy)
CREATE OR REPLACE VIEW public.v_valid_visits
WITH (security_invoker = true) AS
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
WHERE status = 'completed'
  AND verification_state = 'valid'
  AND visit_outcome = 'met';

-- ============================================================================
-- 4. TAP_EVENTS: immutable audit log of accepted & rejected taps
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.tap_events (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bdm_id              UUID REFERENCES public.users(id) ON DELETE SET NULL,
  expected_outlet_id  UUID REFERENCES public.outlets(id) ON DELETE SET NULL,
  matched_tag_id      UUID REFERENCES public.nfc_tags(id) ON DELETE SET NULL,
  matched_outlet_id   UUID REFERENCES public.outlets(id) ON DELETE SET NULL,
  visit_id            UUID REFERENCES public.visits(id) ON DELETE SET NULL,
  uid_hex             TEXT,
  read_counter        INTEGER,
  outcome             TEXT NOT NULL CHECK (outcome IN ('started', 'ended_valid', 'ended_review', 'rejected')),
  reject_reason       TEXT,
  tap_lat             NUMERIC(9,6),
  tap_lng             NUMERIC(9,6),
  distance_m          INTEGER,
  is_simulated        BOOLEAN NOT NULL DEFAULT false,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tap_events_created ON public.tap_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tap_events_outcome ON public.tap_events (outcome);

ALTER TABLE public.tap_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tap_events_select_manager ON public.tap_events;
CREATE POLICY tap_events_select_manager ON public.tap_events
  FOR SELECT USING (public.is_manager());
-- No client INSERT/UPDATE/DELETE policies; server service role only.

-- Also update checklist_answers check policy so BDMs can edit answers on active open visits
-- (already enforced by ended_at IS NULL in 0001_initial_schema.sql).

-- Optional Storage bucket setup for display & couldn't-meet photos (private bucket)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
    INSERT INTO storage.buckets (id, name, public)
    VALUES ('visit-photos', 'visit-photos', false)
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;
