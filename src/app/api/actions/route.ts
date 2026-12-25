import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getCurrentAppUser } from '@/lib/session';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const createActionSchema = z.object({
  outletId: z.string().uuid(),
  visitId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(400).nullable().optional(),
  ownerParty: z.enum(['bdm', 'company']),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  priority: z.enum(['low', 'normal', 'high']).optional(),
});

const patchActionSchema = z.object({
  actionId: z.string().uuid(),
  status: z.enum(['open', 'in_progress', 'done', 'cancelled']),
});

export async function POST(request: NextRequest) {
  const actor = await getCurrentAppUser();
  if (!actor || !actor.is_active) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const parsed = createActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid action' }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  const { data: outlet } = await supabase
    .from('outlets')
    .select('id, assigned_bdm_id')
    .eq('id', parsed.data.outletId)
    .maybeSingle();

  if (!outlet) {
    return NextResponse.json({ error: 'Outlet not found' }, { status: 404 });
  }

  if (parsed.data.visitId) {
    const { data: visit } = await supabase
      .from('visits')
      .select('id, outlet_id, bdm_id')
      .eq('id', parsed.data.visitId)
      .maybeSingle();
    if (!visit || visit.outlet_id !== outlet.id || (actor.role !== 'manager' && visit.bdm_id !== actor.id)) {
      return NextResponse.json({ error: 'Invalid visit link for this outlet' }, { status: 403 });
    }
  }

  const { data, error } = await supabase
    .from('actions')
    .insert({
      outlet_id: outlet.id,
      visit_id: parsed.data.visitId ?? null,
      assigned_bdm_id: actor.role === 'manager' ? outlet.assigned_bdm_id : actor.id,
      owner_party: parsed.data.ownerParty,
      title: parsed.data.title,
      description: parsed.data.description ?? null,
      due_date: parsed.data.dueDate ?? null,
      priority: parsed.data.priority ?? 'normal',
      status: 'open',
      created_by: actor.id,
    })
    .select('id, outlet_id, owner_party, title, due_date, priority, status')
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }
  return NextResponse.json({ ok: true, action: data });
}

export async function PATCH(request: NextRequest) {
  const actor = await getCurrentAppUser();
  if (!actor || !actor.is_active) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const parsed = patchActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid action update' }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  if (actor.role !== 'manager') {
    const { data: existing } = await supabase
      .from('actions')
      .select('id, owner_party')
      .eq('id', parsed.data.actionId)
      .maybeSingle();
    if (!existing) {
      return NextResponse.json({ error: 'Action not found' }, { status: 404 });
    }
    if (existing.owner_party === 'company') {
      return NextResponse.json(
        { error: 'Only a manager can update status on a company-owned action' },
        { status: 403 }
      );
    }
  }

  const { error } = await supabase
    .from('actions')
    .update({
      status: parsed.data.status,
      completed_at: parsed.data.status === 'done' ? new Date().toISOString() : null,
    })
    .eq('id', parsed.data.actionId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }
  return NextResponse.json({ ok: true });
}
