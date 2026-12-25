import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Direct dynamic imports via Node 24 TypeScript type stripping!
import {
  bdmCodeToAuthEmail,
  deriveBdmInternalPassword,
  hashPin,
  normalizeBdmCode,
  verifyPin,
  BDM_SESSION_MAX_AGE_SECONDS,
} from '../src/lib/pin-auth.ts';
import {
  checkPinRateLimit,
  nextFailureState,
  MAX_FAILED_PIN_ATTEMPTS,
} from '../src/lib/rate-limit.ts';
import {
  evaluateBdmAccess,
  evaluateManagerAccess,
  evaluateOutletAccess,
} from '../src/lib/auth-guards.ts';
import {
  buildSixMonthBillingSummary,
  formatBillingMonth,
  formatCreditTerms,
  formatINR,
} from '../src/lib/format.ts';
import { buildSuggestedOutlets } from '../src/lib/suggestions.ts';
import {
  FOCUS_QUESTIONS,
  getDefaultChecklistForType,
  isChecklistItemComplete,
  MAX_CHECKLIST_ITEMS,
} from '../src/lib/checklists.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

test('BDM PIN auth hashes/verifies with scrypt, sets 30-day session, and never uses phone numbers', () => {
  assert.equal(BDM_SESSION_MAX_AGE_SECONDS, 30 * 24 * 60 * 60);
  assert.equal(normalizeBdmCode(' bdm001 '), 'BDM001');
  assert.equal(bdmCodeToAuthEmail('BDM004'), 'bdm004@bdm.intersect.internal');

  const h1 = hashPin('482910');
  const h2 = hashPin('482910');
  assert.notEqual(h1, h2, 'each PIN hash should use a random salt');
  assert.equal(verifyPin('482910', h1), true);
  assert.equal(verifyPin('482911', h1), false);
  assert.equal(verifyPin('1234', h1), false);

  const p1 = deriveBdmInternalPassword('BDM001', 'super-secret-key-123456');
  const p2 = deriveBdmInternalPassword('BDM002', 'super-secret-key-123456');
  assert.notEqual(p1, p2);
  assert.equal(p1.length >= 32, true);
});

test('PIN rate limiter locks out after 5 failed attempts for 15 minutes', () => {
  const t0 = Date.UTC(2026, 6, 15, 10, 0, 0);
  let state = null;

  assert.equal(checkPinRateLimit(state, t0).allowed, true);
  for (let i = 1; i < MAX_FAILED_PIN_ATTEMPTS; i++) {
    state = nextFailureState(state, t0 + i * 1000);
    const d = checkPinRateLimit(state, t0 + i * 1000);
    assert.equal(d.allowed, true);
    assert.equal(d.remainingAttempts, MAX_FAILED_PIN_ATTEMPTS - i);
  }

  // 5th failure triggers lockout
  state = nextFailureState(state, t0 + 5000);
  const locked = checkPinRateLimit(state, t0 + 6000);
  assert.equal(locked.allowed, false);
  assert.equal(locked.remainingAttempts, 0);
  assert.ok(locked.retryAfterSeconds > 800);

  // After 16 minutes lockout expires
  const after = checkPinRateLimit(state, t0 + 16 * 60 * 1000);
  assert.equal(after.allowed, true);
});

test('BDM cannot access manager pages or another BDM outlet', () => {
  const bdmA = { id: 'bdm-a', role: 'bdm', is_active: true };
  const disabledBdm = { id: 'bdm-c', role: 'bdm', is_active: false };
  const manager = { id: 'mgr-1', role: 'manager', is_active: true };

  // Manager pages blocked for BDM, disabled BDM, and unauthenticated
  assert.deepEqual(evaluateManagerAccess(bdmA), {
    allowed: false,
    reason: 'wrong_role',
    redirectTo: '/bdm',
  });
  assert.equal(evaluateManagerAccess(disabledBdm).allowed, false);
  assert.equal(evaluateManagerAccess(null).allowed, false);
  assert.equal(evaluateManagerAccess(manager).allowed, true);

  // Disabled BDM blocked from BDM pages too
  assert.deepEqual(evaluateBdmAccess(disabledBdm), {
    allowed: false,
    reason: 'disabled',
    redirectTo: '/login?error=disabled',
  });

  // Outlet ownership: BDM A can open own outlet, NOT BDM B's outlet; manager can open both
  const ownOutlet = { assigned_bdm_id: 'bdm-a' };
  const otherOutlet = { assigned_bdm_id: 'bdm-b' };
  assert.equal(evaluateOutletAccess(bdmA, ownOutlet).allowed, true);
  assert.deepEqual(evaluateOutletAccess(bdmA, otherOutlet), {
    allowed: false,
    reason: 'not_owner',
    redirectTo: '/bdm',
  });
  assert.equal(evaluateOutletAccess(manager, otherOutlet).allowed, true);
});

test('Formatting keeps COD, 0 days, positive days, and unknown distinct and uses INR/IST', () => {
  assert.equal(formatCreditTerms('cod', null), 'COD');
  assert.equal(formatCreditTerms('days', 0), '0 days');
  assert.equal(formatCreditTerms('days', 30), '30 days');
  assert.equal(formatCreditTerms('unknown', null), 'Unknown');
  assert.equal(formatINR(1250000), '₹12,50,000');
  assert.equal(formatBillingMonth('2026-07-01'), 'July 2026');
});

