-- Stage 2: BDM PIN Auth, Rate Limiting, and Per-Outlet-Type 5-Item Checklists
-- Never modifies Stage 1 CSVs or phone-number-based auth (login uses BDM Code + 6-digit PIN).

-- ============================================================================
-- 1. USERS: PIN auth metadata (never exposed to clients directly)
-- ============================================================================
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS pin_hash TEXT,
  ADD COLUMN IF NOT EXISTS pin_updated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS disabled_at TIMESTAMPTZ;

-- Prevent BDMs from modifying their own PIN hash or disabled_at directly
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
       OR NEW.disabled_at IS DISTINCT FROM OLD.disabled_at
       OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id
       OR NEW.pin_hash IS DISTINCT FROM OLD.pin_hash
       OR NEW.pin_updated_at IS DISTINCT FROM OLD.pin_updated_at THEN
      RAISE EXCEPTION 'Only a manager can modify role, territory, BDM code, active status, PIN, or auth link';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 2. PIN LOGIN RATE LIMITING (service_role only; zero client access)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.pin_login_attempts (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bdm_code          TEXT NOT NULL,
  client_ip         TEXT NOT NULL,
  failed_count      INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  first_failed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_failed_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_until      TIMESTAMPTZ,
  CONSTRAINT pin_login_attempts_unique UNIQUE (bdm_code, client_ip)
);

CREATE INDEX IF NOT EXISTS idx_pin_login_attempts_locked
  ON public.pin_login_attempts (locked_until)
  WHERE locked_until IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pin_login_attempts_ip
  ON public.pin_login_attempts (client_ip, last_failed_at DESC);

ALTER TABLE public.pin_login_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pin_login_attempts FROM anon, authenticated;

-- Also lock down sensitive auth columns on users for anon/authenticated
REVOKE SELECT (pin_hash) ON public.users FROM anon, authenticated;

-- ============================================================================
-- 3. CHECKLIST_TEMPLATES: 5 items per outlet type, with embedded focus question
-- ============================================================================
ALTER TABLE public.checklist_templates
  ADD COLUMN IF NOT EXISTS outlet_type TEXT,
  ADD COLUMN IF NOT EXISTS focus_question TEXT,
  ADD COLUMN IF NOT EXISTS helper_prompt TEXT,
  ADD COLUMN IF NOT EXISTS config JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Backfill outlet_type from template_key if any rows exist
UPDATE public.checklist_templates
SET outlet_type = template_key
WHERE outlet_type IS NULL;

-- Relax answer_type check to support structured checklist item types
ALTER TABLE public.checklist_templates
  DROP CONSTRAINT IF EXISTS checklist_templates_answer_type_check;

ALTER TABLE public.checklist_templates
  ADD CONSTRAINT checklist_templates_answer_type_check
  CHECK (answer_type IN ('yes_no', 'number', 'text', 'single_select', 'structured'));

ALTER TABLE public.checklist_templates
  DROP CONSTRAINT IF EXISTS checklist_templates_select_options;

ALTER TABLE public.checklist_templates
  ADD CONSTRAINT checklist_templates_select_options
  CHECK (
    (answer_type = 'single_select' AND array_length(options, 1) >= 2)
    OR (answer_type <> 'single_select')
  );

-- Restrict template_key to the 4 outlet types (always <= 5 items per type)
ALTER TABLE public.checklist_templates
  DROP CONSTRAINT IF EXISTS checklist_templates_valid_outlet_type;

ALTER TABLE public.checklist_templates
  ADD CONSTRAINT checklist_templates_valid_outlet_type
  CHECK (template_key IN ('General Trade', 'Mobile Specialist', 'Premium Reseller', 'Multi-Yard'));

-- Store rich JSON answers in checklist_answers while keeping "complete once answered"
ALTER TABLE public.checklist_answers
  ADD COLUMN IF NOT EXISTS answer_json JSONB;

ALTER TABLE public.checklist_answers
  DROP CONSTRAINT IF EXISTS checklist_answers_at_least_one_value;

ALTER TABLE public.checklist_answers
  ADD CONSTRAINT checklist_answers_at_least_one_value
  CHECK (
    answer_bool IS NOT NULL
    OR answer_number IS NOT NULL
    OR answer_text IS NOT NULL
    OR answer_json IS NOT NULL
  );

