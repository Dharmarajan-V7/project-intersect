'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  CheckCircle2,
  Circle,
  Save,
  CloudOff,
  IndianRupee,
  Package,
  CheckSquare,
  HelpCircle,
  AlertCircle,
  AlertTriangle,
} from 'lucide-react';
import { MAX_CHECKLIST_ITEMS, isChecklistItemComplete } from '@/lib/checklists';
import { formatDateIST, formatINR } from '@/lib/format';
import { enqueueOfflineItem } from '@/lib/offline-store';
import { isOverCollection, type OutletBalanceSummary } from '@/lib/outstanding';
import { PAYMENT_MODES } from '@/lib/stage4-helpers';
import type { ChecklistAnswerValue, ChecklistTemplateRow } from '@/lib/types';
import { OutstandingBalanceCard } from './OutstandingBalanceCard';

export interface OutletActionItem {
  id: string;
  title: string;
  description: string | null;
  owner_party: 'bdm' | 'company';
  due_date: string | null;
  priority: 'low' | 'normal' | 'high';
  status: 'open' | 'in_progress' | 'done' | 'cancelled';
}

interface MissingPrompt {
  field: 'phone' | 'outlet_name';
  label: string;
  placeholder: string;
}

interface LastTwoMonthsInfo {
  previousLabel: string;
  previousUnits: number;
  previousValueInr: number;
  latestLabel: string;
  latestUnits: number;
  latestValueInr: number;
}

