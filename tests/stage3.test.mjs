import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  aesCmac128,
  signSimulatedSdmTap,
  verifySdmTap,
} from '../src/lib/ntag424.ts';
import {
  classifyEndedVisit,
  haversineDistanceMeters,
  DEFAULT_VISIT_THRESHOLDS,
} from '../src/lib/visit-rules.ts';
import { verifyAndProcessTap } from '../src/lib/tap-processor.ts';
import { isDevTapSimulatorEnabled } from '../src/lib/dev-guard.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const TEST_KEYS = {
  metaReadKeyHex: '00112233445566778899AABBCCDDEEFF',
  fileReadKeyHex: 'FFEEDDCCBBAA99887766554433221100',
};

function createMockRepo({
  tags,
  outlets,
  thresholds = DEFAULT_VISIT_THRESHOLDS,
}) {
  const tagMap = new Map(tags.map((t) => [t.uid_hex.toUpperCase(), { ...t }]));
  const tagById = () => new Map([...tagMap.values()].map((t) => [t.id, t]));
  const outletMap = new Map(outlets.map((o) => [o.id, o]));
  const visits = [];
  const tapEvents = [];
  const answersByVisit = new Map();
  const checklistItems = [
    { id: 'c1', item_order: 1, prompt: 'Sales against last month' },
    { id: 'c2', item_order: 2, prompt: 'Stock and display' },
    { id: 'c3', item_order: 3, prompt: 'Scheme and margin' },
    { id: 'c4', item_order: 4, prompt: 'Payment' },
    { id: 'c5', item_order: 5, prompt: 'Next order' },
  ];

  return {
    visits,
    tapEvents,
    answersByVisit,
    setAnswered(visitId, orders) {
      answersByVisit.set(visitId, new Set(orders));
    },
    repo: {
      async getThresholds() {
        return thresholds;
      },
      async findTagByUid(uidHex) {
        return tagMap.get(uidHex.toUpperCase()) ?? null;
      },
      async findOutletById(outletId) {
        return outletMap.get(outletId) ?? null;
      },
      async advanceTagCounter(tagId, newCounter) {
        const tag = tagById().get(tagId);
        if (!tag || !tag.is_active || newCounter <= tag.last_read_counter) return null;
        tag.last_read_counter = newCounter;
        return { ...tag };
      },
      async findOpenVisit(bdmId, outletId) {
        return (
          visits.find(
            (v) =>
              v.bdm_id === bdmId &&
              v.outlet_id === outletId &&
              v.status === 'in_progress' &&
              v.ended_at === null
          ) ?? null
        );
      },
      async createStartedVisit(input) {
        const v = {
          id: `visit-${visits.length + 1}`,
          bdm_id: input.bdmId,
          outlet_id: input.outletId,
          nfc_tag_id: input.tagId,
          start_read_counter: input.readCounter,
          started_at: '2026-07-15T05:00:00.000Z',
          ended_at: null,
          duration_seconds: null,
          status: 'in_progress',
          start_distance_m: input.distanceM,
          saved_offline: false,
          verification_state: 'in_progress',
          review_reasons: [],
        };
        visits.push(v);
        return { id: v.id, started_at: v.started_at };
      },
      async getChecklistItemsForType() {
        return checklistItems;
      },
      async getAnsweredItemOrders(visitId) {
        return answersByVisit.get(visitId) ?? new Set();
      },
      async closeVisit(input) {
        const v = visits.find((x) => x.id === input.visitId);
        v.status = 'completed';
        v.ended_at = '2026-07-15T05:12:00.000Z';
        v.duration_seconds = 720;
        v.verification_state = input.verificationState;
        v.review_reasons = input.reviewReasons;
        return { ended_at: v.ended_at, duration_seconds: v.duration_seconds };
      },
      async logTapEvent(event) {
        tapEvents.push(event);
      },
    },
  };
}

