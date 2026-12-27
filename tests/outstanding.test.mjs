import test from 'node:test';
import assert from 'node:assert/strict';
import { computeOutletBalance, isOverCollection } from '../src/lib/outstanding.ts';

test('no entered figure returns Balance not available (null, never 0)', () => {
  const b = computeOutletBalance({
    openingInr: null,
    updatedAt: null,
    asOfDate: null,
    collections: [
      { amount_inr: 5000, collected_at: '2026-12-27T10:00:00.000Z', status: 'recorded' },
    ],
    simulatedVisitIds: new Set(),
  });
  assert.equal(b.hasBalance, false);
  assert.equal(b.balanceLeftInr, null);
  assert.equal(b.testBalanceLeftInr, null);
  assert.equal(isOverCollection(1000, b), false);
});

test('50000 entered manually minus 20000 real collection saved AFTER = 30000 (before ignored)', () => {
  const b = computeOutletBalance({
    openingInr: 50000,
    updatedAt: '2026-12-27T10:00:00.000Z',
    collections: [
      { amount_inr: 5000, collected_at: '2026-12-27T09:59:59.000Z', status: 'recorded' }, // before save time -> ignored
      { amount_inr: 20000, collected_at: '2026-12-27T10:00:05.000Z', status: 'recorded' }, // after save time -> subtracted
      { amount_inr: 3000, collected_at: '2026-12-27T10:05:00.000Z', status: 'cancelled' }, // cancelled -> ignored
    ],
    simulatedVisitIds: new Set(),
  });
  assert.equal(b.hasBalance, true);
  assert.equal(b.isDateOnlyLegacy, false);
  assert.equal(b.collectedSinceInr, 20000);
  assert.equal(b.balanceLeftInr, 30000);
  assert.equal(isOverCollection(30001, b), true);
  assert.equal(isOverCollection(30000, b), false);
});

test('simulated collection after save time changes ONLY Test balance, never Real balance', () => {
  const simVisitId = '11111111-1111-1111-1111-111111111111';
  const b = computeOutletBalance({
    openingInr: 50000,
    updatedAt: '2026-12-27T10:00:00.000Z',
    collections: [
      {
        visit_id: simVisitId,
        amount_inr: 20000,
        collected_at: '2026-12-27T10:01:00.000Z',
        status: 'recorded',
      },
    ],
    simulatedVisitIds: new Set([simVisitId]),
  });
  assert.equal(b.collectedSinceInr, 0);
  assert.equal(b.balanceLeftInr, 50000);
  assert.equal(b.simulatedCollectedSinceInr, 20000);
  assert.equal(b.testBalanceLeftInr, 30000);
  assert.equal(isOverCollection(30001, b, true), true);
});

test('legacy date-only entry includes all collections on that date', () => {
  const b = computeOutletBalance({
    openingInr: 50000,
    updatedAt: null,
    asOfDate: '2026-12-26',
    collections: [
      { amount_inr: 10000, collected_date_ist: '2026-12-26', status: 'recorded' }, // same day -> included in legacy figure
      { amount_inr: 20000, collected_date_ist: '2026-12-27', status: 'recorded' }, // next day -> subtracted
    ],
    simulatedVisitIds: new Set(),
  });
  assert.equal(b.hasBalance, true);
  assert.equal(b.isDateOnlyLegacy, true);
  assert.equal(b.collectedSinceInr, 20000);
  assert.equal(b.balanceLeftInr, 30000);
});
