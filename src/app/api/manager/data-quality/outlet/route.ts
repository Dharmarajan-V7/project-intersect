import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateManagerAccess } from '@/lib/auth-guards';
import { getCurrentAppUser } from '@/lib/session';
import {
  OUTLET_STATUS_OPTIONS,
  TN_TERRITORIES,
  validateAndNormalizeIndianPhone,
} from '@/lib/stage4-helpers';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { OUTLET_TYPES } from '@/lib/types';

const schema = z.object({
  outletId: z.string().uuid(),
  outletName: z.string().trim().max(160).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  territory: z.enum(TN_TERRITORIES).optional(),
  outletType: z.enum(OUTLET_TYPES as unknown as [string, ...string[]]).optional(),
  status: z.enum(OUTLET_STATUS_OPTIONS).optional(),
  reason: z.string().trim().max(240).optional(),
});

export async function PATCH(request: NextRequest) {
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
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid outlet update' }, { status: 400 });
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.outletName !== undefined) {
    // Keep blank as null; never invent defaults
    updates.outlet_name = parsed.data.outletName?.trim() ? parsed.data.outletName.trim() : null;
  }
  if (parsed.data.phone !== undefined) {
    if (!parsed.data.phone || parsed.data.phone.trim() === '') {
      updates.phone = null;
    } else {
      const valid = validateAndNormalizeIndianPhone(parsed.data.phone);
      if (!valid) {
        return NextResponse.json(
          { error: 'Phone must be a valid 10-digit Indian mobile number (starting 6–9).' },
          { status: 400 }
        );
      }
      updates.phone = valid;
    }
  }
  if (parsed.data.territory) updates.territory = parsed.data.territory;
  if (parsed.data.outletType) updates.outlet_type = parsed.data.outletType;
  if (parsed.data.status) updates.status = parsed.data.status;

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No fields to update' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  const { data: before } = await admin
    .from('outlets')
    .select('id, outlet_name, phone, territory, outlet_type, status')
    .eq('id', parsed.data.outletId)
    .maybeSingle();

  if (!before) {
    return NextResponse.json({ error: 'Outlet not found' }, { status: 404 });
  }

  const { error } = await admin.from('outlets').update(updates).eq('id', before.id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await admin.from('outlet_change_history').insert({
    outlet_id: before.id,
    change_type: 'field_update',
    before_data: before,
    after_data: updates,
    reason: parsed.data.reason ?? 'Manager data quality update',
    changed_by: actor.id,
  });

  return NextResponse.json({ ok: true, updates });
}
