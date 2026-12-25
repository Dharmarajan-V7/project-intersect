-- Stage 1: Initial Supabase (Postgres) Schema for Tamil Nadu iPhone Distributor Field Visit App
-- Timezone convention: store TIMESTAMPTZ in UTC; compute business dates in Asia/Kolkata.
-- Currency convention: store Indian rupee amounts in NUMERIC(14,2) with _inr suffix.
-- Platform note: Do not rely on Web NFC API; nfc_tags stores URL/token hashes for iOS Safari & Android Chrome tap/QR fallback.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. USERS (12 BDMs + 1 Manager)
-- ============================================================================
CREATE TABLE public.users (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id    UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  bdm_code        TEXT UNIQUE,
  full_name       TEXT NOT NULL,
  role            TEXT NOT NULL CHECK (role IN ('bdm', 'manager')),
  territory       TEXT,
  phone           TEXT CHECK (phone IS NULL OR phone ~ '^\+91[6-9][0-9]{9}$'),
  joined_date     DATE,
  is_active       BOOLEAN NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT users_bdm_requires_code_and_territory CHECK (
    (role = 'bdm' AND bdm_code IS NOT NULL AND territory IS NOT NULL)
    OR (role = 'manager')
  )
);

-- One BDM per territory
CREATE UNIQUE INDEX idx_users_bdm_territory_unique
  ON public.users (lower(territory))
  WHERE role = 'bdm' AND territory IS NOT NULL;

CREATE INDEX idx_users_auth_user_id ON public.users (auth_user_id);

-- ============================================================================
-- 2. OUTLETS (~820 retail outlets across 12 territories)
-- ============================================================================
CREATE TABLE public.outlets (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_code           TEXT NOT NULL UNIQUE,
  outlet_name           TEXT, -- nullable: never invent blank names
  outlet_type           TEXT,
  raw_town              TEXT NOT NULL,
  territory             TEXT NOT NULL,
  assigned_bdm_id       UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  owner_name            TEXT,
  phone                 TEXT CHECK (phone IS NULL OR phone ~ '^\+91[6-9][0-9]{9}$'),
  onboarded_date        DATE,
  -- Distinct representation: COD ('cod', NULL), 0 days ('days', 0), blank/missing ('unknown', NULL)
  credit_term           TEXT NOT NULL DEFAULT 'unknown' CHECK (credit_term IN ('cod', 'days', 'unknown')),
  credit_days           INTEGER CHECK (credit_days IS NULL OR credit_days >= 0),
  latitude              NUMERIC(9,6) CHECK (latitude IS NULL OR (latitude BETWEEN -90 AND 90)),
  longitude             NUMERIC(9,6) CHECK (longitude IS NULL OR (longitude BETWEEN -180 AND 180)),
  status                TEXT NOT NULL DEFAULT 'unknown' CHECK (status IN ('active', 'dormant', 'hold', 'inactive', 'unknown')),
  -- Duplicate detection flags (possible duplicates are flagged, never merged)
  possible_duplicate    BOOLEAN NOT NULL DEFAULT false,
  duplicate_reasons     TEXT[] NOT NULL DEFAULT '{}',
  duplicate_group_keys  TEXT[] NOT NULL DEFAULT '{}',
  duplicate_of_codes    TEXT[] NOT NULL DEFAULT '{}',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT outlets_credit_term_consistency CHECK (
    (credit_term = 'days' AND credit_days IS NOT NULL)
    OR (credit_term IN ('cod', 'unknown') AND credit_days IS NULL)
  ),
  CONSTRAINT outlets_coords_pair CHECK (
    (latitude IS NULL) = (longitude IS NULL)
  )
);

CREATE INDEX idx_outlets_assigned_bdm ON public.outlets (assigned_bdm_id);
CREATE INDEX idx_outlets_territory ON public.outlets (territory);
CREATE INDEX idx_outlets_status ON public.outlets (status);
CREATE INDEX idx_outlets_phone ON public.outlets (phone) WHERE phone IS NOT NULL;
CREATE INDEX idx_outlets_possible_duplicate ON public.outlets (possible_duplicate) WHERE possible_duplicate = true;