-- ============================================================================
-- 4. SEED 5 CHECKLIST ITEMS FOR EACH OF THE 4 OUTLET TYPES (20 rows total)
--    Focus question sits INSIDE the target item — NEVER as a 6th item!
-- ============================================================================
INSERT INTO public.checklist_templates
  (template_key, outlet_type, item_order, prompt, helper_prompt, focus_question, answer_type, options, is_required, is_active, config)
VALUES
  -- General Trade
  ('General Trade', 'General Trade', 1,
    'Sales against last month',
    'What is holding you back? (Stock, margin, demand, other.)',
    NULL,
    'structured', ARRAY['Stock', 'Margin', 'Demand', 'Other'], true, true,
    '{"kind":"sales_vs_last_month","show_last_two_months":true}'::jsonb),
  ('General Trade', 'General Trade', 2,
    'Stock and display',
    'Are models available and displayed as per norms? (Missing models; photo if display is wrong.)',
    'Which fast-selling model is out of stock?',
    'structured', ARRAY['As per norms', 'Display issue'], true, true,
    '{"kind":"stock_and_display","allow_photo_if_wrong":true}'::jsonb),
  ('General Trade', 'General Trade', 3,
    'Scheme and margin',
    'What will we do to help? (Scheme explained, margin request, action and due date.)',
    NULL,
    'structured', ARRAY['Scheme explained', 'Margin request', 'Action planned'], true, true,
    '{"kind":"scheme_and_margin","allow_action_due_date":true}'::jsonb),
  ('General Trade', 'General Trade', 4,
    'Payment',
    'What is pending? (Amount collected, or reason and promised date.)',
    NULL,
    'structured', ARRAY['Collected', 'Pending'], true, true,
    '{"kind":"payment","currency":"INR"}'::jsonb),
  ('General Trade', 'General Trade', 5,
    'Next order',
    'What do you need? (Units, or follow-up date.)',
    NULL,
    'structured', ARRAY['Order expected', 'Follow-up needed'], true, true,
    '{"kind":"next_order"}'::jsonb),

  -- Mobile Specialist
  ('Mobile Specialist', 'Mobile Specialist', 1,
    'Sales against last month',
    'What is holding you back? (Stock, margin, demand, other.)',
    NULL,
    'structured', ARRAY['Stock', 'Margin', 'Demand', 'Other'], true, true,
    '{"kind":"sales_vs_last_month","show_last_two_months":true}'::jsonb),
  ('Mobile Specialist', 'Mobile Specialist', 2,
    'Stock and display',
    'Are models available and displayed as per norms? (Missing models; photo if display is wrong.)',
    NULL,
    'structured', ARRAY['As per norms', 'Display issue'], true, true,
    '{"kind":"stock_and_display","allow_photo_if_wrong":true}'::jsonb),
  ('Mobile Specialist', 'Mobile Specialist', 3,
    'Scheme and margin',
    'What will we do to help? (Scheme explained, margin request, action and due date.)',
    'Do the counter staff know the current scheme?',
    'structured', ARRAY['Scheme explained', 'Margin request', 'Action planned'], true, true,
    '{"kind":"scheme_and_margin","allow_action_due_date":true}'::jsonb),
  ('Mobile Specialist', 'Mobile Specialist', 4,
    'Payment',
    'What is pending? (Amount collected, or reason and promised date.)',
    NULL,
    'structured', ARRAY['Collected', 'Pending'], true, true,
    '{"kind":"payment","currency":"INR"}'::jsonb),
  ('Mobile Specialist', 'Mobile Specialist', 5,
    'Next order',
    'What do you need? (Units, or follow-up date.)',
    NULL,
    'structured', ARRAY['Order expected', 'Follow-up needed'], true, true,
    '{"kind":"next_order"}'::jsonb),

  -- Premium Reseller
  ('Premium Reseller', 'Premium Reseller', 1,
    'Sales against last month',
    'What is holding you back? (Stock, margin, demand, other.)',
    NULL,
    'structured', ARRAY['Stock', 'Margin', 'Demand', 'Other'], true, true,
    '{"kind":"sales_vs_last_month","show_last_two_months":true}'::jsonb),
  ('Premium Reseller', 'Premium Reseller', 2,
    'Stock and display',
    'Are models available and displayed as per norms? (Missing models; photo if display is wrong.)',
    'Are demo units working and displayed properly?',
    'structured', ARRAY['As per norms', 'Display issue'], true, true,
    '{"kind":"stock_and_display","allow_photo_if_wrong":true}'::jsonb),
  ('Premium Reseller', 'Premium Reseller', 3,
    'Scheme and margin',
    'What will we do to help? (Scheme explained, margin request, action and due date.)',
    NULL,
    'structured', ARRAY['Scheme explained', 'Margin request', 'Action planned'], true, true,
    '{"kind":"scheme_and_margin","allow_action_due_date":true}'::jsonb),
  ('Premium Reseller', 'Premium Reseller', 4,
    'Payment',
    'What is pending? (Amount collected, or reason and promised date.)',
    NULL,
    'structured', ARRAY['Collected', 'Pending'], true, true,
    '{"kind":"payment","currency":"INR"}'::jsonb),
  ('Premium Reseller', 'Premium Reseller', 5,
    'Next order',
    'What do you need? (Units, or follow-up date.)',
    NULL,
    'structured', ARRAY['Order expected', 'Follow-up needed'], true, true,
    '{"kind":"next_order"}'::jsonb),

  -- Multi-Yard
  ('Multi-Yard', 'Multi-Yard', 1,
    'Sales against last month',
    'What is holding you back? (Stock, margin, demand, other.)',
    'How are our sales compared with other brands?',
    'structured', ARRAY['Stock', 'Margin', 'Demand', 'Other'], true, true,
    '{"kind":"sales_vs_last_month","show_last_two_months":true}'::jsonb),
  ('Multi-Yard', 'Multi-Yard', 2,
    'Stock and display',
    'Are models available and displayed as per norms? (Missing models; photo if display is wrong.)',
    NULL,
    'structured', ARRAY['As per norms', 'Display issue'], true, true,
    '{"kind":"stock_and_display","allow_photo_if_wrong":true}'::jsonb),
  ('Multi-Yard', 'Multi-Yard', 3,
    'Scheme and margin',
    'What will we do to help? (Scheme explained, margin request, action and due date.)',
    NULL,
    'structured', ARRAY['Scheme explained', 'Margin request', 'Action planned'], true, true,
    '{"kind":"scheme_and_margin","allow_action_due_date":true}'::jsonb),
  ('Multi-Yard', 'Multi-Yard', 4,
    'Payment',
    'What is pending? (Amount collected, or reason and promised date.)',
    NULL,
    'structured', ARRAY['Collected', 'Pending'], true, true,
    '{"kind":"payment","currency":"INR"}'::jsonb),
  ('Multi-Yard', 'Multi-Yard', 5,
    'Next order',
    'What do you need? (Units, or follow-up date.)',
    NULL,
    'structured', ARRAY['Order expected', 'Follow-up needed'], true, true,
    '{"kind":"next_order"}'::jsonb)
ON CONFLICT (template_key, item_order) DO UPDATE SET
  outlet_type = EXCLUDED.outlet_type,
  prompt = EXCLUDED.prompt,
  helper_prompt = EXCLUDED.helper_prompt,
  focus_question = EXCLUDED.focus_question,
  answer_type = EXCLUDED.answer_type,
  options = EXCLUDED.options,
  is_required = EXCLUDED.is_required,
  is_active = EXCLUDED.is_active,
  config = EXCLUDED.config;

-- Also prevent managers from setting a different outlet_type vs template_key
ALTER TABLE public.checklist_templates
  DROP CONSTRAINT IF EXISTS checklist_templates_key_matches_type;

ALTER TABLE public.checklist_templates
  ADD CONSTRAINT checklist_templates_key_matches_type
  CHECK (outlet_type IS NULL OR outlet_type = template_key);

-- Helper RPC for dashboard: returns the latest billing_month present in monthly_billing.
-- Uses SECURITY INVOKER so RLS applies strictly to the current user's outlets.
CREATE OR REPLACE FUNCTION public.get_current_billing_month()
RETURNS DATE
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT MAX(billing_month) FROM public.monthly_billing;
$$;
