export const dynamic = 'force-dynamic';

import { ManagerNav } from '@/components/ManagerNav';
import { ManagerReviewsClient, type ReviewVisitItem } from '@/components/ManagerReviewsClient';
import { requireManagerUser } from '@/lib/session';

export default async function ManagerReviewsPage() {
  const { user, supabase } = await requireManagerUser();

  const [visitsRes, outletsRes, bdmsRes] = await Promise.all([
    supabase
      .from('visits')
      .select('id, outlet_id, bdm_id, started_at, duration_seconds, verification_state, visit_outcome, could_not_meet_reason, review_reasons')
      .in('verification_state', ['needs_review', 'in_progress'])
      .order('started_at', { ascending: false })
      .limit(100),
    supabase.from('outlets').select('id, outlet_code, outlet_name'),
    supabase.from('users').select('id, full_name').eq('role', 'bdm'),
  ]);

  const outletMap = new Map((outletsRes.data ?? []).map((o) => [o.id, o]));
  const bdmMap = new Map((bdmsRes.data ?? []).map((b) => [b.id, b.full_name]));

  const items: ReviewVisitItem[] = (visitsRes.data ?? []).map((v) => {
    const o = outletMap.get(v.outlet_id);
    return {
      id: v.id,
      outlet_id: v.outlet_id,
      outlet_code: o?.outlet_code ?? '',
      outlet_name: o?.outlet_name ?? null,
      bdm_name: bdmMap.get(v.bdm_id) ?? 'Unknown BDM',
      started_at: v.started_at,
      duration_seconds: v.duration_seconds,
      verification_state: v.verification_state,
      visit_outcome: v.visit_outcome,
      could_not_meet_reason: v.could_not_meet_reason,
      review_reasons: Array.isArray(v.review_reasons) ? v.review_reasons : [],
    };
  });

  return (
    <div className="min-h-screen bg-[#f6f7f9]">
      <ManagerNav active="reviews" managerName={user.full_name} />
      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Review Queue</h1>
          <p className="mt-1 text-sm text-slate-500">
            Approve or reject visits flagged as too short, GPS far/missing, offline-saved, never
            ended, or Couldn&apos;t Meet. Every decision requires a reason.
          </p>
        </div>
        <ManagerReviewsClient initialVisits={items} />
      </main>
    </div>
  );
}
