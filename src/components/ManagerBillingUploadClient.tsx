'use client';

import { useState } from 'react';
import { Upload, CheckCircle2, AlertCircle } from 'lucide-react';

export function ManagerBillingUploadClient() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    ok?: boolean;
    importedCount?: number;
    skipped?: { line: number; reason: string }[];
    error?: string;
  } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setResult(null);
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/manager/billing-upload', { method: 'POST', body: fd });
    const data = await res.json();
    setResult(res.ok ? data : { error: data.error ?? 'Upload failed' });
    setBusy(false);
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <p className="text-xs text-slate-600">
          Expected columns: <code>Outlet Code, Month, Units, Value</code> (e.g.{' '}
          <code>OA0001,2026-08,12,840000</code>). Unknown outlet codes are skipped and reported —
          never guessed or invented.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="text-xs text-slate-700"
          />
          <button
            type="submit"
            disabled={!file || busy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            {busy ? 'Uploading…' : 'Upload monthly billing'}
          </button>
        </div>
      </form>

      {result && (
        <div
          className={`rounded-2xl border p-4 text-xs ${
            result.error
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          {result.error ? (
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{result.error}</span>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Imported {result.importedCount} billing rows.</span>
              </div>
              {result.skipped && result.skipped.length > 0 && (
                <div className="rounded-xl bg-white/80 p-3 text-amber-900">
                  <div className="font-semibold">Skipped ({result.skipped.length}):</div>
                  <ul className="mt-1 list-disc pl-4">
                    {result.skipped.slice(0, 50).map((s) => (
                      <li key={s.line}>
                        Line {s.line}: {s.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
