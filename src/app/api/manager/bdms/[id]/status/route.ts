import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateManagerAccess } from '@/lib/auth-guards';
import { getCurrentAppUser } from '@/lib/session';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const statusSchema = z.object({
  isActive: z.boolean(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const actor = await getCurrentAppUser();
  const access = evaluateManagerAccess(actor);
  if (!access.allowed) {
    return NextResponse.json(
      { error: access.reason === 'unauthenticated' ? 'Authentication required' : 'Manager access required' },
      { status: access.reason === 'unauthenticated' ? 401 : 403 }
    );
  }

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const parsed = statusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'isActive boolean is required' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  const { data: bdm } = await admin
    .from('users')
    .select('id, bdm_code, auth_user_id, role')
    .eq('id', id)
    .eq('role', 'bdm')
    .maybeSingle();

  if (!bdm) {
    return NextResponse.json({ error: 'BDM not found' }, { status: 404 });
  }

  const { error: updateErr } = await admin
    .from('users')
    .update({
      is_active: parsed.data.isActive,
      disabled_at: parsed.data.isActive ? null : new Date().toISOString(),
    })
    .eq('id', bdm.id);

  if (updateErr) {
    return NextResponse.json({ error: 'Failed to update BDM status' }, { status: 500 });
  }

  if (!parsed.data.isActive && bdm.auth_user_id) {
    await admin.auth.admin.signOut(bdm.auth_user_id, 'global');
  }

  return NextResponse.json({ ok: true, isActive: parsed.data.isActive });
}
