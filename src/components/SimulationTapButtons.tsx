'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FlaskConical, Play, Square, CheckCircle2, AlertCircle, Clock } from 'lucide-react';

export function SimulationTapButtons({
  outletId,
  hasOpenVisit,
  hasNonSimulatedOpenVisit,
  openVisitStartedAt = null,
  minVisitSeconds = 30,
}: {
  outletId: string;
  hasOpenVisit: boolean;
  hasNonSimulatedOpenVisit: boolean;
  openVisitStartedAt?: string | null;
  minVisitSeconds?: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<'start' | 'end' | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [startedAtIso, setStartedAtIso] = useState<string | null>(openVisitStartedAt);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setStartedAtIso(openVisitStartedAt);
  }, [openVisitStartedAt]);

  useEffect(() => {
    if (!hasOpenVisit || hasNonSimulatedOpenVisit || !startedAtIso) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [hasOpenVisit, hasNonSimulatedOpenVisit, startedAtIso]);

  const elapsedSeconds =
    hasOpenVisit && !hasNonSimulatedOpenVisit && startedAtIso
      ? Math.max(0, Math.floor((nowMs - new Date(startedAtIso).getTime()) / 1000))
      : 0;
  const remainingSeconds = Math.max(0, minVisitSeconds - elapsedSeconds);
  const readyToEnd = remainingSeconds === 0;

  async function trigger(mode: 'start' | 'end') {
    setBusy(mode);
    setFeedback(null);
    try {
      const res = await fetch('/api/simulation/tap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outletId, mode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: 'err', text: data.error ?? `Failed (HTTP ${res.status})` });
      } else if (data.action === 'started') {
        if (data.startedAt) setStartedAtIso(data.startedAt);
        setNowMs(Date.now());
        setFeedback({
          kind: 'ok',
          text: `SIMULATED visit started (server timestamp saved). Complete all 5 checklist items and wait ${minVisitSeconds}s before tapping Simulate end tap.`,
        });
        router.refresh();
      } else if (data.action === 'ended') {
        setStartedAtIso(null);
        const secs = data.durationSeconds ?? 0;
        const reasons =
          Array.isArray(data.reviewReasons) && data.reviewReasons.length > 0
            ? ` — ${data.reviewReasons.join(', ')}`
            : '';
        setFeedback({
          kind: 'ok',
          text: `SIMULATED visit ended (${secs}s, ${data.verificationState}${reasons}). Billing & outlet details were not changed.`,
        });
        router.refresh();
      } else {
        router.refresh();
      }
    } catch {
      setFeedback({ kind: 'err', text: 'Network error while sending simulated tap.' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="rounded-2xl border-2 border-dashed border-amber-400 bg-amber-50 p-4 shadow-sm">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-amber-950">
        <FlaskConical className="h-4 w-4 text-amber-700" />
        <span>Test mode — Simulated NFC Taps</span>
      </div>
      <p className="mt-1 text-xs text-amber-900">
        Visits are saved as <strong>SIMULATED</strong>. GPS check is skipped for simulated visits
        only; real visits keep the GPS check. All 5 checklist items and the {minVisitSeconds}s
        minimum visit time still apply.
      </p>

      {hasOpenVisit && !hasNonSimulatedOpenVisit && startedAtIso && (
        <div
          className={`mt-3 flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
            readyToEnd
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : 'border-amber-300 bg-white text-amber-950'
          }`}
        >
          <span className="flex items-center gap-1.5 font-semibold">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            {readyToEnd
              ? `Minimum ${minVisitSeconds}s reached — tap Simulate end tap when ready`
              : `Elapsed: ${elapsedSeconds}s • ${remainingSeconds}s left before valid`}
          </span>
          <span className="rounded-full bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-white">
            {readyToEnd ? `${elapsedSeconds}s` : `${remainingSeconds}s`}
          </span>
        </div>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={busy !== null || hasOpenVisit}
          onClick={() => trigger('start')}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Play className="h-3.5 w-3.5" />
          {busy === 'start' ? 'Starting…' : 'Simulate start tap'}
        </button>
        <button
          type="button"
          disabled={busy !== null || !hasOpenVisit || hasNonSimulatedOpenVisit}
          onClick={() => trigger('end')}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Square className="h-3.5 w-3.5" />
          {busy === 'end' ? 'Ending…' : 'Simulate end tap'}
        </button>
      </div>

      {hasNonSimulatedOpenVisit && (
        <p className="mt-2 text-[11px] font-medium text-amber-800">
          An active real NFC visit is open here — simulated end tap is disabled for real visits.
        </p>
      )}

      {feedback && (
        <div
          className={`mt-3 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${
            feedback.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          {feedback.kind === 'ok' ? (
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}
    </section>
  );
}
