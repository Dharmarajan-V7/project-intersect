'use client';

import { useState } from 'react';
import { CheckCircle2, Circle, Camera, Sparkles, Save, CloudOff } from 'lucide-react';
import { isChecklistItemComplete, MAX_CHECKLIST_ITEMS } from '@/lib/checklists';
import { formatINR } from '@/lib/format';
import { enqueueOfflineItem } from '@/lib/offline-store';
import type { ChecklistAnswerValue, ChecklistTemplateRow } from '@/lib/types';

interface LastTwoMonthsInfo {
  previousLabel: string;
  previousUnits: number;
  previousValueInr: number;
  latestLabel: string;
  latestUnits: number;
  latestValueInr: number;
}

interface OutletChecklistPreviewProps {
  outletId: string;
  outletCode: string;
  outletName: string | null;
  outletType: string;
  items: ChecklistTemplateRow[];
  lastTwoMonths: LastTwoMonthsInfo | null;
  activeVisitId?: string | null;
  initialAnswers?: Record<number, ChecklistAnswerValue>;
}

export function OutletChecklistPreview({
  outletId,
  outletCode,
  outletName,
  outletType,
  items,
  lastTwoMonths,
  activeVisitId = null,
  initialAnswers = {},
}: OutletChecklistPreviewProps) {
  // Hard cap at 5 items in UI as well as DB
  const cappedItems = items.slice(0, MAX_CHECKLIST_ITEMS);
  const [answers, setAnswers] = useState<Record<number, ChecklistAnswerValue>>(initialAnswers);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ kind: 'ok' | 'offline' | 'err'; text: string } | null>(null);

  function updateAnswer(order: number, patch: Partial<ChecklistAnswerValue>) {
    setSaveMessage(null);
    setAnswers((prev) => ({
      ...prev,
      [order]: {
        ...(prev[order] ?? {}),
        ...patch,
      },
    }));
  }

  async function handleSaveChecklist() {
    if (!activeVisitId) return;
    setSaving(true);
    setSaveMessage(null);

    const payloadAnswers = cappedItems
      .filter((item) => isChecklistItemComplete(answers[item.item_order]))
      .map((item) => ({
        templateItemId: item.id,
        value: answers[item.item_order],
      }));

    if (payloadAnswers.length === 0) {
      setSaveMessage({ kind: 'err', text: 'Answer at least one item before saving.' });
      setSaving(false);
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
      setSaveMessage({ kind: 'offline', text: 'Saved locally offline — will sync automatically.' });
      setSaving(false);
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
        setSaveMessage({ kind: 'err', text: data.error ?? 'Failed to save checklist' });
      } else {
        setSaveMessage({
          kind: 'ok',
          text: `Saved ${data.savedCount}/${cappedItems.length} items.${data.savedCount === cappedItems.length ? ' Tap the outlet tag again to end the visit.' : ''}`,
        });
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
      setSaveMessage({ kind: 'offline', text: 'Weak network — saved locally and queued to sync.' });
    } finally {
      setSaving(false);
    }
  }

  const completedCount = cappedItems.filter((item) =>
    isChecklistItemComplete(answers[item.item_order])
  ).length;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Visit Checklist ({outletType})
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Always 5 items. Complete once answered, whatever the answer.
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-slate-900 px-2.5 py-1 text-xs font-semibold tabular-nums text-white">
          {completedCount}/{cappedItems.length}
        </span>
      </div>

      <div className="space-y-3">
        {cappedItems.map((item) => {
          const val = answers[item.item_order] ?? {};
          const done = isChecklistItemComplete(val);
          const kind = item.config?.kind;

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
                      <p className="mt-0.5 text-xs text-slate-600">{item.helper_prompt}</p>
                    )}
                  </div>

                  {/* Item 1: Show last two months billing + blocker pills */}
                  {kind === 'sales_vs_last_month' && (
                    <div className="space-y-2">
                      {lastTwoMonths && (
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
                      <div className="flex flex-wrap gap-1.5">
                        {(item.options ?? ['Stock', 'Margin', 'Demand', 'Other']).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() =>
                              updateAnswer(item.item_order, {
                                blocker: opt as ChecklistAnswerValue['blocker'],
                              })
                            }
                            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                              val.blocker === opt
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-300 bg-white text-slate-700'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Item 2: Stock and display + missing models + photo if wrong */}
                  {kind === 'stock_and_display' && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {(item.options ?? ['As per norms', 'Display issue']).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() =>
                              updateAnswer(item.item_order, {
                                display_status: opt as ChecklistAnswerValue['display_status'],
                              })
                            }
                            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                              val.display_status === opt
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-300 bg-white text-slate-700'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                      <input
                        type="text"
                        placeholder="Missing models (optional)"
                        value={val.missing_models ?? ''}
                        onChange={(e) =>
                          updateAnswer(item.item_order, { missing_models: e.target.value })
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                      />
                      {val.display_status === 'Display issue' && (
                        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                          <Camera className="h-4 w-4 shrink-0" />
                          <span className="truncate">
                            {val.photo_name ? `Selected: ${val.photo_name}` : 'Take / attach display photo'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            className="sr-only"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) updateAnswer(item.item_order, { photo_name: file.name });
                            }}
                          />
                        </label>
                      )}
                    </div>
                  )}

                  {/* Item 3: Scheme and margin */}
                  {kind === 'scheme_and_margin' && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {(item.options ?? ['Scheme explained', 'Margin request', 'Action planned']).map(
                          (opt) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() =>
                                updateAnswer(item.item_order, {
                                  scheme_status: opt as ChecklistAnswerValue['scheme_status'],
                                })
                              }
                              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                                val.scheme_status === opt
                                  ? 'border-slate-900 bg-slate-900 text-white'
                                  : 'border-slate-300 bg-white text-slate-700'
                              }`}
                            >
                              {opt}
                            </button>
                          )
                        )}
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          placeholder="Action or margin request"
                          value={val.action_text ?? ''}
                          onChange={(e) =>
                            updateAnswer(item.item_order, { action_text: e.target.value })
                          }
                          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                        />
                        <input
                          type="date"
                          aria-label="Action due date"
                          value={val.due_date ?? ''}
                          onChange={(e) =>
                            updateAnswer(item.item_order, { due_date: e.target.value })
                          }
                          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                        />
                      </div>
                    </div>
                  )}

                  {/* Item 4: Payment */}
                  {kind === 'payment' && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {(item.options ?? ['Collected', 'Pending']).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() =>
                              updateAnswer(item.item_order, {
                                payment_status: opt as ChecklistAnswerValue['payment_status'],
                              })
                            }
                            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                              val.payment_status === opt
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-300 bg-white text-slate-700'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                      {val.payment_status === 'Collected' ? (
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          placeholder="Amount collected (₹)"
                          value={val.amount_collected_inr ?? ''}
                          onChange={(e) =>
                            updateAnswer(item.item_order, { amount_collected_inr: e.target.value })
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                        />
                      ) : (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            type="text"
                            placeholder="Reason pending"
                            value={val.pending_reason ?? ''}
                            onChange={(e) =>
                              updateAnswer(item.item_order, { pending_reason: e.target.value })
                            }
                            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                          />
                          <input
                            type="date"
                            aria-label="Promised payment date"
                            value={val.promised_date ?? ''}
                            onChange={(e) =>
                              updateAnswer(item.item_order, { promised_date: e.target.value })
                            }
                            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Item 5: Next order */}
                  {kind === 'next_order' && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {(item.options ?? ['Order expected', 'Follow-up needed']).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() =>
                              updateAnswer(item.item_order, {
                                order_status: opt as ChecklistAnswerValue['order_status'],
                              })
                            }
                            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                              val.order_status === opt
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-300 bg-white text-slate-700'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="number"
                          inputMode="numeric"
                          min="0"
                          placeholder="Expected units"
                          value={val.expected_units ?? ''}
                          onChange={(e) =>
                            updateAnswer(item.item_order, { expected_units: e.target.value })
                          }
                          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                        />
                        <input
                          type="date"
                          aria-label="Follow-up date"
                          value={val.followup_date ?? ''}
                          onChange={(e) =>
                            updateAnswer(item.item_order, { followup_date: e.target.value })
                          }
                          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                        />
                      </div>
                    </div>
                  )}

                  {/* Embedded Focus Question (INSIDE this item — NOT a 6th item) */}
                  {item.focus_question && (
                    <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-2.5">
                      <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-indigo-800">
                        <Sparkles className="h-3 w-3" />
                        Focus question ({outletType})
                      </div>
                      <p className="mb-1.5 text-xs text-indigo-950">{item.focus_question}</p>
                      <input
                        type="text"
                        placeholder="Answer…"
                        value={val.focus_answer ?? ''}
                        onChange={(e) =>
                          updateAnswer(item.item_order, { focus_answer: e.target.value })
                        }
                        className="w-full rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {activeVisitId ? (
        <div className="mt-3 space-y-2">
          {saveMessage && (
            <div
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs ${
                saveMessage.kind === 'err'
                  ? 'border-red-200 bg-red-50 text-red-700'
                  : saveMessage.kind === 'offline'
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              {saveMessage.kind === 'offline' && <CloudOff className="h-3.5 w-3.5 shrink-0" />}
              <span>{saveMessage.text}</span>
            </div>
          )}
          <button
            type="button"
            onClick={handleSaveChecklist}
            disabled={saving}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving…' : `Save checklist (${completedCount}/${cappedItems.length})`}
          </button>
        </div>
      ) : (
        <p className="mt-3 text-[11px] text-slate-500">
          Tap the outlet&apos;s NTAG 424 DNA tag to start a verified visit and save your answers.
        </p>
      )}
    </section>
  );
}
