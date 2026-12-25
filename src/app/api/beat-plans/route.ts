import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateBdmAccess } from '@/lib/auth-guards';
import { getCurrentAppUser } from '@/lib/session';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const addStopSchema = z.object({
  outletId: z.string().uuid(),
  plannedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  stopSequence: z.number().int().positive().optional(),
  notes: z.string().max(240).optional(),
});

const bulkSaveSchema = z.object({
  stops: z.array(addStopSchema).max(60),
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

  const parsedBulk = bulkSaveSchema.safeParse(body);
  let stops: z.infer<typeof addStopSchema>[];
  if (parsedBulk.success) {
    stops = parsedBulk.data.stops;
  } else {
    const parsedSingle = addStopSchema.safeParse(body);
    if (!parsedSingle.success) {
      return NextResponse.json(
        { error: parsedSingle.error.issues[0]?.message ?? 'Invalid beat plan payload' },
        { status: 400 }
      );
    }
    stops = [parsedSingle.data];
  }

  const supabase = await createSupabaseServerClient();
  const rows = stops.map((s) => ({
    bdm_id: actor.id,
    outlet_id: s.outletId,
    planned_date: s.plannedDate,
    stop_sequence: s.stopSequence ?? null,
    notes: s.notes ?? null,
    status: 'planned',
  }));

  const { error } = await supabase
    .from('beat_plans')
    .upsert(rows, { onConflict: 'bdm_id,outlet_id,planned_date' });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }
  return NextResponse.json({ ok: true, count: rows.length });
}

export async function DELETE(request: NextRequest) {
  const actor = await getCurrentAppUser();
  const access = evaluateBdmAccess(actor);
  if (!access.allowed || !actor) {
    return NextResponse.json(
      { error: access.reason === 'unauthenticated' ? 'Authentication required' : 'BDM access required' },
      { status: access.reason === 'unauthenticated' ? 401 : 403 }
    );
  }

  const id = request.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Missing stop id' }, { status: 400 });

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from('beat_plans')
    .delete()
    .eq('id', id)
    .eq('bdm_id', actor.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }
  return NextResponse.json({ ok: true });
}
