'use client';

import { useState } from 'react';
import { CheckCircle2, XCircle, AlertCircle } from 'lucide-react';
import { formatDateTimeIST } from '@/lib/format';

export interface ReviewVisitItem {
  id: string;
  outlet_id: string;
  outlet_code: string;
  outlet_name: string | null;
  bdm_name: string;
  started_at: string;
  duration_seconds: number | null;
  verification_state: string;
  visit_outcome: string;
  could_not_meet_reason: string | null;
  review_reasons: string[];
  is_demo?: boolean;
  is_simulated?: boolean;
  checklist_answers?: { itemOrder: number; prompt: string; summary: string }[];
}

export function ManagerReviewsClient({ initialVisits }: { initialVisits: ReviewVisitItem[] }) {
  const [visits, setVisits] = useState(initialVisits);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function decide(visitId: string, decision: 'approve' | 'reject') {
    const reason = (reasons[visitId] ?? '').trim();
    if (reason.length < 3) {
      setMsg({ kind: 'err', text: 'Enter a brief reason before approving or rejecting.' });
      return;
    }
    setBusyId(visitId);
    setMsg(null);
    const res = await fetch('/api/manager/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitId, decision, reason }),
    });
    const data = await res.json();
    if (!res.ok) setMsg({ kind: 'err', text: data.error ?? 'Failed to save decision' });
    else {
      setVisits((prev) => prev.filter((v) => v.id !== visitId));
      setMsg({ kind: 'ok', text: `Visit marked as ${data.verificationState}.` });
    }
    setBusyId(null);
  }

  return (
    <div className="space-y-4">
      {msg && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
            msg.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {msg.kind === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{msg.text}</span>
        </div>
      )}

      {visits.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Review queue is empty.
        </div>
      ) : (
        <div className="space-y-3">
          {visits.map((v) => (
            <div key={v.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                    {v.is_demo && (
                      <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-900">
                        DEMO
                      </span>
                    )}
                    {v.is_simulated && (
                      <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-950">
                        SIMULATED
                      </span>
                    )}
                    <span>{v.outlet_code} — {v.outlet_name ?? '(Unnamed)'}</span>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {v.bdm_name} • Started {formatDateTimeIST(v.started_at)}
                    {v.duration_seconds !== null ? ` • ${Math.round(v.duration_seconds / 60)} min` : ' • Open / never ended'}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {v.visit_outcome === 'could_not_meet' && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                        Couldn&apos;t meet: {v.could_not_meet_reason}
                      </span>
                    )}
                    {(v.review_reasons ?? []).map((r) => (
                      <span
                        key={r}
                        className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                      >
                        {r}
                      </span>
                    ))}
                  </div>
                  {(v.checklist_answers ?? []).length > 0 && (
                    <ul className="mt-3 space-y-1 rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
                      {(v.checklist_answers ?? []).map((ans) => (
                        <li key={`${v.id}-${ans.itemOrder}`}>
                          <span className="font-semibold text-slate-900">
                            {ans.itemOrder}. {ans.prompt}:
                          </span>{' '}
                          <span>{ans.summary}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="Reason (required for approve or reject)"
                  value={reasons[v.id] ?? ''}
                  onChange={(e) => setReasons((prev) => ({ ...prev, [v.id]: e.target.value }))}
                  className="min-w-[260px] flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
                <button
                  type="button"
                  disabled={busyId === v.id}
                  onClick={() => decide(v.id, 'approve')}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Approve
                </button>
                <button
                  type="button"
                  disabled={busyId === v.id}
                  onClick={() => decide(v.id, 'reject')}
                  className="inline-flex items-center gap-1 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
