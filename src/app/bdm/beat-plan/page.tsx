export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { BeatPlannerClient } from '@/components/BeatPlannerClient';
import { getTodayIST } from '@/lib/format';
import { requireBdmUser } from '@/lib/session';
import { getWeekDatesIST, prefillWeeklyBeatPlan } from '@/lib/stage4-helpers';
import { buildSuggestedOutlets } from '@/lib/suggestions';
import type { ActionRow, MonthlyBillingRow, OutletRow } from '@/lib/types';

export default async function BdmBeatPlanPage() {
  const { user, supabase } = await requireBdmUser();
  const todayIST = getTodayIST();
  const weekDates = getWeekDatesIST(todayIST, 6);

  const [outletsRes, latestMonthRes, billingRes, actionsRes, savedPlansRes] = await Promise.all([
    supabase
      .from('outlets')
      .select(
        'id, outlet_code, outlet_name, outlet_type, raw_town, territory, assigned_bdm_id, owner_name, phone, onboarded_date, credit_term, credit_days, latitude, longitude, status, possible_duplicate, duplicate_reasons, duplicate_of_codes'
      )
      .is('merged_into_outlet_id', null),
    supabase.rpc('get_current_billing_month'),
    supabase.from('monthly_billing').select('id, outlet_id, billing_month, units, value_inr'),
    supabase
      .from('actions')
      .select('id, visit_id, outlet_id, assigned_bdm_id, title, description, due_date, priority, status')
      .in('status', ['open', 'in_progress']),
    supabase
      .from('beat_plans')
      .select('id, planned_date, outlet_id, stop_sequence')
      .gte('planned_date', weekDates[0])
      .lte('planned_date', weekDates[weekDates.length - 1])
      .order('planned_date', { ascending: true })
      .order('stop_sequence', { ascending: true }),
  ]);

  const outlets = (outletsRes.data ?? []) as OutletRow[];
  const outletMap = new Map(outlets.map((o) => [o.id, o]));
  const suggestions = buildSuggestedOutlets({
    outlets,
    billingRows: (billingRes.data ?? []) as MonthlyBillingRow[],
    openActions: (actionsRes.data ?? []) as ActionRow[],
    visitedOutletIdsThisMonth: new Set(),
    currentBillingMonth: (latestMonthRes.data as string | null) ?? null,
    todayIST,
    limit: 18,
  });

  const reasonByOutlet = new Map(suggestions.map((s) => [s.outlet.id, s.reason]));
  const prefilled = prefillWeeklyBeatPlan(
    suggestions.map((s) => s.outlet.id),
    weekDates
  ).map((p) => {
    const o = outletMap.get(p.outlet_id);
    return {
      ...p,
      outlet_code: o?.outlet_code ?? '',
      outlet_name: o?.outlet_name ?? null,
      reason: reasonByOutlet.get(p.outlet_id),
    };
  });

  const initialStops = (savedPlansRes.data ?? []).map((s) => {
    const o = outletMap.get(s.outlet_id);
    return {
      id: s.id,
      planned_date: s.planned_date,
      outlet_id: s.outlet_id,
      outlet_code: o?.outlet_code ?? '',
      outlet_name: o?.outlet_name ?? null,
      stop_sequence: s.stop_sequence ?? 1,
      reason: reasonByOutlet.get(s.outlet_id),
    };
  });

  return (
    <div className="mx-auto min-h-screen max-w-lg pb-12">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur">
        <div className="flex items-center gap-3">
          <Link
            href="/bdm"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700"
            aria-label="Back to dashboard"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="text-[11px] font-medium text-slate-500">
              {user.bdm_code} • {user.territory}
            </div>
            <h1 className="text-base font-semibold text-slate-900">Weekly Beat Planner</h1>
          </div>
        </div>
      </header>

      <main className="px-4 pt-4">
        <BeatPlannerClient
          weekDates={weekDates}
          initialStops={initialStops}
          prefilled={prefilled}
        />
      </main>
    </div>
  );
}