-- ============================================================================
-- 3. MONTHLY_BILLING (from billing-monthly.csv)
-- ============================================================================
CREATE TABLE public.monthly_billing (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id       UUID NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  billing_month   DATE NOT NULL CHECK (EXTRACT(DAY FROM billing_month) = 1),
  units           INTEGER NOT NULL CHECK (units >= 0),
  value_inr       NUMERIC(14,2) NOT NULL CHECK (value_inr >= 0),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT monthly_billing_outlet_month_unique UNIQUE (outlet_id, billing_month)
);

CREATE INDEX idx_monthly_billing_month ON public.monthly_billing (billing_month);
CREATE INDEX idx_monthly_billing_outlet ON public.monthly_billing (outlet_id);

-- ============================================================================
-- 4. LEGACY_VISITS (from visit-log.csv — always 'unverified', never valid)
-- ============================================================================
CREATE TABLE public.legacy_visits (
  id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_visit_id             TEXT NOT NULL UNIQUE,
  bdm_id                      UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  outlet_id                   UUID NOT NULL REFERENCES public.outlets(id) ON DELETE RESTRICT,
  csv_outlet_name             TEXT,
  visit_date                  DATE NOT NULL,
  check_in_time               TIME,
  duration_mins               INTEGER CHECK (duration_mins IS NULL OR duration_mins >= 0),
  purpose                     TEXT CHECK (purpose IS NULL OR purpose IN (
                                'routine_visit', 'follow_up', 'new_onboarding',
                                'collection', 'order', 'complaint', 'stock_check', 'other'
                              )),
  raw_purpose                 TEXT,
  remarks                     TEXT,
  raw_visit_date              TEXT,
  raw_check_in                TEXT,
  -- Hard guarantee: old visit log never counts as a valid/verified visit
  verification_status         TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status = 'unverified'),
  is_valid_visit              BOOLEAN GENERATED ALWAYS AS (false) STORED,
  -- Data quality audit flags
  territory_mismatch          BOOLEAN NOT NULL DEFAULT false,
  suspicious_time             BOOLEAN NOT NULL DEFAULT false,
  duplicate_same_day_outlet   BOOLEAN NOT NULL DEFAULT false,
  overlapping_checkin         BOOLEAN NOT NULL DEFAULT false,
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_legacy_visits_outlet ON public.legacy_visits (outlet_id);
CREATE INDEX idx_legacy_visits_bdm ON public.legacy_visits (bdm_id);
CREATE INDEX idx_legacy_visits_date ON public.legacy_visits (visit_date);
CREATE INDEX idx_legacy_visits_mismatch ON public.legacy_visits (territory_mismatch) WHERE territory_mismatch = true;

-- ============================================================================
-- 5. NFC_TAGS (URL token / QR fallback compatible with Safari iOS & Chrome Android)
-- ============================================================================
CREATE TABLE public.nfc_tags (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tag_code        TEXT NOT NULL UNIQUE,
  token_hash      TEXT NOT NULL UNIQUE, -- SHA-256 hash of secret NDEF URL token
  outlet_id       UUID NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  is_active       BOOLEAN NOT NULL DEFAULT true,
  assigned_by     UUID REFERENCES public.users(id) ON DELETE SET NULL,
  assigned_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at      TIMESTAMPTZ,
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_nfc_tags_one_active_per_outlet
  ON public.nfc_tags (outlet_id)
  WHERE is_active = true;

CREATE INDEX idx_nfc_tags_outlet ON public.nfc_tags (outlet_id);

-- ============================================================================
-- 6. VISITS (live verified field visits; server-controlled timestamps)
-- ============================================================================
CREATE TABLE public.visits (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bdm_id            UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  outlet_id         UUID NOT NULL REFERENCES public.outlets(id) ON DELETE RESTRICT,
  nfc_tag_id        UUID REFERENCES public.nfc_tags(id) ON DELETE SET NULL,
  checkin_method    TEXT NOT NULL DEFAULT 'nfc_url' CHECK (checkin_method IN ('nfc_url', 'qr', 'manual_override')),
  -- Always overwritten by DB trigger using now() and Asia/Kolkata timezone
  started_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  visit_date_ist    DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date),
  ended_at          TIMESTAMPTZ,
  duration_seconds  INTEGER CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  status            TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'abandoned')),
  purpose           TEXT CHECK (purpose IS NULL OR purpose IN (
                      'routine_visit', 'follow_up', 'new_onboarding',
                      'collection', 'order', 'complaint', 'stock_check', 'other'
                    )),
  notes             TEXT,
  checkin_lat       NUMERIC(9,6) CHECK (checkin_lat IS NULL OR (checkin_lat BETWEEN -90 AND 90)),
  checkin_lng       NUMERIC(9,6) CHECK (checkin_lng IS NULL OR (checkin_lng BETWEEN -180 AND 180)),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT visits_end_after_start CHECK (ended_at IS NULL OR ended_at >= started_at),
  CONSTRAINT visits_coords_pair CHECK ((checkin_lat IS NULL) = (checkin_lng IS NULL))
);

