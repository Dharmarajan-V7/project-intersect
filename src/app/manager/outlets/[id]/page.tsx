export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { ManagerNav } from '@/components/ManagerNav';
import { ManagerOutletOutstandingForm } from '@/components/ManagerOutletOutstandingForm';
import { TestModeBanner } from '@/components/TestModeBanner';
import { formatChecklistAnswerSummary } from '@/lib/checklists';
import { computeOutletBalance } from '@/lib/outstanding';
import {
  formatBillingMonthShort,
  formatCreditTerms,
  formatDateIST,
  formatDateTimeIST,
  formatINR,
} from '@/lib/format';
import { requireManagerUser } from '@/lib/session';
import { isSimulatedVisit, isSimulationModeEnabled } from '@/lib/simulation-guard';

export default async function ManagerOutletHistoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { user, supabase } = await requireManagerUser();

  const { data: outlet } = await supabase
    .from('outlets')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (!outlet) notFound();
  const simMode = isSimulationModeEnabled();

  const [billingRes, visitsRes, collectionsRes, ordersRes, actionsRes, historyRes] = await Promise.all([
    supabase
      .from('monthly_billing')
      .select('billing_month, units, value_inr')
      .eq('outlet_id', id)
      .order('billing_month', { ascending: false })
      .limit(12),
    supabase
      .from('visits')
      .select('id, started_at, ended_at, duration_seconds, checkin_method, verification_state, visit_outcome, review_reasons, review_note, is_demo')
      .eq('outlet_id', id)
      .order('started_at', { ascending: false })
      .limit(50),
    supabase
      .from('collections')
      .select('id, visit_id, collected_date_ist, collected_at, amount_inr, payment_mode, reference_no, status')
      .eq('outlet_id', id)
      .order('collected_date_ist', { ascending: false })
      .limit(200),
    supabase
      .from('orders')
      .select('id, visit_id, ordered_date_ist, units, total_value_inr, status')
      .eq('outlet_id', id)
      .order('ordered_date_ist', { ascending: false })
      .limit(20),
    supabase
      .from('actions')
      .select('id, visit_id, owner_party, title, description, due_date, status, completed_at')
      .eq('outlet_id', id)
      .order('due_date', { ascending: true }),
    supabase
      .from('outlet_change_history')
      .select('id, change_type, before_data, after_data, reason, created_at')
      .eq('outlet_id', id)
      .order('created_at', { ascending: false })
      .limit(50),
  ]);

  const rawVisits = visitsRes.data ?? [];
  const simulatedVisitIds = new Set(rawVisits.filter(isSimulatedVisit).map((v) => v.id));
  const visitsList = (simMode ? rawVisits : rawVisits.filter((v) => !simulatedVisitIds.has(v.id))).map((v) => ({
    ...v,
    is_simulated: simulatedVisitIds.has(v.id),
  }));

  const visitIds = visitsList.map((v) => v.id);
  const answersByVisit = new Map<string, { itemOrder: number; prompt: string; summary: string }[]>();
  if (visitIds.length > 0) {
    const { data: ansRows } = await supabase
      .from('checklist_answers')
      .select('visit_id, answer_json, checklist_templates!inner(item_order, prompt)')
      .in('visit_id', visitIds);
    for (const row of ansRows ?? []) {
      const joined = row.checklist_templates as
        | { item_order?: number; prompt?: string }
        | { item_order?: number; prompt?: string }[]
        | null;
      const tpl = Array.isArray(joined) ? joined[0] : joined;
      const originalPrompt =
        row.answer_json &&
        typeof row.answer_json === 'object' &&
        typeof (row.answer_json as Record<string, unknown>).original_prompt === 'string' &&
        ((row.answer_json as Record<string, unknown>).original_prompt as string).trim().length > 0
          ? ((row.answer_json as Record<string, unknown>).original_prompt as string)
          : null;
      if (!answersByVisit.has(row.visit_id)) answersByVisit.set(row.visit_id, []);
      answersByVisit.get(row.visit_id)!.push({
        itemOrder: tpl?.item_order ?? 99,
        prompt: originalPrompt ?? tpl?.prompt ?? 'Checklist item',
        summary: formatChecklistAnswerSummary(row.answer_json),
      });
    }
    for (const list of answersByVisit.values()) {
      list.sort((a, b) => a.itemOrder - b.itemOrder);
    }
  }
  const collectionsList = (collectionsRes.data ?? [])
    .filter((c) => simMode || !c.visit_id || !simulatedVisitIds.has(c.visit_id))
    .map((c) => ({ ...c, is_simulated: Boolean(c.visit_id && simulatedVisitIds.has(c.visit_id)) }));
  const outstandingBalance = computeOutletBalance({
    openingInr: (outlet as { outstanding_opening_inr?: number | string | null }).outstanding_opening_inr,
    updatedAt: (outlet as { outstanding_updated_at?: string | null }).outstanding_updated_at,
    asOfDate: (outlet as { outstanding_as_of_date?: string | null }).outstanding_as_of_date,
    collections: collectionsRes.data ?? [],
    simulatedVisitIds,
  });
  const outstandingHistory = (historyRes.data ?? [])
    .filter((h) => {
      const afterObj = (h.after_data ?? {}) as Record<string, unknown>;
      return h.change_type === 'field_update' && 'outstanding_opening_inr' in afterObj;
    })
    .map((h) => {
      const beforeObj = (h.before_data ?? {}) as Record<string, unknown>;
      const afterObj = (h.after_data ?? {}) as Record<string, unknown>;
      const toNum = (v: unknown) =>
        v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null;
      return {
        id: h.id,
        beforeAmount: toNum(beforeObj.outstanding_opening_inr),
        afterAmount: toNum(afterObj.outstanding_opening_inr),
        createdAt: h.created_at,
      };
    });
  const ordersList = (ordersRes.data ?? [])
    .filter((o) => simMode || !o.visit_id || !simulatedVisitIds.has(o.visit_id))
    .map((o) => ({ ...o, is_simulated: Boolean(o.visit_id && simulatedVisitIds.has(o.visit_id)) }));
  const actionsList = (actionsRes.data ?? [])
    .filter((a) => simMode || !a.visit_id || !simulatedVisitIds.has(a.visit_id))
    .map((a) => ({ ...a, is_simulated: Boolean(a.visit_id && simulatedVisitIds.has(a.visit_id)) }));

  return (
    <div className="min-h-screen bg-[#f6f7f9]">
      <ManagerNav active="data-quality" managerName={user.full_name} />
      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        {simMode && <TestModeBanner scope="manager" />}
        <div className="flex items-center gap-3">
          <Link
            href="/manager"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2 font-mono text-xs text-slate-500">
              <span>{outlet.outlet_code} • {outlet.territory} • {outlet.outlet_type ?? 'Unknown'}</span>
              {outlet.is_demo && (
                <span className="rounded-full bg-violet-100 px-2 py-0.5 font-sans text-[10px] font-bold text-violet-900">
                  DEMO
                </span>
              )}
            </div>
            <h1 className="text-xl font-semibold text-slate-900">
              {outlet.outlet_name ?? '(Unnamed outlet)'}
            </h1>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-sm md:grid-cols-4">
          <div>
            <div className="text-slate-500">Owner</div>
            <div className="font-semibold text-slate-900">{outlet.owner_name ?? '—'}</div>
          </div>
          <div>
            <div className="text-slate-500">Phone</div>
            <div className="font-mono text-slate-900">{outlet.phone ?? '—'}</div>
          </div>
          <div>
            <div className="text-slate-500">Credit Terms</div>
            <div className="font-semibold text-slate-900">
              {formatCreditTerms(outlet.credit_term, outlet.credit_days)}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Status</div>
            <div className="font-semibold capitalize text-slate-900">{outlet.status}</div>
          </div>
        </div>

        <ManagerOutletOutstandingForm
          outletId={outlet.id}
          initialBalance={outstandingBalance}
          initialHistory={outstandingHistory}
          simMode={simMode}
        />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold">Visits</div>
            <ul className="divide-y divide-slate-100 text-xs">
              {visitsList.map((v) => (
                <li key={v.id} className="px-5 py-3">
                  <div className="flex justify-between">
                    <span className="flex items-center gap-1.5 font-semibold">
                      {v.is_demo && (
                        <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-900">
                          DEMO
                        </span>
                      )}
                      {v.is_simulated && (
                        <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">
                          SIMULATED
                        </span>
                      )}
                      <span>{formatDateTimeIST(v.started_at)}</span>
                    </span>
                    <span className="capitalize text-slate-600">{v.verification_state}</span>
                  </div>
                  <div className="text-slate-500">
                    {v.duration_seconds !== null ? `${Math.round(v.duration_seconds / 60)} min` : 'Open'} • {v.visit_outcome}
                  </div>
                  {(answersByVisit.get(v.id) ?? []).length > 0 && (
                    <ul className="mt-2 space-y-1 rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-700">
                      {(answersByVisit.get(v.id) ?? []).map((ans) => (
                        <li key={`${v.id}-${ans.itemOrder}`}>
                          <span className="font-semibold text-slate-900">
                            {ans.itemOrder}. {ans.prompt}:
                          </span>{' '}
                          <span>{ans.summary}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
              {visitsList.length === 0 && (
                <li className="px-5 py-4 text-slate-500">No visits recorded.</li>
              )}
            </ul>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold">Monthly Billing</div>
            <ul className="divide-y divide-slate-100 text-xs">
              {(billingRes.data ?? []).map((b) => (
                <li key={b.billing_month} className="flex justify-between px-5 py-2.5">
                  <span>{formatBillingMonthShort(b.billing_month)}</span>
                  <span className="font-semibold">{b.units} units • {formatINR(b.value_inr)}</span>
                </li>
              ))}
              {(billingRes.data ?? []).length === 0 && (
                <li className="px-5 py-4 text-slate-500">Never billed.</li>
              )}
            </ul>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold">Collections &amp; Orders</div>
            <ul className="divide-y divide-slate-100 text-xs">
              {collectionsList.map((c) => (
                <li key={c.id} className="flex justify-between px-5 py-2.5">
                  <span className="flex items-center gap-1.5">
                    {c.is_simulated && (
                      <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">
                        SIMULATED
                      </span>
                    )}
                    <span>Collection ({c.payment_mode}) • {formatDateIST(c.collected_date_ist)}</span>
                  </span>
                  <span className="font-semibold text-emerald-700">{formatINR(c.amount_inr)}</span>
                </li>
              ))}
              {ordersList.map((o) => (
                <li key={o.id} className="flex justify-between px-5 py-2.5">
                  <span className="flex items-center gap-1.5">
                    {o.is_simulated && (
                      <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">
                        SIMULATED
                      </span>
                    )}
                    <span>Order • {formatDateIST(o.ordered_date_ist)}</span>
                  </span>
                  <span className="font-semibold">{o.units} units • {formatINR(o.total_value_inr)}</span>
                </li>
              ))}
              {collectionsList.length === 0 && ordersList.length === 0 && (
                <li className="px-5 py-4 text-slate-500">No collections or orders yet.</li>
              )}
            </ul>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold">Agreed Actions</div>
            <ul className="divide-y divide-slate-100 text-xs">
              {actionsList.map((a) => (
                <li key={a.id} className="space-y-1 px-5 py-2.5">
                  <div className="flex justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      {a.is_simulated && (
                        <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">
                          SIMULATED
                        </span>
                      )}
                      <span className="font-medium text-slate-900">
                        [{a.owner_party}] {a.title}
                      </span>
                    </span>
                    <span className="shrink-0 text-slate-500">
                      {a.status} • {formatDateIST(a.due_date)}
                    </span>
                  </div>
                  {a.description && (
                    <div className="whitespace-pre-line text-[11px] text-slate-600">
                      {a.description}
                    </div>
                  )}
                </li>
              ))}
              {actionsList.length === 0 && (
                <li className="px-5 py-4 text-slate-500">No actions recorded.</li>
              )}
            </ul>
          </section>
        </div>

        <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold">Change Audit History</div>
          <ul className="divide-y divide-slate-100 text-xs">
            {(historyRes.data ?? []).map((h) => (
              <li key={h.id} className="space-y-1 px-5 py-3">
                <div className="flex justify-between">
                  <span className="font-semibold">{h.change_type}</span>
                  <span className="text-slate-400">{formatDateTimeIST(h.created_at)}</span>
                </div>
                {h.reason && <div className="text-slate-600">{h.reason}</div>}
                <pre className="overflow-x-auto rounded bg-slate-50 p-2 text-[10px] text-slate-700">
                  {JSON.stringify({ before: h.before_data, after: h.after_data }, null, 2)}
                </pre>
              </li>
            ))}
            {(historyRes.data ?? []).length === 0 && (
              <li className="px-5 py-4 text-slate-500">No audit history yet.</li>
            )}
          </ul>
        </section>
      </main>
    </div>
  );
}
