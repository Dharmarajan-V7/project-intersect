import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateBdmAccess } from '@/lib/auth-guards';
import { getCurrentAppUser } from '@/lib/session';
import { hasValidImageMagicBytes } from '@/lib/stage4-helpers';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const schema = z.object({
  outletId: z.string().uuid(),
  reason: z.enum(['shop_closed', 'owner_not_available', 'damaged_tag']),
  notes: z.string().max(400).optional(),
  photoDataUrl: z.string().startsWith('data:image/').max(6_000_000),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  savedOffline: z.boolean().optional(),
  clientTempId: z.string().max(100).optional(),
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

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Reason and photo are required' },
      { status: 400 }
    );
  }

  let admin: ReturnType<typeof createSupabaseAdminClient>;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return NextResponse.json({ error: 'Supabase not configured in .env.local' }, { status: 503 });
  }

  // Enforce BDM outlet ownership
  const { data: outlet } = await admin
    .from('outlets')
    .select('id, assigned_bdm_id')
    .eq('id', parsed.data.outletId)
    .maybeSingle();

  if (!outlet || outlet.assigned_bdm_id !== actor.id) {
    return NextResponse.json({ error: 'Outlet not assigned to your account' }, { status: 403 });
  }

  // Deduplicate offline retries scoped strictly to THIS BDM (no cross-BDM UUID leak)
  if (parsed.data.clientTempId) {
    const { data: existing } = await admin
      .from('visits')
      .select('id')
      .eq('client_temp_id', parsed.data.clientTempId)
      .eq('bdm_id', actor.id)
      .maybeSingle();
    if (existing) {
      return NextResponse.json({ ok: true, visitId: existing.id, deduplicated: true });
    }
  }

  // Decode, verify real image magic bytes, and require successful upload
  const match = parsed.data.photoDataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i);
  if (!match) {
    return NextResponse.json({ error: 'Only JPEG, PNG, or WebP photos are allowed' }, { status: 400 });
  }
  const contentType = match[1].toLowerCase().replace('image/jpg', 'image/jpeg');
  const ext = contentType.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
  const buf = Buffer.from(match[2], 'base64');
  if (!hasValidImageMagicBytes(buf)) {
    return NextResponse.json({ error: 'Uploaded file is not a valid image' }, { status: 400 });
  }
  const targetPath = `could-not-meet/${actor.id}/${Date.now()}-${parsed.data.outletId}.${ext}`;

  const { error: uploadErr } = await admin.storage
    .from('visit-photos')
    .upload(targetPath, buf, { contentType, upsert: false });

  if (uploadErr) {
    return NextResponse.json(
      { error: 'Photo upload failed — please retry so the report includes evidence.' },
      { status: 500 }
    );
  }
  const photoPath = targetPath;

  const reasons = ['could_not_meet', parsed.data.reason];
  if (parsed.data.savedOffline) reasons.push('saved_offline');

  const hasCoords =
    typeof parsed.data.lat === 'number' && typeof parsed.data.lng === 'number';

  // Insert and close as needs_review (never counts as completed/valid)
  const { data: inserted, error: insertErr } = await admin
    .from('visits')
    .insert({
      bdm_id: actor.id,
      outlet_id: outlet.id,
      checkin_method: 'manual_override',
      visit_outcome: 'could_not_meet',
      could_not_meet_reason: parsed.data.reason,
      photo_path: photoPath,
      notes: parsed.data.notes?.trim() || null,
      checkin_lat: hasCoords ? parsed.data.lat : null,
      checkin_lng: hasCoords ? parsed.data.lng : null,
      verification_state: 'needs_review',
      review_reasons: reasons,
      saved_offline: Boolean(parsed.data.savedOffline),
      synced_at: parsed.data.savedOffline ? new Date().toISOString() : null,
      client_temp_id: parsed.data.clientTempId ?? null,
    })
    .select('id')
    .single();

  if (insertErr || !inserted) {
    return NextResponse.json({ error: 'Failed to save report' }, { status: 500 });
  }

  await admin
    .from('visits')
    .update({ status: 'completed', verification_state: 'needs_review', review_reasons: reasons })
    .eq('id', inserted.id);

  return NextResponse.json({
    ok: true,
    visitId: inserted.id,
    verificationState: 'needs_review',
    countsAsCompleted: false,
  });
}
