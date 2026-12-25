import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildCsv,
  classifyOutletBillingBucket,
  computeWhereTimeGoes,
  getWeekDatesIST,
  pickSingleMissingDetailPrompt,
  prefillWeeklyBeatPlan,
  validateAndNormalizeIndianPhone,
} from '../src/lib/stage4-helpers.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

test('Phone validation accepts valid Indian mobiles and rejects bad values', () => {
  assert.equal(validateAndNormalizeIndianPhone('9876543210'), '+919876543210');
  assert.equal(validateAndNormalizeIndianPhone('+91 88889 93434'), '+918888993434');
  assert.equal(validateAndNormalizeIndianPhone('917204082411'), '+917204082411');
  assert.equal(validateAndNormalizeIndianPhone('0'), null);
  assert.equal(validateAndNormalizeIndianPhone('12345'), null);
  assert.equal(validateAndNormalizeIndianPhone('5123456789'), null);
});

test('pickSingleMissingDetailPrompt asks for AT MOST ONE missing field (phone or shop name)', () => {
  const bothMissing = pickSingleMissingDetailPrompt({ phone: null, outlet_name: null });
  assert.equal(bothMissing?.field, 'phone');

  const nameMissing = pickSingleMissingDetailPrompt({ phone: '+919876543210', outlet_name: null });
  assert.equal(nameMissing?.field, 'outlet_name');

  const noneMissing = pickSingleMissingDetailPrompt({ phone: '+919876543210', outlet_name: 'Shop A' });
  assert.equal(noneMissing, null);
});

test('Where time goes splits visits and minutes into billed last month, quiet, and never billed', () => {
  const b1 = classifyOutletBillingBucket([{ billing_month: '2026-06-01', value_inr: 100000, units: 2 }], '2026-06');
  const b2 = classifyOutletBillingBucket([{ billing_month: '2026-03-01', value_inr: 100000, units: 2 }], '2026-06');
  const b3 = classifyOutletBillingBucket([], '2026-06');
  assert.equal(b1, 'billed_last_month');
  assert.equal(b2, 'quiet');
  assert.equal(b3, 'never_billed');

  const stats = computeWhereTimeGoes(
    [
      { outlet_id: 'o1', duration_seconds: 900 },
      { outlet_id: 'o2', duration_seconds: 600 },
      { outlet_id: 'o3', duration_seconds: 300 },
    ],
    new Map([
      ['o1', b1],
      ['o2', b2],
      ['o3', b3],
    ])
  );
  assert.deepEqual(stats, {
    billed_last_month: { visits: 1, minutes: 15 },
    quiet: { visits: 1, minutes: 10 },
    never_billed: { visits: 1, minutes: 5 },
  });
});

test('Weekly beat plan pre-fills across week dates from suggestions', () => {
  const week = getWeekDatesIST('2026-07-20', 6);
  assert.equal(week.length, 6);
  assert.equal(week[0], '2026-07-20');
  assert.equal(week[5], '2026-07-25');

  const plan = prefillWeeklyBeatPlan(['o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'o7'], week);
  assert.equal(plan.length, 7);
  assert.equal(plan[0].planned_date, '2026-07-20');
  assert.equal(plan[6].planned_date, '2026-07-20');
  assert.equal(plan[6].stop_sequence, 2);
});

test('CSV builder properly quotes commas, quotes, and keeps null blank', () => {
  const csv = buildCsv(
    ['Code', 'Name', 'Phone'],
    [['OA0001', 'Shop, "Prime"', null]]
  );
  assert.equal(csv, 'Code,Name,Phone\r\nOA0001,"Shop, ""Prime""",');
});

test('Stage 4 migration SQL has safe merge RPC (preserves visits & billing) and balanced parens', () => {
  const sql = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/0004_stage4_actions_beat_dq.sql'),
    'utf8'
  );
  const open = (sql.match(/\(/g) || []).length;
  const close = (sql.match(/\)/g) || []).length;
  assert.equal(open, close);
  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.merge_outlets'));
  assert.ok(sql.includes('ON CONFLICT (outlet_id, billing_month) DO UPDATE SET'));
  assert.ok(sql.includes('UPDATE public.visits SET outlet_id = p_keep_id'));
  assert.ok(sql.includes('UPDATE public.legacy_visits SET outlet_id = p_keep_id'));
  assert.ok(sql.includes('outlet_change_history'));
  assert.ok(sql.includes('outlet_change_requests'));
});
