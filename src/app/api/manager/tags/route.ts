import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateManagerAccess } from '@/lib/auth-guards';
import { getCurrentAppUser } from '@/lib/session';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const linkTagSchema = z.object({
  outletId: z.string().uuid(),
  tagCode: z.string().trim().min(2).max(60),
  uidHex: z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{14}$/, 'UID must be 14 hex characters (7-byte NTAG 424 DNA UID)'),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  notes: z.string().max(300).optional(),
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

  const parsed = linkTagSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid tag details' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const uidHex = parsed.data.uidHex.toUpperCase();
  const hasGps = typeof parsed.data.lat === 'number' && typeof parsed.data.lng === 'number';
  const tokenHash = crypto
    .createHash('sha256')
    .update(`ntag424:${uidHex}:${Date.now()}`)
    .digest('hex');

  // Revoke any existing active tag on this outlet before activating the new one
  await admin
    .from('nfc_tags')
    .update({ is_active: false, revoked_at: new Date().toISOString() })
    .eq('outlet_id', parsed.data.outletId)
    .eq('is_active', true);

  const { data: tag, error } = await admin
    .from('nfc_tags')
    .insert({
      tag_code: parsed.data.tagCode,
      token_hash: tokenHash,
      uid_hex: uidHex,
      outlet_id: parsed.data.outletId,
      is_active: true,
      assigned_by: actor.id,
      last_read_counter: -1,
      installed_lat: hasGps ? parsed.data.lat : null,
      installed_lng: hasGps ? parsed.data.lng : null,
      installed_at: hasGps ? new Date().toISOString() : null,
      notes: parsed.data.notes?.trim() || null,
    })
    .select('id, tag_code, uid_hex, outlet_id, installed_lat, installed_lng')
    .single();

  if (error) {
    return NextResponse.json({ error: `Failed to link tag: ${error.message}` }, { status: 400 });
  }

  // Also backfill outlet coordinates if captured during install and outlet lacked them
  if (hasGps) {
    await admin
      .from('outlets')
      .update({ latitude: parsed.data.lat, longitude: parsed.data.lng })
      .eq('id', parsed.data.outletId)
      .is('latitude', null);
  }

  return NextResponse.json({ ok: true, tag });
}