test('RFC 4493 AES-128-CMAC matches official NIST test vector (empty message)', () => {
  const key = Buffer.from('2b7e151628aed2a6abf7158809cf4f3c', 'hex');
  const mac = aesCmac128(key, Buffer.alloc(0));
  assert.equal(mac.toString('hex'), 'bb1d6929e95937287fa37d129b756746');
});

test('AN12196 SDM sign & verify succeeds and rejects tampered signatures or wrong keys', () => {
  const signed = signSimulatedSdmTap({
    uidHex: '04A1B2C3D4E5F6',
    readCounter: 42,
    keys: TEST_KEYS,
  });

  const ok = verifySdmTap({
    piccDataHex: signed.piccDataHex,
    cmacHex: signed.cmacHex,
    keys: TEST_KEYS,
  });
  assert.deepEqual(ok, {
    ok: true,
    uidHex: '04A1B2C3D4E5F6',
    readCounter: 42,
    piccDataTag: 0xc7,
  });

  // Tamper CMAC -> bad_signature
  const badMac = signed.cmacHex.replace(/^./, (c) => (c === '0' ? 'F' : '0'));
  assert.deepEqual(
    verifySdmTap({ piccDataHex: signed.piccDataHex, cmacHex: badMac, keys: TEST_KEYS }),
    { ok: false, reason: 'bad_signature' }
  );

  // Wrong file key -> bad_signature
  assert.deepEqual(
    verifySdmTap({
      piccDataHex: signed.piccDataHex,
      cmacHex: signed.cmacHex,
      keys: {
        metaReadKeyHex: TEST_KEYS.metaReadKeyHex,
        fileReadKeyHex: '00000000000000000000000000000000',
      },
    }),
    { ok: false, reason: 'bad_signature' }
  );

  // Malformed length
  assert.deepEqual(
    verifySdmTap({ piccDataHex: 'ABCD', cmacHex: signed.cmacHex, keys: TEST_KEYS }),
    { ok: false, reason: 'malformed_params' }
  );
});

