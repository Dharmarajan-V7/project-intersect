export type UserRole = 'bdm' | 'manager';

export type OutletType =
  | 'General Trade'
  | 'Mobile Specialist'
  | 'Premium Reseller'
  | 'Multi-Yard';

export const OUTLET_TYPES: readonly OutletType[] = [
  'General Trade',
  'Mobile Specialist',
  'Premium Reseller',
  'Multi-Yard',
] as const;

export type OutletStatus = 'active' | 'dormant' | 'hold' | 'inactive' | 'unknown';

export type CreditTerm = 'cod' | 'days' | 'unknown';

export interface AppUser {
  id: string;
  auth_user_id: string | null;
  bdm_code: string | null;
  full_name: string;
  role: UserRole;
  territory: string | null;
  is_active: boolean;
  joined_date: string | null;
  pin_updated_at: string | null;
  disabled_at: string | null;
  is_demo?: boolean;
}

export interface OutletRow {
  id: string;
  outlet_code: string;
  outlet_name: string | null;
  outlet_type: OutletType | string | null;
  raw_town: string;
  territory: string;
  assigned_bdm_id: string;
  owner_name: string | null;
  phone: string | null;
  onboarded_date: string | null;
  credit_term: CreditTerm;
  credit_days: number | null;
  latitude: number | null;
  longitude: number | null;
  status: OutletStatus;
  possible_duplicate: boolean;
  duplicate_reasons: string[];
  duplicate_of_codes: string[];
  is_demo?: boolean;
  outstanding_opening_inr?: number | string | null;
  outstanding_as_of_date?: string | null;
  outstanding_updated_at?: string | null;
}

export interface MonthlyBillingRow {
  id: string;
  outlet_id: string;
  billing_month: string; // YYYY-MM-01
  units: number;
  value_inr: number;
}

export interface ValidVisitRow {
  id: string;
  bdm_id: string;
  outlet_id: string;
  started_at: string;
  visit_date_ist: string;
  ended_at: string | null;
  duration_seconds: number | null;
  status: 'in_progress' | 'completed' | 'abandoned';
  purpose: string | null;
  notes: string | null;
}

export interface ActionRow {
  id: string;
  visit_id: string | null;
  outlet_id: string;
  assigned_bdm_id: string;
  title: string;
  description: string | null;
  due_date: string | null;
  priority: 'low' | 'normal' | 'high';
  status: 'open' | 'in_progress' | 'done' | 'cancelled';
}

export type ChecklistKind =
  | 'products_available'
  | 'stock_sufficient'
  | 'sales_performance'
  | 'owner_satisfied'
  | 'display_demo_norms'
  // Legacy kinds kept for backwards compatibility with older saved rows
  | 'new_order'
  | 'sales_vs_last_month'
  | 'stock_and_display'
  | 'scheme_and_margin'
  | 'payment'
  | 'next_order';

export type FollowUpKey =
  | 'payment_pending'
  | 'products_unavailable'
  | 'low_stock'
  | 'poor_sales'
  | 'dissatisfied'
  | 'display_not_as_per_norms';

export interface ChecklistTemplateRow {
  id: string;
  template_key: OutletType;
  outlet_type: OutletType;
  item_order: 1 | 2 | 3 | 4 | 5;
  prompt: string;
  helper_prompt: string | null;
  focus_question: string | null;
  answer_type: 'yes_no' | 'number' | 'text' | 'single_select' | 'structured';
  options: string[] | null;
  is_required: boolean;
  is_active: boolean;
  config: {
    kind?: ChecklistKind;
    show_last_two_months?: boolean;
    [key: string]: unknown;
  };
}

export interface ChecklistAnswerValue {
  // Per-outlet-type 5 required items
  choice?: string;
  agreed_action?: string;
  agreed_owner?: 'bdm' | 'company' | '';
  agreed_due_date?: string;
  note?: string;

  // Preserved original question text for historical answers
  original_prompt?: string;

  // Legacy fields kept so existing saved visit answers continue to render cleanly
  new_order_units?: string;
  payment_pending?: 'Yes' | 'No' | '';
  selected_followups?: FollowUpKey[];
  payment_outstanding_inr?: string;
  payment_expected_date?: string;
  unavailable_products?: string;
  replenishment_needed?: string;
  poor_sales_reasons?: string;
  dissatisfied_problems?: string;
  display_fix_needed?: string;
  display_action?: string;
  display_owner?: 'bdm' | 'company' | '';
  display_due_date?: string;
  no_order_reason?: string;
  focus_answer?: string;
  blocker?: 'Stock' | 'Margin' | 'Demand' | 'Other' | '';
  display_status?: 'As per norms' | 'Display issue' | '';
  missing_models?: string;
  photo_name?: string;
  scheme_status?: 'Scheme explained' | 'Margin request' | 'Action planned' | '';
  action_text?: string;
  due_date?: string;
  payment_status?: 'Collected' | 'Pending' | '';
  amount_collected_inr?: string;
  pending_reason?: string;
  promised_date?: string;
  order_status?: 'Order expected' | 'Follow-up needed' | '';
  expected_units?: string;
  followup_date?: string;
}
