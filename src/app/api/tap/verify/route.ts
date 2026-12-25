import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateBdmAccess } from '@/lib/auth-guards';
import { getSdmServerKeysFromEnv } from '@/lib/ntag424';
import { getCurrentAppUser } from '@/lib/session';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { verifyAndProcessTap } from '@/lib/tap-processor';
import { createSupabaseTapRepository } from '@/lib/tap-repository';

const bodySchema = z.object({
  piccData: z.string().min(1),
  cmac: z.string().min(1),
  expectedOutletId: z.string().uuid().nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
});

export async function POST(request: NextRequest) {
  const actor = await getCurrentAppUser();
  const access = evaluateBdmAccess(actor);
  if (!access.allowed || !actor) {
    return NextResponse.json(
      { error: access.reason === 'unauthenticated' ? 'Sign in as a BDM first' : 'BDM access required' },
      { status: access.reason === 'unauthenticated' ? 401 : 403 }
    );
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Missing or invalid tag parameters' }, { status: 400 });
  }

  const hasCoords =
    typeof parsed.data.lat === 'number' && typeof parsed.data.lng === 'number';
  const gps = hasCoords ? { lat: parsed.data.lat!, lng: parsed.data.lng! } : null;

  let admin: ReturnType<typeof createSupabaseAdminClient>;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return NextResponse.json({ error: 'Supabase not configured in .env.local' }, { status: 503 });
  }

  const result = await verifyAndProcessTap({
    piccDataHex: parsed.data.piccData,
    cmacHex: parsed.data.cmac,
    keys: getSdmServerKeysFromEnv(),
    bdmId: actor.id,
    expectedOutletId: parsed.data.expectedOutletId ?? null,
    gps,
    isSimulated: false,
    repo: createSupabaseTapRepository(admin),
  });

  return NextResponse.json(result, { status: result.status });
}
