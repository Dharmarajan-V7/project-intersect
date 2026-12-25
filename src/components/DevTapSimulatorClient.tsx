'use client';

import { useState } from 'react';
import { Radio, AlertTriangle } from 'lucide-react';

export function DevTapSimulatorClient() {
  const [uidHex, setUidHex] = useState('04A1B2C3D4E5F6');
  const [readCounter, setReadCounter] = useState(1);
  const [lat, setLat] = useState('13.082700');
  const [lng, setLng] = useState('80.270700');
  const [expectedOutletId, setExpectedOutletId] = useState('');
  const [tamperSignature, setTamperSignature] = useState(false);
  const [output, setOutput] = useState<string>('');
  const [busy, setBusy] = useState(false);

  async function handleSimulate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setOutput('');
    try {
      const res = await fetch('/api/dev/simulate-tap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uidHex: uidHex.trim().toUpperCase(),
          readCounter: Number(readCounter),
          expectedOutletId: expectedOutletId.trim() || null,
          lat: lat ? Number(lat) : null,
          lng: lng ? Number(lng) : null,
          tamperSignature,
        }),
      });
      const data = await res.json();
      setOutput(JSON.stringify({ httpStatus: res.status, ...data }, null, 2));
    } catch (err) {
      setOutput(`Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-5 rounded-2xl border border-amber-300 bg-white p-6 shadow-sm">
      <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <strong>Development Only.</strong> Hard-disabled whenever{' '}
          <code>NODE_ENV !== &apos;development&apos;</code>. Cannot be enabled in production.
        </div>
      </div>

      <h1 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
        <Radio className="h-5 w-5" />
        NTAG 424 DNA Tap Simulator
      </h1>

      <form onSubmit={handleSimulate} className="space-y-3 text-sm">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">UID (14 hex)</label>
            <input
              value={uidHex}
              onChange={(e) => setUidHex(e.target.value.toUpperCase())}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Read Counter</label>
            <input
              type="number"
              min={0}
              value={readCounter}
              onChange={(e) => setReadCounter(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">GPS Lat (optional)</label>
            <input
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">GPS Lng (optional)</label>
            <input
              value={lng}
              onChange={(e) => setLng(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">
            Expected Outlet UUID (optional — set different outlet to test wrong-outlet rejection)
          </label>
          <input
            value={expectedOutletId}
            onChange={(e) => setExpectedOutletId(e.target.value)}
            placeholder="Leave empty or paste outlet UUID"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
          />
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={tamperSignature}
            onChange={(e) => setTamperSignature(e.target.checked)}
          />
          Tamper CMAC signature (test rejection)
        </label>

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {busy ? 'Simulating tap…' : 'Send signed AN12196 tap'}
        </button>
      </form>

      {output && (
        <pre className="overflow-x-auto rounded-xl bg-slate-950 p-4 text-xs text-emerald-300">
          {output}
        </pre>
      )}
    </div>
  );
}