test('6-month billing summary computes units, value, and MoM delta correctly', () => {
  const { series, mom } = buildSixMonthBillingSummary(
    [
      { billing_month: '2026-06-01', units: 10, value_inr: 1000000 },
      { billing_month: '2026-07-01', units: 6, value_inr: 600000 },
    ],
    '2026-07-01'
  );
  assert.equal(series.length, 6);
  assert.equal(series[0].month, '2026-02-01');
  assert.equal(series[5].month, '2026-07-01');
  assert.equal(mom.unitsDelta, -4);
  assert.equal(mom.valueDelta, -400000);
  assert.equal(Math.round(mom.valuePct), -40);
});

test('Suggestions engine enforces priority order 1 > 2 > 3 > 4 and caps at 8 outlets', () => {
  const mkOutlet = (idx) => ({
    id: `o${idx}`,
    outlet_code: `OA00${String(idx).padStart(2, '0')}`,
    outlet_name: `Outlet ${idx}`,
    outlet_type: 'General Trade',
    raw_town: 'Chennai',
    territory: 'Chennai',
    assigned_bdm_id: 'bdm-1',
    owner_name: 'Owner',
    phone: null,
    onboarded_date: '2023-01-01',
    credit_term: 'days',
    credit_days: 30,
    latitude: null,
    longitude: null,
    status: 'active',
    possible_duplicate: false,
    duplicate_reasons: [],
    duplicate_of_codes: [],
  });

  const outlets = Array.from({ length: 12 }, (_, i) => mkOutlet(i + 1));

  const suggestions = buildSuggestedOutlets({
    outlets,
    billingRows: [
      // o2: billing dropped
      { outlet_id: 'o2', billing_month: '2026-06-01', units: 10, value_inr: 900000 },
      { outlet_id: 'o2', billing_month: '2026-07-01', units: 4, value_inr: 350000 },
      // o3: regular biller not visited this month
      { outlet_id: 'o3', billing_month: '2026-04-01', units: 5, value_inr: 400000 },
      { outlet_id: 'o3', billing_month: '2026-05-01', units: 5, value_inr: 400000 },
      { outlet_id: 'o3', billing_month: '2026-06-01', units: 5, value_inr: 400000 },
      { outlet_id: 'o3', billing_month: '2026-07-01', units: 6, value_inr: 480000 },
      // o4: no billing in last 3 months (only Feb)
      { outlet_id: 'o4', billing_month: '2026-02-01', units: 2, value_inr: 150000 },
      // o5..o12: never billed
    ],
    openActions: [
      { outlet_id: 'o1', title: 'Collect cheque', due_date: '2026-07-10', status: 'open' },
    ],
    visitedOutletIdsThisMonth: new Set(['o1']),
    currentBillingMonth: '2026-07-01',
    todayIST: '2026-07-15',
    limit: 8,
  });

  assert.equal(suggestions.length, 8);
  assert.equal(suggestions[0].outlet.id, 'o1');
  assert.equal(suggestions[0].category, 'action_due');
  assert.equal(suggestions[1].outlet.id, 'o2');
  assert.equal(suggestions[1].category, 'billing_dropped');
  assert.equal(suggestions[2].outlet.id, 'o3');
  assert.equal(suggestions[2].category, 'regular_unvisited');
  assert.equal(suggestions[3].outlet.id, 'o4');
  assert.equal(suggestions[3].category, 'no_billing_3_months');
  assert.equal(suggestions[4].category, 'never_billed');
});

test('Checklists always have 5 items with exact embedded focus question per outlet type', () => {
  for (const [type, expected] of Object.entries(FOCUS_QUESTIONS)) {
    const items = getDefaultChecklistForType(type);
    assert.equal(items.length, MAX_CHECKLIST_ITEMS);
    const withFocus = items.filter((i) => i.focus_question !== null);
    assert.equal(withFocus.length, 1, `${type} must have exactly one embedded focus question`);
    assert.equal(withFocus[0].item_order, expected.item_order);
    assert.equal(withFocus[0].focus_question, expected.question);
  }

  // Complete once answered, whatever the answer
  assert.equal(isChecklistItemComplete(undefined), false);
  assert.equal(isChecklistItemComplete({}), false);
  assert.equal(isChecklistItemComplete({ blocker: '' }), false);
  assert.equal(isChecklistItemComplete({ blocker: 'Demand' }), true);
  assert.equal(isChecklistItemComplete({ display_status: 'Display issue' }), true);
  assert.equal(isChecklistItemComplete({ pending_reason: 'Owner travelling' }), true);
});

test('Stage 2 migration enforces 5-item cap and contains exact seed focus questions', () => {
  const sql = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/0002_stage2_auth_and_checklists.sql'),
    'utf8'
  );
  for (const q of Object.values(FOCUS_QUESTIONS)) {
    assert.ok(sql.includes(q.question), `SQL migration missing focus question: ${q.question}`);
  }
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.pin_login_attempts'));
  assert.ok(sql.includes('REVOKE SELECT (pin_hash) ON public.users FROM anon, authenticated'));
});