CREATE INDEX idx_visits_bdm_date ON public.visits (bdm_id, visit_date_ist DESC);
CREATE INDEX idx_visits_outlet_date ON public.visits (outlet_id, started_at DESC);
CREATE INDEX idx_visits_status ON public.visits (status);

-- ============================================================================
-- 7. CHECKLIST_TEMPLATES (NEVER more than 5 items per active template)
-- ============================================================================
CREATE TABLE public.checklist_templates (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_key    TEXT NOT NULL DEFAULT 'default',
  item_order      SMALLINT NOT NULL CHECK (item_order BETWEEN 1 AND 5),
  prompt          TEXT NOT NULL,
  answer_type     TEXT NOT NULL DEFAULT 'yes_no' CHECK (answer_type IN ('yes_no', 'number', 'text', 'single_select')),
  options         TEXT[],
  is_required     BOOLEAN NOT NULL DEFAULT true,
  is_active       BOOLEAN NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT checklist_templates_key_order_unique UNIQUE (template_key, item_order),
  CONSTRAINT checklist_templates_select_options CHECK (
    (answer_type = 'single_select' AND array_length(options, 1) >= 2)
    OR (answer_type <> 'single_select')
  )
);

CREATE INDEX idx_checklist_templates_active ON public.checklist_templates (template_key, item_order)
  WHERE is_active = true;

-- ============================================================================
-- 8. CHECKLIST_ANSWERS (at most 5 answers per visit)
-- ============================================================================
CREATE TABLE public.checklist_answers (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id          UUID NOT NULL REFERENCES public.visits(id) ON DELETE CASCADE,
  template_item_id  UUID NOT NULL REFERENCES public.checklist_templates(id) ON DELETE RESTRICT,
  answer_bool       BOOLEAN,
  answer_number     NUMERIC(14,2),
  answer_text       TEXT,
  answered_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT checklist_answers_visit_item_unique UNIQUE (visit_id, template_item_id),
  CONSTRAINT checklist_answers_at_least_one_value CHECK (
    answer_bool IS NOT NULL OR answer_number IS NOT NULL OR answer_text IS NOT NULL
  )
);

CREATE INDEX idx_checklist_answers_visit ON public.checklist_answers (visit_id);

-- ============================================================================
-- 9. ACTIONS (follow-up tasks generated during visits or by manager)
-- ============================================================================
CREATE TABLE public.actions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id        UUID REFERENCES public.visits(id) ON DELETE SET NULL,
  outlet_id       UUID NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  assigned_bdm_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  title           TEXT NOT NULL,
  description     TEXT,
  due_date        DATE,
  priority        TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'done', 'cancelled')),
  completed_at    TIMESTAMPTZ,
  created_by      UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_actions_bdm_status ON public.actions (assigned_bdm_id, status, due_date);
