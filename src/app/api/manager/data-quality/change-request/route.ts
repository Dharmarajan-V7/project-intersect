import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateManagerAccess } from '@/lib/auth-guards';
import { getCurrentAppUser } from '@/lib/session';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const schema = z.object({
  requestId: z.string().uuid(),
  decision: z.enum(['approve', 'reject']),
  note: z.string().trim().max(300).optional(),
});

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
    return NextResponse.json({ error: 'Invalid decision payload' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  const { data: reqRow } = await admin
    .from('outlet_change_requests')
    .select('id, outlet_id, field_name, old_value, proposed_value, status')
    .eq('id', parsed.data.requestId)
    .maybeSingle();

  if (!reqRow || reqRow.status !== 'pending') {
    return NextResponse.json({ error: 'Pending request not found' }, { status: 404 });
  }

  const { data: beforeOutlet } = await admin
    .from('outlets')
    .select('*')
    .eq('id', reqRow.outlet_id)
    .single();

  if (parsed.data.decision === 'approve') {
    const updatePayload =
      reqRow.field_name === 'phone'
        ? { phone: reqRow.proposed_value }
        : { outlet_name: reqRow.proposed_value };

    const { error: outletErr } = await admin
      .from('outlets')
      .update(updatePayload)
      .eq('id', reqRow.outlet_id);

    if (outletErr) {
      return NextResponse.json({ error: outletErr.message }, { status: 500 });
    }

    await admin.from('outlet_change_history').insert({
      outlet_id: reqRow.outlet_id,
      change_type: 'change_request_approved',
      before_data: { [reqRow.field_name]: beforeOutlet?.[reqRow.field_name] ?? null },
      after_data: updatePayload,
      reason: parsed.data.note ?? 'Approved BDM suggestion',
      changed_by: actor.id,
    });
  } else {
    await admin.from('outlet_change_history').insert({
      outlet_id: reqRow.outlet_id,
      change_type: 'change_request_rejected',
      before_data: { [reqRow.field_name]: reqRow.old_value },
      after_data: { rejected_proposal: reqRow.proposed_value },
      reason: parsed.data.note ?? 'Rejected BDM suggestion',
      changed_by: actor.id,
    });
  }

  await admin
    .from('outlet_change_requests')
    .update({
      status: parsed.data.decision === 'approve' ? 'approved' : 'rejected',
      reviewed_by: actor.id,
      reviewed_at: new Date().toISOString(),
      review_note: parsed.data.note ?? null,
    })
    .eq('id', reqRow.id);

  return NextResponse.json({ ok: true });
}
