'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CalendarDays, Save, Trash2, CheckCircle2, AlertCircle } from 'lucide-react';
import { formatDateIST } from '@/lib/format';

interface PlannedStop {
  id?: string;
  planned_date: string;
  outlet_id: string;
  outlet_code: string;
  outlet_name: string | null;
  stop_sequence: number;
  reason?: string;
}

export function BeatPlannerClient({
  weekDates,
  initialStops,
  prefilled,
}: {
  weekDates: string[];
  initialStops: PlannedStop[];
  prefilled: PlannedStop[];
}) {
  const [stops, setStops] = useState<PlannedStop[]>(
    initialStops.length > 0 ? initialStops : prefilled
  );
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  function removeStop(date: string, outletId: string) {
    setStops((prev) => prev.filter((s) => !(s.planned_date === date && s.outlet_id === outletId)));
  }

  function resetFromSuggestions() {
    setStops(prefilled);
    setMsg(null);
  }

  async function handleSaveAll() {
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch('/api/beat-plans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stops: stops.map((s, idx) => ({
            outletId: s.outlet_id,
            plannedDate: s.planned_date,
            stopSequence: s.stop_sequence || idx + 1,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) setMsg({ kind: 'err', text: data.error ?? 'Failed to save beat plan' });
      else setMsg({ kind: 'ok', text: `Saved ${data.count} planned visits for this week.` });
    } catch {
      setMsg({ kind: 'err', text: 'Network error saving beat plan' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={resetFromSuggestions}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
        >
          Pre-fill from suggestions
        </button>
        <button
          type="button"
          onClick={handleSaveAll}
          disabled={saving || stops.length === 0}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? 'Saving…' : 'Save weekly plan'}
        </button>
      </div>

      {msg && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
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

      {weekDates.map((date) => {
        const dayStops = stops.filter((s) => s.planned_date === date);
        return (
          <section key={date} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <CalendarDays className="h-4 w-4 text-slate-500" />
              {formatDateIST(date)} ({dayStops.length})
            </div>
            {dayStops.length === 0 ? (
              <p className="text-xs text-slate-400">No stops planned.</p>
            ) : (
              <ul className="space-y-2">
                {dayStops.map((s) => (
                  <li
                    key={`${date}-${s.outlet_id}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <Link href={`/bdm/outlets/${s.outlet_id}`} className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-slate-900">
                        {s.outlet_code} — {s.outlet_name ?? '(Unnamed)'}
                      </div>
                      {s.reason && <div className="truncate text-[11px] text-slate-500">{s.reason}</div>}
                    </Link>
                    <button
                      type="button"
                      onClick={() => removeStop(date, s.outlet_id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      aria-label="Remove stop"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
