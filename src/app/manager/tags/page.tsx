export const dynamic = 'force-dynamic';

import { ManagerNav } from '@/components/ManagerNav';
import { ManagerTagsAndSettings } from '@/components/ManagerTagsAndSettings';
import { TestModeBanner } from '@/components/TestModeBanner';
import { formatDateTimeIST } from '@/lib/format';
import { requireManagerUser } from '@/lib/session';
import { isSimulatedVisit, isSimulationModeEnabled } from '@/lib/simulation-guard';

export default async function ManagerTagsPage() {
  const { user, supabase } = await requireManagerUser();
  const simMode = isSimulationModeEnabled();

  const reviewVisitsQuery = supabase
    .from('visits')
    .select('id, outlet_id, bdm_id, started_at, ended_at, duration_seconds, checkin_method, verification_state, review_reasons, visit_outcome')
    .eq('is_demo', false)
    .in('verification_state', ['needs_review', 'in_progress'])
    .order('started_at', { ascending: false })
    .limit(25);

  const [settingsRes, outletsRes, tagsRes, reviewVisitsRes, rejectedTapsRes] = await Promise.all([
    supabase
      .from('app_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle(),
    supabase
      .from('outlets')
      .select('id, outlet_code, outlet_name, territory')
      .eq('is_demo', false)
      .order('outlet_code', { ascending: true }),
    supabase
      .from('nfc_tags')
      .select('id, tag_code, uid_hex, outlet_id, installed_lat, installed_lng, last_read_counter, is_active')
      .eq('is_active', true)
      .eq('is_demo', false)
      .order('assigned_at', { ascending: false }),
    reviewVisitsQuery,
    supabase
      .from('tap_events')
      .select('id, uid_hex, read_counter, reject_reason, created_at, is_simulated')
      .eq('outcome', 'rejected')
      .order('created_at', { ascending: false })
      .limit(25),
  ]);

  const outletMap = new Map(
    (outletsRes.data ?? []).map((o) => [o.id, o])
  );

  const initialTags = (tagsRes.data ?? []).map((t) => {
    const o = outletMap.get(t.outlet_id);
    return {
      id: t.id,
      tag_code: t.tag_code,
      uid_hex: t.uid_hex,
      outlet_code: o?.outlet_code ?? '',
      outlet_name: o?.outlet_name ?? null,
      installed_lat: t.installed_lat,
      installed_lng: t.installed_lng,
      last_read_counter: t.last_read_counter,
      is_active: t.is_active,
    };
  });

  const reviewVisits = (reviewVisitsRes.data ?? []).filter((v) => simMode || !isSimulatedVisit(v));
  const rejectedTaps = rejectedTapsRes.data ?? [];

  return (
    <div className="min-h-screen bg-[#f6f7f9]">
      <ManagerNav active="tags" managerName={user.full_name} />

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        {simMode && <TestModeBanner scope="manager" />}
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            NTAG 424 DNA Tags &amp; Verification Rules
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Configure minimum visit duration and maximum GPS distance, link tags with install GPS,
            and review flagged or rejected taps.
          </p>
        </div>

        <ManagerTagsAndSettings
          initialMinSeconds={
            typeof (settingsRes.data as { min_visit_seconds?: number } | null)?.min_visit_seconds === 'number'
              ? (settingsRes.data as { min_visit_seconds: number }).min_visit_seconds
              : 30
          }
          initialMaxMeters={settingsRes.data?.max_distance_meters ?? 200}
          outlets={outletsRes.data ?? []}
          initialTags={initialTags}
        />

        {/* Review Queue & Rejected Taps */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">
              Needs Review / Open Visits ({reviewVisits.length})
            </div>
            <ul className="divide-y divide-slate-100 text-xs">
              {reviewVisits.length === 0 ? (
                <li className="px-5 py-6 text-center text-slate-500">No visits waiting for review.</li>
              ) : (
                reviewVisits.map((v) => {
                  const o = outletMap.get(v.outlet_id);
                  return (
                    <li key={v.id} className="space-y-1 px-5 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 font-semibold text-slate-900">
                          {isSimulatedVisit(v) && (
                            <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">
                              SIMULATED
                            </span>
                          )}
                          <span>{o?.outlet_code ?? v.outlet_id} — {o?.outlet_name ?? '(Unnamed)'}</span>
                        </span>
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                          {v.verification_state === 'in_progress' ? 'never ended / open' : v.verification_state}
                        </span>
                      </div>
                      <div className="text-slate-500">
                        Started {formatDateTimeIST(v.started_at)}
                        {v.duration_seconds !== null ? ` • ${Math.round(v.duration_seconds / 60)} min` : ''}
                      </div>
                      {Array.isArray(v.review_reasons) && v.review_reasons.length > 0 && (
                        <div className="text-amber-700">{v.review_reasons.join(', ')}</div>
                      )}
                    </li>
                  );
                })
              )}
            </ul>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">
              Rejected Tap Attempts ({rejectedTaps.length})
            </div>
            <ul className="divide-y divide-slate-100 text-xs">
              {rejectedTaps.length === 0 ? (
                <li className="px-5 py-6 text-center text-slate-500">No rejected taps recorded.</li>
              ) : (
                rejectedTaps.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-2 px-5 py-3">
                    <div>
                      <div className="font-semibold text-red-700">{e.reject_reason}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        UID: {e.uid_hex ?? '—'} • Ctr: {e.read_counter ?? '—'}
                        {e.is_simulated ? ' (sim)' : ''}
                      </div>
                    </div>
                    <span className="text-slate-400">{formatDateTimeIST(e.created_at)}</span>
                  </li>
                ))
              )}
            </ul>
          </section>
        </div>
      </main>
    </div>
  );
}
