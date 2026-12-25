import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateManagerAccess } from '@/lib/auth-guards';
import { getCurrentAppUser } from '@/lib/session';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const reviewSchema = z.object({
  visitId: z.string().uuid(),
  decision: z.enum(['approve', 'reject']),
  reason: z.string().trim().min(3, 'Enter a reason for approving or rejecting').max(300),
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

  const parsed = reviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid review' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  const newState = parsed.data.decision === 'approve' ? 'valid' : 'rejected';

  const { data: visit } = await admin
    .from('visits')
    .select('id, review_reasons')
    .eq('id', parsed.data.visitId)
    .maybeSingle();

  if (!visit) {
    return NextResponse.json({ error: 'Visit not found' }, { status: 404 });
  }

  const updatedReasons = Array.isArray(visit.review_reasons) ? [...visit.review_reasons] : [];
  updatedReasons.push(`manager_${parsed.data.decision}: ${parsed.data.reason}`);

  const { error } = await admin
    .from('visits')
    .update({
      verification_state: newState,
      reviewed_by: actor.id,
      reviewed_at: new Date().toISOString(),
      review_note: parsed.data.reason,
      review_reasons: updatedReasons,
    })
    .eq('id', visit.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, verificationState: newState });
}