CREATE INDEX idx_actions_outlet ON public.actions (outlet_id);

-- ============================================================================
-- 10. COLLECTIONS (payments collected in INR)
-- ============================================================================
CREATE TABLE public.collections (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id        UUID REFERENCES public.visits(id) ON DELETE SET NULL,
  outlet_id       UUID NOT NULL REFERENCES public.outlets(id) ON DELETE RESTRICT,
  bdm_id          UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  amount_inr      NUMERIC(14,2) NOT NULL CHECK (amount_inr > 0),
  payment_mode    TEXT NOT NULL CHECK (payment_mode IN ('upi', 'neft_rtgs', 'cheque', 'cash', 'card', 'other')),
  reference_no    TEXT,
  collected_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  collected_date_ist DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date),
  status          TEXT NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded', 'verified', 'bounced', 'cancelled')),
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_collections_bdm_date ON public.collections (bdm_id, collected_date_ist DESC);
CREATE INDEX idx_collections_outlet ON public.collections (outlet_id);

-- ============================================================================
-- 11. ORDERS (iPhone orders captured during/outside visits in INR)
-- ============================================================================
CREATE TABLE public.orders (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id        UUID REFERENCES public.visits(id) ON DELETE SET NULL,
  outlet_id       UUID NOT NULL REFERENCES public.outlets(id) ON DELETE RESTRICT,
  bdm_id          UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  order_ref       TEXT UNIQUE,
  units           INTEGER NOT NULL CHECK (units > 0),
  total_value_inr NUMERIC(14,2) NOT NULL CHECK (total_value_inr >= 0),
  line_items      JSONB NOT NULL DEFAULT '[]'::jsonb,
  status          TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('draft', 'submitted', 'confirmed', 'dispatched', 'cancelled')),
  ordered_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  ordered_date_ist DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date),
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_orders_bdm_date ON public.orders (bdm_id, ordered_date_ist DESC);
CREATE INDEX idx_orders_outlet ON public.orders (outlet_id);

-- ============================================================================
-- 12. BEAT_PLANS (scheduled outlet visits per BDM per day)
-- ============================================================================
CREATE TABLE public.beat_plans (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bdm_id          UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  outlet_id       UUID NOT NULL REFERENCES public.outlets(id) ON DELETE CASCADE,
  planned_date    DATE NOT NULL,
  stop_sequence   SMALLINT CHECK (stop_sequence IS NULL OR stop_sequence > 0),
  status          TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'completed', 'skipped', 'rescheduled')),
  visit_id        UUID REFERENCES public.visits(id) ON DELETE SET NULL,
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT beat_plans_unique_stop UNIQUE (bdm_id, outlet_id, planned_date)
);

CREATE INDEX idx_beat_plans_bdm_date ON public.beat_plans (bdm_id, planned_date);
CREATE INDEX idx_beat_plans_outlet ON public.beat_plans (outlet_id);

-- ============================================================================
-- HELPER FUNCTIONS & TRIGGERS
-- ============================================================================

-- Current app user UUID from Supabase Auth session
CREATE OR REPLACE FUNCTION public.current_app_user_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT u.id
  FROM public.users u
  WHERE u.auth_user_id = auth.uid()
    AND u.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_manager()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.auth_user_id = auth.uid()
      AND u.role = 'manager'
      AND u.is_active = true
  );
$$;

-- Generic updated_at trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_outlets_updated_at BEFORE UPDATE ON public.outlets FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_monthly_billing_updated_at BEFORE UPDATE ON public.monthly_billing FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_nfc_tags_updated_at BEFORE UPDATE ON public.nfc_tags FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_checklist_templates_updated_at BEFORE UPDATE ON public.checklist_templates FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_checklist_answers_updated_at BEFORE UPDATE ON public.checklist_answers FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_actions_updated_at BEFORE UPDATE ON public.actions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_collections_updated_at BEFORE UPDATE ON public.collections FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_orders_updated_at BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_beat_plans_updated_at BEFORE UPDATE ON public.beat_plans FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Prevent BDMs from altering their own role/code/territory/active status
CREATE OR REPLACE FUNCTION public.guard_user_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_manager() THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.bdm_code IS DISTINCT FROM OLD.bdm_code
       OR NEW.territory IS DISTINCT FROM OLD.territory
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id THEN
      RAISE EXCEPTION 'Only a manager can modify role, territory, BDM code, active status, or auth link';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_users_guard_update
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.guard_user_update();

