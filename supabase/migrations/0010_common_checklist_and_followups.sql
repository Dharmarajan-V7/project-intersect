-- Stage 10: Replace type-specific checklist & focus questions with the 5 common items
-- Updates checklist_templates in place so all existing checklist_answers rows
-- (and their template_item_id foreign keys) remain intact.

UPDATE public.checklist_templates
SET
  prompt = CASE item_order
    WHEN 1 THEN 'Are all company products available in the shop?'
    WHEN 2 THEN 'Is there sufficient stock to meet customer demand?'
    WHEN 3 THEN 'How is the recent sales performance?'
    WHEN 4 THEN 'Is the shop owner satisfied with product quality, pricing and delivery?'
    WHEN 5 THEN 'Would the shop owner like to place a new order?'
  END,
  helper_prompt = CASE item_order
    WHEN 1 THEN 'Yes or No'
    WHEN 2 THEN 'Yes or No'
    WHEN 3 THEN 'Good, average, or poor (last two months shown below).'
    WHEN 4 THEN 'Yes or No'
    WHEN 5 THEN 'Yes or No (if yes, enter units).'
  END,
  focus_question = NULL,
  options = CASE item_order
    WHEN 1 THEN ARRAY['Yes', 'No']
    WHEN 2 THEN ARRAY['Yes', 'No']
    WHEN 3 THEN ARRAY['Good', 'Average', 'Poor']
    WHEN 4 THEN ARRAY['Yes', 'No']
    WHEN 5 THEN ARRAY['Yes', 'No']
  END,
  config = CASE item_order
    WHEN 1 THEN '{"kind":"products_available"}'::jsonb
    WHEN 2 THEN '{"kind":"stock_sufficient"}'::jsonb
    WHEN 3 THEN '{"kind":"sales_performance","show_last_two_months":true}'::jsonb
    WHEN 4 THEN '{"kind":"owner_satisfied"}'::jsonb
    WHEN 5 THEN '{"kind":"new_order"}'::jsonb
  END,
  updated_at = now()
WHERE item_order BETWEEN 1 AND 5;
