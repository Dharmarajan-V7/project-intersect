import { NextResponse, type NextRequest } from 'next/server';
import { evaluateManagerAccess } from '@/lib/auth-guards';
import { getCurrentAppUser } from '@/lib/session';
import { parseRfc4180Csv } from '@/lib/stage4-helpers';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

export async function POST(request: NextRequest) {
  const actor = await getCurrentAppUser();
  const access = evaluateManagerAccess(actor);
  if (!access.allowed || !actor) {
    return NextResponse.json(
      { error: access.reason === 'unauthenticated' ? 'Authentication required' : 'Manager access required' },
      { status: access.reason === 'unauthenticated' ? 401 : 403 }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Upload a CSV file' }, { status: 400 });
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Missing CSV file' }, { status: 400 });
  }

  const lines = parseRfc4180Csv(await file.text());
  if (lines.length < 2) {
    return NextResponse.json({ error: 'CSV must contain a header row and at least one data row' }, { status: 400 });
  }

  const headers = lines[0].map((h) => h.toLowerCase());
  const codeIdx = headers.findIndex((h) => h === 'outlet code' || h === 'outlet_code');
  const monthIdx = headers.findIndex((h) => h === 'month' || h === 'billing_month');
  const unitsIdx = headers.findIndex((h) => h === 'units');
  const valueIdx = headers.findIndex((h) => h === 'value' || h === 'value_inr');

  if (codeIdx === -1 || monthIdx === -1 || unitsIdx === -1 || valueIdx === -1) {
    return NextResponse.json(
      { error: 'CSV headers must include: Outlet Code, Month, Units, Value' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: outlets } = await admin.from('outlets').select('id, outlet_code');
  const idByCode = new Map((outlets ?? []).map((o) => [o.outlet_code.toUpperCase(), o.id]));

  const upserts: { outlet_id: string; billing_month: string; units: number; value_inr: number }[] = [];
  const skipped: { line: number; reason: string; raw: string[] }[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i];
    const code = (cols[codeIdx] ?? '').toUpperCase();
    const month = cols[monthIdx] ?? '';
    const units = Number(cols[unitsIdx]);
    const value = Number(cols[valueIdx]);

    const outletId = idByCode.get(code);
    if (!outletId) {
      skipped.push({ line: i + 1, reason: `Unknown outlet code: ${code}`, raw: cols });
      continue;
    }
    if (!/^\d{4}-\d{2}(-\d{2})?$/.test(month)) {
      skipped.push({ line: i + 1, reason: `Invalid month: ${month}`, raw: cols });
      continue;
    }
    if (!Number.isInteger(units) || units < 0 || Number.isNaN(value) || value < 0) {
      skipped.push({ line: i + 1, reason: 'Invalid units or value', raw: cols });
      continue;
    }

    upserts.push({
      outlet_id: outletId,
      billing_month: `${month.slice(0, 7)}-01`,
      units,
      value_inr: value,
    });
  }

  if (upserts.length > 0) {
    for (let i = 0; i < upserts.length; i += 500) {
      const { error } = await admin
        .from('monthly_billing')
        .upsert(upserts.slice(i, i + 500), { onConflict: 'outlet_id,billing_month' });
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
    }
  }

  return NextResponse.json({ ok: true, importedCount: upserts.length, skipped });
}
