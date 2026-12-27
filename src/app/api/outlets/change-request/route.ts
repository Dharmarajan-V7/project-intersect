import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateBdmAccess } from '@/lib/auth-guards';
import { getCurrentAppUser } from '@/lib/session';
import { isSimulatedVisit } from '@/lib/simulation-guard';
import { validateAndNormalizeIndianPhone } from '@/lib/stage4-helpers';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const schema = z.object({
  outletId: z.string().uuid(),
  visitId: z.string().uuid().nullable().optional(),
  fieldName: z.enum(['phone', 'outlet_name']),
  proposedValue: z.string().trim().min(2).max(160),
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
    return NextResponse.json({ error: 'Please enter a valid value' }, { status: 400 });
  }

  let normalizedValue = parsed.data.proposedValue;
  if (parsed.data.fieldName === 'phone') {
    const validPhone = validateAndNormalizeIndianPhone(parsed.data.proposedValue);
    if (!validPhone) {
      return NextResponse.json(
        { error: 'Enter a valid 10-digit Indian mobile number (starting 6–9).' },
        { status: 400 }
      );
    }
    normalizedValue = validPhone;
  }

  const supabase = await createSupabaseServerClient();

  if (parsed.data.visitId) {
    const { data: visit } = await supabase
      .from('visits')
      .select('id, checkin_method, visit_outcome, review_reasons')
      .eq('id', parsed.data.visitId)
      .maybeSingle();
    if (isSimulatedVisit(visit)) {
      return NextResponse.json(
        { error: 'Outlet details cannot be changed from a simulated test visit.' },
        { status: 403 }
      );
    }
  }

  const { data: outlet } = await supabase
    .from('outlets')
    .select('id, phone, outlet_name')
    .eq('id', parsed.data.outletId)
    .maybeSingle();

  if (!outlet) {
    return NextResponse.json({ error: 'Outlet not found' }, { status: 404 });
  }

  const oldValue = parsed.data.fieldName === 'phone' ? outlet.phone : outlet.outlet_name;
  const { data, error } = await supabase
    .from('outlet_change_requests')
    .insert({
      outlet_id: outlet.id,
      visit_id: parsed.data.visitId ?? null,
      requested_by: actor.id,
      field_name: parsed.data.fieldName,
      old_value: oldValue ?? null,
      proposed_value: normalizedValue,
      status: 'pending',
    })
    .select('id, field_name, proposed_value, status')
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  return NextResponse.json({ ok: true, request: data });
}
