import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateManagerAccess } from '@/lib/auth-guards';
import {
  PIN_REGEX,
  bdmCodeToAuthEmail,
  deriveBdmInternalPassword,
  getBdmAuthSecret,
  hashPin,
} from '@/lib/pin-auth';
import { getCurrentAppUser } from '@/lib/session';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const resetSchema = z.object({
  pin: z.string().regex(PIN_REGEX, 'PIN must be exactly 6 digits'),
});

export async function POST(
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

  const parsed = resetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid PIN' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  const { data: bdm, error: lookupErr } = await admin
    .from('users')
    .select('id, bdm_code, auth_user_id, role')
    .eq('id', id)
    .eq('role', 'bdm')
    .maybeSingle();

  if (lookupErr || !bdm || !bdm.bdm_code) {
    return NextResponse.json({ error: 'BDM not found' }, { status: 404 });
  }

  const pinHash = hashPin(parsed.data.pin);
  let authUserId = bdm.auth_user_id;

  if (!authUserId) {
    const email = bdmCodeToAuthEmail(bdm.bdm_code);
    const password = deriveBdmInternalPassword(bdm.bdm_code, getBdmAuthSecret());
    const { data: created } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: { role: 'bdm', bdm_code: bdm.bdm_code },
    });
    authUserId = created.user?.id ?? null;
  }

  const { error: updateErr } = await admin
    .from('users')
    .update({
      pin_hash: pinHash,
      pin_updated_at: new Date().toISOString(),
      ...(authUserId ? { auth_user_id: authUserId } : {}),
    })
    .eq('id', bdm.id);

  if (updateErr) {
    return NextResponse.json({ error: 'Failed to reset PIN' }, { status: 500 });
  }

  // Clear any rate-limit lockouts and sign out existing sessions for this BDM
  await admin.from('pin_login_attempts').delete().eq('bdm_code', bdm.bdm_code);
  if (authUserId) {
    await admin.auth.admin.signOut(authUserId, 'global');
  }

  return NextResponse.json({ ok: true, bdmCode: bdm.bdm_code });
}
