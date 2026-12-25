'use client';

import { useState } from 'react';
import { MapPin, Save, Link2, CheckCircle2, AlertCircle } from 'lucide-react';

interface OutletOption {
  id: string;
  outlet_code: string;
  outlet_name: string | null;
  territory: string;
}

interface LinkedTagRow {
  id: string;
  tag_code: string;
  uid_hex: string | null;
  outlet_code: string;
  outlet_name: string | null;
  installed_lat: number | null;
  installed_lng: number | null;
  last_read_counter: number;
  is_active: boolean;
}

interface ManagerTagsAndSettingsProps {
  initialMinMinutes: number;
  initialMaxMeters: number;
  outlets: OutletOption[];
  initialTags: LinkedTagRow[];
}

export function ManagerTagsAndSettings({
  initialMinMinutes,
  initialMaxMeters,
  outlets,
  initialTags,
}: ManagerTagsAndSettingsProps) {
  const [minMinutes, setMinMinutes] = useState(initialMinMinutes);
  const [maxMeters, setMaxMeters] = useState(initialMaxMeters);
  const [settingsMsg, setSettingsMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  const [outletId, setOutletId] = useState(outlets[0]?.id ?? '');
  const [tagCode, setTagCode] = useState('');
  const [uidHex, setUidHex] = useState('');
  const [lat, setLat] = useState<string>('');
  const [lng, setLng] = useState<string>('');
  const [tags, setTags] = useState(initialTags);
  const [tagMsg, setTagMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [linking, setLinking] = useState(false);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSettingsMsg(null);
    setSavingSettings(true);
    try {
      const res = await fetch('/api/manager/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          minVisitMinutes: Number(minMinutes),
          maxDistanceMeters: Number(maxMeters),
        }),
      });
      const data = await res.json();
      if (!res.ok) setSettingsMsg({ kind: 'err', text: data.error ?? 'Failed to save settings' });
      else setSettingsMsg({ kind: 'ok', text: `Saved thresholds: ${minMinutes} min, ${maxMeters} m.` });
    } catch {
      setSettingsMsg({ kind: 'err', text: 'Network error saving settings' });
    } finally {
      setSavingSettings(false);
    }
  }

  function handleCaptureGps() {
    setTagMsg(null);
    if (!navigator.geolocation) {
      setTagMsg({ kind: 'err', text: 'Geolocation not supported in this browser' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(6));
        setLng(pos.coords.longitude.toFixed(6));
        setTagMsg({ kind: 'ok', text: `Captured GPS (±${Math.round(pos.coords.accuracy)} m).` });
      },
      (err) => setTagMsg({ kind: 'err', text: `GPS error: ${err.message}` }),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  async function handleLinkTag(e: React.FormEvent) {
    e.preventDefault();
    setTagMsg(null);
    setLinking(true);
    try {
      const res = await fetch('/api/manager/tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outletId,
          tagCode: tagCode.trim(),
          uidHex: uidHex.trim().toUpperCase(),
          lat: lat ? Number(lat) : null,
          lng: lng ? Number(lng) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTagMsg({ kind: 'err', text: data.error ?? 'Failed to link tag' });
      } else {
        const outlet = outlets.find((o) => o.id === outletId);
        setTags((prev) => [
          {
            id: data.tag.id,
            tag_code: data.tag.tag_code,
            uid_hex: data.tag.uid_hex,
            outlet_code: outlet?.outlet_code ?? '',
            outlet_name: outlet?.outlet_name ?? null,
            installed_lat: data.tag.installed_lat,
            installed_lng: data.tag.installed_lng,
            last_read_counter: -1,
            is_active: true,
          },
          ...prev.filter((t) => t.outlet_code !== outlet?.outlet_code),
        ]);
        setTagCode('');
        setUidHex('');
        setTagMsg({ kind: 'ok', text: `Linked tag ${data.tag.tag_code} to ${outlet?.outlet_code}.` });
      }
    } catch {
      setTagMsg({ kind: 'err', text: 'Network error linking tag' });
    } finally {
      setLinking(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Threshold Settings */}
      <form
        onSubmit={handleSaveSettings}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <h2 className="text-base font-semibold text-slate-900">Visit Verification Thresholds</h2>
        <p className="mt-1 text-xs text-slate-500">
          Visits shorter than minimum duration or further than max GPS distance go to Needs Review.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Minimum visit duration (minutes)
            </label>
            <input
              type="number"
              min={1}
              max={120}
              value={minMinutes}
              onChange={(e) => setMinMinutes(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Maximum GPS distance (meters)
            </label>
            <input
              type="number"
              min={10}
              max={5000}
              value={maxMeters}
              onChange={(e) => setMaxMeters(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
        </div>

        {settingsMsg && (
          <div
            className={`mt-3 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
              settingsMsg.kind === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            {settingsMsg.kind === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{settingsMsg.text}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={savingSettings}
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" />
          {savingSettings ? 'Saving…' : 'Save thresholds'}
        </button>
      </form>

      {/* Link NTAG 424 DNA Tag + Capture Install GPS */}
      <form
        onSubmit={handleLinkTag}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <h2 className="text-base font-semibold text-slate-900">Link NTAG 424 DNA Tag</h2>
        <p className="mt-1 text-xs text-slate-500">
          Assign a physical tag UID to an outlet and capture installation GPS. Linking a new tag
          automatically revokes any previous active tag on that outlet.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Outlet</label>
            <select
              value={outletId}
              onChange={(e) => setOutletId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.outlet_code} — {o.outlet_name ?? '(Unnamed)'} ({o.territory})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Tag Code (printed)</label>
            <input
              type="text"
              placeholder="TAG-0001"
              value={tagCode}
              onChange={(e) => setTagCode(e.target.value)}
              required
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              UID (14 hex chars)
            </label>
            <input
              type="text"
              placeholder="04A1B2C3D4E5F6"
              value={uidHex}
              onChange={(e) => setUidHex(e.target.value.toUpperCase().replace(/[^0-9A-F]/g, '').slice(0, 14))}
              required
              className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Install Lat</label>
            <input
              type="text"
              placeholder="13.082700"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              className="w-36 rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Install Lng</label>
            <input
              type="text"
              placeholder="80.270700"
              value={lng}
              onChange={(e) => setLng(e.target.value)}
              className="w-36 rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
            />
          </div>
          <button
            type="button"
            onClick={handleCaptureGps}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <MapPin className="h-3.5 w-3.5" />
            Capture installation GPS
          </button>
          <button
            type="submit"
            disabled={linking || uidHex.length !== 14 || !tagCode.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <Link2 className="h-3.5 w-3.5" />
            {linking ? 'Linking…' : 'Link tag'}
          </button>
        </div>

        {tagMsg && (
          <div
            className={`mt-3 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
              tagMsg.kind === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            {tagMsg.kind === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{tagMsg.text}</span>
          </div>
        )}
      </form>

      {/* Active Linked Tags */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">
          Active Tags ({tags.length})
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2.5">Tag Code</th>
              <th className="px-4 py-2.5">UID</th>
              <th className="px-4 py-2.5">Outlet</th>
              <th className="px-4 py-2.5">Install GPS</th>
              <th className="px-4 py-2.5 text-right">Last Counter</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {tags.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  No active tags linked yet.
                </td>
              </tr>
            ) : (
              tags.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{t.tag_code}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-600">{t.uid_hex ?? '—'}</td>
                  <td className="px-4 py-2.5 text-slate-700">
                    {t.outlet_code} — {t.outlet_name ?? '(Unnamed)'}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-slate-500">
                    {t.installed_lat !== null && t.installed_lng !== null
                      ? `${Number(t.installed_lat).toFixed(5)}, ${Number(t.installed_lng).toFixed(5)}`
                      : 'Not set'}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-slate-700">
                    {t.last_read_counter}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
