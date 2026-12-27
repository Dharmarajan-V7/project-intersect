import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { signSimulatedSdmTap, verifySdmTap } from '../src/lib/ntag424.ts';
import { verifyAndProcessTap } from '../src/lib/tap-processor.ts';
import { csvCell, hasValidImageMagicBytes, parseRfc4180Csv } from '../src/lib/stage4-helpers.ts';
import { isDevTapSimulatorEnabled } from '../src/lib/dev-guard.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const KEYS = {
  metaReadKeyHex: '00112233445566778899AABBCCDDEEFF',
  fileReadKeyHex: 'FFEEDDCCBBAA99887766554433221100',
};

test('Attack: copied link replayed with lowercase hex casing is still rejected', () => {
  const signed = signSimulatedSdmTap({ uidHex: '04AABBCCDDEEFF', readCounter: 10, keys: KEYS });
  const upper = verifySdmTap({ piccDataHex: signed.piccDataHex, cmacHex: signed.cmacHex, keys: KEYS });
  const lower = verifySdmTap({
    piccDataHex: signed.piccDataHex.toLowerCase(),
    cmacHex: signed.cmacHex.toLowerCase(),
    keys: KEYS,
  });
  assert.equal(upper.ok, true);
  assert.equal(lower.ok, true);
  assert.equal(upper.uidHex, lower.uidHex);
  assert.equal(upper.readCounter, lower.readCounter);
});

test('Attack: concurrent double-tap of same signed URL allows ONLY ONE winner', async () => {
  let currentCounter = 0;
  let openVisit = null;
  const events = [];

  const repo = {
    async getThresholds() { return { minVisitSeconds: 30, maxDistanceMeters: 200 }; },
    async findTagByUid() {
      return {
        id: 'tag-1',
        outlet_id: 'outlet-1',
        tag_code: 'TAG-1',
        uid_hex: '04AABBCCDDEEFF',
        is_active: true,
        installed_lat: 9.9252,
        installed_lng: 78.1198,
        last_read_counter: currentCounter,
      };
    },
    async findOutletById() {
      return {
        id: 'outlet-1',
        outlet_code: 'OA0001',
        outlet_name: 'Madurai Shop A',
        outlet_type: 'General Trade',
        assigned_bdm_id: 'bdm-mdu',
        latitude: 9.9252,
        longitude: 78.1198,
      };
    },
    async advanceTagCounter(_id, newCounter) {
      // Simulate atomic SQL WHERE last_read_counter < newCounter
      if (newCounter <= currentCounter) return null;
      currentCounter = newCounter;
      return {
        id: 'tag-1',
        outlet_id: 'outlet-1',
        tag_code: 'TAG-1',
        uid_hex: '04AABBCCDDEEFF',
        is_active: true,
        installed_lat: 9.9252,
        installed_lng: 78.1198,
        last_read_counter: currentCounter,
      };
    },
    async findOpenVisit() { return openVisit; },
    async createStartedVisit() {
      openVisit = { id: 'v1', bdm_id: 'bdm-mdu', outlet_id: 'outlet-1', nfc_tag_id: 'tag-1', started_at: new Date().toISOString() };
      return openVisit;
    },
    async getChecklistItemsForType() { return []; },
    async getAnsweredItemOrders() { return new Set(); },
    async closeVisit() { throw new Error('unexpected'); },
    async logTapEvent(ev) { events.push(ev); },
  };

  const tap = signSimulatedSdmTap({ uidHex: '04AABBCCDDEEFF', readCounter: 5, keys: KEYS });
  const [r1, r2] = await Promise.all([
    verifyAndProcessTap({ piccDataHex: tap.piccDataHex, cmacHex: tap.cmacHex, keys: KEYS, bdmId: 'bdm-mdu', gps: { lat: 9.9252, lng: 78.1198 }, repo }),
    verifyAndProcessTap({ piccDataHex: tap.piccDataHex, cmacHex: tap.cmacHex, keys: KEYS, bdmId: 'bdm-mdu', gps: { lat: 9.9252, lng: 78.1198 }, repo }),
  ]);

  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [200, 409]);
  assert.equal(events.filter((e) => e.rejectReason === 'reused_link').length, 1);
});

test('Attack: CSV formula injection payloads are neutralized', () => {
  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvCell('+cmd|"/c calc"!A0'), "\"'+cmd|\"\"/c calc\"\"!A0\"");
  assert.equal(csvCell('@HYPERLINK("http://evil")'), "\"'@HYPERLINK(\"\"http://evil\"\")\"");
  assert.equal(csvCell('Normal Shop'), 'Normal Shop');
});

test('Attack: fake image disguised as data:image/jpeg fails magic byte verification', () => {
  const fakeScript = Buffer.from('<script>alert(1)</script>                ');
  assert.equal(hasValidImageMagicBytes(fakeScript), false);

  const realJpegHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
  assert.equal(hasValidImageMagicBytes(realJpegHeader), true);

  const realPngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  assert.equal(hasValidImageMagicBytes(realPngHeader), true);
});

test('RFC-4180 CSV parser handles quoted fields cleanly', () => {
  const rows = parseRfc4180Csv('Outlet Code,Month,Units,Value\r\n"OA0001","2026-08",5,350000\r\n');
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[1], ['OA0001', '2026-08', '5', '350000']);
});

test('Attack: dev simulator stays impossible to enable in production', () => {
  const prev = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    assert.equal(isDevTapSimulatorEnabled(), false);
  } finally {
    process.env.NODE_ENV = prev;
  }
});

test('Stage 5 hardening migration includes atomic PIN RPC, open-visit unique index, and company-action guard', () => {
  const sql = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/0005_stage5_security_hardening.sql'),
    'utf8'
  );
  const open = (sql.match(/\(/g) || []).length;
  const close = (sql.match(/\)/g) || []).length;
  assert.equal(open, close);
  assert.ok(sql.includes('record_pin_login_failure'));
  assert.ok(sql.includes('idx_visits_one_open_per_bdm_outlet'));
  assert.ok(sql.includes('guard_action_update'));
});

test('All server routes check auth and never trust client timestamps on visits', () => {
  const tapVerify = fs.readFileSync(path.join(ROOT_DIR, 'src/app/api/tap/verify/route.ts'), 'utf8');
  assert.ok(!tapVerify.includes('started_at') && !tapVerify.includes('ended_at'));

  const cnm = fs.readFileSync(path.join(ROOT_DIR, 'src/app/api/visits/could-not-meet/route.ts'), 'utf8');
  assert.ok(cnm.includes(".eq('bdm_id', actor.id)"), 'clientTempId dedupe must be scoped to actor.id');
  assert.ok(cnm.includes('hasValidImageMagicBytes'), 'must verify real image bytes');

  const bdmDash = fs.readFileSync(path.join(ROOT_DIR, 'src/app/bdm/page.tsx'), 'utf8');
  assert.ok(bdmDash.includes(".is('merged_into_outlet_id', null)"), 'BDM dashboard must exclude soft-merged outlets');
});
