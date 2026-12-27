import type { ChecklistAnswerValue, ChecklistTemplateRow, OutletType } from './types';

export const MAX_CHECKLIST_ITEMS = 5;

export interface ChecklistSeedItem {
  item_order: 1 | 2 | 3 | 4 | 5;
  prompt: string;
  helper_prompt: string;
  focus_question: null;
  answer_type: 'yes_no' | 'single_select' | 'structured';
  options: string[];
  kind: string;
}

const SHARED_ITEMS_1_TO_3: readonly ChecklistSeedItem[] = [
  {
    item_order: 1,
    prompt: 'Sales against last month',
    helper_prompt: 'Compare against the last two months shown below.',
    focus_question: null,
    answer_type: 'single_select',
    options: ['Up', 'Same', 'Down'],
    kind: 'sales_vs_last_month',
  },
  {
    item_order: 2,
    prompt: 'What is holding sales back',
    helper_prompt: 'Pick the main blocker and add a short note if helpful.',
    focus_question: null,
    answer_type: 'single_select',
    options: ['Stock', 'Margin', 'Demand', 'Price', 'Display', 'None'],
    kind: 'sales_blocker',
  },
  {
    item_order: 3,
    prompt: 'What we will do to help',
    helper_prompt: 'Action text, BDM / Company button, and due date — or No help needed.',
    focus_question: null,
    answer_type: 'structured',
    options: ['BDM', 'Company', 'No help needed'],
    kind: 'help_action',
  },
] as const;

export const OUTLET_TYPE_CHECKLIST_ITEMS: Record<OutletType, readonly ChecklistSeedItem[]> = {
  'General Trade': [
    ...SHARED_ITEMS_1_TO_3,
    {
      item_order: 4,
      prompt: 'Stock of fast-selling models',
      helper_prompt: 'Yes or No (add note for missing models if No).',
      focus_question: null,
      answer_type: 'yes_no',
      options: ['Yes', 'No'],
      kind: 'fast_moving_stock',
    },
    {
      item_order: 5,
      prompt: 'Scheme explained',
      helper_prompt: 'Yes or No',
      focus_question: null,
      answer_type: 'yes_no',
      options: ['Yes', 'No'],
      kind: 'scheme_explained',
    },
  ],
  'Mobile Specialist': [
    ...SHARED_ITEMS_1_TO_3,
    {
      item_order: 4,
      prompt: 'Missing models or variants',
      helper_prompt: 'None or Missing (list missing models/variants in note).',
      focus_question: null,
      answer_type: 'single_select',
      options: ['None', 'Missing'],
      kind: 'missing_models',
    },
    {
      item_order: 5,
      prompt: 'Counter staff training',
      helper_prompt: 'Done or Needed',
      focus_question: null,
      answer_type: 'single_select',
      options: ['Done', 'Needed'],
      kind: 'staff_training',
    },
  ],
  'Premium Reseller': [
    ...SHARED_ITEMS_1_TO_3,
    {
      item_order: 4,
      prompt: 'Display to norms',
      helper_prompt: 'Yes or No',
      focus_question: null,
      answer_type: 'yes_no',
      options: ['Yes', 'No'],
      kind: 'display_to_norms',
    },
    {
      item_order: 5,
      prompt: 'Demo units working',
      helper_prompt: 'Yes or No',
      focus_question: null,
      answer_type: 'yes_no',
      options: ['Yes', 'No'],
      kind: 'demo_units_working',
    },
  ],
  'Multi-Yard': [
    ...SHARED_ITEMS_1_TO_3,
    {
      item_order: 4,
      prompt: 'Our sales against other brands',
      helper_prompt: 'Ahead, Same, or Behind',
      focus_question: null,
      answer_type: 'single_select',
      options: ['Ahead', 'Same', 'Behind'],
      kind: 'sales_vs_other_brands',
    },
    {
      item_order: 5,
      prompt: 'Our counter space',
      helper_prompt: 'Good, Needs more, or Low',
      focus_question: null,
      answer_type: 'single_select',
      options: ['Good', 'Needs more', 'Low'],
      kind: 'counter_space',
    },
  ],
};

function hasText(v: unknown): boolean {
  return typeof v === 'string' && v.trim().length > 0;
}

function isIsoDate(v: unknown): boolean {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim());
}

