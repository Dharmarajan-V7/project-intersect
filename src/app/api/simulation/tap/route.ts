import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateBdmAccess } from '@/lib/auth-guards';
import { validateVisitChecklistCompletion } from '@/lib/checklists';
import { isSimulatedVisit, isSimulationModeEnabled } from '@/lib/simulation-guard';
import { getCurrentAppUser } from '@/lib/session';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseTapRepository } from '@/lib/tap-repository';
import {
  classifyEndedVisit,
  DEFAULT_VISIT_THRESHOLDS,
} from '@/lib/visit-rules';

const simTapSchema = z.object({
  outletId: z.string().uuid(),
  mode: z.enum(['start', 'end']),
});

export async function POST(request: NextRequest) {
  // 1. Strict server-side SIMULATION_MODE flag — when off, reject EVERY simulated tap
  if (!isSimulationModeEnabled()) {
    return NextResponse.json(
      { error: 'Simulation mode is disabled on this server.' },
      { status: 403 }
    );
  }

  // 2. Must be signed in as an active BDM (BDM001..BDM012)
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

  const parsed = simTapSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid simulation tap request' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  const repo = createSupabaseTapRepository(admin);

  // 3. Enforce strict BDM outlet ownership — never allows tapping another BDM's outlet
  const { data: outlet } = await admin
    .from('outlets')
    .select('id, outlet_code, outlet_type, assigned_bdm_id')
    .eq('id', parsed.data.outletId)
    .maybeSingle();

  if (!outlet || outlet.assigned_bdm_id !== actor.id) {
    await repo.logTapEvent({
      bdmId: actor.id,
      expectedOutletId: parsed.data.outletId,
      matchedTagId: null,
      matchedOutletId: outlet?.id ?? null,
      visitId: null,
      uidHex: null,
      readCounter: null,
      outcome: 'rejected',
      rejectReason: 'not_your_outlet',
      gps: null,
      distanceM: null,
      isSimulated: true,
    });
    return NextResponse.json(
      { error: 'This outlet is not assigned to your account.' },
      { status: 403 }
    );
  }

  // 4. Inspect open visit state (one open visit per BDM + outlet)
  const { data: openVisit } = await admin
    .from('visits')
    .select('id, started_at, checkin_method, visit_outcome, review_reasons')
    .eq('bdm_id', actor.id)
    .eq('outlet_id', outlet.id)
    .eq('status', 'in_progress')
    .is('ended_at', null)
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (parsed.data.mode === 'start') {
    if (openVisit) {
      return NextResponse.json(
        { error: 'A visit is already in progress. Complete all 5 checklist items, then tap Simulate end tap.' },
        { status: 409 }
      );
    }

    // Server sets started_at and visit_date_ist automatically; never accepts client timestamps.
    // Never modifies outlets or monthly_billing.
    const { data: created, error: insErr } = await admin
      .from('visits')
      .insert({
        bdm_id: actor.id,
        outlet_id: outlet.id,
        checkin_method: 'manual_override',
        verification_state: 'in_progress',
        visit_outcome: 'met',
        review_reasons: ['simulated'],
        notes: 'SIMULATED',
      })
      .select('id, started_at')
      .single();

    if (insErr || !created) {
      return NextResponse.json(
        { error: insErr?.message ?? 'Failed to start simulated visit' },
        { status: 500 }
      );
    }

    await repo.logTapEvent({
      bdmId: actor.id,
      expectedOutletId: outlet.id,
      matchedTagId: null,
      matchedOutletId: outlet.id,
      visitId: created.id,
      uidHex: null,
      readCounter: null,
      outcome: 'started',
      rejectReason: null,
      gps: null,
      distanceM: null,
      isSimulated: true,
    });

    return NextResponse.json({
      ok: true,
      action: 'started',
      visitId: created.id,
      outletId: outlet.id,
      outletCode: outlet.outlet_code,
      startedAt: created.started_at,
      isSimulated: true,
      label: 'SIMULATED',
    });
  }

  // mode === 'end'
  if (!openVisit) {
    return NextResponse.json(
      { error: 'No open visit to end. Tap Simulate start tap first.' },
      { status: 409 }
    );
  }
  if (!isSimulatedVisit(openVisit)) {
    return NextResponse.json(
      { error: 'Cannot end a real NFC visit with a simulated tap.' },
      { status: 403 }
    );
  }

  // 5. Enforce all 5 required checklist items before closing (follow-up details are optional)
  const checklistItems = await repo.getChecklistItemsForType(outlet.outlet_type ?? 'General Trade');
  const answersByOrder = repo.getChecklistAnswersByOrder
    ? await repo.getChecklistAnswersByOrder(openVisit.id)
    : {};
  const completion = validateVisitChecklistCompletion(checklistItems, answersByOrder);
  const missingItems = completion.missingItems;

  if (missingItems.length > 0) {
    const labels = missingItems.map((m) => `Item ${m.item_order} (${m.prompt})`).join(', ');
    await repo.logTapEvent({
      bdmId: actor.id,
      expectedOutletId: outlet.id,
      matchedTagId: null,
      matchedOutletId: outlet.id,
      visitId: openVisit.id,
      uidHex: null,
      readCounter: null,
      outcome: 'rejected',
      rejectReason: `checklist_incomplete:${missingItems.map((m) => m.item_order).join(',')}`,
      gps: null,
      distanceM: null,
      isSimulated: true,
    });
    return NextResponse.json(
      {
        action: 'checklist_incomplete',
        visitId: openVisit.id,
        outletId: outlet.id,
        error: `Cannot end visit yet. Answer: ${labels}. Then tap Simulate end tap again.`,
        missingItems,
      },
      { status: 422 }
    );
  }

  // 6. Enforce minimum visit duration using server timestamps (DB sets ended_at and duration_seconds)
  const thresholds = (await repo.getThresholds()) ?? DEFAULT_VISIT_THRESHOLDS;
  const elapsedSeconds = Math.max(
    0,
    Math.floor((Date.now() - new Date(openVisit.started_at).getTime()) / 1000)
  );
  const classification = classifyEndedVisit({
    twoGenuineSameTagTaps: true,
    durationSeconds: elapsedSeconds,
    startDistanceMeters: null,
    endDistanceMeters: null,
    checklistComplete: true,
    savedOffline: false,
    visitOutcome: 'met',
    thresholds,
    skipGpsCheck: true, // Skip GPS check for SIMULATED visits only; real visits keep GPS check
  });

  const reasons = Array.from(new Set(['simulated', ...classification.reviewReasons]));

  // Simulated visits >= minVisitSeconds with all 5 checklist items answered are marked 'valid'.
  // Under minVisitSeconds stays 'needs_review'. They remain tagged 'simulated' in review_reasons
  // so real totals exclude them whenever SIMULATION_MODE is off.
  const finalState = classification.verificationState;

  const { data: closed, error: closeErr } = await admin
    .from('visits')
    .update({
      status: 'completed',
      verification_state: finalState,
      review_reasons: reasons,
    })
    .eq('id', openVisit.id)
    .select('ended_at, duration_seconds')
    .single();

  if (closeErr || !closed) {
    return NextResponse.json(
      { error: closeErr?.message ?? 'Failed to close simulated visit' },
      { status: 500 }
    );
  }

  await repo.logTapEvent({
    bdmId: actor.id,
    expectedOutletId: outlet.id,
    matchedTagId: null,
    matchedOutletId: outlet.id,
    visitId: openVisit.id,
    uidHex: null,
    readCounter: null,
    outcome: classification.verificationState === 'valid' ? 'ended_valid' : 'ended_review',
    rejectReason: null,
    gps: null,
    distanceM: null,
    isSimulated: true,
  });

  return NextResponse.json({
    ok: true,
    action: 'ended',
    visitId: openVisit.id,
    outletId: outlet.id,
    outletCode: outlet.outlet_code,
    verificationState: finalState,
    reviewReasons: reasons,
    durationSeconds: closed.duration_seconds,
    endedAt: closed.ended_at,
    isSimulated: true,
    label: 'SIMULATED',
  });
}
