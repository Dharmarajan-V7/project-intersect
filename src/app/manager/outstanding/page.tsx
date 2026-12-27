export const dynamic = 'force-dynamic';

import { ManagerNav } from '@/components/ManagerNav';
import {
  ManagerOutstandingListClient,
  type ManagerOutstandingListItem,
} from '@/components/ManagerOutstandingListClient';
import { TestModeBanner } from '@/components/TestModeBanner';
import { computeOutletBalance, type CollectionForBalance } from '@/lib/outstanding';
import { requireManagerUser } from '@/lib/session';
import { isSimulatedVisit, isSimulationModeEnabled } from '@/lib/simulation-guard';

export default async function ManagerOutstandingPage() {
  const { user, supabase } = await requireManagerUser();
  const simMode = isSimulationModeEnabled();

  const [outletsRes, bdmsRes, collectionsRes, simVisitsRes] = await Promise.all([
    supabase
      .from('outlets')
      .select(
        'id, outlet_code, outlet_name, territory, assigned_bdm_id, is_demo, outstanding_opening_inr, outstanding_as_of_date, outstanding_updated_at'
      )
      .eq('is_demo', false)
      .is('merged_into_outlet_id', null)
      .order('outlet_code', { ascending: true }),
    supabase
      .from('users')
      .select('id, bdm_code, full_name')
      .eq('role', 'bdm')
      .eq('is_demo', false),
    supabase
      .from('collections')
      .select('id, outlet_id, visit_id, amount_inr, collected_date_ist, collected_at, status')
      .limit(10000),
    supabase
      .from('visits')
      .select('id, checkin_method, visit_outcome, review_reasons')
      .eq('checkin_method', 'manual_override')
      .eq('visit_outcome', 'met')
      .contains('review_reasons', ['simulated']),
  ]);

  const bdmById = new Map(
    (bdmsRes.data ?? []).map((b) => [
      b.id,
      { code: b.bdm_code ?? '—', name: b.full_name },
    ])
  );

  const simulatedVisitIds = new Set(
    (simVisitsRes.data ?? []).filter(isSimulatedVisit).map((v) => v.id)
  );

  const collectionsByOutlet = new Map<string, CollectionForBalance[]>();
  for (const col of collectionsRes.data ?? []) {
    if (!collectionsByOutlet.has(col.outlet_id)) {
      collectionsByOutlet.set(col.outlet_id, []);
    }
    collectionsByOutlet.get(col.outlet_id)!.push(col);
  }

  const listItems: ManagerOutstandingListItem[] = (outletsRes.data ?? []).map((o) => {
    const bdm = bdmById.get(o.assigned_bdm_id) ?? { code: '—', name: 'Unassigned' };
    return {
      id: o.id,
      outletCode: o.outlet_code,
      outletName: o.outlet_name,
      territory: o.territory,
      bdmCode: bdm.code,
      bdmName: bdm.name,
      balance: computeOutletBalance({
        openingInr: o.outstanding_opening_inr,
        updatedAt: o.outstanding_updated_at,
        asOfDate: o.outstanding_as_of_date,
        collections: collectionsByOutlet.get(o.id) ?? [],
        simulatedVisitIds,
      }),
    };
  });

  return (
    <div className="min-h-screen bg-[#f6f7f9]">
      <ManagerNav active="outstanding" managerName={user.full_name} />
      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        {simMode && <TestModeBanner scope="manager" />}
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Outstanding Balances
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Search any shop by name, code, or BDM and click <strong>Edit balance</strong> to enter
            its outstanding amount. The exact save time is recorded automatically, and collections
            saved on BDM visits after that time are subtracted automatically.
          </p>
        </div>

        <ManagerOutstandingListClient initialItems={listItems} simMode={simMode} />
      </main>
    </div>
  );
}
