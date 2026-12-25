import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { isDevTapSimulatorEnabled } from '@/lib/dev-guard';
import { getSdmServerKeysFromEnv, signSimulatedSdmTap } from '@/lib/ntag424';
import { getCurrentAppUser } from '@/lib/session';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { verifyAndProcessTap } from '@/lib/tap-processor';
import { createSupabaseTapRepository } from '@/lib/tap-repository';

const simSchema = z.object({
  uidHex: z.string().regex(/^[0-9a-fA-F]{14}$/),
  readCounter: z.number().int().min(0).max(0xffffff),
  expectedOutletId: z.string().uuid().nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  tamperSignature: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  // Hard production lock — ignores all env flags
  if (!isDevTapSimulatorEnabled()) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const actor = await getCurrentAppUser();
  if (!actor) {
    return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const parsed = simSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid simulation parameters' }, { status: 400 });
  }

  const keys = getSdmServerKeysFromEnv();
  if (!keys) {
    return NextResponse.json(
      { error: 'Set SDM_META_READ_KEY and SDM_FILE_READ_KEY (32 hex chars each) in .env.local' },
      { status: 503 }
    );
  }

  const signed = signSimulatedSdmTap({
    uidHex: parsed.data.uidHex,
    readCounter: parsed.data.readCounter,
    keys,
  });

  const cmacHex = parsed.data.tamperSignature
    ? signed.cmacHex.replace(/^./, (c) => (c === '0' ? 'F' : '0'))
    : signed.cmacHex;

  const gps =
    typeof parsed.data.lat === 'number' && typeof parsed.data.lng === 'number'
      ? { lat: parsed.data.lat, lng: parsed.data.lng }
      : null;

  const admin = createSupabaseAdminClient();
  const result = await verifyAndProcessTap({
    piccDataHex: signed.piccDataHex,
    cmacHex,
    keys,
    bdmId: actor.id,
    expectedOutletId: parsed.data.expectedOutletId ?? null,
    gps,
    isSimulated: true,
    repo: createSupabaseTapRepository(admin),
  });

  return NextResponse.json(
    {
      simulatedUrl: `/tap?picc_data=${signed.piccDataHex}&cmac=${cmacHex}`,
      result,
    },
    { status: result.status }
  );
}
