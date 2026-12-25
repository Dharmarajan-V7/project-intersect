'use client';

import { useState } from 'react';
import { Camera, AlertCircle, X, CheckCircle2 } from 'lucide-react';
import { enqueueOfflineItem } from '@/lib/offline-store';

interface CouldNotMeetModalProps {
  outletId: string;
  outletCode: string;
  outletName: string | null;
}

const REASONS = [
  { value: 'shop_closed', label: 'Shop closed' },
  { value: 'owner_not_available', label: 'Owner not available' },
  { value: 'damaged_tag', label: 'Damaged tag' },
] as const;

export function CouldNotMeetModal({
  outletId,
  outletCode,
  outletName,
}: CouldNotMeetModalProps) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<'shop_closed' | 'owner_not_available' | 'damaged_tag'>('shop_closed');
  const [notes, setNotes] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoName, setPhotoName] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'queued' | 'err'; text: string } | null>(null);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhotoDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!photoDataUrl) {
      setStatus({ kind: 'err', text: 'Please take or attach a photo first.' });
      return;
    }

    setSubmitting(true);
    setStatus(null);
    const clientTempId = `cnm-${outletId}-${Date.now()}`;

    let lat: number | null = null;
    let lng: number | null = null;
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      await new Promise<void>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            lat = pos.coords.latitude;
            lng = pos.coords.longitude;
            resolve();
          },
          () => resolve(),
          { enableHighAccuracy: true, timeout: 4000 }
        );
      });
    }

    const payload = { outletId, reason, notes, photoDataUrl, lat, lng, clientTempId };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      enqueueOfflineItem({
        clientTempId,
        kind: 'could_not_meet',
        outletId,
        outletCode,
        outletName,
        payload,
        createdAt: new Date().toISOString(),
      });
      setStatus({
        kind: 'queued',
        text: 'Saved offline. Will sync automatically for manager review when connected.',
      });
      setSubmitting(false);
      return;
    }

    try {
      const res = await fetch('/api/visits/could-not-meet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatus({ kind: 'err', text: data.error ?? 'Failed to save report' });
      } else {
        setStatus({
          kind: 'ok',
          text: 'Recorded for manager review. Checklist skipped; does not count as completed.',
        });
      }
    } catch {
      enqueueOfflineItem({
        clientTempId,
        kind: 'could_not_meet',
        outletId,
        outletCode,
        outletName,
        payload,
        createdAt: new Date().toISOString(),
        lastError: 'Network weak — saved locally',
      });
      setStatus({
        kind: 'queued',
        text: 'Network weak — saved locally and queued to sync.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setStatus(null);
        }}
        className="w-full rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900 shadow-sm transition hover:bg-amber-100"
      >
        Couldn&apos;t meet (skip checklist → send to review)
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 sm:items-center sm:p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md rounded-t-2xl border border-slate-200 bg-white p-5 shadow-xl sm:rounded-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Couldn&apos;t meet</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {outletCode} — skips checklist, goes to review, does not count as completed.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Reason</label>
                <div className="grid grid-cols-1 gap-1.5">
                  {REASONS.map((r) => (
                    <button
                      key={r.value}
                      type="button"
                      onClick={() => setReason(r.value)}
                      className={`rounded-xl border px-3 py-2 text-left text-xs font-medium ${
                        reason === r.value
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-xs font-medium text-slate-700">
                <Camera className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {photoName ? `Photo attached: ${photoName}` : 'Take / attach photo (required)'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>

              <input
                type="text"
                placeholder="Optional note"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900"
              />

              {status && (
                <div
                  className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                    status.kind === 'err'
                      ? 'border-red-200 bg-red-50 text-red-700'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  }`}
                >
                  {status.kind === 'err' ? (
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{status.text}</span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={submitting || !photoDataUrl}
                  className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  {submitting ? 'Submitting…' : 'Submit for review'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
