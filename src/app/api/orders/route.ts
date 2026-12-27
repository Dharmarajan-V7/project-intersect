import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateBdmAccess } from '@/lib/auth-guards';
import { getCurrentAppUser } from '@/lib/session';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const schema = z
  .object({
    outletId: z.string().uuid(),
    visitId: z.string().uuid().nullable().optional(),
    units: z.number().int().min(0, 'Units cannot be negative'),
    totalValueInr: z.number().min(0).optional(),
    notes: z.string().trim().max(300).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.units === 0 && (!val.notes || val.notes.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['notes'],
        message: 'Enter a short reason when order units are 0.',
      });
    }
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
      total_value_inr: parsed.data.units === 0 ? 0 : (parsed.data.totalValueInr ?? 0),
      notes: parsed.data.notes ?? null,
      status: 'submitted',
    })
    .select('id, units, total_value_inr, ordered_date_ist')
    .single();

  if (error) {
    // Fallback if live DB still enforces units > 0 (before migration 0011 is applied):
    // record the 0-unit reason cleanly as a BDM follow-up action so nothing is lost.
    if (parsed.data.units === 0 && error.code === '23514') {
      const reason = parsed.data.notes!.trim();
      const { error: actErr } = await supabase.from('actions').insert({
        outlet_id: parsed.data.outletId,
        visit_id: parsed.data.visitId ?? null,
        assigned_bdm_id: actor.id,
        owner_party: 'bdm',
        title: `No order (0 units): ${reason}`.slice(0, 160),
        description: reason,
        priority: 'normal',
        status: 'open',
        created_by: actor.id,
      });
      if (actErr) {
        return NextResponse.json({ error: actErr.message }, { status: 403 });
      }
      return NextResponse.json({
        ok: true,
        zeroOrderFallback: true,
        order: { units: 0, total_value_inr: 0, notes: reason },
      });
    }
    return NextResponse.json({ error: error.message }, { status: 403 });
  }
  return NextResponse.json({ ok: true, order: data });
}
