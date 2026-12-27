import { NextResponse, type NextRequest } from 'next/server';
import { evaluateManagerAccess } from '@/lib/auth-guards';
import { getCurrentAppUser } from '@/lib/session';
import { isSimulatedVisit } from '@/lib/simulation-guard';
import { buildCsv } from '@/lib/stage4-helpers';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  const actor = await getCurrentAppUser();
  const access = evaluateManagerAccess(actor);
  if (!access.allowed) {
    return NextResponse.json(
      { error: access.reason === 'unauthenticated' ? 'Authentication required' : 'Manager access required' },
      { status: access.reason === 'unauthenticated' ? 401 : 403 }
    );
  }

  const type = request.nextUrl.searchParams.get('type') ?? 'outlets';
  const supabase = await createSupabaseServerClient();
  let csv = '';

  // Exclude demo BDMs, demo outlets, and ALL simulated visits (plus linked actions/collections/orders)
  const [demoOutletsRes, demoBdmsRes, simVisitsRes] = await Promise.all([
    supabase.from('outlets').select('id').eq('is_demo', true),
    supabase.from('users').select('id').eq('is_demo', true),
    supabase
      .from('visits')
      .select('id, checkin_method, visit_outcome, review_reasons')
      .eq('checkin_method', 'manual_override')
      .eq('visit_outcome', 'met')
      .contains('review_reasons', ['simulated']),
  ]);
  const demoOutletIds = new Set((demoOutletsRes.data ?? []).map((o) => o.id));
  const demoBdmIds = new Set((demoBdmsRes.data ?? []).map((u) => u.id));
  const simulatedVisitIds = new Set(
    (simVisitsRes.data ?? []).filter(isSimulatedVisit).map((v) => v.id)
  );

  if (type === 'outlets') {
    const { data } = await supabase
      .from('outlets')
      .select('outlet_code, outlet_name, outlet_type, territory, owner_name, phone, credit_term, credit_days, status, possible_duplicate, duplicate_resolution')
      .eq('is_demo', false)
      .order('outlet_code');
    csv = buildCsv(
      ['Outlet Code', 'Outlet Name', 'Type', 'Territory', 'Owner', 'Phone', 'Credit Term', 'Credit Days', 'Status', 'Possible Duplicate', 'Resolution'],
      (data ?? []).map((o) => [
        o.outlet_code, o.outlet_name, o.outlet_type, o.territory, o.owner_name,
        o.phone, o.credit_term, o.credit_days, o.status, o.possible_duplicate, o.duplicate_resolution,
      ])
    );
  } else if (type === 'visits') {
    const { data } = await supabase
      .from('visits')
      .select('id, bdm_id, outlet_id, visit_date_ist, started_at, ended_at, duration_seconds, checkin_method, verification_state, visit_outcome, review_reasons, review_note')
      .eq('is_demo', false)
      .order('started_at', { ascending: false })
      .limit(5000);
    const realVisits = (data ?? []).filter((v) => !isSimulatedVisit(v));
    csv = buildCsv(
      ['Visit ID', 'BDM ID', 'Outlet ID', 'Date (IST)', 'Started At', 'Ended At', 'Duration (s)', 'Verification', 'Outcome', 'Review Reasons', 'Review Note'],
      realVisits.map((v) => [
        v.id, v.bdm_id, v.outlet_id, v.visit_date_ist, v.started_at, v.ended_at,
        v.duration_seconds, v.verification_state, v.visit_outcome,
        Array.isArray(v.review_reasons) ? v.review_reasons.join('; ') : '',
        v.review_note,
      ])
    );
  } else if (type === 'actions') {
    const { data } = await supabase
      .from('actions')
      .select('id, visit_id, outlet_id, assigned_bdm_id, owner_party, title, due_date, priority, status')
      .order('due_date', { ascending: true });
    const realActions = (data ?? []).filter(
      (a) =>
        !demoOutletIds.has(a.outlet_id) &&
        !demoBdmIds.has(a.assigned_bdm_id) &&
        (!a.visit_id || !simulatedVisitIds.has(a.visit_id))
    );
    csv = buildCsv(
      ['Action ID', 'Outlet ID', 'BDM ID', 'Owner Party', 'Title', 'Due Date', 'Priority', 'Status'],
      realActions.map((a) => [a.id, a.outlet_id, a.assigned_bdm_id, a.owner_party, a.title, a.due_date, a.priority, a.status])
    );
  } else if (type === 'collections') {
    const { data } = await supabase
      .from('collections')
      .select('id, visit_id, outlet_id, bdm_id, collected_date_ist, amount_inr, payment_mode, reference_no, status')
      .order('collected_date_ist', { ascending: false });
    const realCollections = (data ?? []).filter(
      (c) =>
        !demoOutletIds.has(c.outlet_id) &&
        !demoBdmIds.has(c.bdm_id) &&
        (!c.visit_id || !simulatedVisitIds.has(c.visit_id))
    );
    csv = buildCsv(
      ['Collection ID', 'Outlet ID', 'BDM ID', 'Date (IST)', 'Amount (INR)', 'Mode', 'Reference', 'Status'],
      realCollections.map((c) => [c.id, c.outlet_id, c.bdm_id, c.collected_date_ist, c.amount_inr, c.payment_mode, c.reference_no, c.status])
    );
  } else if (type === 'orders') {
    const { data } = await supabase
      .from('orders')
      .select('id, visit_id, outlet_id, bdm_id, ordered_date_ist, units, total_value_inr, status, notes')
      .order('ordered_date_ist', { ascending: false });
    const realOrders = (data ?? []).filter(
      (o) =>
        !demoOutletIds.has(o.outlet_id) &&
        !demoBdmIds.has(o.bdm_id) &&
        (!o.visit_id || !simulatedVisitIds.has(o.visit_id))
    );
    csv = buildCsv(
      ['Order ID', 'Outlet ID', 'BDM ID', 'Date (IST)', 'Units', 'Value (INR)', 'Status', 'Notes'],
      realOrders.map((o) => [o.id, o.outlet_id, o.bdm_id, o.ordered_date_ist, o.units, o.total_value_inr, o.status, o.notes])
    );
  } else {
    return NextResponse.json({ error: 'Unknown export type' }, { status: 400 });
  }

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${type}.csv"`,
    },
  });
}
