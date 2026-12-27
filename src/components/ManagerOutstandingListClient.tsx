'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Search, Pencil, CheckCircle2, AlertCircle } from 'lucide-react';
import { formatDateIST, formatDateTimeIST, formatINR } from '@/lib/format';
import type { OutletBalanceSummary } from '@/lib/outstanding';

export interface ManagerOutstandingListItem {
  id: string;
  outletCode: string;
  outletName: string | null;
  territory: string;
  bdmCode: string;
  bdmName: string;
  balance: OutletBalanceSummary;
}

export function ManagerOutstandingListClient({
  initialItems,
  simMode,
}: {
  initialItems: ManagerOutstandingListItem[];
  simMode: boolean;
}) {
  const [items, setItems] = useState<ManagerOutstandingListItem[]>(initialItems);
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [amountInput, setAmountInput] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [rowMsg, setRowMsg] = useState<{
    id: string;
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.outletCode.toLowerCase().includes(q) ||
        (item.outletName ?? '').toLowerCase().includes(q) ||
        item.bdmCode.toLowerCase().includes(q) ||
        item.bdmName.toLowerCase().includes(q) ||
        item.territory.toLowerCase().includes(q)
    );
  }, [items, query]);

  const withFigureCount = useMemo(
    () => items.filter((i) => i.balance.hasBalance).length,
    [items]
  );

  function startEdit(item: ManagerOutstandingListItem) {
    setEditingId(item.id);
    setRowMsg(null);
    setAmountInput(
      item.balance.hasBalance && item.balance.openingInr !== null
        ? String(item.balance.openingInr)
        : ''
    );
  }

  async function saveBalance(item: ManagerOutstandingListItem, clear = false) {
    setSavingId(item.id);
    setRowMsg(null);
    const val = clear ? null : Number(amountInput);
    if (!clear && (amountInput.trim() === '' || !Number.isFinite(val) || (val as number) < 0)) {
      setRowMsg({ id: item.id, kind: 'err', text: 'Enter 0 or a positive amount.' });
      setSavingId(null);
      return;
    }

    try {
      const res = await fetch('/api/manager/outstanding', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outletId: item.id, openingInr: val }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRowMsg({ id: item.id, kind: 'err', text: data.error ?? 'Failed to save balance.' });
      } else {
        setItems((prev) =>
          prev.map((row) => (row.id === item.id ? { ...row, balance: data.balance } : row))
        );
        setEditingId(null);
        setAmountInput('');
        setRowMsg({
          id: item.id,
          kind: 'ok',
          text: clear ? 'Cleared (now Balance not available).' : 'Balance saved.',
        });
      }
    } catch {
      setRowMsg({ id: item.id, kind: 'err', text: 'Network error while saving.' });
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs text-slate-500">Total shops</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
            {items.length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs text-slate-500">With balance entered</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-emerald-700">
            {withFigureCount}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs text-slate-500">Balance not available</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-slate-700">
            {items.length - withFigureCount}
          </div>
        </div>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              placeholder="Search by shop name, code, or BDM…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
            />
          </div>
          <span className="text-xs text-slate-500">
            Showing {filtered.length} of {items.length} shops
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-5 py-2.5">Code</th>
                <th className="px-3 py-2.5">Shop</th>
                <th className="px-3 py-2.5">BDM</th>
                <th className="px-3 py-2.5 text-right">Real balance</th>
                {simMode && <th className="px-3 py-2.5 text-right">Test balance</th>}
                <th className="px-3 py-2.5">Updated</th>
                <th className="px-5 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.slice(0, 150).map((item) => {
                const isEditing = editingId === item.id;
                const isSaving = savingId === item.id;
                const msg = rowMsg?.id === item.id ? rowMsg : null;

                return (
                  <tr key={item.id} className="align-top hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-mono">
                      <Link
                        href={`/manager/outlets/${item.id}`}
                        className="font-semibold text-slate-900 underline"
                      >
                        {item.outletCode}
                      </Link>
                    </td>
                    <td className="px-3 py-3 text-slate-900">
                      <div className="font-medium">{item.outletName ?? '(Unnamed outlet)'}</div>
                      <div className="text-[11px] text-slate-500">{item.territory}</div>
                    </td>
                    <td className="px-3 py-3 text-slate-700">
                      <div className="font-medium">{item.bdmName}</div>
                      <div className="font-mono text-[11px] text-slate-400">{item.bdmCode}</div>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {item.balance.hasBalance ? (
                        <span className="font-semibold text-slate-900">
                          {formatINR(item.balance.balanceLeftInr)}
                        </span>
                      ) : (
                        <span className="text-slate-500">Balance not available</span>
                      )}
                    </td>
                    {simMode && (
                      <td className="px-3 py-3 text-right tabular-nums">
                        {item.balance.hasBalance ? (
                          <span className="font-semibold text-amber-800">
                            {formatINR(item.balance.testBalanceLeftInr)}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    )}
                    <td className="px-3 py-3 text-[11px] text-slate-600">
                      {item.balance.hasBalance
                        ? item.balance.isDateOnlyLegacy
                          ? `${formatDateIST(item.balance.asOfDate)} (date only)`
                          : formatDateTimeIST(item.balance.updatedAt)
                        : '—'}
                    </td>
                    <td className="px-5 py-3 text-right">
                      {isEditing ? (
                        <div className="inline-flex flex-col items-end gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="0.01"
                              placeholder="Amount (₹)"
                              value={amountInput}
                              onChange={(e) => setAmountInput(e.target.value)}
                              className="w-32 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                              autoFocus
                            />
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => void saveBalance(item, false)}
                              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                            >
                              {isSaving ? 'Saving…' : 'Save'}
                            </button>
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => setEditingId(null)}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              Cancel
                            </button>
                          </div>
                          {item.balance.hasBalance && (
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => void saveBalance(item, true)}
                              className="text-[11px] text-slate-500 underline hover:text-red-600"
                            >
                              Clear to &ldquo;Balance not available&rdquo;
                            </button>
                          )}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startEdit(item)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-50"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit balance
                        </button>
                      )}
                      {msg && (
                        <div
                          className={`mt-1.5 flex items-center justify-end gap-1 text-[11px] ${
                            msg.kind === 'err' ? 'text-red-600' : 'text-emerald-700'
                          }`}
                        >
                          {msg.kind === 'err' ? (
                            <AlertCircle className="h-3 w-3 shrink-0" />
                          ) : (
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                          )}
                          <span>{msg.text}</span>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={simMode ? 7 : 6} className="px-5 py-6 text-center text-slate-500">
                    No shops match &ldquo;{query}&rdquo;.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {filtered.length > 150 && (
          <div className="border-t border-slate-100 px-5 py-2.5 text-[11px] text-slate-500">
            Showing first 150 matches. Use the search box to find a specific shop by name, code, or BDM.
          </div>
        )}
      </section>
    </div>
  );
}
