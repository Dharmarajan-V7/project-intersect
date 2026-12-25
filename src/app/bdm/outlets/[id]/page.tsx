export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, Phone, TrendingUp, TrendingDown, Minus, Calendar, AlertCircle } from 'lucide-react';
import { CouldNotMeetModal } from '@/components/CouldNotMeetModal';
import { OfflineSyncBanner } from '@/components/OfflineSyncBanner';
import { OutletChecklistPreview } from '@/components/OutletChecklistPreview';
import { OutletFieldActionsPanel, type OutletActionItem } from '@/components/OutletFieldActionsPanel';
import { evaluateOutletAccess } from '@/lib/auth-guards';
import {
  buildSixMonthBillingSummary,
  formatBillingMonth,
  formatCreditTerms,
  formatDateTimeIST,
  formatIndianNumber,
  formatINR,
} from '@/lib/format';
import { requireBdmUser } from '@/lib/session';
import { pickSingleMissingDetailPrompt } from '@/lib/stage4-helpers';
import type {
  ChecklistAnswerValue,
  ChecklistTemplateRow,
  MonthlyBillingRow,
  OutletRow,
  ValidVisitRow,
} from '@/lib/types';

export default async function BdmOutletDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { user, supabase } = await requireBdmUser();

  const { data: outletData } = await supabase
    .from('outlets')
    .select(
      'id, outlet_code, outlet_name, outlet_type, raw_town, territory, assigned_bdm_id, owner_name, phone, onboarded_date, credit_term, credit_days, latitude, longitude, status, possible_duplicate, duplicate_reasons, duplicate_of_codes'
    )
    .eq('id', id)
    .maybeSingle();

  const outlet = (outletData as OutletRow | null) ?? null;
  const access = evaluateOutletAccess(user, outlet);
  if (!access.allowed || !outlet) {
    redirect(access.redirectTo ?? '/bdm');
  }

  const outletType = outlet.outlet_type ?? 'General Trade';

  const [latestMonthRes, billingRes, lastVisitRes, openVisitRes, actionsRes, checklistRes] = await Promise.all([
    supabase.rpc('get_current_billing_month'),
    supabase
      .from('monthly_billing')
      .select('id, outlet_id, billing_month, units, value_inr')
      .eq('outlet_id', outlet.id)
      .order('billing_month', { ascending: false }),
    supabase
      .from('visits')
      .select('id, bdm_id, outlet_id, started_at, visit_date_ist, ended_at, duration_seconds, status, purpose, notes')
      .eq('outlet_id', outlet.id)
      .eq('status', 'completed')
      .eq('verification_state', 'valid')
      .eq('visit_outcome', 'met')
      .order('ended_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('visits')
      .select('id, started_at')
      .eq('outlet_id', outlet.id)
      .eq('bdm_id', user.id)
      .eq('status', 'in_progress')
      .is('ended_at', null)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('actions')
      .select('id, title, description, owner_party, due_date, priority, status')
      .eq('outlet_id', outlet.id)
      .in('status', ['open', 'in_progress'])
      .order('due_date', { ascending: true }),
    supabase
      .from('checklist_templates')
      .select(
        'id, template_key, outlet_type, item_order, prompt, helper_prompt, focus_question, answer_type, options, is_required, is_active, config'
      )
      .eq('template_key', outletType)
      .eq('is_active', true)
      .order('item_order', { ascending: true })
      .limit(5),
  ]);

  const activeVisit = (openVisitRes.data as { id: string; started_at: string } | null) ?? null;
  const initialAnswers: Record<number, ChecklistAnswerValue> = {};
  if (activeVisit) {
    const { data: savedAns } = await supabase
      .from('checklist_answers')
      .select('template_item_id, answer_json')
      .eq('visit_id', activeVisit.id);
    const orderByTemplateId = new Map(
      ((checklistRes.data ?? []) as ChecklistTemplateRow[]).map((t) => [t.id, t.item_order])
    );
    for (const row of savedAns ?? []) {
      const ord = orderByTemplateId.get(row.template_item_id);
      if (ord && row.answer_json) {
        initialAnswers[ord] = row.answer_json as ChecklistAnswerValue;
      }
    }
  }

  const currentBillingMonth = (latestMonthRes.data as string | null) ?? null;
  const billingRows = (billingRes.data ?? []) as MonthlyBillingRow[];
  const lastVisit = (lastVisitRes.data as ValidVisitRow | null) ?? null;
  const openActions = (actionsRes.data ?? []) as OutletActionItem[];
  const checklistItems = (checklistRes.data ?? []) as ChecklistTemplateRow[];
  const missingPrompt = pickSingleMissingDetailPrompt(outlet);

  const summary = currentBillingMonth
    ? buildSixMonthBillingSummary(billingRows, currentBillingMonth)
    : null;

  const maxBarValue = summary
    ? Math.max(...summary.series.map((s) => s.valueInr), 1)
    : 1;

  const lastTwoMonths = summary
    ? {
        previousLabel: summary.series[summary.series.length - 2].label,
        previousUnits: summary.series[summary.series.length - 2].units,
        previousValueInr: summary.series[summary.series.length - 2].valueInr,
        latestLabel: summary.series[summary.series.length - 1].label,
        latestUnits: summary.series[summary.series.length - 1].units,
        latestValueInr: summary.series[summary.series.length - 1].valueInr,
      }
    : null;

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
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-mono text-slate-400">
              {outlet.outlet_code} • {outlet.territory}
            </div>
            <h1 className="truncate text-base font-semibold text-slate-900">
              {outlet.outlet_name ?? '(Unnamed outlet)'}
            </h1>
          </div>
        </div>
      </header>

      <main className="space-y-4 px-4 pt-4">
        <OfflineSyncBanner />

        {activeVisit && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
            <strong>Visit in progress</strong> (started {formatDateTimeIST(activeVisit.started_at)}).
            Complete and save all 5 items below, then tap the outlet tag again to end the visit.
          </div>
        )}

        {/* Core Outlet Details + Call Button */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 text-sm">
              <div className="text-xs text-slate-500">Owner</div>
              <div className="font-semibold text-slate-900">{outlet.owner_name ?? '—'}</div>
            </div>
            {outlet.phone ? (
              <a
                href={`tel:${outlet.phone}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
              >
                <Phone className="h-4 w-4" />
                Call
              </a>
            ) : (
              <span className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                No phone
              </span>
            )}
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-xs">
            <div>
              <div className="text-slate-500">Type</div>
              <div className="mt-0.5 font-medium text-slate-900">
                {outlet.outlet_type ?? 'Unknown'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Credit days</div>
              <div className="mt-0.5 font-medium text-slate-900">
                {formatCreditTerms(outlet.credit_term, outlet.credit_days)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Status</div>
              <div className="mt-0.5 font-medium capitalize text-slate-900">{outlet.status}</div>
            </div>
          </div>
        </section>

        {/* Possible Duplicate Notice */}
        {outlet.possible_duplicate && (
          <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <strong>Possible duplicate record</strong> (not merged). Matches:{' '}
              {outlet.duplicate_of_codes.join(', ') || 'check manager'}.
            </div>
          </div>
        )}

        {/* 6 Months Billing & Change from Previous Month */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">6-Month Billing</h2>
            <span className="text-[11px] text-slate-500">
              Latest: {formatBillingMonth(currentBillingMonth)}
            </span>
          </div>

          {summary ? (
            <>
              <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-xs">
                <span className="text-slate-600">Change vs previous month</span>
                <span
                  className={`inline-flex items-center gap-1 font-semibold tabular-nums ${
                    summary.mom.valueDelta > 0
                      ? 'text-emerald-700'
                      : summary.mom.valueDelta < 0
                        ? 'text-red-700'
                        : 'text-slate-600'
                  }`}
                >
                  {summary.mom.valueDelta > 0 ? (
                    <TrendingUp className="h-3.5 w-3.5" />
                  ) : summary.mom.valueDelta < 0 ? (
                    <TrendingDown className="h-3.5 w-3.5" />
                  ) : (
                    <Minus className="h-3.5 w-3.5" />
                  )}
                  {summary.mom.valueDelta >= 0 ? '+' : ''}
                  {formatINR(summary.mom.valueDelta)}
                  {summary.mom.valuePct !== null
                    ? ` (${summary.mom.valuePct >= 0 ? '+' : ''}${Math.round(summary.mom.valuePct)}%)`
                    : ''}
                  {' • '}
                  {summary.mom.unitsDelta >= 0 ? '+' : ''}
                  {summary.mom.unitsDelta} u
                </span>
              </div>

              <div className="mt-3 space-y-2">
                {summary.series.map((pt) => {
                  const pct = Math.max(pt.valueInr > 0 ? 4 : 0, (pt.valueInr / maxBarValue) * 100);
                  return (
                    <div key={pt.month} className="grid grid-cols-[56px_1fr_92px] items-center gap-2 text-xs">
                      <span className="font-medium text-slate-600">{pt.label}</span>
                      <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-slate-900"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="font-semibold text-slate-900">{formatINR(pt.valueInr)}</div>
                        <div className="text-[10px] text-slate-400">
                          {formatIndianNumber(pt.units)} units
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <p className="mt-2 text-xs text-slate-500">No billing data loaded yet.</p>
          )}
        </section>

        {/* Last Valid Visit */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            <Calendar className="h-4 w-4 text-slate-500" />
            Last Verified Visit
          </div>
          {lastVisit ? (
            <div className="mt-2 space-y-1 text-xs text-slate-700">
              <div className="font-medium text-slate-900">
                {formatDateTimeIST(lastVisit.ended_at ?? lastVisit.started_at)}
              </div>
              {lastVisit.duration_seconds !== null && (
                <div className="text-slate-500">
                  Duration: {Math.round(lastVisit.duration_seconds / 60)} min
                </div>
              )}
              {lastVisit.notes && <p className="text-slate-600">{lastVisit.notes}</p>}
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-500">
              No verified visit yet. Legacy CSV visit logs are unverified and do not count here.
            </p>
          )}
        </section>

        {/* Agreed Actions, Collection, Next Order & Optional Missing Detail */}
        <OutletFieldActionsPanel
          outletId={outlet.id}
          activeVisitId={activeVisit?.id ?? null}
          initialActions={openActions}
          missingPrompt={missingPrompt}
        />

        {/* 5-Item Outlet-Type Checklist */}
        <OutletChecklistPreview
          outletId={outlet.id}
          outletCode={outlet.outlet_code}
          outletName={outlet.outlet_name}
          outletType={outletType}
          items={checklistItems}
          lastTwoMonths={lastTwoMonths}
          activeVisitId={activeVisit?.id ?? null}
          initialAnswers={initialAnswers}
        />

        {/* Couldn't meet (skips checklist, goes to review, never counts as completed) */}
        <CouldNotMeetModal
          outletId={outlet.id}
          outletCode={outlet.outlet_code}
          outletName={outlet.outlet_name}
        />
      </main>
    </div>
  );
}
