import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateManagerAccess } from '@/lib/auth-guards';
import { getTodayIST } from '@/lib/format';
import { computeOutletBalance } from '@/lib/outstanding';
import { getCurrentAppUser } from '@/lib/session';
import { isSimulatedVisit } from '@/lib/simulation-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const schema = z.object({
  outletId: z.string().uuid(),
  openingInr: z.number().min(0, 'Amount cannot be negative').nullable(),
});

export async function PUT(request: NextRequest) {
  const actor = await getCurrentAppUser();
  const access = evaluateManagerAccess(actor);
  if (!access.allowed || !actor) {
    return NextResponse.json(
      {
        error:
          access.reason === 'unauthenticated'
            ? 'Authentication required'
            : 'Manager access required',
      },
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
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid outstanding amount' },
      { status: 400 }
    );
  }

  const { outletId, openingInr } = parsed.data;
  const clearing = openingInr === null;

  const admin = createSupabaseAdminClient();
  const { data: existing, error: fetchErr } = await admin
    .from('outlets')
    .select('id, outlet_code, outstanding_opening_inr, outstanding_as_of_date, outstanding_updated_at')
    .eq('id', outletId)
    .maybeSingle();

  if (fetchErr) {
    return NextResponse.json({ error: fetchErr.message }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: 'Outlet not found' }, { status: 404 });
  }

  const nextOpening = clearing ? null : Math.round((openingInr! + Number.EPSILON) * 100) / 100;
  // Server records exact save timestamp automatically. Set internal date column to satisfy
  // the existing outlets_outstanding_pair CHECK constraint without exposing As Of Date in UI.
  const nowIso = new Date().toISOString();
  const internalDate = clearing ? null : getTodayIST();

  const { error: updateErr } = await admin
    .from('outlets')
    .update({
      outstanding_opening_inr: nextOpening,
      outstanding_as_of_date: internalDate,
      outstanding_updated_at: clearing ? null : nowIso,
      outstanding_updated_by: clearing ? null : actor.id,
    })
    .eq('id', outletId);

  if (updateErr) {
    return NextResponse.json({ error: updateErr.message }, { status: 500 });
  }

  // Always preserve previous entry in outlet_change_history
  await admin.from('outlet_change_history').insert({
    outlet_id: outletId,
    change_type: 'field_update',
    before_data: {
      outstanding_opening_inr: existing.outstanding_opening_inr,
      outstanding_updated_at: existing.outstanding_updated_at,
      outstanding_as_of_date: existing.outstanding_as_of_date,
    },
    after_data: {
      outstanding_opening_inr: nextOpening,
      outstanding_updated_at: clearing ? null : nowIso,
    },
    reason: clearing
      ? 'Manager cleared outstanding balance'
      : 'Manager updated outstanding balance',
    changed_by: actor.id,
  });

  const [collectionsRes, simVisitsRes] = await Promise.all([
    admin
      .from('collections')
      .select('id, visit_id, amount_inr, collected_date_ist, collected_at, status')
      .eq('outlet_id', outletId),
    admin
      .from('visits')
      .select('id, checkin_method, visit_outcome, review_reasons')
      .eq('outlet_id', outletId)
      .eq('checkin_method', 'manual_override')
      .eq('visit_outcome', 'met')
      .contains('review_reasons', ['simulated']),
  ]);

  const simVisitIds = new Set(
    (simVisitsRes.data ?? []).filter(isSimulatedVisit).map((v) => v.id)
  );
  const balance = computeOutletBalance({
    openingInr: nextOpening,
    updatedAt: clearing ? null : nowIso,
    asOfDate: internalDate,
    collections: collectionsRes.data ?? [],
    simulatedVisitIds: simVisitIds,
  });

  return NextResponse.json({ ok: true, balance });
}