/**
 * Checks whether a single checklist item (1..5) is completely answered.
 * - Item 3 ("What we will do to help") requires action text, owner (bdm/company), and due date.
 * - Items 1, 2, 4, 5 require a selected option (`choice`).
 * - Legacy saved answers continue to count as complete.
 */
export function isChecklistItemComplete(
  answer: ChecklistAnswerValue | undefined | null,
  itemOrder?: number
): boolean {
  if (!answer) return false;

  if (itemOrder === 3) {
    if (answer.choice === 'No help needed') return true;
    const hasAction = hasText(answer.agreed_action);
    const hasOwner = answer.agreed_owner === 'bdm' || answer.agreed_owner === 'company';
    const hasDue = isIsoDate(answer.agreed_due_date);
    if (hasAction && hasOwner && hasDue) return true;
    // Allow legacy saved item-3 answers (which used `choice`) to remain readable/complete
    if (!hasAction && !hasOwner && !hasDue && hasText(answer.choice)) return true;
    return false;
  }

  if (hasText(answer.choice)) {
    return true;
  }

  // Legacy answers (for old saved rows & backwards compatibility)
  return Object.entries(answer).some(([k, v]) => {
    if (k === 'payment_pending' || k === 'selected_followups' || k === 'original_prompt') {
      return false;
    }
    return typeof v === 'string' && v.trim().length > 0;
  });
}

export function countCompletedChecklistItems(
  items: Pick<ChecklistTemplateRow, 'id' | 'item_order'>[],
  answersByOrder: Record<number, ChecklistAnswerValue | undefined>
): number {
  const capped = items.slice(0, MAX_CHECKLIST_ITEMS);
  return capped.filter((item) =>
    isChecklistItemComplete(answersByOrder[item.item_order], item.item_order)
  ).length;
}

export function validateVisitChecklistCompletion(
  requiredItems: { item_order: number; prompt: string }[],
  answersByOrder: Record<number, ChecklistAnswerValue | undefined>
): {
  complete: boolean;
  missingItems: { item_order: number; prompt: string }[];
} {
  const missingItems = requiredItems
    .slice(0, MAX_CHECKLIST_ITEMS)
    .filter((item) => !isChecklistItemComplete(answersByOrder[item.item_order], item.item_order))
    .sort((a, b) => a.item_order - b.item_order);

  return {
    complete: missingItems.length === 0,
    missingItems,
  };
}

const ANSWER_FIELD_LABELS: Record<string, string> = {
  choice: 'Answer',
  note: 'Note',
  agreed_action: 'Action',
  agreed_owner: 'Owner',
  agreed_due_date: 'Due date',
  // Legacy labels preserved so all past saved visit answers render cleanly
  new_order_units: 'Order units',
  payment_pending: 'Payment pending',
  payment_outstanding_inr: 'Outstanding ₹',
  payment_expected_date: 'Expected payment date',
  unavailable_products: 'Unavailable products',
  replenishment_needed: 'Needs replenishment',
  poor_sales_reasons: 'Poor sales reasons',
  dissatisfied_problems: 'Problems',
  display_fix_needed: 'Display fix needed',
  display_action: 'Display action',
  display_owner: 'Display action owner',
  display_due_date: 'Display due date',
  no_order_reason: 'No order reason',
  blocker: 'Blocker',
  display_status: 'Display',
  missing_models: 'Missing models',
  scheme_status: 'Scheme',
  action_text: 'Action',
  due_date: 'Due',
  payment_status: 'Payment',
  amount_collected_inr: 'Collected ₹',
  pending_reason: 'Pending reason',
  promised_date: 'Promised',
  order_status: 'Order',
  expected_units: 'Units',
  followup_date: 'Follow-up',
  focus_answer: 'Focus',
  option: 'Choice',
};

/**
 * Formats a stored checklist answer JSON object into a concise readable summary
 * for the manager console.
 */
export function formatChecklistAnswerSummary(answerJson: unknown): string {
  if (!answerJson || typeof answerJson !== 'object') return '—';
  const parts: string[] = [];
  for (const [k, v] of Object.entries(answerJson as Record<string, unknown>)) {
    if (k === 'selected_followups' || k === 'original_prompt') continue;
    if (typeof v !== 'string') continue;
    const trimmed = v.trim();
    if (!trimmed) continue;
    const label = ANSWER_FIELD_LABELS[k] ?? k;
    parts.push(`${label}: ${trimmed}`);
  }
  return parts.length > 0 ? parts.join(' • ') : '—';
}
