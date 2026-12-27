export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, Phone, TrendingUp, TrendingDown, Minus, Calendar, AlertCircle } from 'lucide-react';
import { BdmVisitFlow, type OutletActionItem } from '@/components/BdmVisitFlow';
import { CouldNotMeetModal } from '@/components/CouldNotMeetModal';
import { OfflineSyncBanner } from '@/components/OfflineSyncBanner';
import { OutstandingBalanceCard } from '@/components/OutstandingBalanceCard';
import { SimulationTapButtons } from '@/components/SimulationTapButtons';
import { TestModeBanner } from '@/components/TestModeBanner';
import { evaluateOutletAccess } from '@/lib/auth-guards';
import { computeOutletBalance } from '@/lib/outstanding';
import { isSimulatedVisit, isSimulationModeEnabled } from '@/lib/simulation-guard';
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
      'id, outlet_code, outlet_name, outlet_type, raw_town, territory, assigned_bdm_id, owner_name, phone, onboarded_date, credit_term, credit_days, latitude, longitude, status, is_demo, possible_duplicate, duplicate_reasons, duplicate_of_codes'
    )
    .eq('id', id)
    .maybeSingle();

  const outlet = (outletData as OutletRow | null) ?? null;
  const access = evaluateOutletAccess(user, outlet);
  if (!access.allowed || !outlet) {
    redirect(access.redirectTo ?? '/bdm');
  }

  const outletType = outlet.outlet_type ?? 'General Trade';
  const simMode = isSimulationModeEnabled();

  const [latestMonthRes, billingRes, lastVisitsRes, openVisitRes, actionsRes, checklistRes, simVisitsRes, outstandingRes, collectionsRes, settingsRes] = await Promise.all([
    supabase.rpc('get_current_billing_month'),
    supabase
      .from('monthly_billing')
      .select('id, outlet_id, billing_month, units, value_inr')
      .eq('outlet_id', outlet.id)
      .order('billing_month', { ascending: false }),
    supabase
      .from('visits')
      .select('id, bdm_id, outlet_id, started_at, visit_date_ist, ended_at, duration_seconds, status, purpose, notes, checkin_method, visit_outcome, review_reasons')
      .eq('outlet_id', outlet.id)
      .eq('status', 'completed')
      .eq('verification_state', 'valid')
      .eq('visit_outcome', 'met')
      .order('ended_at', { ascending: false })
      .limit(10),
    supabase
      .from('visits')
      .select('id, started_at, checkin_method, visit_outcome, review_reasons')
      .eq('outlet_id', outlet.id)
      .eq('bdm_id', user.id)
      .eq('status', 'in_progress')
      .is('ended_at', null)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('actions')
      .select('id, visit_id, title, description, owner_party, due_date, priority, status')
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
    supabase
      .from('visits')
      .select('id, checkin_method, visit_outcome, review_reasons')
      .eq('outlet_id', outlet.id)
      .eq('checkin_method', 'manual_override')
      .eq('visit_outcome', 'met')
      .contains('review_reasons', ['simulated']),
    supabase
      .from('outlets')
      .select('outstanding_opening_inr, outstanding_as_of_date, outstanding_updated_at')
      .eq('id', outlet.id)
      .maybeSingle(),
    supabase
      .from('collections')
      .select('id, visit_id, amount_inr, collected_date_ist, collected_at, status')
      .eq('outlet_id', outlet.id),
    supabase
      .from('app_settings')
      .select('min_visit_seconds')
      .limit(1)
      .maybeSingle(),
  ]);

  const simulatedVisitIds = new Set(
    (simVisitsRes.data ?? []).filter(isSimulatedVisit).map((v) => v.id)
  );
  const rawOpenVisit = openVisitRes.data as { id: string; started_at: string; checkin_method?: string; visit_outcome?: string; review_reasons?: unknown } | null;
  const activeVisit = rawOpenVisit
    ? { id: rawOpenVisit.id, started_at: rawOpenVisit.started_at, is_simulated: isSimulatedVisit(rawOpenVisit) }
    : null;
  const visibleActiveVisit = activeVisit && (!simMode && activeVisit.is_simulated) ? null : activeVisit;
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
  const lastVisitRaw = ((lastVisitsRes.data ?? []) as (ValidVisitRow & { checkin_method?: string; visit_outcome?: string; review_reasons?: unknown })[]).find(
    (v) => simMode || !isSimulatedVisit(v)
  ) ?? null;
  const lastVisit = lastVisitRaw
    ? { ...lastVisitRaw, is_simulated: isSimulatedVisit(lastVisitRaw) }
    : null;
  const openActions = ((actionsRes.data ?? []) as (OutletActionItem & { visit_id?: string | null })[]).filter(
    (a) => simMode || !a.visit_id || !simulatedVisitIds.has(a.visit_id)
  );
  const checklistItems = (checklistRes.data ?? []) as ChecklistTemplateRow[];
  const missingPrompt = visibleActiveVisit?.is_simulated ? null : pickSingleMissingDetailPrompt(outlet);
  const minVisitSeconds =
    typeof settingsRes.data?.min_visit_seconds === 'number'
      ? settingsRes.data.min_visit_seconds
      : 30;
  const outstandingRow = outstandingRes.error ? null : outstandingRes.data;
  const outstandingBalance = computeOutletBalance({
    openingInr: outstandingRow?.outstanding_opening_inr,
    updatedAt: outstandingRow?.outstanding_updated_at,
    asOfDate: outstandingRow?.outstanding_as_of_date,
    collections: collectionsRes.data ?? [],
    simulatedVisitIds,
  });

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
      <header className="hero-stripes hero-stripes-animated sticky top-0 z-10 border-b border-[#3B0610] px-4 py-3.5">
        <div className="relative z-10 flex items-center gap-3">
          <Link
            href="/bdm"
            className="flex h-10 w-10 items-center justify-center border border-white/35 bg-white/10 text-white hover:bg-white/20"
            aria-label="Back to dashboard"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#FF5A6E]">
              <span>{outlet.outlet_code} • {outlet.territory}</span>
            </div>
            <h1 className="truncate text-lg font-light tracking-tight text-white">
              {outlet.outlet_name ?? '(Unnamed outlet)'}
            </h1>
          </div>
        </div>
      </header>

      <main className="space-y-4 px-4 pt-4">
        {simMode && <TestModeBanner scope="bdm" />}
        <OfflineSyncBanner />

        {simMode && (
          <SimulationTapButtons
            outletId={outlet.id}
            hasOpenVisit={Boolean(activeVisit)}
            hasNonSimulatedOpenVisit={Boolean(activeVisit && !activeVisit.is_simulated)}
            openVisitStartedAt={visibleActiveVisit?.is_simulated ? visibleActiveVisit.started_at : null}
            minVisitSeconds={minVisitSeconds}
          />
        )}

        {visibleActiveVisit && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
            {visibleActiveVisit.is_simulated && (
              <span className="mr-1.5 rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">
                SIMULATED
              </span>
            )}
            <strong>Visit in progress</strong> (started {formatDateTimeIST(visibleActiveVisit.started_at)}).
            Complete and save all 5 items below, then{' '}
            {visibleActiveVisit.is_simulated ? 'tap Simulate end tap' : 'tap the outlet tag again'} to end
            the visit.
          </div>
        )}

        {/* Core Outlet Details + Call Button */}
        <section className="border border-[#E6DEDE] bg-white p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 text-sm">
              <div className="text-xs text-[#1A1A1A]/60">Owner</div>
              <div className="font-semibold text-[#1A1A1A]">{outlet.owner_name ?? '—'}</div>
            </div>
            {outlet.phone ? (
              <a
                href={`tel:${outlet.phone}`}
                className="btn-primary text-sm"
              >
                <Phone className="h-4 w-4" />
                Call
              </a>
            ) : (
              <span className="border border-[#E6DEDE] bg-[#FAF7F7] px-3 py-2 text-xs text-[#1A1A1A]/60">
                No phone
              </span>
            )}
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-[#E6DEDE] pt-3 text-xs">
            <div>
              <div className="text-[#1A1A1A]/60">Type</div>
              <div className="mt-0.5 font-medium text-[#1A1A1A]">
                {outlet.outlet_type ?? 'Unknown'}
              </div>
            </div>
            <div>
              <div className="text-[#1A1A1A]/60">Credit days</div>
              <div className="mt-0.5 font-medium text-[#1A1A1A]">
                {formatCreditTerms(outlet.credit_term, outlet.credit_days)}
              </div>
            </div>
            <div>
              <div className="text-[#1A1A1A]/60">Status</div>
              <div className="mt-0.5 font-medium capitalize text-[#1A1A1A]">{outlet.status}</div>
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

        {/* Outstanding balance (separate from billing value) */}
        <OutstandingBalanceCard balance={outstandingBalance} simMode={simMode} />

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
                      <div className="h-2.5 overflow-hidden bg-[#F1EAEA]">
                        <div
                          className="h-full bg-[#C8102E]"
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
              <div className="flex items-center gap-1.5 font-medium text-slate-900">
                {lastVisit.is_simulated && (
                  <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">
                    SIMULATED
                  </span>
                )}
                <span>{formatDateTimeIST(lastVisit.ended_at ?? lastVisit.started_at)}</span>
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

        {/* A. Checklist -> B. Record collection -> C. Optional Follow-up details -> D. Next order */}
        <BdmVisitFlow
          outletId={outlet.id}
          outletCode={outlet.outlet_code}
          outletName={outlet.outlet_name}
          items={checklistItems}
          lastTwoMonths={lastTwoMonths}
          activeVisitId={visibleActiveVisit?.id ?? null}
          activeVisitIsSimulated={Boolean(visibleActiveVisit?.is_simulated)}
          simMode={simMode}
          initialBalance={outstandingBalance}
          initialAnswers={initialAnswers}
          initialActions={openActions}
          missingPrompt={missingPrompt}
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