-- Prevent BDMs from reassigning outlets or modifying import/duplicate flags
CREATE OR REPLACE FUNCTION public.guard_outlet_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_manager() THEN
    IF NEW.outlet_code IS DISTINCT FROM OLD.outlet_code
       OR NEW.territory IS DISTINCT FROM OLD.territory
       OR NEW.raw_town IS DISTINCT FROM OLD.raw_town
       OR NEW.assigned_bdm_id IS DISTINCT FROM OLD.assigned_bdm_id
       OR NEW.possible_duplicate IS DISTINCT FROM OLD.possible_duplicate
       OR NEW.duplicate_reasons IS DISTINCT FROM OLD.duplicate_reasons
       OR NEW.duplicate_group_keys IS DISTINCT FROM OLD.duplicate_group_keys
       OR NEW.duplicate_of_codes IS DISTINCT FROM OLD.duplicate_of_codes THEN
      RAISE EXCEPTION 'Only a manager can modify outlet code, territory, ownership, or duplicate flags';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_outlets_guard_update
  BEFORE UPDATE ON public.outlets
  FOR EACH ROW EXECUTE FUNCTION public.guard_outlet_update();

-- Server-enforced visit timestamps (never typed or edited by clients)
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
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_visits_enforce_insert
  BEFORE INSERT ON public.visits
  FOR EACH ROW EXECUTE FUNCTION public.enforce_visit_timestamps_insert();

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
  NEW.created_at := OLD.created_at;

  IF OLD.ended_at IS NOT NULL THEN
    -- Once closed, end time and duration are permanently locked
    NEW.ended_at := OLD.ended_at;
    NEW.duration_seconds := OLD.duration_seconds;
    NEW.status := OLD.status;
  ELSIF NEW.status IN ('completed', 'abandoned') THEN
    NEW.ended_at := now();
    NEW.duration_seconds := GREATEST(0, floor(EXTRACT(EPOCH FROM (NEW.ended_at - OLD.started_at)))::integer);
  ELSE
    -- Still in progress: clients cannot set ended_at or duration_seconds directly
    NEW.ended_at := NULL;
    NEW.duration_seconds := NULL;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_visits_enforce_update
  BEFORE UPDATE ON public.visits
  FOR EACH ROW EXECUTE FUNCTION public.enforce_visit_timestamps_update();

-- Server-enforced collection/order timestamps for client sessions
CREATE OR REPLACE FUNCTION public.enforce_collection_timestamps()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.collected_at := now();
    NEW.collected_date_ist := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  ELSE
    NEW.collected_at := OLD.collected_at;
    NEW.collected_date_ist := OLD.collected_date_ist;
    IF auth.uid() IS NOT NULL AND NOT public.is_manager() THEN
      NEW.status := OLD.status;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_collections_timestamps
  BEFORE INSERT OR UPDATE ON public.collections
  FOR EACH ROW EXECUTE FUNCTION public.enforce_collection_timestamps();

CREATE OR REPLACE FUNCTION public.enforce_order_timestamps()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.ordered_at := now();
    NEW.ordered_date_ist := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  ELSE
    NEW.ordered_at := OLD.ordered_at;
    NEW.ordered_date_ist := OLD.ordered_date_ist;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_orders_timestamps
  BEFORE INSERT OR UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.enforce_order_timestamps();

