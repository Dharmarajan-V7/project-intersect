'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { formatDateIST } from '@/lib/format';

export interface ManagerCompanyActionItem {
  id: string;
  outletId: string;
  outletCode: string;
  outletName: string | null;
  title: string;
  dueDate: string | null;
  isSimulated: boolean;
}

export function ManagerCompanyActionsList({
  initialActions,
}: {
  initialActions: ManagerCompanyActionItem[];
}) {
  const router = useRouter();
  const [actions, setActions] = useState<ManagerCompanyActionItem[]>(initialActions);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  async function confirmDone(action: ManagerCompanyActionItem) {
    setBusyId(action.id);
    setFeedback(null);
    try {
      const res = await fetch('/api/actions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actionId: action.id,
          status: 'done',
          note: note.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ kind: 'err', text: data.error ?? 'Could not mark action done.' });
      } else {
        setActions((prev) => prev.filter((a) => a.id !== action.id));
        setConfirmingId(null);
        setNote('');
        setFeedback({ kind: 'ok', text: `Marked "${action.title}" done.` });
        router.refresh();
      }
    } catch {
      setFeedback({ kind: 'err', text: 'Network error while updating action.' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div>
      <h2 className="text-sm font-semibold text-slate-900">
        Company Actions Waiting ({actions.length})
      </h2>

      {feedback && (
        <div
          className={`mt-2 flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${
            feedback.kind === 'err'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {feedback.kind === 'err' ? (
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <ul className="mt-3 max-h-80 space-y-2 overflow-y-auto text-xs">
        {actions.length === 0 ? (
          <li className="text-slate-500">No open company actions.</li>
        ) : (
          actions.map((a) => {
            const isConfirming = confirmingId === a.id;
            const isBusy = busyId === a.id;
            return (
              <li
                key={a.id}
                className={`rounded-xl border p-2.5 ${
                  a.isSimulated
                    ? 'border-amber-300 bg-amber-50/70'
                    : 'border-indigo-100 bg-indigo-50/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 font-semibold text-indigo-950">
                      <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-indigo-800">
                        Company
                      </span>
                      {a.isSimulated && (
                        <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">
                          SIMULATED
                        </span>
                      )}
                      <span>{a.title}</span>
                    </div>
                    <div className="mt-0.5 text-indigo-700">
                      <Link
                        href={`/manager/outlets/${a.outletId}`}
                        className="font-mono underline hover:text-indigo-950"
                      >
                        {a.outletCode}
                      </Link>
                      {a.outletName ? ` — ${a.outletName}` : ''} • Due {formatDateIST(a.dueDate)}
                    </div>
                  </div>
                  {!isConfirming && (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmingId(a.id);
                        setNote('');
                        setFeedback(null);
                      }}
                      className="shrink-0 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      Mark done
                    </button>
                  )}
                </div>

                {isConfirming && (
                  <div className="mt-2 space-y-2 rounded-lg border border-emerald-200 bg-white p-2.5">
                    <div className="text-[11px] font-medium text-slate-700">
                      Confirm marking this company action done:
                    </div>
                    <input
                      type="text"
                      maxLength={240}
                      placeholder="Short note (optional)"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void confirmDone(a)}
                        className="rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {isBusy ? 'Saving…' : 'Confirm done'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setConfirmingId(null);
                          setNote('');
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
          })
        )}
      </ul>
    </div>
  );
}
