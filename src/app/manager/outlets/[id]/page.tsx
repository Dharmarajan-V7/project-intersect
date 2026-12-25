export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { ManagerNav } from '@/components/ManagerNav';
import {
  formatBillingMonthShort,
  formatCreditTerms,
  formatDateIST,
  formatDateTimeIST,
  formatINR,
} from '@/lib/format';
import { requireManagerUser } from '@/lib/session';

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

  const [billingRes, visitsRes, collectionsRes, ordersRes, actionsRes, historyRes] = await Promise.all([
    supabase
      .from('monthly_billing')
      .select('billing_month, units, value_inr')
      .eq('outlet_id', id)
      .order('billing_month', { ascending: false })
      .limit(12),
    supabase
      .from('visits')
      .select('id, started_at, ended_at, duration_seconds, verification_state, visit_outcome, review_reasons, review_note')
      .eq('outlet_id', id)
      .order('started_at', { ascending: false })
      .limit(50),
    supabase
      .from('collections')
      .select('id, collected_date_ist, amount_inr, payment_mode, reference_no')
      .eq('outlet_id', id)
      .order('collected_date_ist', { ascending: false })
      .limit(20),
    supabase
      .from('orders')
      .select('id, ordered_date_ist, units, total_value_inr, status')
      .eq('outlet_id', id)
      .order('ordered_date_ist', { ascending: false })
      .limit(20),
    supabase
      .from('actions')
      .select('id, owner_party, title, due_date, status')
      .eq('outlet_id', id)
      .order('due_date', { ascending: true }),
    supabase
      .from('outlet_change_history')
      .select('id, change_type, before_data, after_data, reason, created_at')
      .eq('outlet_id', id)
      .order('created_at', { ascending: false })
      .limit(50),
  ]);

  return (
    <div className="min-h-screen bg-[#f6f7f9]">
      <ManagerNav active="data-quality" managerName={user.full_name} />
      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        <div className="flex items-center gap-3">
          <Link
            href="/manager"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="font-mono text-xs text-slate-500">
              {outlet.outlet_code} • {outlet.territory} • {outlet.outlet_type ?? 'Unknown'}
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

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold">Visits</div>
            <ul className="divide-y divide-slate-100 text-xs">
              {(visitsRes.data ?? []).map((v) => (
                <li key={v.id} className="px-5 py-3">
                  <div className="flex justify-between">
                    <span className="font-semibold">{formatDateTimeIST(v.started_at)}</span>
                    <span className="capitalize text-slate-600">{v.verification_state}</span>
                  </div>
                  <div className="text-slate-500">
                    {v.duration_seconds !== null ? `${Math.round(v.duration_seconds / 60)} min` : 'Open'} • {v.visit_outcome}
                  </div>
                </li>
              ))}
              {(visitsRes.data ?? []).length === 0 && (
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
              {(collectionsRes.data ?? []).map((c) => (
                <li key={c.id} className="flex justify-between px-5 py-2.5">
                  <span>Collection ({c.payment_mode}) • {formatDateIST(c.collected_date_ist)}</span>
                  <span className="font-semibold text-emerald-700">{formatINR(c.amount_inr)}</span>
                </li>
              ))}
              {(ordersRes.data ?? []).map((o) => (
                <li key={o.id} className="flex justify-between px-5 py-2.5">
                  <span>Order • {formatDateIST(o.ordered_date_ist)}</span>
                  <span className="font-semibold">{o.units} units • {formatINR(o.total_value_inr)}</span>
                </li>
              ))}
              {(collectionsRes.data ?? []).length === 0 && (ordersRes.data ?? []).length === 0 && (
                <li className="px-5 py-4 text-slate-500">No collections or orders yet.</li>
              )}
            </ul>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold">Agreed Actions</div>
            <ul className="divide-y divide-slate-100 text-xs">
              {(actionsRes.data ?? []).map((a) => (
                <li key={a.id} className="flex justify-between px-5 py-2.5">
                  <span>[{a.owner_party}] {a.title}</span>
                  <span className="text-slate-500">{a.status} • {formatDateIST(a.due_date)}</span>
                </li>
              ))}
              {(actionsRes.data ?? []).length === 0 && (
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
