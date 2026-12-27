'use client';

import { useState } from 'react';
import {
  CheckSquare,
  IndianRupee,
  Package,
  HelpCircle,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { formatDateIST } from '@/lib/format';
import { PAYMENT_MODES } from '@/lib/stage4-helpers';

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

export function OutletFieldActionsPanel({
  outletId,
  activeVisitId,
  initialActions,
  missingPrompt,
}: {
  outletId: string;
  activeVisitId: string | null;
  initialActions: OutletActionItem[];
  missingPrompt: MissingPrompt | null;
}) {
  const [actions, setActions] = useState<OutletActionItem[]>(initialActions);
  const [actionTitle, setActionTitle] = useState('');
  const [ownerParty, setOwnerParty] = useState<'bdm' | 'company'>('bdm');
  const [dueDate, setDueDate] = useState('');
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [colAmount, setColAmount] = useState('');
  const [colMode, setColMode] = useState<string>('upi');
  const [colRef, setColRef] = useState('');
  const [colMsg, setColMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [orderUnits, setOrderUnits] = useState('');
  const [orderValue, setOrderValue] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [orderMsg, setOrderMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [missingValue, setMissingValue] = useState('');
  const [missingMsg, setMissingMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  async function handleAddAction(e: React.FormEvent) {
    e.preventDefault();
    setActionMsg(null);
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
    setDueDate('');
    setActionMsg('Action saved.');
  }

  async function handleMarkDone(id: string) {
    const res = await fetch('/api/actions', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actionId: id, status: 'done' }),
    });
    if (res.ok) {
      setActions((prev) => prev.filter((a) => a.id !== id));
    }
  }

  async function handleSaveCollection(e: React.FormEvent) {
    e.preventDefault();
    setColMsg(null);
    const res = await fetch('/api/collections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        outletId,
        visitId: activeVisitId,
        amountInr: Number(colAmount),
        paymentMode: colMode,
        referenceNo: colRef.trim() || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) setColMsg({ kind: 'err', text: data.error ?? 'Failed to record collection' });
    else {
      setColAmount('');
      setColRef('');
      setColMsg({ kind: 'ok', text: 'Collection recorded.' });
    }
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
        totalValueInr: unitsNum === 0 ? 0 : (orderValue ? Number(orderValue) : 0),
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
      {/* Agreed Actions (BDM or Company) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <CheckSquare className="h-4 w-4 text-slate-500" />
          Agreed Actions ({actions.length})
        </div>

        {actions.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">No open actions yet.</p>
        ) : (
          <ul className="mt-2.5 space-y-2">
            {actions.map((a) => (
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
                  <button
                    type="button"
                    onClick={() => handleMarkDone(a.id)}
                    className="shrink-0 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700"
                  >
                    Mark done
                  </button>
                </div>
              </li>
            ))}
          </ul>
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
          <div className="grid grid-cols-2 gap-2">
            <select
              value={ownerParty}
              onChange={(e) => setOwnerParty(e.target.value as 'bdm' | 'company')}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800"
            >
              <option value="bdm">Owner: BDM</option>
              <option value="company">Owner: Company</option>
            </select>
            <input
              type="date"
              aria-label="Due date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs text-slate-800"
            />
          </div>
          <button
            type="submit"
            disabled={!actionTitle.trim()}
            className="w-full rounded-xl bg-slate-900 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            Add agreed action
          </button>
          {actionMsg && <div className="text-[11px] text-emerald-700">{actionMsg}</div>}
        </form>
      </section>

      {/* Collection Amount & Mode */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <IndianRupee className="h-4 w-4 text-slate-500" />
          Record Collection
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
              onChange={(e) => setColAmount(e.target.value)}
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
          <button
            type="submit"
            disabled={!colAmount}
            className="w-full rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            Save collection
          </button>
          {colMsg && (
            <div className={`text-[11px] ${colMsg.kind === 'err' ? 'text-red-600' : 'text-emerald-700'}`}>
              {colMsg.text}
            </div>
          )}
        </form>
      </section>

      {/* Next Order Units */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <Package className="h-4 w-4 text-slate-500" />
          Next Order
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
            className="w-full rounded-xl bg-slate-900 py-2 text-xs font-semibold text-white disabled:opacity-50"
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

      {/* Optional single missing detail (OUTSIDE 5 checklist items; never blocks visit) */}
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
