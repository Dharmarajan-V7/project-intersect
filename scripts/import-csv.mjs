/**
 * Repeatable CSV-to-Supabase import script.
 * Reads directly from /data without modifying source CSVs or writing cleaned CSV copies.
 *
 * Usage:
 *   node scripts/import-csv.mjs --dry-run   (default: validate, clean in memory, print report)
 *   node scripts/import-csv.mjs --apply     (upsert into Supabase using .env.local credentials)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildImportPayload } from './cleaners.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const BATCH_SIZE = 500;

function loadDotEnvLocal() {
  const envPath = path.join(ROOT_DIR, '.env.local');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

async function upsertBatch({ supabaseUrl, serviceKey, table, onConflict, rows }) {
  if (rows.length === 0) return [];
  const url = `${supabaseUrl.replace(/\/$/, '')}/rest/v1/${table}?on_conflict=${encodeURIComponent(onConflict)}`;
  const results = [];

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const chunk = rows.slice(i, i + BATCH_SIZE);
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=representation',
      },
      body: JSON.stringify(chunk),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Upsert failed for ${table} (rows ${i + 1}-${i + chunk.length}): HTTP ${res.status} - ${body}`);
    }

    const json = await res.json();
    results.push(...json);
  }

  return results;
}

function printReport(payload) {
  console.log('\n=== IMPORT SUMMARY ===');
  console.log(payload.summary.counts);
  console.log('\n=== CREDIT TERM BREAKDOWN (COD vs 0 vs unknown kept distinct) ===');
  console.log(payload.summary.creditTerms);
  console.log('\n=== COUNTS PER TERRITORY ===');
  console.table(payload.summary.territoryBreakdown);

  console.log('\n=== DATA QUALITY ANOMALIES ===');
  console.log({
    bdm_missing_or_invalid_phone: payload.anomalies.bdmMissingOrInvalidPhone.length,
    outlet_blank_names: payload.anomalies.outletBlankNames.length,
    outlet_trimmed_names: payload.anomalies.outletTrimmedNames.length,
    outlet_missing_coords: payload.anomalies.outletMissingCoords.length,
    outlet_invalid_coords: payload.anomalies.outletInvalidCoords.length,
    outlet_invalid_phone: payload.anomalies.outletInvalidPhone.length,
    outlet_invalid_date: payload.anomalies.outletInvalidDate.length,
    outlet_unknown_status: payload.anomalies.outletUnknownStatus.length,
    outlet_unknown_credit: payload.anomalies.outletUnknownCredit.length,
    billing_zero_rows: payload.anomalies.billingZeroRows.length,
    billing_invalid_rows: payload.anomalies.billingInvalidRows.length,
    visit_blank_outlet_name: payload.anomalies.visitBlankOutletName.length,
    visit_blank_check_in: payload.anomalies.visitBlankCheckIn.length,
    visit_invalid_check_in: payload.anomalies.visitInvalidCheckIn.length,
    visit_invalid_date: payload.anomalies.visitInvalidDate.length,
    visit_invalid_duration: payload.anomalies.visitInvalidDuration.length,
    visit_unknown_purpose: payload.anomalies.visitUnknownPurpose.length,
    visit_territory_mismatch: payload.anomalies.visitTerritoryMismatchCount,
    visit_suspicious_time: payload.anomalies.visitSuspiciousTimeCount,
    visit_duplicate_same_day_outlet_rows: payload.anomalies.visitDuplicateSameDayOutletCount,
    visit_overlapping_checkin_rows: payload.anomalies.visitOverlappingCheckInCount,
  });

  console.log('\n=== UNMAPPED ROWS ===');
  const totalUnmapped =
    payload.unmappedRows.bdms.length +
    payload.unmappedRows.outlets.length +
    payload.unmappedRows.billing.length +
    payload.unmappedRows.visits.length;

  if (totalUnmapped === 0) {
    console.log('None (0 unmapped rows across all 4 CSV files).');
  } else {
    for (const [key, list] of Object.entries(payload.unmappedRows)) {
      if (list.length > 0) {
        console.log(`\nUnmapped ${key} (${list.length}):`);
        for (const item of list) {
          console.log(JSON.stringify(item));
        }
      }
    }
  }
}

async function main() {
  loadDotEnvLocal();
  const apply = process.argv.includes('--apply');

  const payload = buildImportPayload({
    bdmsCsv: fs.readFileSync(path.join(DATA_DIR, 'bdms.csv'), 'utf8'),
    outletsCsv: fs.readFileSync(path.join(DATA_DIR, 'outlets.csv'), 'utf8'),
    billingCsv: fs.readFileSync(path.join(DATA_DIR, 'billing-monthly.csv'), 'utf8'),
    visitsCsv: fs.readFileSync(path.join(DATA_DIR, 'visit-log.csv'), 'utf8'),
  });

  printReport(payload);

  if (!apply) {
    console.log('\nDry run complete. No database writes performed and no CSV files were created or modified.');
    console.log('To load into Supabase after configuring .env.local, run: node scripts/import-csv.mjs --apply');
    return;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceKey) {
    console.error('\nERROR: Missing NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) or SUPABASE_SERVICE_ROLE_KEY in .env.local / environment.');
    process.exit(1);
  }

  console.log('\nApplying idempotent upserts to Supabase...');

  // 1. Upsert BDMs (do not touch auth_user_id or is_active on re-import)
  const insertedUsers = await upsertBatch({
    supabaseUrl,
    serviceKey,
    table: 'users',
    onConflict: 'bdm_code',
    rows: payload.users,
  });
  const bdmIdByCode = new Map(insertedUsers.map((u) => [u.bdm_code, u.id]));

  // 2. Upsert outlets with resolved assigned_bdm_id
  const outletRows = payload.outlets.map(({ assigned_bdm_code, ...rest }) => {
    const assigned_bdm_id = bdmIdByCode.get(assigned_bdm_code);
    if (!assigned_bdm_id) {
      throw new Error(`Missing user UUID for BDM code ${assigned_bdm_code}`);
    }
    return { ...rest, assigned_bdm_id };
  });
  const insertedOutlets = await upsertBatch({
    supabaseUrl,
    serviceKey,
    table: 'outlets',
    onConflict: 'outlet_code',
    rows: outletRows,
  });
  const outletIdByCode = new Map(insertedOutlets.map((o) => [o.outlet_code, o.id]));

  // 3. Upsert monthly_billing
  const billingRows = payload.monthlyBilling.map(({ outlet_code, ...rest }) => ({
    ...rest,
    outlet_id: outletIdByCode.get(outlet_code),
  }));
  await upsertBatch({
    supabaseUrl,
    serviceKey,
    table: 'monthly_billing',
    onConflict: 'outlet_id,billing_month',
    rows: billingRows,
  });

  // 4. Upsert legacy_visits (always verification_status='unverified')
  const visitRows = payload.legacyVisits.map(({ bdm_code, outlet_code, ...rest }) => ({
    ...rest,
    bdm_id: bdmIdByCode.get(bdm_code),
    outlet_id: outletIdByCode.get(outlet_code),
    verification_status: 'unverified',
  }));
  await upsertBatch({
    supabaseUrl,
    serviceKey,
    table: 'legacy_visits',
    onConflict: 'legacy_visit_id',
    rows: visitRows,
  });

  console.log(
    `\nImport complete: ${insertedUsers.length} users, ${insertedOutlets.length} outlets, ` +
      `${billingRows.length} monthly_billing rows, ${visitRows.length} legacy_visits rows (all unverified).`
  );
}

main().catch((err) => {
  console.error('\nImport failed:', err.message);
  process.exit(1);
});
