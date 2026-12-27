'use client';

import { useState } from 'react';
import { Wallet, CheckCircle2, AlertCircle } from 'lucide-react';
import { formatDateIST, formatDateTimeIST, formatINR } from '@/lib/format';
import type { OutletBalanceSummary } from '@/lib/outstanding';

export interface OutstandingHistoryEntry {
  id: string;
  beforeAmount: number | null;
  afterAmount: number | null;
  createdAt: string;
}

export function ManagerOutletOutstandingForm({
  outletId,
  initialBalance,
  initialHistory = [],
  simMode,
}: {
  outletId: string;
  initialBalance: OutletBalanceSummary;
  initialHistory?: OutstandingHistoryEntry[];
  simMode: boolean;
}) {
  const [balance, setBalance] = useState<OutletBalanceSummary>(initialBalance);
  const [history, setHistory] = useState<OutstandingHistoryEntry[]>(initialHistory);
  const [openingInput, setOpeningInput] = useState<string>(
    initialBalance.hasBalance && initialBalance.openingInr !== null
      ? String(initialBalance.openingInr)
      : ''
  );
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  async function save(clear: boolean) {
    setBusy(true);
    setMsg(null);
    const val = clear ? null : Number(openingInput);
    const res = await fetch('/api/manager/outstanding', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ outletId, openingInr: val }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ kind: 'err', text: data.error ?? 'Failed to update outstanding balance.' });
    } else {
      const prevAmt = balance.openingInr;
      setBalance(data.balance);
      setHistory((prev) => [
        {
          id: `local-${Date.now()}`,
          beforeAmount: prevAmt,
          afterAmount: data.balance.openingInr,
          createdAt: data.balance.updatedAt ?? new Date().toISOString(),
        },
        ...prev,
      ]);
      if (clear) {
        setOpeningInput('');
        setMsg({ kind: 'ok', text: 'Cleared. Outlet now shows "Balance not available".' });
      } else {
        setMsg({
          kind: 'ok',
          text: 'Balance saved with exact current time. Previous entry kept in history.',
        });
      }
    }
    setBusy(false);
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <Wallet className="h-4 w-4 text-slate-500" />
          Outstanding Balance
        </div>
        <span className="text-[11px] text-slate-500">
          Exact save time is recorded automatically. Never estimated from billing.
        </span>
      </div>

      {balance.hasBalance ? (
        <div className="mt-3 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3.5 text-xs md:grid-cols-4">
          <div>
            <div className="text-slate-500">Entered amount</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">
              {formatINR(balance.openingInr)}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Collected since</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums text-emerald-700">
              {formatINR(balance.collectedSinceInr)}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Real balance</div>
            <div
              className={`mt-0.5 text-sm font-semibold tabular-nums ${
                (balance.balanceLeftInr ?? 0) < 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {formatINR(balance.balanceLeftInr)}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Saved at</div>
            <div className="mt-0.5 text-xs font-semibold text-slate-900">
              {balance.isDateOnlyLegacy
                ? `${formatDateIST(balance.asOfDate)} (date only)`
                : formatDateTimeIST(balance.updatedAt)}
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-600">
          Balance not available
        </div>
      )}

      {simMode && balance.hasBalance && (
        <div className="mt-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs text-amber-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-semibold">
              <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">
                TEST MODE
              </span>
              <span>Test balance</span>
            </span>
            <strong className="text-sm tabular-nums">
              {formatINR(balance.testBalanceLeftInr)}
            </strong>
          </div>
          <div className="mt-0.5 text-amber-900">
            Simulated collections since update:{' '}
            <strong>{formatINR(balance.simulatedCollectedSinceInr)}</strong> — never changes real
            balance.
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save(false);
        }}
        className="mt-4 flex flex-wrap items-center gap-2.5"
      >
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          required
          placeholder="Outstanding amount (₹)"
          value={openingInput}
          onChange={(e) => setOpeningInput(e.target.value)}
          className="min-w-[200px] flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900"
        />
        <button
          type="submit"
          disabled={busy || openingInput.trim() === ''}
          className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {busy ? 'Saving…' : 'Save balance'}
        </button>
        {balance.hasBalance && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void save(true)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Clear
          </button>
        )}
      </form>

      {msg && (
        <div
          className={`mt-2.5 flex items-center gap-1.5 text-xs ${
            msg.kind === 'err' ? 'text-red-700' : 'text-emerald-700'
          }`}
        >
          {msg.kind === 'err' ? (
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>{msg.text}</span>
        </div>
      )}

      {history.length > 0 && (
        <div className="mt-4 border-t border-slate-100 pt-3">
          <div className="text-[11px] font-semibold text-slate-600">Previous entries</div>
          <ul className="mt-1.5 space-y-1 text-[11px] text-slate-600">
            {history.slice(0, 5).map((h) => (
              <li key={h.id} className="flex justify-between">
                <span>
                  {h.beforeAmount !== null ? formatINR(h.beforeAmount) : 'None'} →{' '}
                  <strong>{h.afterAmount !== null ? formatINR(h.afterAmount) : 'Cleared'}</strong>
                </span>
                <span className="text-slate-400">{formatDateTimeIST(h.createdAt)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
