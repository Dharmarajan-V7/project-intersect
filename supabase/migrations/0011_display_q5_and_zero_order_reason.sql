-- Stage 11: Replace checklist item 5 with display & working demo units,
-- preserve original question text on past item-5 answers, and allow 0-unit orders with a reason.

-- 1. Stamp original_prompt onto existing item-5 answers BEFORE updating the template text
UPDATE public.checklist_answers ca
SET answer_json = jsonb_set(
  COALESCE(ca.answer_json, '{}'::jsonb),
  '{original_prompt}',
  to_jsonb(ct.prompt::text),
  true
)
FROM public.checklist_templates ct
WHERE ca.template_item_id = ct.id
  AND ct.item_order = 5
  AND NOT (COALESCE(ca.answer_json, '{}'::jsonb) ? 'original_prompt');

-- 2. Update checklist_templates item_order = 5 across all 4 outlet types
UPDATE public.checklist_templates
SET
  prompt = 'Are our products displayed as per norms, with working demo units?',
  helper_prompt = 'Yes or No',
  focus_question = NULL,
  options = ARRAY['Yes', 'No'],
  config = '{"kind":"display_demo_norms"}'::jsonb,
  updated_at = now()
WHERE item_order = 5;

-- 3. Allow 0-unit orders in public.orders when a short reason is provided (validated in API)
ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_units_check;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_units_check CHECK (units >= 0);
