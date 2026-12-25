'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2, CheckCircle2, AlertTriangle, XCircle, ArrowLeft } from 'lucide-react';

interface TapVerifierClientProps {
  piccData: string;
  cmac: string;
  expectedOutletId: string | null;
}

type TapState =
  | { phase: 'verifying' }
  | { phase: 'started'; redirectTo: string; outletCode: string; distanceM: number | null }
  | {
      phase: 'ended';
      redirectTo: string;
      outletCode: string;
      verificationState: string;
      reviewReasons: string[];
      durationSeconds: number;
    }
  | {
      phase: 'missing_items';
      outletId: string;
      visitId: string;
      error: string;
      missingItems: { item_order: number; prompt: string }[];
    }
  | { phase: 'rejected'; error: string; reason?: string };

function getBestEffortGps(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 15000 }
    );
  });
}

export function TapVerifierClient({ piccData, cmac, expectedOutletId }: TapVerifierClientProps) {
  const router = useRouter();
  const [state, setState] = useState<TapState>({ phase: 'verifying' });

  useEffect(() => {
    let cancelled = false;
    async function run() {
      const gps = await getBestEffortGps();
      try {
        const res = await fetch('/api/tap/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            piccData,
            cmac,
            expectedOutletId,
            lat: gps?.lat ?? null,
            lng: gps?.lng ?? null,
          }),
        });
        const data = await res.json();
        if (cancelled) return;

        if (res.ok && data.action === 'started') {
          setState({
            phase: 'started',
            redirectTo: data.redirectTo,
            outletCode: data.outletCode,
            distanceM: data.distanceM,
          });
          setTimeout(() => router.push(data.redirectTo), 900);
          return;
        }
        if (res.ok && data.action === 'ended') {
          setState({
            phase: 'ended',
            redirectTo: data.redirectTo,
            outletCode: data.outletCode,
            verificationState: data.verificationState,
            reviewReasons: data.reviewReasons ?? [],
            durationSeconds: data.durationSeconds ?? 0,
          });
          return;
        }
        if (res.status === 422 && data.action === 'checklist_incomplete') {
          setState({
            phase: 'missing_items',
            outletId: data.outletId,
            visitId: data.visitId,
            error: data.error,
            missingItems: data.missingItems ?? [],
          });
          return;
        }
        setState({
          phase: 'rejected',
          error: data.error ?? 'Tag verification failed',
          reason: data.reason,
        });
      } catch {
        if (!cancelled) {
          setState({
            phase: 'rejected',
            error:
              'Network unavailable. An NTAG 424 DNA signed link must reach our server to verify its signature and read counter.',
            reason: 'offline',
          });
        }
      }
    }
    run();
    return () => {
      cancelled = true;
    };
  }, [piccData, cmac, expectedOutletId, router]);

  return (
    <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
      {state.phase === 'verifying' && (
        <div className="space-y-3 py-4">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-slate-900" />
          <h1 className="text-base font-semibold text-slate-900">Verifying outlet tag…</h1>
          <p className="text-xs text-slate-500">
            Checking NTAG 424 DNA signature, read counter, and GPS.
          </p>
        </div>
      )}

      {state.phase === 'started' && (
        <div className="space-y-3 py-2">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
          <h1 className="text-lg font-semibold text-slate-900">
            Visit started — {state.outletCode}
          </h1>
          <p className="text-xs text-slate-600">
            {state.distanceM !== null
              ? `GPS distance: ${state.distanceM} m from tag.`
              : 'GPS unavailable — visit will be marked for review unless captured.'}
          </p>
          <p className="text-xs text-slate-500">Opening checklist…</p>
        </div>
      )}

      {state.phase === 'ended' && (
        <div className="space-y-3 py-2">
          {state.verificationState === 'valid' ? (
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
          ) : (
            <AlertTriangle className="mx-auto h-10 w-10 text-amber-500" />
          )}
          <h1 className="text-lg font-semibold text-slate-900">
            {state.verificationState === 'valid'
              ? `Visit completed (Valid) — ${state.outletCode}`
              : `Visit saved — Needs review (${state.outletCode})`}
          </h1>
          <p className="text-xs text-slate-600">
            Duration: {Math.round(state.durationSeconds / 60)} min
          </p>
          {state.reviewReasons.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-left text-xs text-amber-800">
              <div className="font-semibold">Review flags:</div>
              <ul className="mt-1 list-disc pl-4">
                {state.reviewReasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
          )}
          <Link
            href={state.redirectTo}
            className="mt-2 inline-flex items-center justify-center rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white"
          >
            Back to outlet
          </Link>
        </div>
      )}

      {state.phase === 'missing_items' && (
        <div className="space-y-3 py-2">
          <AlertTriangle className="mx-auto h-10 w-10 text-amber-500" />
          <h1 className="text-lg font-semibold text-slate-900">Checklist incomplete</h1>
          <p className="text-xs text-slate-600">
            Please answer the missing items below, then tap the outlet tag again:
          </p>
          <ul className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-left text-xs text-amber-900">
            {state.missingItems.map((item) => (
              <li key={item.item_order}>
                <strong>Item {item.item_order}:</strong> {item.prompt}
              </li>
            ))}
          </ul>
          <Link
            href={`/bdm/outlets/${state.outletId}?visit=${state.visitId}`}
            className="inline-flex items-center justify-center rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white"
          >
            Complete checklist
          </Link>
        </div>
      )}

      {state.phase === 'rejected' && (
        <div className="space-y-3 py-2">
          <XCircle className="mx-auto h-10 w-10 text-red-600" />
          <h1 className="text-lg font-semibold text-slate-900">Tag check rejected</h1>
          <p className="text-xs text-red-700">{state.error}</p>
          <Link
            href="/bdm"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to dashboard
          </Link>
        </div>
      )}
    </div>
  );
}