test('Tap lifecycle rejects reused links, wrong outlet, and unanswered checklist items', async () => {
  const mock = createMockRepo({
    tags: [
      {
        id: 'tag-1',
        outlet_id: 'outlet-1',
        tag_code: 'TAG-001',
        uid_hex: '04112233445566',
        is_active: true,
        installed_lat: 13.0827,
        installed_lng: 80.2707,
        last_read_counter: 0,
      },
    ],
    outlets: [
      {
        id: 'outlet-1',
        outlet_code: 'OA0001',
        outlet_name: 'Chennai Shop',
        outlet_type: 'General Trade',
        assigned_bdm_id: 'bdm-1',
        latitude: 13.0827,
        longitude: 80.2707,
      },
    ],
  });

  // 1. Wrong outlet rejected
  const wrongOutletTap = signSimulatedSdmTap({ uidHex: '04112233445566', readCounter: 1, keys: TEST_KEYS });
  const rWrong = await verifyAndProcessTap({
    piccDataHex: wrongOutletTap.piccDataHex,
    cmacHex: wrongOutletTap.cmacHex,
    keys: TEST_KEYS,
    bdmId: 'bdm-1',
    expectedOutletId: 'outlet-OTHER',
    gps: { lat: 13.0827, lng: 80.2707 },
    repo: mock.repo,
  });
  assert.equal(rWrong.status, 403);
  assert.equal(rWrong.reason, 'wrong_outlet_tag');

  // 2. First genuine tap starts visit
  const rStart = await verifyAndProcessTap({
    piccDataHex: wrongOutletTap.piccDataHex,
    cmacHex: wrongOutletTap.cmacHex,
    keys: TEST_KEYS,
    bdmId: 'bdm-1',
    expectedOutletId: 'outlet-1',
    gps: { lat: 13.0827, lng: 80.2707 },
    repo: mock.repo,
  });
  assert.equal(rStart.status, 200);
  assert.equal(rStart.action, 'started');

  // 3. Reused link (exact same counter = 1) rejected!
  const rReplay = await verifyAndProcessTap({
    piccDataHex: wrongOutletTap.piccDataHex,
    cmacHex: wrongOutletTap.cmacHex,
    keys: TEST_KEYS,
    bdmId: 'bdm-1',
    expectedOutletId: 'outlet-1',
    gps: { lat: 13.0827, lng: 80.2707 },
    repo: mock.repo,
  });
  assert.equal(rReplay.status, 409);
  assert.equal(rReplay.reason, 'reused_link');

  // 4. Second tap refused when checklist items 2 & 4 are unanswered
  mock.setAnswered(rStart.visitId, [1, 3, 5]);
  const tap2 = signSimulatedSdmTap({ uidHex: '04112233445566', readCounter: 2, keys: TEST_KEYS });
  const rIncomplete = await verifyAndProcessTap({
    piccDataHex: tap2.piccDataHex,
    cmacHex: tap2.cmacHex,
    keys: TEST_KEYS,
    bdmId: 'bdm-1',
    expectedOutletId: 'outlet-1',
    gps: { lat: 13.0827, lng: 80.2707 },
    nowMs: Date.parse('2026-07-15T05:12:00.000Z'),
    repo: mock.repo,
  });
  assert.equal(rIncomplete.status, 422);
  assert.equal(rIncomplete.action, 'checklist_incomplete');
  assert.deepEqual(
    rIncomplete.missingItems.map((m) => m.item_order),
    [2, 4]
  );

  // 5. Missing end tap leaves visit open (in_progress, NOT valid completed)
  assert.equal(mock.visits[0].status, 'in_progress');
  assert.equal(mock.visits[0].verification_state, 'in_progress');

  // 6. Third tap after completing all 5 items (>= 10 min, <= 200 m) closes as VALID
  mock.setAnswered(rStart.visitId, [1, 2, 3, 4, 5]);
  const tap3 = signSimulatedSdmTap({ uidHex: '04112233445566', readCounter: 3, keys: TEST_KEYS });
  const rEnd = await verifyAndProcessTap({
    piccDataHex: tap3.piccDataHex,
    cmacHex: tap3.cmacHex,
    keys: TEST_KEYS,
    bdmId: 'bdm-1',
    expectedOutletId: 'outlet-1',
    gps: { lat: 13.0828, lng: 80.2708 },
    nowMs: Date.parse('2026-07-15T05:12:00.000Z'),
    repo: mock.repo,
  });
  assert.equal(rEnd.status, 200);
  assert.equal(rEnd.action, 'ended');
  assert.equal(rEnd.verificationState, 'valid');
});

