import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateManagerAccess } from '@/lib/auth-guards';
import { getCurrentAppUser } from '@/lib/session';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const schema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('keep_separate'),
    outletId: z.string().uuid(),
    note: z.string().trim().max(240).optional(),
  }),
  z.object({
    action: z.literal('merge'),
    keepOutletId: z.string().uuid(),
    mergeOutletId: z.string().uuid(),
    note: z.string().trim().max(240).optional(),
  }),
]);

export async function POST(request: NextRequest) {
  const actor = await getCurrentAppUser();
  const access = evaluateManagerAccess(actor);
  if (!access.allowed || !actor) {
    return NextResponse.json(
      { error: access.reason === 'unauthenticated' ? 'Authentication required' : 'Manager access required' },
      { status: access.reason === 'unauthenticated' ? 401 : 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();

  if (parsed.data.action === 'keep_separate') {
    const { data: before } = await admin
      .from('outlets')
      .select('id, outlet_code, duplicate_resolution')
      .eq('id', parsed.data.outletId)
      .maybeSingle();

    if (!before) return NextResponse.json({ error: 'Outlet not found' }, { status: 404 });

    const { error } = await admin
      .from('outlets')
      .update({ duplicate_resolution: 'kept_separate' })
      .eq('id', before.id);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    await admin.from('outlet_change_history').insert({
      outlet_id: before.id,
      change_type: 'duplicate_kept_separate',
      before_data: before,
      after_data: { duplicate_resolution: 'kept_separate' },
      reason: parsed.data.note ?? 'Confirmed distinct outlet',
      changed_by: actor.id,
    });

    return NextResponse.json({ ok: true, action: 'keep_separate' });
  }

  const { data: summary, error } = await admin.rpc('merge_outlets', {
    p_keep_id: parsed.data.keepOutletId,
    p_merge_id: parsed.data.mergeOutletId,
    p_manager_id: actor.id,
    p_note: parsed.data.note ?? 'Manager merged duplicate outlets',
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true, action: 'merge', summary });
}