-- Enforce NEVER more than 5 active checklist template items per template_key
CREATE OR REPLACE FUNCTION public.enforce_max_5_checklist_items()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  active_count INTEGER;
BEGIN
  IF NEW.is_active THEN
    SELECT COUNT(*)
    INTO active_count
    FROM public.checklist_templates
    WHERE template_key = NEW.template_key
      AND is_active = true
      AND id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid);

    IF active_count >= 5 THEN
      RAISE EXCEPTION 'Checklist template "%" cannot have more than 5 active items', NEW.template_key;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_checklist_templates_max_5
  BEFORE INSERT OR UPDATE ON public.checklist_templates
  FOR EACH ROW EXECUTE FUNCTION public.enforce_max_5_checklist_items();

-- Enforce NEVER more than 5 checklist answers per visit
CREATE OR REPLACE FUNCTION public.enforce_max_5_checklist_answers()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  answer_count INTEGER;
BEGIN
  SELECT COUNT(*)
  INTO answer_count
  FROM public.checklist_answers
  WHERE visit_id = NEW.visit_id
    AND id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid);

  IF answer_count >= 5 THEN
    RAISE EXCEPTION 'A visit cannot have more than 5 checklist answers';
  END IF;

  NEW.answered_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_checklist_answers_max_5
  BEFORE INSERT OR UPDATE ON public.checklist_answers
  FOR EACH ROW EXECUTE FUNCTION public.enforce_max_5_checklist_answers();

-- ============================================================================
-- SAFE REPORTING VIEW (strictly excludes legacy_visits; respects RLS)
-- ============================================================================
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
  checkin_lng
FROM public.visits
WHERE status = 'completed';

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) ON ALL 12 TABLES
-- ============================================================================
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outlets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_billing ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legacy_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nfc_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checklist_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checklist_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.beat_plans ENABLE ROW LEVEL SECURITY;

-- users
CREATE POLICY users_select ON public.users
  FOR SELECT USING (id = public.current_app_user_id() OR public.is_manager());
CREATE POLICY users_update_own ON public.users
  FOR UPDATE USING (id = public.current_app_user_id() OR public.is_manager())
  WITH CHECK (id = public.current_app_user_id() OR public.is_manager());
CREATE POLICY users_insert_manager ON public.users
  FOR INSERT WITH CHECK (public.is_manager());
CREATE POLICY users_delete_manager ON public.users
  FOR DELETE USING (public.is_manager());

-- outlets (BDM reads/updates only assigned outlets; manager has full access)
CREATE POLICY outlets_select ON public.outlets
  FOR SELECT USING (assigned_bdm_id = public.current_app_user_id() OR public.is_manager());
CREATE POLICY outlets_update ON public.outlets
  FOR UPDATE USING (assigned_bdm_id = public.current_app_user_id() OR public.is_manager())
  WITH CHECK (assigned_bdm_id = public.current_app_user_id() OR public.is_manager());
CREATE POLICY outlets_insert_manager ON public.outlets
  FOR INSERT WITH CHECK (public.is_manager());
CREATE POLICY outlets_delete_manager ON public.outlets
  FOR DELETE USING (public.is_manager());

-- monthly_billing (BDM reads billing for own outlets only; manager manages all)
CREATE POLICY monthly_billing_select ON public.monthly_billing
  FOR SELECT USING (
    public.is_manager()
    OR EXISTS (
      SELECT 1 FROM public.outlets o
      WHERE o.id = monthly_billing.outlet_id
        AND o.assigned_bdm_id = public.current_app_user_id()
    )
  );
CREATE POLICY monthly_billing_manager_write ON public.monthly_billing
  FOR ALL USING (public.is_manager()) WITH CHECK (public.is_manager());

-- legacy_visits (read-only historical archive; BDM sees only own outlets)
CREATE POLICY legacy_visits_select ON public.legacy_visits
  FOR SELECT USING (
    public.is_manager()
    OR EXISTS (
      SELECT 1 FROM public.outlets o
      WHERE o.id = legacy_visits.outlet_id
        AND o.assigned_bdm_id = public.current_app_user_id()
    )
  );
-- No INSERT/UPDATE/DELETE policies for client roles; service role imports only.

