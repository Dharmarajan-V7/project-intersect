export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { Download, CheckCircle2, Clock, AlertTriangle } from 'lucide-react';
import { ManagerBdmTable, type ManagerBdmItem } from '@/components/ManagerBdmTable';
import {
  ManagerCompanyActionsList,
  type ManagerCompanyActionItem,
} from '@/components/ManagerCompanyActionsList';
import { ManagerNav } from '@/components/ManagerNav';
import { TestModeBanner } from '@/components/TestModeBanner';
import { fetchAllMonthlyBilling } from '@/lib/billing-queries';
import {
  formatBillingMonth,
  formatDateIST,
  formatDateTimeIST,
  formatINR,
  getTodayIST,
  shiftMonth,
} from '@/lib/format';
import { requireManagerUser } from '@/lib/session';
import { isSimulatedVisit, isSimulationModeEnabled } from '@/lib/simulation-guard';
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
  const simMode = isSimulationModeEnabled();

  const [bdmsRes, outletsRes, demoOutletsRes, latestMonthRes, billingRes, visitsRes, demoVisitsRes, actionsRes, collectionsRes, ordersRes] =
    await Promise.all([
      supabase
        .from('users')
        .select('id, bdm_code, full_name, territory, is_active, pin_updated_at, disabled_at')
        .eq('role', 'bdm')
        .eq('is_demo', false)
        .order('bdm_code', { ascending: true }),
      supabase
        .from('outlets')
        .select(
          'id, outlet_code, outlet_name, outlet_type, raw_town, territory, assigned_bdm_id, owner_name, phone, onboarded_date, credit_term, credit_days, latitude, longitude, status, possible_duplicate, duplicate_reasons, duplicate_of_codes'
        )
        .eq('is_demo', false)
        .is('merged_into_outlet_id', null),
      supabase
        .from('outlets')
        .select('id, outlet_code, outlet_name')
        .eq('is_demo', true),
      supabase.rpc('get_current_billing_month'),
      fetchAllMonthlyBilling(supabase),
      supabase
        .from('visits')
        .select('id, bdm_id, outlet_id, visit_date_ist, started_at, ended_at, duration_seconds, checkin_method, status, verification_state, visit_outcome, review_reasons')
        .eq('is_demo', false)
        .order('started_at', { ascending: false })
        .limit(5000),
      supabase
        .from('visits')
        .select('id, outlet_id, started_at, ended_at, duration_seconds, verification_state, review_reasons')
        .eq('is_demo', true)
        .order('started_at', { ascending: false })
        .limit(20),
      supabase
        .from('actions')
        .select('id, visit_id, outlet_id, assigned_bdm_id, owner_party, title, description, due_date, priority, status'),
      supabase
        .from('collections')
        .select('visit_id, outlet_id, bdm_id, collected_date_ist, amount_inr'),
      supabase
        .from('orders')
        .select('visit_id, outlet_id, bdm_id, ordered_date_ist, units, total_value_inr'),
    ]);

  const bdmsRaw = bdmsRes.data ?? [];
  const realBdmIds = new Set(bdmsRaw.map((b) => b.id));
  const outlets = (outletsRes.data ?? []) as OutletRow[];
  const realOutletIds = new Set(outlets.map((o) => o.id));
  const demoOutletMap = new Map((demoOutletsRes.data ?? []).map((o) => [o.id, o]));
  const demoVisits = demoVisitsRes.data ?? [];
  const billingRows = billingRes;
  const rawAllVisits = visitsRes.data ?? [];
  const simulatedVisitIds = new Set(
    rawAllVisits.filter(isSimulatedVisit).map((v) => v.id)
  );
  const allVisits = simMode
    ? rawAllVisits
    : rawAllVisits.filter((v) => !simulatedVisitIds.has(v.id));
  const allActions = ((actionsRes.data ?? []) as (ActionRow & { owner_party: string })[]).filter(
    (a) =>
      realOutletIds.has(a.outlet_id) &&
      realBdmIds.has(a.assigned_bdm_id) &&
      (simMode || !a.visit_id || !simulatedVisitIds.has(a.visit_id))
  );
  const realCollections = (collectionsRes.data ?? []).filter(
    (c) =>
      realOutletIds.has(c.outlet_id) &&
      realBdmIds.has(c.bdm_id) &&
      (simMode || !c.visit_id || !simulatedVisitIds.has(c.visit_id))
  );
  const realOrders = (ordersRes.data ?? []).filter(
    (o) =>
      realOutletIds.has(o.outlet_id) &&
      realBdmIds.has(o.bdm_id) &&
      (simMode || !o.visit_id || !simulatedVisitIds.has(o.visit_id))
  );
  const simulatedVisits = simMode ? rawAllVisits.filter((v) => simulatedVisitIds.has(v.id)) : [];
  const latestBillingMonth = (latestMonthRes.data as string | null) ?? null;
  const activityMonthStart = `${todayIST.slice(0, 7)}-01`;
  const activityNextMonth = shiftMonth(activityMonthStart, 1);
  const lastMonthKey = latestBillingMonth ? latestBillingMonth.slice(0, 7) : null;

  const inCurrentMonth = (dateStr: string | null) => {
    if (!dateStr) return false;
    return dateStr >= activityMonthStart && dateStr < activityNextMonth;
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

    const colInr = realCollections
      .filter((c) => c.bdm_id === b.id && inCurrentMonth(c.collected_date_ist))
      .reduce((s, c) => s + Number(c.amount_inr), 0);

    const bOrders = realOrders.filter((o) => o.bdm_id === b.id && inCurrentMonth(o.ordered_date_ist));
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
    currentBillingMonth: latestBillingMonth,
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
    <div className="min-h-screen bg-[#FAF7F7]">
      <ManagerNav active="dashboard" managerName={user.full_name} />

      <main className="mx-auto max-w-7xl space-y-6 px-6 py-8">
        {simMode && <TestModeBanner scope="manager" />}

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-light tracking-tight text-[#1A1A1A]">
              Manager Overview
            </h1>
            <p className="mt-1 text-sm text-[#1A1A1A]/65">
              Activity month: <strong>{formatBillingMonth(activityMonthStart)}</strong> • Latest billing
              data: <strong>{formatBillingMonth(latestBillingMonth)}</strong> • Facts per BDM.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {['outlets', 'visits', 'actions', 'collections', 'orders'].map((t) => (
              <a
                key={t}
                href={`/api/manager/export?type=${t}`}
                className="btn-secondary min-h-[36px] px-2.5 py-1.5 text-xs capitalize"
              >
                <Download className="h-3.5 w-3.5" />
                {t} CSV
              </a>
            ))}
          </div>
        </div>

        {/* Today Live Snapshot */}
        <section className="border border-[#E6DEDE] bg-white">
          <div className="border-b border-[#E6DEDE] px-5 py-3 text-sm font-semibold text-[#1A1A1A]">
            Today ({formatDateIST(todayIST)}) — Live Status
          </div>
          <div className="grid grid-cols-2 gap-3 p-5 md:grid-cols-4 lg:grid-cols-6">
            {bdmMetrics.map((m) => (
              <div
                key={m.id}
                className={`border p-3 text-xs ${
                  m.inVisitNow ? 'border-emerald-300 bg-emerald-50/70' : 'border-[#E6DEDE] bg-[#FAF7F7]'
                }`}
              >
                <div className="font-semibold text-[#1A1A1A]">{m.code} {m.name}</div>
                <div className="text-[11px] text-[#1A1A1A]/60">{m.territory}</div>
                <div className="mt-1.5 font-medium text-[#1A1A1A]">
                  {m.inVisitNow ? (
                    <span className="inline-flex items-center gap-1 text-emerald-800">
                      <CheckCircle2 className="h-3 w-3" /> In a visit now
                    </span>
                  ) : (
                    `${m.visitsDoneToday} done today`
                  )}
                </div>
                <div className="text-[10px] text-[#1A1A1A]/55">
                  Last tap: {m.lastTap ? formatDateTimeIST(m.lastTap) : '—'}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Month per BDM (Facts only — no score) */}
        <section className="overflow-x-auto border border-[#E6DEDE] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DEDE] px-5 py-3">
            <span className="text-sm font-semibold text-[#1A1A1A]">
              Month per BDM ({formatBillingMonth(activityMonthStart)})
            </span>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium">
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" /> Valid
              </span>
              <span className="inline-flex items-center gap-1 text-amber-800">
                <Clock className="h-3.5 w-3.5" /> Needs review
              </span>
              <span className="inline-flex items-center gap-1 text-[#7F1D1D]">
                <AlertTriangle className="h-3.5 w-3.5" /> Overdue / Rejected
              </span>
            </div>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E6DEDE] bg-[#FAF7F7] text-[11px] font-semibold uppercase tracking-wide text-[#1A1A1A]/65">
              <tr>
                <th className="px-3 py-2.5">BDM</th>
                <th className="px-3 py-2.5 text-right">Assigned</th>
                <th className="px-3 py-2.5 text-right">Covered</th>
                <th className="px-3 py-2.5 text-right">Yet</th>
                <th className="px-3 py-2.5 text-right">
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <CheckCircle2 className="h-3 w-3" /> Valid
                  </span>
                </th>
                <th className="px-3 py-2.5 text-right">
                  <span className="inline-flex items-center gap-1 text-amber-800">
                    <Clock className="h-3 w-3" /> Review
                  </span>
                </th>
                <th className="px-3 py-2.5 text-right">
                  <span className="inline-flex items-center gap-1 text-[#7F1D1D]">
                    <AlertTriangle className="h-3 w-3" /> Rejected
                  </span>
                </th>
                <th className="px-3 py-2.5 text-right">Avg Min</th>
                <th className="px-3 py-2.5 text-right">Collections</th>
                <th className="px-3 py-2.5 text-right">Orders</th>
                <th className="px-3 py-2.5 text-right">
                  <span className="inline-flex items-center gap-1 text-[#7F1D1D]">
                    <AlertTriangle className="h-3 w-3" /> Overdue
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EAEA] tabular-nums">
              {bdmMetrics.map((m) => (
                <tr key={m.id} className="hover:bg-[#FAF7F7]">
                  <td className="px-3 py-2.5 font-medium text-[#1A1A1A]">
                    {m.code} {m.name} <span className="text-[#1A1A1A]/50">({m.territory})</span>
                  </td>
                  <td className="px-3 py-2.5 text-right">{m.assigned}</td>
                  <td className="px-3 py-2.5 text-right font-semibold text-emerald-700">{m.covered}</td>
                  <td className="px-3 py-2.5 text-right">{m.yetToVisit}</td>
                  <td className="px-3 py-2.5 text-right font-medium text-emerald-700">{m.valid}</td>
                  <td className="px-3 py-2.5 text-right font-medium text-amber-800">{m.review}</td>
                  <td className="px-3 py-2.5 text-right font-medium text-[#7F1D1D]">{m.rejected}</td>
                  <td className="px-3 py-2.5 text-right">{m.avgMin}</td>
                  <td className="px-3 py-2.5 text-right">{formatINR(m.colInr)}</td>
                  <td className="px-3 py-2.5 text-right">{m.orderUnits}u ({formatINR(m.orderVal)})</td>
                  <td className="px-3 py-2.5 text-right font-semibold text-[#7F1D1D]">{m.overdueActions}</td>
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
            <ManagerCompanyActionsList
              initialActions={companyActions.map((a): ManagerCompanyActionItem => {
                const o = outletById.get(a.outlet_id);
                return {
                  id: a.id,
                  outletId: a.outlet_id,
                  outletCode: o?.outlet_code ?? '',
                  outletName: o?.outlet_name ?? null,
                  title: a.title,
                  dueDate: a.due_date,
                  isSimulated: Boolean(a.visit_id && simulatedVisitIds.has(a.visit_id)),
                };
              })}
            />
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

        {/* Simulated visits panel (shown ONLY while SIMULATION_MODE=true) */}
        {simMode && (
          <section className="rounded-2xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-950">
              <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-950">
                SIMULATED
              </span>
              <span>Simulated Visits ({simulatedVisits.length})</span>
            </div>
            <p className="mt-0.5 text-xs text-amber-900">
              Automatically excluded (with their actions, collections, and orders) from all real
              totals when <code>SIMULATION_MODE</code> is turned off.
            </p>
            <ul className="mt-3 divide-y divide-amber-200/70 text-xs">
              {simulatedVisits.length === 0 ? (
                <li className="py-2 text-amber-800">No simulated visits recorded yet.</li>
              ) : (
                simulatedVisits.slice(0, 20).map((sv) => {
                  const o = outletById.get(sv.outlet_id);
                  const b = bdmsRaw.find((u) => u.id === sv.bdm_id);
                  return (
                    <li key={sv.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div>
                        <span className="mr-1.5 rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">
                          SIMULATED
                        </span>
                        <Link
                          href={`/manager/outlets/${sv.outlet_id}`}
                          className="font-semibold text-amber-950 hover:underline"
                        >
                          {o?.outlet_code ?? sv.outlet_id} — {o?.outlet_name ?? '(Unnamed)'}
                        </Link>
                        <span className="ml-2 text-amber-900">
                          {b?.bdm_code ?? ''} • {formatDateTimeIST(sv.started_at)}
                          {sv.duration_seconds !== null ? ` • ${Math.round(sv.duration_seconds / 60)} min` : ' • Open'}
                        </span>
                      </div>
                      <span className="font-medium text-amber-950">{sv.verification_state}</span>
                    </li>
                  );
                })
              )}
            </ul>
          </section>
        )}

        {/* BDMs & Access Management */}
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-slate-900">BDMs &amp; Login Access</h2>
          <ManagerBdmTable initialBdms={bdmsForTable} />
        </section>

        {/* Isolated DEMO visits section (excluded from all real totals and exports) */}
        {demoVisits.length > 0 && (
          <section className="rounded-2xl border-2 border-dashed border-violet-200 bg-violet-50/50 p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-violet-950">
              <span className="rounded-full bg-violet-200 px-2 py-0.5 text-[10px] font-bold text-violet-900">
                DEMO
              </span>
              <span>Recent Demo Visits (Excluded from all real totals &amp; CSV exports)</span>
            </div>
            <ul className="mt-3 divide-y divide-violet-200/60 text-xs">
              {demoVisits.map((dv) => {
                const o = demoOutletMap.get(dv.outlet_id);
                return (
                  <li key={dv.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <span className="mr-1.5 rounded bg-violet-200 px-1.5 py-0.5 text-[10px] font-bold text-violet-900">
                        DEMO
                      </span>
                      <Link href={`/manager/outlets/${dv.outlet_id}`} className="font-semibold text-violet-950 underline-offset-2 hover:underline">
                        {o?.outlet_code ?? 'DEMO'} — {o?.outlet_name ?? 'Demo outlet'}
                      </Link>
                      <span className="ml-2 text-violet-800">
                        {formatDateTimeIST(dv.started_at)}
                        {dv.duration_seconds !== null ? ` • ${Math.round(dv.duration_seconds / 60)} min` : ' • Open'}
                      </span>
                    </div>
                    <span className="text-violet-900">
                      {dv.verification_state}
                      {Array.isArray(dv.review_reasons) && dv.review_reasons.length > 0
                        ? ` (${dv.review_reasons.join(', ')})`
                        : ''}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
