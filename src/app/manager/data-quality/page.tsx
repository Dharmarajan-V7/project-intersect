export const dynamic = 'force-dynamic';

import { ManagerDataQualityClient } from '@/components/ManagerDataQualityClient';
import { ManagerNav } from '@/components/ManagerNav';
import { requireManagerUser } from '@/lib/session';

export default async function ManagerDataQualityPage() {
  const { user, supabase } = await requireManagerUser();

  const [outletsRes, reqsRes, bdmsRes, historyRes] = await Promise.all([
    supabase
      .from('outlets')
      .select(
        'id, outlet_code, outlet_name, territory, outlet_type, status, phone, credit_term, credit_days, possible_duplicate, duplicate_reasons, duplicate_of_codes, duplicate_resolution, merged_into_outlet_id'
      )
      .eq('is_demo', false)
      .is('merged_into_outlet_id', null)
      .order('outlet_code', { ascending: true }),
    supabase
      .from('outlet_change_requests')
      .select('id, outlet_id, requested_by, field_name, old_value, proposed_value, created_at')
      .eq('status', 'pending')
      .order('created_at', { ascending: false }),
    supabase.from('users').select('id, full_name').eq('role', 'bdm').eq('is_demo', false),
    supabase
      .from('outlet_change_history')
      .select('id, outlet_id, change_type, reason, created_at')
      .order('created_at', { ascending: false })
      .limit(30),
  ]);

  const outlets = outletsRes.data ?? [];
  const outletById = new Map(outlets.map((o) => [o.id, o]));
  const outletIdByCode: Record<string, string> = {};
  for (const o of outlets) outletIdByCode[o.outlet_code] = o.id;
  const bdmMap = new Map((bdmsRes.data ?? []).map((b) => [b.id, b.full_name]));

  const missing = outlets.filter(
    (o) =>
      !o.outlet_name ||
      !o.phone ||
      o.status === 'unknown' ||
      o.credit_term === 'unknown'
  );
  const duplicates = outlets.filter(
    (o) => o.possible_duplicate && !o.duplicate_resolution
  );

  const requests = (reqsRes.data ?? [])
    .filter((r) => outletById.has(r.outlet_id))
    .map((r) => {
      const o = outletById.get(r.outlet_id);
      return {
        id: r.id,
        outlet_id: r.outlet_id,
        outlet_code: o?.outlet_code ?? '',
        outlet_name: o?.outlet_name ?? null,
        bdm_name: bdmMap.get(r.requested_by) ?? 'Unknown BDM',
        field_name: r.field_name as 'phone' | 'outlet_name',
        old_value: r.old_value,
        proposed_value: r.proposed_value,
        created_at: r.created_at,
      };
    });

  const history = (historyRes.data ?? [])
    .filter((h) => outletById.has(h.outlet_id))
    .map((h) => ({
      id: h.id,
      outlet_code: outletById.get(h.outlet_id)?.outlet_code ?? h.outlet_id,
      change_type: h.change_type,
      reason: h.reason,
      created_at: h.created_at,
    }));

  return (
    <div className="min-h-screen bg-[#f6f7f9]">
      <ManagerNav active="data-quality" managerName={user.full_name} />
      <main className="mx-auto max-w-7xl space-y-6 px-6 py-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Data Quality</h1>
          <p className="mt-1 text-sm text-slate-500">
            Unknown values stay blank (never 0 or defaults). Review BDM suggestions, fix missing
            details with validated dropdowns, and merge or keep duplicate outlets separate with full
            audit history.
          </p>
        </div>

        <ManagerDataQualityClient
          initialRequests={requests}
          initialMissing={missing}
          initialDuplicates={duplicates}
          outletIdByCode={outletIdByCode}
          initialHistory={history}
        />
      </main>
    </div>
  );
}
