export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { Download } from 'lucide-react';
import { ManagerBdmTable, type ManagerBdmItem } from '@/components/ManagerBdmTable';
import { ManagerNav } from '@/components/ManagerNav';
import {
  formatBillingMonth,
  formatDateIST,
  formatDateTimeIST,
  formatINR,
  getTodayIST,
  shiftMonth,
} from '@/lib/format';
import { requireManagerUser } from '@/lib/session';
import {
  classifyOutletBillingBucket,
  computeWhereTimeGoes,
  type TimeBucket,
} from '@/lib/stage4-helpers';
import { buildSuggestedOutlets } from '@/lib/suggestions';
import type { ActionRow, MonthlyBillingRow, OutletRow } from '@/lib/types';

export default async function ManagerDashboardPage() {
  const { user, supabase } = await requireManagerUser();
  const todayIST = getTodayIST();

  const [bdmsRes, outletsRes, latestMonthRes, billingRes, visitsRes, actionsRes, collectionsRes, ordersRes] =
    await Promise.all([
      supabase
        .from('users')
        .select('id, bdm_code, full_name, territory, is_active, pin_updated_at, disabled_at')
        .eq('role', 'bdm')
        .order('bdm_code', { ascending: true }),
      supabase
        .from('outlets')
        .select(
          'id, outlet_code, outlet_name, outlet_type, raw_town, territory, assigned_bdm_id, owner_name, phone, onboarded_date, credit_term, credit_days, latitude, longitude, status, possible_duplicate, duplicate_reasons, duplicate_of_codes'
        )
        .is('merged_into_outlet_id', null),
      supabase.rpc('get_current_billing_month'),
      supabase.from('monthly_billing').select('id, outlet_id, billing_month, units, value_inr'),
      supabase
        .from('visits')
        .select('id, bdm_id, outlet_id, visit_date_ist, started_at, ended_at, duration_seconds, status, verification_state, visit_outcome')
        .order('started_at', { ascending: false })
        .limit(5000),
      supabase
        .from('actions')
        .select('id, visit_id, outlet_id, assigned_bdm_id, owner_party, title, description, due_date, priority, status'),
      supabase
        .from('collections')
        .select('bdm_id, collected_date_ist, amount_inr'),
      supabase
        .from('orders')
        .select('bdm_id, ordered_date_ist, units, total_value_inr'),
    ]);

  const bdmsRaw = bdmsRes.data ?? [];
  const outlets = (outletsRes.data ?? []) as OutletRow[];
  const billingRows = (billingRes.data ?? []) as MonthlyBillingRow[];
  const allVisits = visitsRes.data ?? [];
  const allActions = (actionsRes.data ?? []) as (ActionRow & { owner_party: string })[];
  const currentMonth = (latestMonthRes.data as string | null) ?? null;
  const nextMonth = currentMonth ? shiftMonth(currentMonth, 1) : null;
  const lastMonthKey = currentMonth ? shiftMonth(currentMonth, -1).slice(0, 7) : null;

  const inCurrentMonth = (dateStr: string | null) => {
    if (!dateStr || !currentMonth || !nextMonth) return false;
    return dateStr >= currentMonth && dateStr < nextMonth;
  };

  // Billing buckets for "Where time goes"
  const billingByOutlet = new Map<string, MonthlyBillingRow[]>();
  for (const r of billingRows) {
    if (!billingByOutlet.has(r.outlet_id)) billingByOutlet.set(r.outlet_id, []);
    billingByOutlet.get(r.outlet_id)!.push(r);
  }
  const bucketByOutlet = new Map<string, TimeBucket>();
  for (const o of outlets) {
    bucketByOutlet.set(
      o.id,
      classifyOutletBillingBucket(billingByOutlet.get(o.id) ?? [], lastMonthKey)
    );
  }

  const monthVisits = allVisits.filter((v) => inCurrentMonth(v.visit_date_ist));
  const whereTimeGoes = computeWhereTimeGoes(monthVisits, bucketByOutlet);

  // Per-BDM facts (Today + Month) — NO single score
  const outletsByBdm = new Map<string, OutletRow[]>();
  for (const o of outlets) {
    if (!outletsByBdm.has(o.assigned_bdm_id)) outletsByBdm.set(o.assigned_bdm_id, []);
    outletsByBdm.get(o.assigned_bdm_id)!.push(o);
  }

  const validVisitedAll = new Set(
    monthVisits
      .filter((v) => v.status === 'completed' && v.verification_state === 'valid' && v.visit_outcome === 'met')
      .map((v) => v.outlet_id)
  );

  const bdmMetrics = bdmsRaw.map((b) => {
    const assigned = outletsByBdm.get(b.id) ?? [];
    const bVisitsToday = allVisits.filter((v) => v.bdm_id === b.id && v.visit_date_ist === todayIST);
    const inVisitNow = allVisits.some((v) => v.bdm_id === b.id && v.status === 'in_progress' && v.ended_at === null);
    const lastTap = allVisits.find((v) => v.bdm_id === b.id)?.started_at ?? null;

    const bMonthVisits = monthVisits.filter((v) => v.bdm_id === b.id);
    const valid = bMonthVisits.filter((v) => v.verification_state === 'valid' && v.visit_outcome === 'met');
    const review = bMonthVisits.filter((v) => v.verification_state === 'needs_review');
    const rejected = bMonthVisits.filter((v) => v.verification_state === 'rejected');
    const covered = new Set(valid.map((v) => v.outlet_id)).size;
    const avgMin =
      valid.length > 0
        ? Math.round(valid.reduce((s, v) => s + (v.duration_seconds ?? 0), 0) / valid.length / 60)
        : 0;

    const colInr = (collectionsRes.data ?? [])
      .filter((c) => c.bdm_id === b.id && inCurrentMonth(c.collected_date_ist))
      .reduce((s, c) => s + Number(c.amount_inr), 0);

    const bOrders = (ordersRes.data ?? []).filter((o) => o.bdm_id === b.id && inCurrentMonth(o.ordered_date_ist));
    const orderUnits = bOrders.reduce((s, o) => s + Number(o.units), 0);
    const orderVal = bOrders.reduce((s, o) => s + Number(o.total_value_inr), 0);

    const overdueActions = allActions.filter(
      (a) =>
        a.assigned_bdm_id === b.id &&
        (a.status === 'open' || a.status === 'in_progress') &&
        a.due_date &&
        a.due_date < todayIST
    ).length;

    return {
      id: b.id,
      code: b.bdm_code ?? '',
      name: b.full_name,
      territory: b.territory ?? '',
      inVisitNow,
      visitsDoneToday: bVisitsToday.filter((v) => v.status === 'completed').length,
      lastTap,
      assigned: assigned.length,
      covered,
      yetToVisit: Math.max(0, assigned.length - covered),
      valid: valid.length,
      review: review.length,
      rejected: rejected.length,
      avgMin,
      colInr,
      orderUnits,
      orderVal,
      overdueActions,
    };
  });

  const priorityNotVisited = buildSuggestedOutlets({
    outlets: outlets.filter((o) => !validVisitedAll.has(o.id)),
    billingRows,
    openActions: allActions.filter((a) => a.status === 'open' || a.status === 'in_progress'),
    visitedOutletIdsThisMonth: validVisitedAll,
    currentBillingMonth: currentMonth,
    todayIST,
    limit: 12,
  });

  const companyActions = allActions.filter(
    (a) => a.owner_party === 'company' && (a.status === 'open' || a.status === 'in_progress')
  );
  const outletById = new Map(outlets.map((o) => [o.id, o]));

  const bdmsForTable: ManagerBdmItem[] = bdmsRaw.map((b) => ({
    id: b.id,
    bdm_code: b.bdm_code ?? '',
    full_name: b.full_name,
    territory: b.territory ?? '',
    is_active: b.is_active,
    pin_updated_at: b.pin_updated_at,
    disabled_at: b.disabled_at,
    outletCount: (outletsByBdm.get(b.id) ?? []).length,
  }));

  return (
    <div className="min-h-screen bg-[#f6f7f9]">
      <ManagerNav active="dashboard" managerName={user.full_name} />

      <main className="mx-auto max-w-7xl space-y-6 px-6 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Manager Overview
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Current month: <strong>{formatBillingMonth(currentMonth)}</strong> • Facts and
              reasons per BDM (no composite score).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {['outlets', 'visits', 'actions', 'collections', 'orders'].map((t) => (
              <a
                key={t}
                href={`/api/manager/export?type=${t}`}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium capitalize text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                {t} CSV
              </a>
            ))}
          </div>
        </div>

        {/* Today Live Snapshot */}
        <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">
            Today ({formatDateIST(todayIST)}) — Live Status
          </div>
          <div className="grid grid-cols-2 gap-3 p-5 md:grid-cols-4 lg:grid-cols-6">
            {bdmMetrics.map((m) => (
              <div
                key={m.id}
                className={`rounded-xl border p-3 text-xs ${
                  m.inVisitNow ? 'border-emerald-300 bg-emerald-50/70' : 'border-slate-200 bg-slate-50/50'
                }`}
              >
                <div className="font-semibold text-slate-900">{m.code} {m.name}</div>
                <div className="text-[11px] text-slate-500">{m.territory}</div>
                <div className="mt-1.5 font-medium text-slate-800">
                  {m.inVisitNow ? 'In a visit now' : `${m.visitsDoneToday} done today`}
                </div>
                <div className="text-[10px] text-slate-500">
                  Last tap: {m.lastTap ? formatDateTimeIST(m.lastTap) : '—'}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Month per BDM (Facts only — no score) */}
        <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">
            Month per BDM ({formatBillingMonth(currentMonth)})
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2.5">BDM</th>
                <th className="px-3 py-2.5 text-right">Assigned</th>
                <th className="px-3 py-2.5 text-right">Covered</th>
                <th className="px-3 py-2.5 text-right">Yet</th>
                <th className="px-3 py-2.5 text-right">Valid</th>
                <th className="px-3 py-2.5 text-right">Review</th>
                <th className="px-3 py-2.5 text-right">Rejected</th>
                <th className="px-3 py-2.5 text-right">Avg Min</th>
                <th className="px-3 py-2.5 text-right">Collections</th>
                <th className="px-3 py-2.5 text-right">Orders</th>
                <th className="px-3 py-2.5 text-right">Overdue Act.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {bdmMetrics.map((m) => (
                <tr key={m.id}>
                  <td className="px-3 py-2.5 font-medium text-slate-900">
                    {m.code} {m.name} <span className="text-slate-400">({m.territory})</span>
                  </td>
                  <td className="px-3 py-2.5 text-right">{m.assigned}</td>
                  <td className="px-3 py-2.5 text-right font-semibold text-emerald-700">{m.covered}</td>
                  <td className="px-3 py-2.5 text-right">{m.yetToVisit}</td>
                  <td className="px-3 py-2.5 text-right">{m.valid}</td>
                  <td className="px-3 py-2.5 text-right text-amber-700">{m.review}</td>
                  <td className="px-3 py-2.5 text-right text-red-700">{m.rejected}</td>
                  <td className="px-3 py-2.5 text-right">{m.avgMin}</td>
                  <td className="px-3 py-2.5 text-right">{formatINR(m.colInr)}</td>
                  <td className="px-3 py-2.5 text-right">{m.orderUnits}u ({formatINR(m.orderVal)})</td>
                  <td className="px-3 py-2.5 text-right font-semibold text-red-700">{m.overdueActions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* Where Time Goes + Company Actions + Priority Outlets Not Visited */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900">Where Time Goes</h2>
            <p className="mt-0.5 text-xs text-slate-500">Current month visits &amp; minutes by billing bucket.</p>
            <div className="mt-4 space-y-3 text-xs">
              <div className="flex justify-between rounded-xl bg-emerald-50 px-3 py-2.5">
                <span className="font-medium text-emerald-900">Billed last month</span>
                <span className="font-semibold text-emerald-900">
                  {whereTimeGoes.billed_last_month.visits} visits • {whereTimeGoes.billed_last_month.minutes} min
                </span>
              </div>
              <div className="flex justify-between rounded-xl bg-amber-50 px-3 py-2.5">
                <span className="font-medium text-amber-900">Quiet</span>
                <span className="font-semibold text-amber-900">
                  {whereTimeGoes.quiet.visits} visits • {whereTimeGoes.quiet.minutes} min
                </span>
              </div>
              <div className="flex justify-between rounded-xl bg-slate-100 px-3 py-2.5">
                <span className="font-medium text-slate-800">Never billed</span>
                <span className="font-semibold text-slate-900">
                  {whereTimeGoes.never_billed.visits} visits • {whereTimeGoes.never_billed.minutes} min
                </span>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900">
              Company Actions Waiting ({companyActions.length})
            </h2>
            <ul className="mt-3 space-y-2 text-xs">
              {companyActions.length === 0 ? (
                <li className="text-slate-500">No open company actions.</li>
              ) : (
                companyActions.slice(0, 8).map((a) => {
                  const o = outletById.get(a.outlet_id);
                  return (
                    <li key={a.id} className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-2.5">
                      <div className="font-semibold text-indigo-950">{a.title}</div>
                      <div className="text-indigo-700">
                        {o?.outlet_code ?? ''} • Due {formatDateIST(a.due_date)}
                      </div>
                    </li>
                  );
                })
              )}
            </ul>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900">
              Priority Outlets Not Visited
            </h2>
            <ul className="mt-3 space-y-2 text-xs">
              {priorityNotVisited.slice(0, 8).map((p) => (
                <li key={p.outlet.id}>
                  <Link
                    href={`/manager/outlets/${p.outlet.id}`}
                    className="block rounded-xl border border-slate-100 bg-slate-50 p-2.5 hover:border-slate-300"
                  >
                    <div className="font-semibold text-slate-900">
                      {p.outlet.outlet_code} — {p.outlet.outlet_name ?? '(Unnamed)'}
                    </div>
                    <div className="text-slate-600">{p.reason}</div>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>

        {/* BDMs & Access Management */}
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-slate-900">BDMs &amp; Login Access</h2>
          <ManagerBdmTable initialBdms={bdmsForTable} />
        </section>
      </main>
    </div>
  );
}
