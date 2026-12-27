import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateManagerAccess } from '@/lib/auth-guards';
import { getCurrentAppUser } from '@/lib/session';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const settingsSchema = z.object({
  minVisitSeconds: z.number().int().min(10).max(7200),
  maxDistanceMeters: z.number().int().min(10).max(5000),
});

export async function PUT(request: NextRequest) {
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

  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid threshold values' },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from('app_settings')
    .update({
      min_visit_seconds: parsed.data.minVisitSeconds,
      max_distance_meters: parsed.data.maxDistanceMeters,
      updated_by: actor.id,
      updated_at: new Date().toISOString(),
    })
    .eq('id', 1);

  if (error) {
    return NextResponse.json({ error: `Failed to save settings: ${error.message}` }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
