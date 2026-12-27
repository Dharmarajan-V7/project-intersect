export const dynamic = 'force-dynamic';

import { ManagerNav } from '@/components/ManagerNav';
import { ManagerReviewsClient, type ReviewVisitItem } from '@/components/ManagerReviewsClient';
import { TestModeBanner } from '@/components/TestModeBanner';
import { formatChecklistAnswerSummary } from '@/lib/checklists';
import { requireManagerUser } from '@/lib/session';
import { isSimulatedVisit, isSimulationModeEnabled } from '@/lib/simulation-guard';

export default async function ManagerReviewsPage() {
  const { user, supabase } = await requireManagerUser();
  const simMode = isSimulationModeEnabled();

  const [visitsRes, outletsRes, bdmsRes] = await Promise.all([
    supabase
      .from('visits')
      .select('id, outlet_id, bdm_id, started_at, duration_seconds, checkin_method, verification_state, visit_outcome, could_not_meet_reason, review_reasons, is_demo')
      .in('verification_state', ['needs_review', 'in_progress'])
      .order('started_at', { ascending: false })
      .limit(100),
    supabase.from('outlets').select('id, outlet_code, outlet_name, is_demo'),
    supabase.from('users').select('id, full_name, is_demo').eq('role', 'bdm'),
  ]);

  const outletMap = new Map((outletsRes.data ?? []).map((o) => [o.id, o]));
  const bdmMap = new Map((bdmsRes.data ?? []).map((b) => [b.id, b.full_name]));

  const filteredVisits = (visitsRes.data ?? []).filter((v) => simMode || !isSimulatedVisit(v));
  const reviewVisitIds = filteredVisits.map((v) => v.id);
  const answersByVisit = new Map<string, { itemOrder: number; prompt: string; summary: string }[]>();

  if (reviewVisitIds.length > 0) {
    const { data: ansRows } = await supabase
      .from('checklist_answers')
      .select('visit_id, answer_json, checklist_templates!inner(item_order, prompt)')
      .in('visit_id', reviewVisitIds);
    for (const row of ansRows ?? []) {
      const joined = row.checklist_templates as
        | { item_order?: number; prompt?: string }
        | { item_order?: number; prompt?: string }[]
        | null;
      const tpl = Array.isArray(joined) ? joined[0] : joined;
      const originalPrompt =
        row.answer_json &&
        typeof row.answer_json === 'object' &&
        typeof (row.answer_json as Record<string, unknown>).original_prompt === 'string' &&
        ((row.answer_json as Record<string, unknown>).original_prompt as string).trim().length > 0
          ? ((row.answer_json as Record<string, unknown>).original_prompt as string)
          : null;
      if (!answersByVisit.has(row.visit_id)) answersByVisit.set(row.visit_id, []);
      answersByVisit.get(row.visit_id)!.push({
        itemOrder: tpl?.item_order ?? 99,
        prompt: originalPrompt ?? tpl?.prompt ?? 'Checklist item',
        summary: formatChecklistAnswerSummary(row.answer_json),
      });
    }
    for (const list of answersByVisit.values()) {
      list.sort((a, b) => a.itemOrder - b.itemOrder);
    }
  }

  const items: ReviewVisitItem[] = filteredVisits.map((v) => {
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
        is_demo: Boolean(v.is_demo || o?.is_demo),
        is_simulated: isSimulatedVisit(v),
        checklist_answers: answersByVisit.get(v.id) ?? [],
      };
    });

  return (
    <div className="min-h-screen bg-[#f6f7f9]">
      <ManagerNav active="reviews" managerName={user.full_name} />
      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        {simMode && <TestModeBanner scope="manager" />}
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
