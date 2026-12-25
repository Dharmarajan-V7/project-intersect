import type { ChecklistAnswerValue, ChecklistTemplateRow, OutletType } from './types';

export const MAX_CHECKLIST_ITEMS = 5;

export interface ChecklistSeedItem {
  item_order: 1 | 2 | 3 | 4 | 5;
  prompt: string;
  helper_prompt: string;
  focus_question: string | null;
  options: string[];
  kind: NonNullable<ChecklistTemplateRow['config']['kind']>;
}

/**
 * Exact 5-item checklist specification per outlet type.
 * Each outlet type embeds ONE focus question INSIDE an existing item (never a 6th item).
 */
export const FOCUS_QUESTIONS: Record<OutletType, { item_order: 1 | 2 | 3 | 4 | 5; question: string }> = {
  'General Trade': {
    item_order: 2,
    question: 'Which fast-selling model is out of stock?',
  },
  'Mobile Specialist': {
    item_order: 3,
    question: 'Do the counter staff know the current scheme?',
  },
  'Premium Reseller': {
    item_order: 2,
    question: 'Are demo units working and displayed properly?',
  },
  'Multi-Yard': {
    item_order: 1,
    question: 'How are our sales compared with other brands?',
  },
};

export function getDefaultChecklistForType(outletType: OutletType): ChecklistSeedItem[] {
  const focus = FOCUS_QUESTIONS[outletType];
  const base: Omit<ChecklistSeedItem, 'focus_question'>[] = [
    {
      item_order: 1,
      prompt: 'Sales against last month',
      helper_prompt: 'What is holding you back? (Stock, margin, demand, other.)',
      options: ['Stock', 'Margin', 'Demand', 'Other'],
      kind: 'sales_vs_last_month',
    },
    {
      item_order: 2,
      prompt: 'Stock and display',
      helper_prompt: 'Are models available and displayed as per norms? (Missing models; photo if display is wrong.)',
      options: ['As per norms', 'Display issue'],
      kind: 'stock_and_display',
    },
    {
      item_order: 3,
      prompt: 'Scheme and margin',
      helper_prompt: 'What will we do to help? (Scheme explained, margin request, action and due date.)',
      options: ['Scheme explained', 'Margin request', 'Action planned'],
      kind: 'scheme_and_margin',
    },
    {
      item_order: 4,
      prompt: 'Payment',
      helper_prompt: 'What is pending? (Amount collected, or reason and promised date.)',
      options: ['Collected', 'Pending'],
      kind: 'payment',
    },
    {
      item_order: 5,
      prompt: 'Next order',
      helper_prompt: 'What do you need? (Units, or follow-up date.)',
      options: ['Order expected', 'Follow-up needed'],
      kind: 'next_order',
    },
  ];

  return base.map((item) => ({
    ...item,
    focus_question: item.item_order === focus.item_order ? focus.question : null,
  }));
}

/**
 * Rule: "An item is complete once answered, whatever the answer."
 * Any non-empty field entered for that item counts as answered/complete.
 */
export function isChecklistItemComplete(answer: ChecklistAnswerValue | undefined | null): boolean {
  if (!answer) return false;
  return Object.values(answer).some((v) => typeof v === 'string' && v.trim().length > 0);
}

export function countCompletedChecklistItems(
  items: Pick<ChecklistTemplateRow, 'id' | 'item_order'>[],
  answersByOrder: Record<number, ChecklistAnswerValue | undefined>
): number {
  const capped = items.slice(0, MAX_CHECKLIST_ITEMS);
  return capped.filter((item) => isChecklistItemComplete(answersByOrder[item.item_order])).length;
}
