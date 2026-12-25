export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { CalendarDays } from 'lucide-react';
import { BdmDashboardClient, type BdmOutletListItem } from '@/components/BdmDashboardClient';
import { LogoutButton } from '@/components/LogoutButton';
import { OfflineSyncBanner } from '@/components/OfflineSyncBanner';
import { formatBillingMonth, getTodayIST, shiftMonth } from '@/lib/format';
import { requireBdmUser } from '@/lib/session';
import { buildSuggestedOutlets } from '@/lib/suggestions';
import type { ActionRow, ChecklistTemplateRow, MonthlyBillingRow, OutletRow } from '@/lib/types';

export default async function BdmDashboardPage() {
  const { user, supabase } = await requireBdmUser();

  const [outletsRes, latestMonthRes, actionsRes] = await Promise.all([
    supabase
      .from('outlets')
      .select(
        'id, outlet_code, outlet_name, outlet_type, raw_town, territory, assigned_bdm_id, owner_name, phone, onboarded_date, credit_term, credit_days, latitude, longitude, status, possible_duplicate, duplicate_reasons, duplicate_of_codes'
      )
      .is('merged_into_outlet_id', null)
      .order('outlet_code', { ascending: true }),
    supabase.rpc('get_current_billing_month'),
    supabase
      .from('actions')
      .select('id, visit_id, outlet_id, assigned_bdm_id, title, description, due_date, priority, status')
      .in('status', ['open', 'in_progress']),
  ]);

  const outlets = (outletsRes.data ?? []) as OutletRow[];
  const openActions = (actionsRes.data ?? []) as ActionRow[];
  const currentBillingMonth = (latestMonthRes.data as string | null) ?? null;

  const currentMonthStart = currentBillingMonth ?? null;
  const nextMonthStart = currentBillingMonth ? shiftMonth(currentBillingMonth, 1) : null;

  // Fetch billing rows, valid completed visits in current month, and checklists for offline cache
  const [billingRes, visitsRes, templatesRes] = await Promise.all([
    supabase
      .from('monthly_billing')
      .select('id, outlet_id, billing_month, units, value_inr')
      .order('billing_month', { ascending: false }),
    currentMonthStart && nextMonthStart
      ? supabase
          .from('visits')
          .select('outlet_id')
          .eq('status', 'completed')
          .eq('verification_state', 'valid')
          .eq('visit_outcome', 'met')
          .gte('visit_date_ist', currentMonthStart)
          .lt('visit_date_ist', nextMonthStart)
      : Promise.resolve({ data: [] as { outlet_id: string }[] }),
    supabase
      .from('checklist_templates')
      .select(
        'id, template_key, outlet_type, item_order, prompt, helper_prompt, focus_question, answer_type, options, is_required, is_active, config'
      )
      .eq('is_active', true)
      .order('item_order', { ascending: true }),
  ]);

  const checklistsByType: Record<string, ChecklistTemplateRow[]> = {};
  for (const row of (templatesRes.data ?? []) as ChecklistTemplateRow[]) {
    if (!checklistsByType[row.template_key]) checklistsByType[row.template_key] = [];
    checklistsByType[row.template_key].push(row);
  }
  const cacheOutlets = outlets.map((o) => ({
    outletId: o.id,
    outletCode: o.outlet_code,
    outletName: o.outlet_name,
    outletType: o.outlet_type ?? 'General Trade',
    ownerName: o.owner_name,
    phone: o.phone,
    creditTerm: o.credit_term,
    creditDays: o.credit_days,
    cachedAt: new Date().toISOString(),
  }));

  const billingRows = (billingRes.data ?? []) as MonthlyBillingRow[];
  const visitedOutletIdsThisMonth = new Set(
    ((visitsRes.data ?? []) as { outlet_id: string }[]).map((v) => v.outlet_id)
  );

  const billingByOutlet = new Map<string, MonthlyBillingRow[]>();
  for (const row of billingRows) {
    if (!billingByOutlet.has(row.outlet_id)) billingByOutlet.set(row.outlet_id, []);
    billingByOutlet.get(row.outlet_id)!.push(row);
  }

  const latestKey = currentBillingMonth?.slice(0, 7) ?? null;

  const listItems: BdmOutletListItem[] = outlets.map((o) => {
    const rows = billingByOutlet.get(o.id) ?? [];
    const hasAnyBilling = rows.some((r) => Number(r.value_inr) > 0 || Number(r.units) > 0);
    const latestRow = latestKey ? rows.find((r) => r.billing_month.slice(0, 7) === latestKey) : undefined;
    return {
      ...o,
      visitedThisMonth: visitedOutletIdsThisMonth.has(o.id),
      latestMonthValueInr: latestRow ? Number(latestRow.value_inr) : 0,
      latestMonthUnits: latestRow ? Number(latestRow.units) : 0,
      hasAnyBilling,
    };
  });

  const suggestions = buildSuggestedOutlets({
    outlets,
    billingRows,
    openActions,
    visitedOutletIdsThisMonth,
    currentBillingMonth,
    todayIST: getTodayIST(),
    limit: 8,
  });

  return (
    <div className="mx-auto min-h-screen max-w-lg pb-12">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              {user.bdm_code} • {user.territory}
            </div>
            <h1 className="truncate text-base font-semibold text-slate-900">{user.full_name}</h1>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/bdm/beat-plan"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Beat plan
            </Link>
            <LogoutButton />
          </div>
        </div>
      </header>

      <main className="px-4 pt-4">
        <OfflineSyncBanner
          cacheOutlets={cacheOutlets}
          cacheChecklistsByType={checklistsByType}
        />
        <BdmDashboardClient
          outlets={listItems}
          suggestions={suggestions}
          currentBillingMonthLabel={formatBillingMonth(currentBillingMonth)}
        />
      </main>
    </div>
  );
}
