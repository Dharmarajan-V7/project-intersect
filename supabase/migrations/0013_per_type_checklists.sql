-- Stage 13: Replace common checklist with per-outlet-type checklists (5 required items each).
-- All 4 types share items 1, 2, 3:
--   1. Sales against last month
--   2. What is holding sales back
--   3. What we will do to help, with owner and due date
-- Items 4 and 5 are specific to each outlet type.
-- Past visit answers keep their original question text in answer_json.original_prompt.

-- 1. Stamp original_prompt onto ALL existing checklist_answers BEFORE changing templates
UPDATE public.checklist_answers ca
SET answer_json = jsonb_set(
  COALESCE(ca.answer_json, '{}'::jsonb),
  '{original_prompt}',
  to_jsonb(ct.prompt::text),
  true
)
FROM public.checklist_templates ct
WHERE ca.template_item_id = ct.id
  AND NOT (COALESCE(ca.answer_json, '{}'::jsonb) ? 'original_prompt');

-- 2. Shared items 1, 2, 3 across all 4 outlet types
UPDATE public.checklist_templates
SET
  prompt = 'Sales against last month',
  helper_prompt = 'Compare against the last two months shown below.',
  focus_question = NULL,
  answer_type = 'single_select',
  options = ARRAY['Up', 'Same', 'Down'],
  is_required = true,
  is_active = true,
  config = '{"kind":"sales_vs_last_month","show_last_two_months":true}'::jsonb,
  updated_at = now()
WHERE item_order = 1
  AND template_key IN ('General Trade', 'Mobile Specialist', 'Premium Reseller', 'Multi-Yard');

UPDATE public.checklist_templates
SET
  prompt = 'What is holding sales back',
  helper_prompt = 'Pick the main blocker and add a short note if helpful.',
  focus_question = NULL,
  answer_type = 'single_select',
  options = ARRAY['Stock', 'Margin', 'Demand', 'Price', 'Display', 'None'],
  is_required = true,
  is_active = true,
  config = '{"kind":"sales_blocker"}'::jsonb,
  updated_at = now()
WHERE item_order = 2
  AND template_key IN ('General Trade', 'Mobile Specialist', 'Premium Reseller', 'Multi-Yard');

UPDATE public.checklist_templates
SET
  prompt = 'What we will do to help',
  helper_prompt = 'Action, owner (BDM or Company), and due date.',
  focus_question = NULL,
  answer_type = 'structured',
  options = ARRAY['BDM', 'Company'],
  is_required = true,
  is_active = true,
  config = '{"kind":"help_action"}'::jsonb,
  updated_at = now()
WHERE item_order = 3
  AND template_key IN ('General Trade', 'Mobile Specialist', 'Premium Reseller', 'Multi-Yard');

-- 3. General Trade items 4 & 5
UPDATE public.checklist_templates
SET
  prompt = 'Stock of fast-selling models',
  helper_prompt = 'Yes or No (add note for missing models if No).',
  focus_question = NULL,
  answer_type = 'yes_no',
  options = ARRAY['Yes', 'No'],
  is_required = true,
  is_active = true,
  config = '{"kind":"fast_moving_stock"}'::jsonb,
  updated_at = now()
WHERE template_key = 'General Trade' AND item_order = 4;

UPDATE public.checklist_templates
SET
  prompt = 'Scheme explained',
  helper_prompt = 'Yes or No',
  focus_question = NULL,
  answer_type = 'yes_no',
  options = ARRAY['Yes', 'No'],
  is_required = true,
  is_active = true,
  config = '{"kind":"scheme_explained"}'::jsonb,
  updated_at = now()
WHERE template_key = 'General Trade' AND item_order = 5;

-- 4. Mobile Specialist items 4 & 5
UPDATE public.checklist_templates
SET
  prompt = 'Missing models or variants',
  helper_prompt = 'None or Missing (list missing models/variants in note).',
  focus_question = NULL,
  answer_type = 'single_select',
  options = ARRAY['None', 'Missing'],
  is_required = true,
  is_active = true,
  config = '{"kind":"missing_models"}'::jsonb,
  updated_at = now()
WHERE template_key = 'Mobile Specialist' AND item_order = 4;

UPDATE public.checklist_templates
SET
  prompt = 'Counter staff training',
  helper_prompt = 'Done or Needed',
  focus_question = NULL,
  answer_type = 'single_select',
  options = ARRAY['Done', 'Needed'],
  is_required = true,
  is_active = true,
  config = '{"kind":"staff_training"}'::jsonb,
  updated_at = now()
WHERE template_key = 'Mobile Specialist' AND item_order = 5;

-- 5. Premium Reseller items 4 & 5
UPDATE public.checklist_templates
SET
  prompt = 'Display to norms',
  helper_prompt = 'Yes or No',
  focus_question = NULL,
  answer_type = 'yes_no',
  options = ARRAY['Yes', 'No'],
  is_required = true,
  is_active = true,
  config = '{"kind":"display_to_norms"}'::jsonb,
  updated_at = now()
WHERE template_key = 'Premium Reseller' AND item_order = 4;

UPDATE public.checklist_templates
SET
  prompt = 'Demo units working',
  helper_prompt = 'Yes or No',
  focus_question = NULL,
  answer_type = 'yes_no',
  options = ARRAY['Yes', 'No'],
  is_required = true,
  is_active = true,
  config = '{"kind":"demo_units_working"}'::jsonb,
  updated_at = now()
WHERE template_key = 'Premium Reseller' AND item_order = 5;

-- 6. Multi-Yard items 4 & 5
UPDATE public.checklist_templates
SET
  prompt = 'Our sales against other brands',
  helper_prompt = 'Ahead, Same, or Behind',
  focus_question = NULL,
  answer_type = 'single_select',
  options = ARRAY['Ahead', 'Same', 'Behind'],
  is_required = true,
  is_active = true,
  config = '{"kind":"sales_vs_other_brands"}'::jsonb,
  updated_at = now()
WHERE template_key = 'Multi-Yard' AND item_order = 4;

UPDATE public.checklist_templates
SET
  prompt = 'Our counter space',
  helper_prompt = 'Good, Needs more, or Low',
  focus_question = NULL,
  answer_type = 'single_select',
  options = ARRAY['Good', 'Needs more', 'Low'],
  is_required = true,
  is_active = true,
  config = '{"kind":"counter_space"}'::jsonb,
  updated_at = now()
WHERE template_key = 'Multi-Yard' AND item_order = 5;
