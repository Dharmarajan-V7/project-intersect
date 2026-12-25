'use client';

import { useState } from 'react';
import { KeyRound, UserX, UserCheck, CheckCircle2, AlertCircle } from 'lucide-react';
import { formatDateTimeIST } from '@/lib/format';

export interface ManagerBdmItem {
  id: string;
  bdm_code: string;
  full_name: string;
  territory: string;
  is_active: boolean;
  pin_updated_at: string | null;
  disabled_at: string | null;
  outletCount: number;
}

export function ManagerBdmTable({ initialBdms }: { initialBdms: ManagerBdmItem[] }) {
  const [bdms, setBdms] = useState<ManagerBdmItem[]>(initialBdms);
  const [resetTarget, setResetTarget] = useState<ManagerBdmItem | null>(null);
  const [newPin, setNewPin] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  async function handleToggleActive(bdm: ManagerBdmItem) {
    setMessage(null);
    setBusyId(bdm.id);
    try {
      const res = await fetch(`/api/manager/bdms/${bdm.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !bdm.is_active }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage({ kind: 'err', text: data.error ?? 'Failed to update BDM status' });
      } else {
        setBdms((prev) =>
          prev.map((row) =>
            row.id === bdm.id
              ? {
                  ...row,
                  is_active: data.isActive,
                  disabled_at: data.isActive ? null : new Date().toISOString(),
                }
              : row
          )
        );
        setMessage({
          kind: 'ok',
          text: `${bdm.bdm_code} ${data.isActive ? 're-enabled' : 'disabled and signed out'}.`,
        });
      }
    } catch {
      setMessage({ kind: 'err', text: 'Network error updating BDM status' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleResetPin(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    setMessage(null);
    setBusyId(resetTarget.id);
    try {
      const res = await fetch(`/api/manager/bdms/${resetTarget.id}/reset-pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: newPin }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage({ kind: 'err', text: data.error ?? 'Failed to reset PIN' });
      } else {
        setBdms((prev) =>
          prev.map((row) =>
            row.id === resetTarget.id
              ? { ...row, pin_updated_at: new Date().toISOString() }
              : row
          )
        );
        setMessage({
          kind: 'ok',
          text: `PIN reset for ${resetTarget.bdm_code}. Lockouts cleared and previous sessions signed out.`,
        });
        setResetTarget(null);
        setNewPin('');
      }
    } catch {
      setMessage({ kind: 'err', text: 'Network error resetting PIN' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      {message && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
            message.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {message.kind === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{message.text}</span>
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">BDM Name</th>
              <th className="px-4 py-3">Territory</th>
              <th className="px-4 py-3 text-right">Outlets</th>
              <th className="px-4 py-3">PIN Last Set</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {bdms.map((b) => (
              <tr key={b.id} className="hover:bg-slate-50/70">
                <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800">
                  {b.bdm_code}
                </td>
                <td className="px-4 py-3 font-medium text-slate-900">{b.full_name}</td>
                <td className="px-4 py-3 text-slate-600">{b.territory}</td>
                <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                  {b.outletCount}
                </td>
                <td className="px-4 py-3 text-xs text-slate-500">
                  {b.pin_updated_at ? formatDateTimeIST(b.pin_updated_at) : 'Not set'}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                      b.is_active
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-red-200 bg-red-50 text-red-700'
                    }`}
                  >
                    {b.is_active ? 'Active' : 'Disabled'}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setResetTarget(b);
                        setNewPin('');
                        setMessage(null);
                      }}
                      disabled={busyId === b.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Reset PIN
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleActive(b)}
                      disabled={busyId === b.id}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium disabled:opacity-50 ${
                        b.is_active
                          ? 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      }`}
                    >
                      {b.is_active ? (
                        <>
                          <UserX className="h-3.5 w-3.5" />
                          Disable
                        </>
                      ) : (
                        <>
                          <UserCheck className="h-3.5 w-3.5" />
                          Enable
                        </>
                      )}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Reset PIN Dialog */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleResetPin}
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-lg"
          >
            <h3 className="text-base font-semibold text-slate-900">
              Reset PIN — {resetTarget.bdm_code}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Set a new 6-digit PIN for {resetTarget.full_name} ({resetTarget.territory}).
              Existing sessions will be signed out and any rate-limit lockout cleared.
            </p>

            <input
              type="text"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              placeholder="000000"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
              autoFocus
              className="mt-4 w-full rounded-xl border border-slate-300 px-3 py-3 text-center font-mono text-xl tracking-[0.5em] text-slate-900 outline-none focus:border-slate-900"
            />

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setResetTarget(null);
                  setNewPin('');
                }}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={newPin.length !== 6 || busyId === resetTarget.id}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {busyId === resetTarget.id ? 'Saving…' : 'Save new PIN'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
