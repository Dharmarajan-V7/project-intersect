'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, XCircle, GitMerge, AlertCircle, Save } from 'lucide-react';
import { formatDateTimeIST } from '@/lib/format';
import { OUTLET_STATUS_OPTIONS, TN_TERRITORIES } from '@/lib/stage4-helpers';
import { OUTLET_TYPES } from '@/lib/types';

interface ChangeReqItem {
  id: string;
  outlet_id: string;
  outlet_code: string;
  outlet_name: string | null;
  bdm_name: string;
  field_name: 'phone' | 'outlet_name';
  old_value: string | null;
  proposed_value: string;
  created_at: string;
}

interface MissingOutletItem {
  id: string;
  outlet_code: string;
  outlet_name: string | null;
  territory: string;
  outlet_type: string | null;
  status: string;
  phone: string | null;
  credit_term: string;
  credit_days: number | null;
}

interface DuplicateOutletItem {
  id: string;
  outlet_code: string;
  outlet_name: string | null;
  territory: string;
  phone: string | null;
  duplicate_reasons: string[];
  duplicate_of_codes: string[];
}

interface HistoryItem {
  id: string;
  outlet_code: string;
  change_type: string;
  reason: string | null;
  created_at: string;
}

export function ManagerDataQualityClient({
  initialRequests,
  initialMissing,
  initialDuplicates,
  outletIdByCode,
  initialHistory,
}: {
  initialRequests: ChangeReqItem[];
  initialMissing: MissingOutletItem[];
  initialDuplicates: DuplicateOutletItem[];
  outletIdByCode: Record<string, string>;
  initialHistory: HistoryItem[];
}) {
  const [requests, setRequests] = useState(initialRequests);
  const [missing, setMissing] = useState(initialMissing);
  const [duplicates, setDuplicates] = useState(initialDuplicates);
  const [history] = useState(initialHistory);
  const [edits, setEdits] = useState<Record<string, Partial<MissingOutletItem>>>({});
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function decideRequest(requestId: string, decision: 'approve' | 'reject') {
    setBusyId(requestId);
    setMsg(null);
    const res = await fetch('/api/manager/data-quality/change-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId, decision }),
    });
    const data = await res.json();
    if (!res.ok) setMsg({ kind: 'err', text: data.error ?? 'Failed' });
    else {
      setRequests((prev) => prev.filter((r) => r.id !== requestId));
      setMsg({ kind: 'ok', text: `Suggestion ${decision}d and recorded in audit history.` });
    }
    setBusyId(null);
  }

  async function saveOutletEdit(outlet: MissingOutletItem) {
    const patch = edits[outlet.id] ?? {};
    setBusyId(outlet.id);
    setMsg(null);
    const res = await fetch('/api/manager/data-quality/outlet', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        outletId: outlet.id,
        outletName: patch.outlet_name !== undefined ? patch.outlet_name : outlet.outlet_name,
        phone: patch.phone !== undefined ? patch.phone : outlet.phone,
        territory: patch.territory ?? outlet.territory,
        outletType: patch.outlet_type ?? outlet.outlet_type ?? 'General Trade',
        status: patch.status ?? outlet.status,
      }),
    });
    const data = await res.json();
    if (!res.ok) setMsg({ kind: 'err', text: data.error ?? 'Validation failed' });
    else {
      setMissing((prev) =>
        prev.map((m) => (m.id === outlet.id ? { ...m, ...patch } : m))
      );
      setMsg({ kind: 'ok', text: `Updated ${outlet.outlet_code} and recorded change history.` });
    }
    setBusyId(null);
  }

  async function keepSeparate(outletId: string, code: string) {
    setBusyId(outletId);
    setMsg(null);
    const res = await fetch('/api/manager/data-quality/duplicates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'keep_separate', outletId }),
    });
    const data = await res.json();
    if (!res.ok) setMsg({ kind: 'err', text: data.error ?? 'Failed' });
    else {
      setDuplicates((prev) => prev.filter((d) => d.id !== outletId));
      setMsg({ kind: 'ok', text: `Marked ${code} as kept separate.` });
    }
    setBusyId(null);
  }

  async function mergeInto(keepOutletId: string, mergeOutletId: string, keepCode: string, mergeCode: string) {
    setBusyId(mergeOutletId);
    setMsg(null);
    const res = await fetch('/api/manager/data-quality/duplicates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'merge', keepOutletId, mergeOutletId }),
    });
    const data = await res.json();
    if (!res.ok) setMsg({ kind: 'err', text: data.error ?? 'Merge failed' });
    else {
      setDuplicates((prev) => prev.filter((d) => d.id !== mergeOutletId));
      setMsg({
        kind: 'ok',
        text: `Merged ${mergeCode} → ${keepCode}. Moved ${data.summary?.moved_visits ?? 0} visits, ${data.summary?.moved_legacy_visits ?? 0} legacy visits, ${data.summary?.merged_billing_rows ?? 0} billing rows.`,
      });
    }
    setBusyId(null);
  }

  return (
    <div className="space-y-6">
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

      {/* Pending BDM Suggestions */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">
          Pending BDM Change Requests ({requests.length})
        </div>
        <ul className="divide-y divide-slate-100 text-xs">
          {requests.length === 0 ? (
            <li className="px-5 py-6 text-center text-slate-500">No pending BDM suggestions.</li>
          ) : (
            requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                <div>
                  <div className="font-semibold text-slate-900">
                    {r.outlet_code} — {r.field_name === 'phone' ? 'Phone' : 'Shop name'}
                  </div>
                  <div className="text-slate-600">
                    Current: <strong>{r.old_value ?? '(blank)'}</strong> → Proposed:{' '}
                    <strong className="text-emerald-700">{r.proposed_value}</strong>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    By {r.bdm_name} • {formatDateTimeIST(r.created_at)}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => decideRequest(r.id, 'approve')}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => decideRequest(r.id, 'reject')}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 font-semibold text-red-700"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Reject
                  </button>
                </div>
              </li>
            ))
          )}
        </ul>
      </section>

      {/* Possible Duplicates */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">
          Possible Duplicates ({duplicates.length} unresolved)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Outlet</th>
                <th className="px-4 py-2.5">Territory</th>
                <th className="px-4 py-2.5">Phone</th>
                <th className="px-4 py-2.5">Flags / Matches</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {duplicates.slice(0, 40).map((d) => {
                const peerCode = d.duplicate_of_codes[0];
                const peerId = peerCode ? outletIdByCode[peerCode] : undefined;
                return (
                  <tr key={d.id}>
                    <td className="px-4 py-2.5">
                      <Link href={`/manager/outlets/${d.id}`} className="font-semibold text-slate-900 hover:underline">
                        {d.outlet_code} — {d.outlet_name ?? '(blank)'}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{d.territory}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{d.phone ?? '—'}</td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {d.duplicate_reasons.join(', ')} → {d.duplicate_of_codes.join(', ')}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex justify-end gap-2">
                        {peerId && (
                          <button
                            type="button"
                            disabled={busyId === d.id}
                            onClick={() => mergeInto(peerId, d.id, peerCode, d.outlet_code)}
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 font-semibold text-white"
                          >
                            <GitMerge className="h-3 w-3" />
                            Merge into {peerCode}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => keepSeparate(d.id, d.outlet_code)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700"
                        >
                          Keep separate
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Missing Details Editor (dropdowns for territory/town, type, status + phone validation) */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">
          Outlets With Missing Details (showing {Math.min(missing.length, 30)} of {missing.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2.5">Code</th>
                <th className="px-3 py-2.5">Shop Name</th>
                <th className="px-3 py-2.5">Phone</th>
                <th className="px-3 py-2.5">Town</th>
                <th className="px-3 py-2.5">Type</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Save</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {missing.slice(0, 30).map((m) => {
                const patch = edits[m.id] ?? {};
                return (
                  <tr key={m.id}>
                    <td className="px-3 py-2 font-mono font-semibold text-slate-800">
                      <Link href={`/manager/outlets/${m.id}`} className="hover:underline">
                        {m.outlet_code}
                      </Link>
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        placeholder="(blank)"
                        value={patch.outlet_name !== undefined ? (patch.outlet_name ?? '') : (m.outlet_name ?? '')}
                        onChange={(e) =>
                          setEdits((prev) => ({
                            ...prev,
                            [m.id]: { ...prev[m.id], outlet_name: e.target.value },
                          }))
                        }
                        className="w-36 rounded-lg border border-slate-200 px-2 py-1"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="tel"
                        placeholder="(blank)"
                        value={patch.phone !== undefined ? (patch.phone ?? '') : (m.phone ?? '')}
                        onChange={(e) =>
                          setEdits((prev) => ({
                            ...prev,
                            [m.id]: { ...prev[m.id], phone: e.target.value },
                          }))
                        }
                        className="w-32 rounded-lg border border-slate-200 px-2 py-1 font-mono"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={patch.territory ?? m.territory}
                        onChange={(e) =>
                          setEdits((prev) => ({
                            ...prev,
                            [m.id]: { ...prev[m.id], territory: e.target.value },
                          }))
                        }
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1"
                      >
                        {TN_TERRITORIES.map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={patch.outlet_type ?? m.outlet_type ?? 'General Trade'}
                        onChange={(e) =>
                          setEdits((prev) => ({
                            ...prev,
                            [m.id]: { ...prev[m.id], outlet_type: e.target.value },
                          }))
                        }
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1"
                      >
                        {OUTLET_TYPES.map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={patch.status ?? m.status}
                        onChange={(e) =>
                          setEdits((prev) => ({
                            ...prev,
                            [m.id]: { ...prev[m.id], status: e.target.value },
                          }))
                        }
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1 capitalize"
                      >
                        {OUTLET_STATUS_OPTIONS.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        disabled={busyId === m.id}
                        onClick={() => saveOutletEdit(m)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 font-semibold text-white"
                      >
                        <Save className="h-3 w-3" />
                        Save
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Change Audit History */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">
          Recent Change History ({history.length})
        </div>
        <ul className="divide-y divide-slate-100 text-xs">
          {history.length === 0 ? (
            <li className="px-5 py-6 text-center text-slate-500">No changes logged yet.</li>
          ) : (
            history.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-2 px-5 py-2.5">
                <div>
                  <span className="font-mono font-semibold text-slate-900">{h.outlet_code}</span>{' '}
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                    {h.change_type}
                  </span>{' '}
                  <span className="text-slate-600">{h.reason ?? ''}</span>
                </div>
                <span className="text-slate-400">{formatDateTimeIST(h.created_at)}</span>
              </li>
            ))
          )}
        </ul>
      </section>
    </div>
  );
}
