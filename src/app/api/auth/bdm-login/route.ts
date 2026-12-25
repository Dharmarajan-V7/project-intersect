import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  BDM_CODE_REGEX,
  PIN_REGEX,
  bdmCodeToAuthEmail,
  deriveBdmInternalPassword,
  getBdmAuthSecret,
  normalizeBdmCode,
  verifyPin,
} from '@/lib/pin-auth';
import { checkPinRateLimit, getClientIp, type AttemptRecord } from '@/lib/rate-limit';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const loginSchema = z.object({
  bdmCode: z.string().regex(BDM_CODE_REGEX, 'Enter a valid BDM code (e.g. BDM001)'),
  pin: z.string().regex(PIN_REGEX, 'PIN must be exactly 6 digits'),
});

const GLOBAL_IP_BUCKET = '__ALL__';

async function loadAttempt(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  bdmCode: string,
  clientIp: string
): Promise<AttemptRecord | null> {
  const { data } = await admin
    .from('pin_login_attempts')
    .select('failed_count, first_failed_at, last_failed_at, locked_until')
    .eq('bdm_code', bdmCode)
    .eq('client_ip', clientIp)
    .maybeSingle();
  return (data as AttemptRecord | null) ?? null;
}

async function saveFailureAtomic(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  bdmCode: string,
  clientIp: string
): Promise<{ failed_count: number; locked_until: string | null }> {
  const { data, error } = await admin.rpc('record_pin_login_failure', {
    p_bdm_code: bdmCode,
    p_client_ip: clientIp,
    p_max_attempts: 5,
    p_window_minutes: 15,
    p_lockout_minutes: 15,
  });
  if (error || !Array.isArray(data) || data.length === 0) {
    return { failed_count: 5, locked_until: new Date(Date.now() + 15 * 60 * 1000).toISOString() };
  }
  return data[0] as { failed_count: number; locked_until: string | null };
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid BDM code or PIN' },
      { status: 400 }
    );
  }

  const bdmCode = normalizeBdmCode(parsed.data.bdmCode);
  const pin = parsed.data.pin;
  const clientIp = getClientIp(request.headers);
  const nowMs = Date.now();

  let admin: ReturnType<typeof createSupabaseAdminClient>;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return NextResponse.json(
      { error: 'Supabase credentials are not configured in .env.local' },
      { status: 503 }
    );
  }

  // Check rate limits for both (bdm_code, ip) and code-wide bucket
  const [ipAttempt, codeAttempt] = await Promise.all([
    loadAttempt(admin, bdmCode, clientIp),
    loadAttempt(admin, bdmCode, GLOBAL_IP_BUCKET),
  ]);

  const ipDecision = checkPinRateLimit(ipAttempt, nowMs);
  const codeDecision = checkPinRateLimit(codeAttempt, nowMs);

  if (!ipDecision.allowed || !codeDecision.allowed) {
    const retryAfter = Math.max(ipDecision.retryAfterSeconds, codeDecision.retryAfterSeconds, 60);
    return NextResponse.json(
      { error: `Too many failed PIN attempts. Try again in ${Math.ceil(retryAfter / 60)} min.` },
      { status: 429, headers: { 'Retry-After': String(retryAfter) } }
    );
  }

  const { data: user, error: userErr } = await admin
    .from('users')
    .select('id, auth_user_id, bdm_code, role, is_active, pin_hash')
    .eq('bdm_code', bdmCode)
    .eq('role', 'bdm')
    .maybeSingle();

  if (userErr) {
    return NextResponse.json({ error: 'Unable to verify credentials right now' }, { status: 500 });
  }

  // Disabled account check (do not leak whether PIN matched if disabled)
  if (user && !user.is_active) {
    return NextResponse.json(
      { error: 'This BDM account has been disabled by the manager.' },
      { status: 403 }
    );
  }

  const pinValid = Boolean(user && user.pin_hash && verifyPin(pin, user.pin_hash));
  if (!user || !pinValid) {
    const [nextIp] = await Promise.all([
      saveFailureAtomic(admin, bdmCode, clientIp),
      saveFailureAtomic(admin, bdmCode, GLOBAL_IP_BUCKET),
    ]);
    const remaining = Math.max(0, 5 - nextIp.failed_count);
    const status = remaining === 0 ? 429 : 401;
    const message =
      remaining === 0
        ? 'Too many failed PIN attempts. Account login locked for 15 minutes.'
        : `Invalid BDM code or PIN. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`;
    return NextResponse.json({ error: message }, { status });
  }

  // Ensure Supabase Auth account exists using synthetic email (never phone number!)
  const authEmail = bdmCodeToAuthEmail(bdmCode);
  let internalPassword: string;
  try {
    internalPassword = deriveBdmInternalPassword(bdmCode, getBdmAuthSecret());
  } catch {
    return NextResponse.json({ error: 'Server auth secret is not configured' }, { status: 503 });
  }

  let authUserId = user.auth_user_id;
  if (!authUserId) {
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: authEmail,
      password: internalPassword,
      email_confirm: true,
      app_metadata: { role: 'bdm', bdm_code: bdmCode },
    });

    if (createErr || !created.user) {
      return NextResponse.json(
        { error: 'Unable to initialize BDM login session. Ask manager to reset your PIN.' },
        { status: 500 }
      );
    }

    authUserId = created.user.id;
    await admin.from('users').update({ auth_user_id: authUserId }).eq('id', user.id);
  } else {
    // Keep internal auth password synced with server secret (never derived from phone or PIN)
    await admin.auth.admin.updateUserById(authUserId, { password: internalPassword });
  }

  // Mint real Supabase Auth session so Postgres RLS (auth.uid()) works natively; cookies persist 30 days
  const supabase = await createSupabaseServerClient();
  const { error: signInErr } = await supabase.auth.signInWithPassword({
    email: authEmail,
    password: internalPassword,
  });

  if (signInErr) {
    return NextResponse.json({ error: 'Failed to create login session' }, { status: 500 });
  }

  // Reset rate limit counter for this BDM code + IP after successful login
  await admin
    .from('pin_login_attempts')
    .delete()
    .eq('bdm_code', bdmCode)
    .in('client_ip', [clientIp, GLOBAL_IP_BUCKET]);

  return NextResponse.json({ ok: true, redirectTo: '/bdm' });
}