test('Visit classification flags short (20s < 30s), far GPS, no GPS, offline, and could-not-meet as needs_review; 40s valid', () => {
  // 40-second visit with complete checklist, online, met, GPS <= 200 m -> VALID
  assert.equal(
    classifyEndedVisit({
      twoGenuineSameTagTaps: true,
      durationSeconds: 40,
      startDistanceMeters: 50,
      endDistanceMeters: 180,
      checklistComplete: true,
      savedOffline: false,
      visitOutcome: 'met',
      thresholds: DEFAULT_VISIT_THRESHOLDS,
    }).verificationState,
    'valid'
  );

  // 20-second visit (< 30 s) -> NEEDS_REVIEW with too_short
  const shortRes = classifyEndedVisit({
    twoGenuineSameTagTaps: true,
    durationSeconds: 20,
    startDistanceMeters: 10,
    endDistanceMeters: 10,
    checklistComplete: true,
    savedOffline: false,
    visitOutcome: 'met',
    thresholds: DEFAULT_VISIT_THRESHOLDS,
  });
  assert.equal(shortRes.verificationState, 'needs_review');
  assert.ok(shortRes.reviewReasons.includes('too_short (20s < 30s)'));

  // GPS > 200 m
  const farRes = classifyEndedVisit({
    twoGenuineSameTagTaps: true,
    durationSeconds: 700,
    startDistanceMeters: 10,
    endDistanceMeters: 350,
    checklistComplete: true,
    savedOffline: false,
    visitOutcome: 'met',
    thresholds: DEFAULT_VISIT_THRESHOLDS,
  });
  assert.equal(farRes.verificationState, 'needs_review');
  assert.ok(farRes.reviewReasons.some((r) => r.startsWith('end_gps_far')));

  // GPS unavailable
  const noGpsRes = classifyEndedVisit({
    twoGenuineSameTagTaps: true,
    durationSeconds: 700,
    startDistanceMeters: null,
    endDistanceMeters: 10,
    checklistComplete: true,
    savedOffline: false,
    visitOutcome: 'met',
    thresholds: DEFAULT_VISIT_THRESHOLDS,
  });
  assert.equal(noGpsRes.verificationState, 'needs_review');
  assert.ok(noGpsRes.reviewReasons.includes('gps_unavailable'));

  // SIMULATED visits skip GPS check only: 20s stays needs_review, 40s with complete checklist is valid
  const sim20 = classifyEndedVisit({
    twoGenuineSameTagTaps: true,
    durationSeconds: 20,
    startDistanceMeters: null,
    endDistanceMeters: null,
    checklistComplete: true,
    savedOffline: false,
    visitOutcome: 'met',
    thresholds: DEFAULT_VISIT_THRESHOLDS,
    skipGpsCheck: true,
  });
  assert.equal(sim20.verificationState, 'needs_review');
  assert.ok(sim20.reviewReasons.includes('too_short (20s < 30s)'));
  assert.ok(!sim20.reviewReasons.includes('gps_unavailable'));

  const sim40 = classifyEndedVisit({
    twoGenuineSameTagTaps: true,
    durationSeconds: 40,
    startDistanceMeters: null,
    endDistanceMeters: null,
    checklistComplete: true,
    savedOffline: false,
    visitOutcome: 'met',
    thresholds: DEFAULT_VISIT_THRESHOLDS,
    skipGpsCheck: true,
  });
  assert.equal(sim40.verificationState, 'valid');
  assert.equal(sim40.reviewReasons.length, 0);

  // Offline saved
  const offlineRes = classifyEndedVisit({
    twoGenuineSameTagTaps: true,
    durationSeconds: 700,
    startDistanceMeters: 10,
    endDistanceMeters: 10,
    checklistComplete: true,
    savedOffline: true,
    visitOutcome: 'met',
    thresholds: DEFAULT_VISIT_THRESHOLDS,
  });
  assert.equal(offlineRes.verificationState, 'needs_review');
  assert.ok(offlineRes.reviewReasons.includes('saved_offline'));

  // Haversine sanity check (~111 m per 0.001 deg lat)
  const d = haversineDistanceMeters({ lat: 13.0827, lng: 80.2707 }, { lat: 13.0837, lng: 80.2707 });
  assert.ok(d > 100 && d < 125);
});

test('Dev tap simulator is hard-disabled in production regardless of env flags', () => {
  const prev = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    assert.equal(isDevTapSimulatorEnabled(), false);
    process.env.NODE_ENV = 'test';
    assert.equal(isDevTapSimulatorEnabled(), false);
    process.env.NODE_ENV = 'development';
    assert.equal(isDevTapSimulatorEnabled(), true);
  } finally {
    process.env.NODE_ENV = prev;
  }
});

test('Stage 3 migration SQL is balanced and filters v_valid_visits strictly', () => {
  const sql = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/0003_stage3_sdm_tags_and_reviews.sql'),
    'utf8'
  );
  const open = (sql.match(/\(/g) || []).length;
  const close = (sql.match(/\)/g) || []).length;
  assert.equal(open, close);
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.app_settings'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.tap_events'));
  assert.ok(sql.includes('advance_nfc_tag_counter'));
  assert.ok(sql.includes("verification_state = 'valid'"));
});