export function BdmVisitFlow({
  outletId,
  outletCode,
  outletName,
  items,
  lastTwoMonths,
  activeVisitId,
  activeVisitIsSimulated = false,
  simMode = false,
  initialBalance,
  initialAnswers,
  initialActions,
  missingPrompt,
}: {
  outletId: string;
  outletCode: string;
  outletName: string | null;
  items: ChecklistTemplateRow[];
  lastTwoMonths: LastTwoMonthsInfo | null;
  activeVisitId: string | null;
  activeVisitIsSimulated?: boolean;
  simMode?: boolean;
  initialBalance: OutletBalanceSummary;
  initialAnswers: Record<number, ChecklistAnswerValue>;
  initialActions: OutletActionItem[];
  missingPrompt: MissingPrompt | null;
}) {
  const router = useRouter();
  // Hard cap: strictly 5 required checklist items per outlet type
  const cappedItems = items.slice(0, MAX_CHECKLIST_ITEMS);
  const outletTypeLabel = cappedItems[0]?.outlet_type ?? 'Outlet';

  const [answers, setAnswers] = useState<Record<number, ChecklistAnswerValue>>(() => ({
    ...initialAnswers,
  }));
  const [savingChecklist, setSavingChecklist] = useState(false);
  const [checklistMsg, setChecklistMsg] = useState<{
    kind: 'ok' | 'offline' | 'err';
    text: string;
  } | null>(null);

  // Record collection state
  const [balance, setBalance] = useState<OutletBalanceSummary>(initialBalance);
  useEffect(() => {
    setBalance(initialBalance);
  }, [initialBalance]);
  const [colAmount, setColAmount] = useState('');
  const [colMode, setColMode] = useState<string>('upi');
  const [colRef, setColRef] = useState('');
  const [colWarningPending, setColWarningPending] = useState(false);
  const [colMsg, setColMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Next order state
  const [orderUnits, setOrderUnits] = useState('');
  const [orderValue, setOrderValue] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [orderMsg, setOrderMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Agreed actions & optional missing detail state
  const [actions, setActions] = useState<OutletActionItem[]>(initialActions);
  const [completedActions, setCompletedActions] = useState<OutletActionItem[]>([]);
  const [confirmingActionId, setConfirmingActionId] = useState<string | null>(null);
  const [completionNote, setCompletionNote] = useState('');
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [actionTitle, setActionTitle] = useState('');
  const [ownerParty, setOwnerParty] = useState<'bdm' | 'company' | ''>('');
  const [dueDate, setDueDate] = useState('');
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [missingValue, setMissingValue] = useState('');
  const [missingMsg, setMissingMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const completedCount = cappedItems.filter((item) =>
    isChecklistItemComplete(answers[item.item_order], item.item_order)
  ).length;

  function updateAnswer(order: number, patch: Partial<ChecklistAnswerValue>) {
    setChecklistMsg(null);
    setAnswers((prev) => ({
      ...prev,
      [order]: {
        ...(prev[order] ?? {}),
        ...patch,
      },
    }));
  }

  async function saveChecklist() {
    if (!activeVisitId) return;
    setSavingChecklist(true);
    setChecklistMsg(null);

    const payloadAnswers = cappedItems
      .filter((item) => isChecklistItemComplete(answers[item.item_order], item.item_order))
      .map((item) => ({
        templateItemId: item.id,
        value: answers[item.item_order],
      }));

    if (payloadAnswers.length === 0) {
      setChecklistMsg({ kind: 'err', text: 'Answer at least one checklist item first.' });
      setSavingChecklist(false);
      return;
    }

    const clientTempId = `chk-${activeVisitId}-${Date.now()}`;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      enqueueOfflineItem({
        clientTempId,
        kind: 'checklist_draft',
        outletId,
        outletCode,
        outletName,
        visitId: activeVisitId,
        payload: { visitId: activeVisitId, answers: payloadAnswers },
        createdAt: new Date().toISOString(),
      });
      setChecklistMsg({ kind: 'offline', text: 'Saved locally offline — will sync automatically.' });
      setSavingChecklist(false);
      return;
    }

    try {
      const res = await fetch('/api/visits/checklist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitId: activeVisitId, answers: payloadAnswers }),
      });
      const data = await res.json();
      if (!res.ok) {
        setChecklistMsg({ kind: 'err', text: data.error ?? 'Failed to save.' });
      } else {
        setChecklistMsg({
          kind: 'ok',
          text:
            data.savedCount === cappedItems.length
              ? `Saved ${data.savedCount}/${cappedItems.length} required items. You can end the visit once minimum time is met.`
              : `Saved ${data.savedCount}/${cappedItems.length} items.`,
        });
        router.refresh();
      }
    } catch {
      enqueueOfflineItem({
        clientTempId,
        kind: 'checklist_draft',
        outletId,
        outletCode,
        outletName,
        visitId: activeVisitId,
        payload: { visitId: activeVisitId, answers: payloadAnswers },
        createdAt: new Date().toISOString(),
        lastError: 'Weak network — queued',
      });
      setChecklistMsg({ kind: 'offline', text: 'Weak network — saved locally and queued to sync.' });
    } finally {
      setSavingChecklist(false);
    }
  }

  const useTestBalanceForWarning = simMode && activeVisitIsSimulated;

  async function submitCollection() {
    const amountNum = Number(colAmount);
    const res = await fetch('/api/collections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        outletId,
        visitId: activeVisitId,
        amountInr: amountNum,
        paymentMode: colMode,
        referenceNo: colRef.trim() || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setColMsg({ kind: 'err', text: data.error ?? 'Failed to record collection' });
      return;
    }

    setColWarningPending(false);
    setColAmount('');
    setColRef('');

    if (balance.hasBalance) {
      if (activeVisitIsSimulated) {
        setBalance((prev) => {
          const nextSim =
            Math.round((prev.simulatedCollectedSinceInr + amountNum + Number.EPSILON) * 100) / 100;
          return {
            ...prev,
            simulatedCollectedSinceInr: nextSim,
            testBalanceLeftInr:
              prev.balanceLeftInr !== null
                ? Math.round((prev.balanceLeftInr - nextSim + Number.EPSILON) * 100) / 100
                : null,
          };
        });
      } else {
        setBalance((prev) => {
          const nextCollected =
            Math.round((prev.collectedSinceInr + amountNum + Number.EPSILON) * 100) / 100;
          const nextLeft =
            prev.openingInr !== null
              ? Math.round((prev.openingInr - nextCollected + Number.EPSILON) * 100) / 100
              : null;
          return {
            ...prev,
            collectedSinceInr: nextCollected,
            balanceLeftInr: nextLeft,
            testBalanceLeftInr:
              nextLeft !== null
                ? Math.round((nextLeft - prev.simulatedCollectedSinceInr + Number.EPSILON) * 100) / 100
                : null,
          };
        });
      }
    }

    router.refresh();
    setColMsg({
      kind: 'ok',
      text: activeVisitIsSimulated
        ? 'SIMULATED collection saved (Test balance updated; real balance unchanged).'
        : 'Collection recorded and balance refreshed.',
    });
  }

  async function handleSaveCollection(e: React.FormEvent) {
    e.preventDefault();
    setColMsg(null);
    if (isOverCollection(colAmount, balance, useTestBalanceForWarning) && !colWarningPending) {
      setColWarningPending(true);
      return;
    }
    await submitCollection();
  }

  async function handleSaveOrder(e: React.FormEvent) {
    e.preventDefault();
    setOrderMsg(null);
    const unitsNum = Number(orderUnits);
    if (unitsNum === 0 && orderNotes.trim().length < 3) {
      setOrderMsg({ kind: 'err', text: 'Enter a short reason when order units are 0.' });
      return;
    }
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        outletId,
        visitId: activeVisitId,
        units: unitsNum,
        totalValueInr: unitsNum === 0 ? 0 : orderValue ? Number(orderValue) : 0,
        notes: orderNotes.trim() || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) setOrderMsg({ kind: 'err', text: data.error ?? 'Failed to save order' });
    else {
      setOrderUnits('');
      setOrderValue('');
      setOrderNotes('');
      setOrderMsg({
        kind: 'ok',
        text: unitsNum === 0 ? '0-unit reason recorded.' : 'Order saved.',
      });
    }
  }

  async function handleAddAction(e: React.FormEvent) {
    e.preventDefault();
    setActionMsg(null);
    if (ownerParty !== 'bdm' && ownerParty !== 'company') {
      setActionMsg('Select BDM or Company for this action.');
      return;
    }
    const res = await fetch('/api/actions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        outletId,
        visitId: activeVisitId,
        title: actionTitle.trim(),
        ownerParty,
        dueDate: dueDate || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setActionMsg(data.error ?? 'Failed to add action');
      return;
    }
    setActions((prev) => [...prev, { ...data.action, description: null }]);
    setActionTitle('');
    setOwnerParty('');
    setDueDate('');
    setActionMsg(`Saved as ${ownerParty === 'company' ? 'Company' : 'BDM'} action.`);
    router.refresh();
  }

  async function handleMarkDone(action: OutletActionItem) {
    setCompletingId(action.id);
    setActionMsg(null);
    const res = await fetch('/api/actions', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        actionId: action.id,
        status: 'done',
        note: completionNote.trim() || null,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setCompletingId(null);
    if (!res.ok) {
      setActionMsg(data.error ?? 'Could not mark action done.');
      return;
    }
    setActions((prev) => prev.filter((a) => a.id !== action.id));
    setCompletedActions((prev) => [
      {
        ...action,
        status: 'done',
        description: data.action?.description ?? action.description,
      },
      ...prev,
    ]);
    setConfirmingActionId(null);
    setCompletionNote('');
    setActionMsg('Action marked done and saved to history.');
    router.refresh();
  }

  async function handleSubmitMissingDetail(e: React.FormEvent) {
    e.preventDefault();
    if (!missingPrompt) return;
    setMissingMsg(null);
    const res = await fetch('/api/outlets/change-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        outletId,
        visitId: activeVisitId,
        fieldName: missingPrompt.field,
        proposedValue: missingValue,
      }),
    });
    const data = await res.json();
    if (!res.ok) setMissingMsg({ kind: 'err', text: data.error ?? 'Could not submit suggestion' });
    else {
      setMissingValue('');
      setMissingMsg({ kind: 'ok', text: 'Sent to manager for approval before updating outlet.' });
    }
  }

  return (
    <div className="space-y-4">
      {/* A. Per-outlet-type Checklist — exactly 5 required items */}
      <section className="border border-[#E6DEDE] bg-white p-4">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#1A1A1A]">
              A. Checklist ({outletTypeLabel})
            </h2>
            <p className="mt-0.5 text-xs text-[#1A1A1A]/65">
              5 required items for {outletTypeLabel} outlets.
            </p>
          </div>
          <span className="shrink-0 bg-[#3B0610] px-2.5 py-1 text-xs font-semibold tabular-nums text-white">
            {completedCount}/{cappedItems.length}
          </span>
        </div>

        <div className="space-y-3">
          {cappedItems.map((item) => {
            const val = answers[item.item_order] ?? {};
            const done = isChecklistItemComplete(val, item.item_order);
            const opts = item.options && item.options.length > 0 ? item.options : ['Yes', 'No'];

            return (
              <div
                key={item.id}
                className={`rounded-xl border p-3.5 transition ${
                  done ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200 bg-slate-50/40'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {done ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <Circle className="mt-0.5 h-4 w-4 shrink-0 text-slate-300" />
                  )}
                  <div className="min-w-0 flex-1 space-y-2.5">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        {item.item_order}. {item.prompt}
                      </div>
                      {item.helper_prompt && (
                        <div className="mt-0.5 text-[11px] text-slate-500">{item.helper_prompt}</div>
                      )}
                    </div>

                    {item.item_order === 1 && lastTwoMonths && (
                      <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs">
                        <div>
                          <div className="text-slate-500">{lastTwoMonths.previousLabel}</div>
                          <div className="font-semibold text-slate-900">
                            {formatINR(lastTwoMonths.previousValueInr)}
                          </div>
                          <div className="text-slate-400">{lastTwoMonths.previousUnits} units</div>
                        </div>
                        <div>
                          <div className="text-slate-500">{lastTwoMonths.latestLabel}</div>
                          <div className="font-semibold text-slate-900">
                            {formatINR(lastTwoMonths.latestValueInr)}
                          </div>
                          <div className="text-slate-400">{lastTwoMonths.latestUnits} units</div>
                        </div>
                      </div>
                    )}

                    {item.item_order === 3 ? (
                      <div className="space-y-2">
                        {val.choice !== 'No help needed' && (
                          <>
                            <input
                              type="text"
                              placeholder="Action to help this outlet"
                              value={val.agreed_action ?? ''}
                              onChange={(e) =>
                                updateAnswer(3, { agreed_action: e.target.value, choice: '' })
                              }
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                            />
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div className="flex gap-1.5" role="group" aria-label="Who owns this action">
                                {(['bdm', 'company'] as const).map((opt) => (
                                  <button
                                    key={opt}
                                    type="button"
                                    onClick={() =>
                                      updateAnswer(3, { agreed_owner: opt, choice: '' })
                                    }
                                    className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                                      val.agreed_owner === opt
                                        ? opt === 'company'
                                          ? 'border-indigo-700 bg-indigo-700 text-white'
                                          : 'border-slate-900 bg-slate-900 text-white'
                                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                    }`}
                                  >
                                    {opt === 'bdm' ? 'BDM' : 'Company'}
                                  </button>
                                ))}
                              </div>
                              <input
                                type="date"
                                aria-label="Action due date"
                                value={val.agreed_due_date ?? ''}
                                onChange={(e) =>
                                  updateAnswer(3, { agreed_due_date: e.target.value, choice: '' })
                                }
                                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900"
                              />
                            </div>
                          </>
                        )}

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              updateAnswer(
                                3,
                                val.choice === 'No help needed'
                                  ? { choice: '' }
                                  : {
                                      choice: 'No help needed',
                                      agreed_action: '',
                                      agreed_owner: '',
                                      agreed_due_date: '',
                                    }
                              )
                            }
                            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                              val.choice === 'No help needed'
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            No help needed
                          </button>
                          {val.choice === 'No help needed' && (
                            <span className="text-[11px] text-emerald-700">
                              No action will be created.
                            </span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap gap-1.5">
                          {opts.map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => updateAnswer(item.item_order, { choice: opt })}
                              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                                val.choice === opt
                                  ? 'border-slate-900 bg-slate-900 text-white'
                                  : 'border-slate-300 bg-white text-slate-700'
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                        {(item.item_order === 2 || item.item_order === 4 || item.item_order === 5) && (
                          <input
                            type="text"
                            placeholder="Short note (optional)"
                            value={val.note ?? ''}
                            onChange={(e) => updateAnswer(item.item_order, { note: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900"
                          />
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {activeVisitId ? (
          <div className="mt-3 space-y-2">
            {checklistMsg && (
              <div
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs ${
                  checklistMsg.kind === 'err'
                    ? 'border-red-200 bg-red-50 text-red-700'
                    : checklistMsg.kind === 'offline'
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                }`}
              >
                {checklistMsg.kind === 'offline' && <CloudOff className="h-3.5 w-3.5 shrink-0" />}
                <span>{checklistMsg.text}</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => void saveChecklist()}
              disabled={savingChecklist}
              className="btn-primary w-full text-sm"
            >
              <Save className="h-4 w-4" />
              {savingChecklist
                ? 'Saving…'
                : `Save checklist (${completedCount}/${cappedItems.length})`}
            </button>
          </div>
        ) : (
          <p className="mt-3 text-[11px] text-slate-500">
            Start a visit to save your 5 checklist answers.
          </p>
        )}
      </section>

      {/* B. Record Collection (separate field) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-2.5">
          <OutstandingBalanceCard balance={balance} simMode={simMode} compact />
        </div>
        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <IndianRupee className="h-4 w-4 text-slate-500" />
          B. Record Collection
        </div>
        <form onSubmit={handleSaveCollection} className="mt-2.5 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              inputMode="decimal"
              min="1"
              required
              placeholder="Amount (₹)"
              value={colAmount}
              onChange={(e) => {
                setColAmount(e.target.value);
                setColWarningPending(false);
              }}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900"
            />
            <select
              value={colMode}
              onChange={(e) => setColMode(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800"
            >
              {PAYMENT_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <input
            type="text"
            placeholder="Reference / UTR / Cheque no (optional)"
            value={colRef}
            onChange={(e) => setColRef(e.target.value)}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900"
          />

          {colWarningPending && isOverCollection(colAmount, balance, useTestBalanceForWarning) && (
            <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
              <div className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  Warning: <strong>{formatINR(Number(colAmount))}</strong> exceeds the{' '}
                  {useTestBalanceForWarning ? 'test balance' : 'balance'} (
                  <strong>
                    {formatINR(
                      useTestBalanceForWarning ? balance.testBalanceLeftInr : balance.balanceLeftInr
                    )}
                  </strong>
                  ). Save anyway?
                </span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void submitCollection()}
                  className="flex-1 rounded-lg bg-amber-700 py-1.5 text-xs font-semibold text-white"
                >
                  Save anyway
                </button>
                <button
                  type="button"
                  onClick={() => setColWarningPending(false)}
                  className="flex-1 rounded-lg border border-amber-300 bg-white py-1.5 text-xs font-semibold text-amber-900"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {!colWarningPending && (
            <button
              type="submit"
              disabled={!colAmount}
              className="btn-primary w-full text-xs"
            >
              Save collection
            </button>
          )}
          {colMsg && (
            <div className={`text-[11px] ${colMsg.kind === 'err' ? 'text-red-600' : 'text-emerald-700'}`}>
              {colMsg.text}
            </div>
          )}
        </form>
      </section>

      {/* C. Next Order (separate field) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <Package className="h-4 w-4 text-slate-500" />
          C. Next Order
        </div>
        <form onSubmit={handleSaveOrder} className="mt-2.5 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              inputMode="numeric"
              min="0"
              required
              placeholder="Units (0 if none)"
              value={orderUnits}
              onChange={(e) => setOrderUnits(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900"
            />
            <input
              type="number"
              inputMode="decimal"
              min="0"
              disabled={orderUnits !== '' && Number(orderUnits) === 0}
              placeholder="Est. value ₹ (optional)"
              value={orderValue}
              onChange={(e) => setOrderValue(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 disabled:bg-slate-50"
            />
          </div>
          <input
            type="text"
            required={orderUnits !== '' && Number(orderUnits) === 0}
            placeholder={
              orderUnits !== '' && Number(orderUnits) === 0
                ? 'Reason for 0 units (required)'
                : 'Model mix / notes (optional)'
            }
            value={orderNotes}
            onChange={(e) => setOrderNotes(e.target.value)}
            className={`w-full rounded-xl border px-3 py-2 text-xs text-slate-900 ${
              orderUnits !== '' && Number(orderUnits) === 0
                ? 'border-amber-300 bg-amber-50/40'
                : 'border-slate-200'
            }`}
          />
          <button
            type="submit"
            disabled={orderUnits === '' || (Number(orderUnits) === 0 && orderNotes.trim().length < 3)}
            className="btn-primary w-full text-xs"
          >
            Save next order
          </button>
          {orderMsg && (
            <div className={`text-[11px] ${orderMsg.kind === 'err' ? 'text-red-600' : 'text-emerald-700'}`}>
              {orderMsg.text}
            </div>
          )}
        </form>
      </section>

      {/* Open Agreed Actions */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <CheckSquare className="h-4 w-4 text-slate-500" />
          Agreed Actions ({actions.length})
        </div>

        {actions.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">No open actions yet.</p>
        ) : (
          <ul className="mt-2.5 space-y-2">
            {actions.map((a) => {
              const isConfirming = confirmingActionId === a.id;
              const isBusy = completingId === a.id;
              return (
                <li key={a.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            a.owner_party === 'company'
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-slate-200 text-slate-800'
                          }`}
                        >
                          {a.owner_party === 'company' ? 'Company' : 'BDM'}
                        </span>
                        <span className="font-semibold text-slate-900">{a.title}</span>
                      </div>
                      <div className="mt-1 text-slate-500">Due: {formatDateIST(a.due_date)}</div>
                    </div>
                    {!isConfirming && a.owner_party === 'bdm' && (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmingActionId(a.id);
                          setCompletionNote('');
                          setActionMsg(null);
                        }}
                        className="shrink-0 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100"
                      >
                        Mark done
                      </button>
                    )}
                    {a.owner_party === 'company' && (
                      <span className="shrink-0 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-medium text-indigo-700">
                        Manager closes
                      </span>
                    )}
                  </div>

                  {isConfirming && (
                    <div className="mt-2 space-y-2 rounded-lg border border-emerald-200 bg-white p-2.5">
                      <div className="text-[11px] font-medium text-slate-700">
                        Confirm this action is done{a.owner_party === 'company' ? ' (delivered)' : ''}:
                      </div>
                      <input
                        type="text"
                        maxLength={240}
                        placeholder="Short note (optional)"
                        value={completionNote}
                        onChange={(e) => setCompletionNote(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleMarkDone(a)}
                          className="rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          {isBusy ? 'Saving…' : 'Confirm done'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setConfirmingActionId(null);
                            setCompletionNote('');
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {completedActions.length > 0 && (
          <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50/40 p-2.5 text-[11px] text-emerald-900">
            <div className="font-semibold">Completed just now</div>
            <ul className="mt-1 space-y-1">
              {completedActions.map((ca) => (
                <li key={ca.id}>
                  <span className="font-semibold">{ca.title}</span>
                  {ca.description && (
                    <div className="whitespace-pre-line text-emerald-800">{ca.description}</div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <form onSubmit={handleAddAction} className="mt-3 space-y-2 border-t border-slate-100 pt-3">
          <input
            type="text"
            required
            placeholder="New agreed action…"
            value={actionTitle}
            onChange={(e) => setActionTitle(e.target.value)}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900"
          />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex gap-1.5" role="group" aria-label="New action owner">
              {(['bdm', 'company'] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setOwnerParty(opt)}
                  className={`flex-1 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    ownerParty === opt
                      ? opt === 'company'
                        ? 'border-indigo-700 bg-indigo-700 text-white'
                        : 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt === 'bdm' ? 'BDM' : 'Company'}
                </button>
              ))}
            </div>
            <input
              type="date"
              aria-label="Due date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs text-slate-800"
            />
          </div>
          <button
            type="submit"
            disabled={!actionTitle.trim() || !ownerParty}
            className="btn-primary w-full text-xs"
          >
            Add agreed action
          </button>
          {actionMsg && <div className="text-[11px] text-emerald-700">{actionMsg}</div>}
        </form>
      </section>

      {/* Optional single missing detail (hidden during simulated visits) */}
      {missingPrompt && (
        <section className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-900">
            <HelpCircle className="h-4 w-4 shrink-0" />
            Optional: help update 1 missing detail (never blocks visit)
          </div>
          <p className="mt-1 text-[11px] text-sky-800">
            Missing <strong>{missingPrompt.label}</strong>. Sent to manager for approval before changing the outlet.
          </p>
          <form onSubmit={handleSubmitMissingDetail} className="mt-2.5 flex gap-2">
            <input
              type={missingPrompt.field === 'phone' ? 'tel' : 'text'}
              placeholder={missingPrompt.placeholder}
              value={missingValue}
              onChange={(e) => setMissingValue(e.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-sky-200 bg-white px-3 py-2 text-xs text-slate-900"
            />
            <button
              type="submit"
              disabled={!missingValue.trim()}
              className="shrink-0 rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              Submit
            </button>
          </form>
          {missingMsg && (
            <div
              className={`mt-2 flex items-center gap-1 text-[11px] ${
                missingMsg.kind === 'err' ? 'text-red-700' : 'text-emerald-800'
              }`}
            >
              {missingMsg.kind === 'err' ? (
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{missingMsg.text}</span>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
