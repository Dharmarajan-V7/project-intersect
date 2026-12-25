import { formatINR, getLastNMonths } from './format.ts';
import type { ActionRow, MonthlyBillingRow, OutletRow } from './types';

export type SuggestionPriority = 1 | 2 | 3 | 4;

export interface SuggestedOutlet {
  outlet: OutletRow;
  priority: SuggestionPriority;
  category:
    | 'action_due'
    | 'billing_dropped'
    | 'regular_unvisited'
    | 'no_billing_3_months'
    | 'never_billed';
  reason: string;
  secondary?: string;
}

export interface BuildSuggestionsInput {
  outlets: OutletRow[];
  billingRows: Pick<MonthlyBillingRow, 'outlet_id' | 'billing_month' | 'units' | 'value_inr'>[];
  openActions: Pick<ActionRow, 'outlet_id' | 'title' | 'due_date' | 'status'>[];
  visitedOutletIdsThisMonth: Set<string>;
  currentBillingMonth: string | null;
  todayIST: string;
  limit?: number;
}

/**
 * Returns up to 8 suggested outlets for today, deduplicated and ranked strictly:
 * 1. Actions we promised that are due (due_date <= todayIST)
 * 2. Billing dropped, or regular billers not yet visited this month
 * 3. No billing in the last 3 months
 * 4. Never billed
 */
export function buildSuggestedOutlets({
  outlets,
  billingRows,
  openActions,
  visitedOutletIdsThisMonth,
  currentBillingMonth,
  todayIST,
  limit = 8,
}: BuildSuggestionsInput): SuggestedOutlet[] {
  const billingByOutlet = new Map<string, Map<string, { units: number; value: number }>>();
  for (const row of billingRows) {
    const key = row.billing_month.slice(0, 7);
    if (!billingByOutlet.has(row.outlet_id)) billingByOutlet.set(row.outlet_id, new Map());
    billingByOutlet.get(row.outlet_id)!.set(key, {
      units: Number(row.units),
      value: Number(row.value_inr),
    });
  }

  const dueActionsByOutlet = new Map<string, Pick<ActionRow, 'outlet_id' | 'title' | 'due_date' | 'status'>[]>();
  for (const action of openActions) {
    if (action.status !== 'open' && action.status !== 'in_progress') continue;
    if (!action.due_date || action.due_date > todayIST) continue;
    if (!dueActionsByOutlet.has(action.outlet_id)) dueActionsByOutlet.set(action.outlet_id, []);
    dueActionsByOutlet.get(action.outlet_id)!.push(action);
  }

  const last6Keys = currentBillingMonth
    ? getLastNMonths(currentBillingMonth, 6).map((m) => m.slice(0, 7))
    : [];
  const last3Keys = last6Keys.slice(-3);
  const latestKey = last6Keys[last6Keys.length - 1] ?? null;
  const prevKey = last6Keys[last6Keys.length - 2] ?? null;

  const p1: (SuggestedOutlet & { sortScore: number })[] = [];
  const p2: (SuggestedOutlet & { sortScore: number })[] = [];
  const p3: (SuggestedOutlet & { sortScore: number })[] = [];
  const p4: (SuggestedOutlet & { sortScore: number })[] = [];

  for (const outlet of outlets) {
    // 1. Actions we promised that are due
    const dueActions = dueActionsByOutlet.get(outlet.id);
    if (dueActions && dueActions.length > 0) {
      const earliest = dueActions.sort((a, b) => (a.due_date ?? '').localeCompare(b.due_date ?? ''))[0];
      p1.push({
        outlet,
        priority: 1,
        category: 'action_due',
        reason: `Action due (${earliest.due_date}): ${earliest.title}`,
        secondary: dueActions.length > 1 ? `+${dueActions.length - 1} more due` : undefined,
        sortScore: earliest.due_date ? Number(earliest.due_date.replaceAll('-', '')) : 0,
      });
      continue;
    }

    const monthMap = billingByOutlet.get(outlet.id);
    const positiveMonths = monthMap
      ? [...monthMap.entries()].filter(([, v]) => v.value > 0 || v.units > 0)
      : [];

    // 4. Never billed
    if (positiveMonths.length === 0) {
      p4.push({
        outlet,
        priority: 4,
        category: 'never_billed',
        reason: 'Never billed',
        secondary: outlet.status === 'active' ? 'Active outlet with zero billing' : `Status: ${outlet.status}`,
        sortScore: outlet.status === 'active' ? 0 : 1,
      });
      continue;
    }

    if (!currentBillingMonth || !latestKey || !prevKey) continue;

    const latestVal = monthMap?.get(latestKey)?.value ?? 0;
    const prevVal = monthMap?.get(prevKey)?.value ?? 0;
    const last3PositiveCount = last3Keys.filter((k) => (monthMap?.get(k)?.value ?? 0) > 0).length;
    const last6PositiveCount = last6Keys.filter((k) => (monthMap?.get(k)?.value ?? 0) > 0).length;
    const visitedThisMonth = visitedOutletIdsThisMonth.has(outlet.id);

    // 2a. Billing dropped vs previous month
    if (prevVal > 0 && latestVal < prevVal) {
      const drop = prevVal - latestVal;
      const pct = Math.round((drop / prevVal) * 100);
      p2.push({
        outlet,
        priority: 2,
        category: 'billing_dropped',
        reason: `Billing dropped ${pct}% (${formatINR(prevVal)} → ${formatINR(latestVal)})`,
        secondary: visitedThisMonth ? 'Visited this month' : 'Not yet visited this month',
        sortScore: -drop, // largest rupee drop first
      });
      continue;
    }

    // 2b. Regular biller (billed >= 3 of last 6 months or >= 2 of last 3) not yet visited this month
    if (!visitedThisMonth && (last6PositiveCount >= 3 || last3PositiveCount >= 2)) {
      p2.push({
        outlet,
        priority: 2,
        category: 'regular_unvisited',
        reason: `Regular biller not visited this month (${last6PositiveCount}/6 months billed)`,
        secondary: latestVal > 0 ? `Latest month: ${formatINR(latestVal)}` : undefined,
        sortScore: -last6PositiveCount * 1000 - latestVal * 0.0001,
      });
      continue;
    }

    // 3. No billing in the last 3 months (has older historical billing)
    if (last3PositiveCount === 0 && positiveMonths.length > 0) {
      const lastBilledMonth = positiveMonths.map(([k]) => k).sort().pop()!;
      p3.push({
        outlet,
        priority: 3,
        category: 'no_billing_3_months',
        reason: `No billing in the last 3 months (last billed ${lastBilledMonth})`,
        secondary: visitedThisMonth ? 'Visited this month' : 'Not yet visited this month',
        sortScore: visitedThisMonth ? 1 : 0,
      });
    }
  }

  p1.sort((a, b) => a.sortScore - b.sortScore);
  p2.sort((a, b) => a.sortScore - b.sortScore);
  p3.sort((a, b) => a.sortScore - b.sortScore);
  p4.sort((a, b) => a.sortScore - b.sortScore);

  return [...p1, ...p2, ...p3, ...p4]
    .slice(0, limit)
    .map(({ sortScore: _ignore, ...rest }) => rest);
}
