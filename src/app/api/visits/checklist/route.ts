import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateBdmAccess } from '@/lib/auth-guards';
import { isChecklistItemComplete, MAX_CHECKLIST_ITEMS } from '@/lib/checklists';
import { getCurrentAppUser } from '@/lib/session';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const saveChecklistSchema = z.object({
  visitId: z.string().uuid(),
  answers: z
    .array(
      z.object({
        templateItemId: z.string().uuid(),
        value: z.record(z.string(), z.unknown()),
      })
    )
    .min(1)
    .max(MAX_CHECKLIST_ITEMS),
  savedOffline: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  const actor = await getCurrentAppUser();
  const access = evaluateBdmAccess(actor);
  if (!access.allowed || !actor) {
    return NextResponse.json(
      { error: access.reason === 'unauthenticated' ? 'Authentication required' : 'BDM access required' },
      { status: access.reason === 'unauthenticated' ? 401 : 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const parsed = saveChecklistSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid checklist payload' },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();

  // Confirm visit belongs to this BDM, is still open, and load outlet type
  const { data: visit } = await supabase
    .from('visits')
    .select('id, bdm_id, outlet_id, ended_at, review_reasons, outlets!inner(outlet_type)')
    .eq('id', parsed.data.visitId)
    .maybeSingle();

  if (!visit || visit.bdm_id !== actor.id) {
    return NextResponse.json({ error: 'Visit not found' }, { status: 404 });
  }
  if (visit.ended_at !== null) {
    return NextResponse.json({ error: 'Visit is already closed' }, { status: 409 });
  }

  const joinedOutlet = visit.outlets as { outlet_type?: string } | { outlet_type?: string }[] | null;
  const outletType = (Array.isArray(joinedOutlet) ? joinedOutlet[0]?.outlet_type : joinedOutlet?.outlet_type) ?? 'General Trade';

  // Ensure every submitted templateItemId belongs to THIS outlet type and is active
  const { data: validItems } = await supabase
    .from('checklist_templates')
    .select('id')
    .eq('template_key', outletType)
    .eq('is_active', true);
  const validItemIds = new Set((validItems ?? []).map((i) => i.id));
  if (parsed.data.answers.some((a) => !validItemIds.has(a.templateItemId))) {
    return NextResponse.json(
      { error: `One or more checklist items do not match outlet type "${outletType}"` },
      { status: 400 }
    );
  }

  const savedIds: string[] = [];
  for (const ans of parsed.data.answers) {
    if (!isChecklistItemComplete(ans.value as Record<string, string | undefined>)) continue;
    const { error } = await supabase.from('checklist_answers').upsert(
      {
        visit_id: visit.id,
        template_item_id: ans.templateItemId,
        answer_json: ans.value,
      },
      { onConflict: 'visit_id,template_item_id' }
    );
    if (error) {
      return NextResponse.json({ error: `Failed saving answer: ${error.message}` }, { status: 500 });
    }
    savedIds.push(ans.templateItemId);
  }

  // Flag offline-saved visit for manager review
  if (parsed.data.savedOffline) {
    const reasons = new Set<string>(Array.isArray(visit.review_reasons) ? visit.review_reasons : []);
    reasons.add('saved_offline');
    await supabase
      .from('visits')
      .update({
        saved_offline: true,
        synced_at: new Date().toISOString(),
        review_reasons: [...reasons],
      })
      .eq('id', visit.id);
  }

  return NextResponse.json({ ok: true, savedCount: savedIds.length });
}