-- nfc_tags (BDM sees tags for own outlets; manager manages all)
CREATE POLICY nfc_tags_select ON public.nfc_tags
  FOR SELECT USING (
    public.is_manager()
    OR EXISTS (
      SELECT 1 FROM public.outlets o
      WHERE o.id = nfc_tags.outlet_id
        AND o.assigned_bdm_id = public.current_app_user_id()
    )
  );
CREATE POLICY nfc_tags_manager_write ON public.nfc_tags
  FOR ALL USING (public.is_manager()) WITH CHECK (public.is_manager());

-- visits (BDM reads/creates/updates only own visits on own outlets; manager sees all)
CREATE POLICY visits_select ON public.visits
  FOR SELECT USING (bdm_id = public.current_app_user_id() OR public.is_manager());
CREATE POLICY visits_insert_bdm ON public.visits
  FOR INSERT WITH CHECK (
    bdm_id = public.current_app_user_id()
    AND EXISTS (
      SELECT 1 FROM public.outlets o
      WHERE o.id = visits.outlet_id
        AND o.assigned_bdm_id = public.current_app_user_id()
    )
  );
CREATE POLICY visits_update_bdm ON public.visits
  FOR UPDATE USING (bdm_id = public.current_app_user_id() OR public.is_manager())
  WITH CHECK (
    public.is_manager()
    OR (
      bdm_id = public.current_app_user_id()
      AND EXISTS (
        SELECT 1 FROM public.outlets o
        WHERE o.id = visits.outlet_id
          AND o.assigned_bdm_id = public.current_app_user_id()
      )
    )
  );
CREATE POLICY visits_delete_manager ON public.visits
  FOR DELETE USING (public.is_manager());

-- checklist_templates (authenticated users read active items; manager writes)
CREATE POLICY checklist_templates_select ON public.checklist_templates
  FOR SELECT USING (
    public.is_manager()
    OR (is_active = true AND public.current_app_user_id() IS NOT NULL)
  );
CREATE POLICY checklist_templates_manager_write ON public.checklist_templates
  FOR ALL USING (public.is_manager()) WITH CHECK (public.is_manager());

-- checklist_answers (scoped to owning visit)
CREATE POLICY checklist_answers_select ON public.checklist_answers
  FOR SELECT USING (
    public.is_manager()
    OR EXISTS (
      SELECT 1 FROM public.visits v
      WHERE v.id = checklist_answers.visit_id
        AND v.bdm_id = public.current_app_user_id()
    )
  );
CREATE POLICY checklist_answers_insert ON public.checklist_answers
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.visits v
      WHERE v.id = checklist_answers.visit_id
        AND v.bdm_id = public.current_app_user_id()
        AND v.ended_at IS NULL
    )
  );
CREATE POLICY checklist_answers_update ON public.checklist_answers
  FOR UPDATE USING (
    public.is_manager()
    OR EXISTS (
      SELECT 1 FROM public.visits v
      WHERE v.id = checklist_answers.visit_id
        AND v.bdm_id = public.current_app_user_id()
        AND v.ended_at IS NULL
    )
  )
  WITH CHECK (
    public.is_manager()
    OR EXISTS (
      SELECT 1 FROM public.visits v
      WHERE v.id = checklist_answers.visit_id
        AND v.bdm_id = public.current_app_user_id()
        AND v.ended_at IS NULL
    )
  );

-- actions
CREATE POLICY actions_select ON public.actions
  FOR SELECT USING (assigned_bdm_id = public.current_app_user_id() OR public.is_manager());
CREATE POLICY actions_insert ON public.actions
  FOR INSERT WITH CHECK (
    public.is_manager()
    OR (
      assigned_bdm_id = public.current_app_user_id()
      AND EXISTS (
        SELECT 1 FROM public.outlets o
        WHERE o.id = actions.outlet_id
          AND o.assigned_bdm_id = public.current_app_user_id()
      )
    )
  );
