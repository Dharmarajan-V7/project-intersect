import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { formatDateTimeIST } from '@/lib/format';
import { getCurrentAppUser } from '@/lib/session';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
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
  note: z.string().trim().max(240).nullable().optional(),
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

  const admin = createSupabaseAdminClient();
  const { data: existing } = await admin
    .from('actions')
    .select('id, outlet_id, owner_party, status, description, outlets!inner(assigned_bdm_id)')
    .eq('id', parsed.data.actionId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Action not found' }, { status: 404 });
  }

  const joinedOutlet = existing.outlets as
    | { assigned_bdm_id?: string }
    | { assigned_bdm_id?: string }[]
    | null;
  const assignedBdmId = Array.isArray(joinedOutlet)
    ? joinedOutlet[0]?.assigned_bdm_id
    : joinedOutlet?.assigned_bdm_id;

  if (existing.owner_party === 'company') {
    // Only the manager can mark a Company action done (or change its status)
    if (actor.role !== 'manager') {
      return NextResponse.json(
        { error: 'Only the manager can update a Company action' },
        { status: 403 }
      );
    }
  } else {
    // BDM-owned action: only the assigned BDM can mark it done / update it
    if (actor.role !== 'bdm' || assignedBdmId !== actor.id) {
      return NextResponse.json(
        { error: 'Only the assigned BDM can update a BDM action' },
        { status: actor.role === 'bdm' ? 404 : 403 }
      );
    }
  }

  const nowIso = new Date().toISOString();
  const noteText = parsed.data.note?.trim() ?? '';
  let nextDescription = existing.description ?? null;
  if (parsed.data.status === 'done') {
    const who =
      actor.role === 'manager'
        ? `${actor.full_name} (Manager)`
        : `${actor.full_name} (${actor.bdm_code ?? 'BDM'})`;
    const completionLine = `Completed by ${who} on ${formatDateTimeIST(nowIso)}${
      noteText ? ` — Note: ${noteText}` : ''
    }`;
    nextDescription = nextDescription ? `${nextDescription}\n${completionLine}` : completionLine;
  }

  const { data: updated, error } = await admin
    .from('actions')
    .update({
      status: parsed.data.status,
      completed_at: parsed.data.status === 'done' ? nowIso : null,
      description: nextDescription,
    })
    .eq('id', parsed.data.actionId)
    .select('id, outlet_id, owner_party, title, description, due_date, status, completed_at')
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, action: updated });
}
