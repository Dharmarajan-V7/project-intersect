import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateBdmAccess } from '@/lib/auth-guards';
import { getCurrentAppUser } from '@/lib/session';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const schema = z.object({
  outletId: z.string().uuid(),
  visitId: z.string().uuid().nullable().optional(),
  units: z.number().int().positive('Units must be at least 1'),
  totalValueInr: z.number().min(0).optional(),
  notes: z.string().trim().max(300).nullable().optional(),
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

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid order' }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  if (parsed.data.visitId) {
    const { data: visit } = await supabase
      .from('visits')
      .select('id, bdm_id, outlet_id')
      .eq('id', parsed.data.visitId)
      .maybeSingle();
    if (!visit || visit.bdm_id !== actor.id || visit.outlet_id !== parsed.data.outletId) {
      return NextResponse.json({ error: 'Invalid visit link for this outlet' }, { status: 403 });
    }
  }
  const { data, error } = await supabase
    .from('orders')
    .insert({
      outlet_id: parsed.data.outletId,
      visit_id: parsed.data.visitId ?? null,
      bdm_id: actor.id,
      units: parsed.data.units,
      total_value_inr: parsed.data.totalValueInr ?? 0,
      notes: parsed.data.notes ?? null,
      status: 'submitted',
    })
    .select('id, units, total_value_inr, ordered_date_ist')
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }
  return NextResponse.json({ ok: true, order: data });
}