CREATE POLICY actions_update ON public.actions
  FOR UPDATE USING (assigned_bdm_id = public.current_app_user_id() OR public.is_manager())
  WITH CHECK (
    public.is_manager()
    OR (
      assigned_bdm_id = public.current_app_user_id()
      AND EXISTS (
        SELECT 1 FROM public.outlets o
        WHERE o.id = actions.outlet_id
          AND o.assigned_bdm_id = public.current_app_user_id()
      )
    )
  );
CREATE POLICY actions_delete_manager ON public.actions
  FOR DELETE USING (public.is_manager());

-- collections
CREATE POLICY collections_select ON public.collections
  FOR SELECT USING (bdm_id = public.current_app_user_id() OR public.is_manager());
CREATE POLICY collections_insert ON public.collections
  FOR INSERT WITH CHECK (
    bdm_id = public.current_app_user_id()
    AND EXISTS (
      SELECT 1 FROM public.outlets o
      WHERE o.id = collections.outlet_id
        AND o.assigned_bdm_id = public.current_app_user_id()
    )
  );
CREATE POLICY collections_update ON public.collections
  FOR UPDATE USING (bdm_id = public.current_app_user_id() OR public.is_manager())
  WITH CHECK (
    public.is_manager()
    OR (
      bdm_id = public.current_app_user_id()
      AND EXISTS (
        SELECT 1 FROM public.outlets o
        WHERE o.id = collections.outlet_id
          AND o.assigned_bdm_id = public.current_app_user_id()
      )
    )
  );
CREATE POLICY collections_delete_manager ON public.collections
  FOR DELETE USING (public.is_manager());

-- orders
CREATE POLICY orders_select ON public.orders
  FOR SELECT USING (bdm_id = public.current_app_user_id() OR public.is_manager());
CREATE POLICY orders_insert ON public.orders
  FOR INSERT WITH CHECK (
    bdm_id = public.current_app_user_id()
    AND EXISTS (
      SELECT 1 FROM public.outlets o
      WHERE o.id = orders.outlet_id
        AND o.assigned_bdm_id = public.current_app_user_id()
    )
  );
CREATE POLICY orders_update ON public.orders
  FOR UPDATE USING (bdm_id = public.current_app_user_id() OR public.is_manager())
  WITH CHECK (
    public.is_manager()
    OR (
      bdm_id = public.current_app_user_id()
      AND EXISTS (
        SELECT 1 FROM public.outlets o
        WHERE o.id = orders.outlet_id
          AND o.assigned_bdm_id = public.current_app_user_id()
      )
    )
  );
CREATE POLICY orders_delete_manager ON public.orders
  FOR DELETE USING (public.is_manager());

-- beat_plans
CREATE POLICY beat_plans_select ON public.beat_plans
  FOR SELECT USING (bdm_id = public.current_app_user_id() OR public.is_manager());
CREATE POLICY beat_plans_insert ON public.beat_plans
  FOR INSERT WITH CHECK (
    public.is_manager()
    OR (
      bdm_id = public.current_app_user_id()
      AND EXISTS (
        SELECT 1 FROM public.outlets o
        WHERE o.id = beat_plans.outlet_id
          AND o.assigned_bdm_id = public.current_app_user_id()
      )
    )
  );
CREATE POLICY beat_plans_update ON public.beat_plans
  FOR UPDATE USING (bdm_id = public.current_app_user_id() OR public.is_manager())
  WITH CHECK (
    public.is_manager()
    OR (
      bdm_id = public.current_app_user_id()
      AND EXISTS (
        SELECT 1 FROM public.outlets o
        WHERE o.id = beat_plans.outlet_id
          AND o.assigned_bdm_id = public.current_app_user_id()
      )
    )
  );
CREATE POLICY beat_plans_delete_manager ON public.beat_plans
  FOR DELETE USING (public.is_manager());

-- Explicit grants for anon/authenticated hygiene (service_role bypasses RLS)
REVOKE ALL ON public.legacy_visits FROM anon, authenticated;
GRANT SELECT ON public.legacy_visits TO authenticated;
REVOKE ALL ON public.v_valid_visits FROM anon;
GRANT SELECT ON public.v_valid_visits TO authenticated;
