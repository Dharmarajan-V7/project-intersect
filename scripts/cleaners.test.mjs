import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  mapTownToTerritory,
  normalizeStatus,
  normalizeCreditDays,
  normalizePhone,
  normalizeDate,
  normalizeTime,
  normalizePurpose,
  buildImportPayload,
} from './cleaners.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');

const TERRITORIES = [
  'Chennai', 'Madurai', 'Karur', 'Tirupur', 'Vellore', 'Thanjavur',
  'Dindigul', 'Coimbatore', 'Trichy', 'Tirunelveli', 'Erode', 'Salem',
];

test('mapTownToTerritory maps exact names ignoring case and required aliases', () => {
  assert.equal(mapTownToTerritory('mdu', TERRITORIES), 'Madurai');
  assert.equal(mapTownToTerritory('MDU', TERRITORIES), 'Madurai');
  assert.equal(mapTownToTerritory('Madras', TERRITORIES), 'Chennai');
  assert.equal(mapTownToTerritory('Nellai', TERRITORIES), 'Tirunelveli');
  assert.equal(mapTownToTerritory('Tanjore', TERRITORIES), 'Thanjavur');
  assert.equal(mapTownToTerritory('CBE', TERRITORIES), 'Coimbatore');
  assert.equal(mapTownToTerritory('Tiruchirappalli', TERRITORIES), 'Trichy');
  assert.equal(mapTownToTerritory('Tiruppur', TERRITORIES), 'Tirupur');
  assert.equal(mapTownToTerritory('  erode  ', TERRITORIES), 'Erode');
});

test('mapTownToTerritory returns null for unknown spellings instead of guessing', () => {
  assert.equal(mapTownToTerritory('Maduri', TERRITORIES), null);
  assert.equal(mapTownToTerritory('Ooty', TERRITORIES), null);
  assert.equal(mapTownToTerritory('   ', TERRITORIES), null);
  assert.equal(mapTownToTerritory('', TERRITORIES), null);
});

test('normalizeStatus normalizes known values and keeps blank/unknown distinct', () => {
  assert.deepEqual(normalizeStatus('ACTIVE'), { status: 'active', unknownRaw: null });
  assert.deepEqual(normalizeStatus('dormant'), { status: 'dormant', unknownRaw: null });
  assert.deepEqual(normalizeStatus(' Hold '), { status: 'hold', unknownRaw: null });
  assert.deepEqual(normalizeStatus('Inactive'), { status: 'inactive', unknownRaw: null });
  assert.deepEqual(normalizeStatus(''), { status: 'unknown', unknownRaw: null });
  assert.deepEqual(normalizeStatus('Closed?'), { status: 'unknown', unknownRaw: 'Closed?' });
});

test('normalizeCreditDays keeps COD, 0, and blank/unknown strictly distinct', () => {
  assert.deepEqual(normalizeCreditDays('COD'), { credit_term: 'cod', credit_days: null, unknownRaw: null });
  assert.deepEqual(normalizeCreditDays('cod'), { credit_term: 'cod', credit_days: null, unknownRaw: null });
  assert.deepEqual(normalizeCreditDays('0'), { credit_term: 'days', credit_days: 0, unknownRaw: null });
  assert.deepEqual(normalizeCreditDays('0 days'), { credit_term: 'days', credit_days: 0, unknownRaw: null });
  assert.deepEqual(normalizeCreditDays('30'), { credit_term: 'days', credit_days: 30, unknownRaw: null });
  assert.deepEqual(normalizeCreditDays('30 days'), { credit_term: 'days', credit_days: 30, unknownRaw: null });
  assert.deepEqual(normalizeCreditDays(''), { credit_term: 'unknown', credit_days: null, unknownRaw: null });
  assert.deepEqual(normalizeCreditDays('Net-X'), { credit_term: 'unknown', credit_days: null, unknownRaw: 'Net-X' });
});

test('normalizePhone normalizes Indian numbers and turns blank/0 into null', () => {
  assert.deepEqual(normalizePhone('6786043810'), { phone: '+916786043810', invalidRaw: null });
  assert.deepEqual(normalizePhone('+91 88889 93434'), { phone: '+918888993434', invalidRaw: null });
  assert.deepEqual(normalizePhone('60934-07894'), { phone: '+916093407894', invalidRaw: null });
  assert.deepEqual(normalizePhone('917204082411'), { phone: '+917204082411', invalidRaw: null });
  assert.deepEqual(normalizePhone('0'), { phone: null, invalidRaw: null });
  assert.deepEqual(normalizePhone(''), { phone: null, invalidRaw: null });
  assert.deepEqual(normalizePhone('12345'), { phone: null, invalidRaw: '12345' });
});

test('normalizeDate parses slash dates strictly as DD/MM/YYYY and validates calendar dates', () => {
  assert.deepEqual(normalizeDate('01/10/2022'), { date: '2022-10-01', format: 'dmy_ambiguous', invalidRaw: null });
  assert.deepEqual(normalizeDate('22/12/2024'), { date: '2024-12-22', format: 'dmy', invalidRaw: null });
  assert.deepEqual(normalizeDate('2020-11-17'), { date: '2020-11-17', format: 'iso', invalidRaw: null });
  assert.deepEqual(normalizeDate('22-Jul-21'), { date: '2021-07-22', format: 'd_mon_y', invalidRaw: null });
  assert.deepEqual(normalizeDate('31/02/2024'), { date: null, format: 'invalid', invalidRaw: '31/02/2024' });
  assert.deepEqual(normalizeDate(''), { date: null, format: 'blank', invalidRaw: null });
});

test('normalizeTime and normalizePurpose handle blanks and variants', () => {
  assert.deepEqual(normalizeTime('10:31'), { time: '10:31:00', invalidRaw: null });
  assert.deepEqual(normalizeTime(''), { time: null, invalidRaw: null });
  assert.deepEqual(normalizeTime('25:00'), { time: null, invalidRaw: '25:00' });
  assert.deepEqual(normalizePurpose('followup'), { purpose: 'follow_up', unknownRaw: null });
  assert.deepEqual(normalizePurpose('Follow up'), { purpose: 'follow_up', unknownRaw: null });
  assert.deepEqual(normalizePurpose('routine'), { purpose: 'routine_visit', unknownRaw: null });
  assert.deepEqual(normalizePurpose('Routine visit'), { purpose: 'routine_visit', unknownRaw: null });
  assert.deepEqual(normalizePurpose(''), { purpose: null, unknownRaw: null });
});

test('buildImportPayload flags unknown town spellings without guessing', () => {
  const result = buildImportPayload({
    bdmsCsv: 'BDM Code,Name,Territory,Phone,Joined\nBDM001,Test BDM,Chennai,9876543210,2024-01-01\n',
    outletsCsv:
      'Outlet Code,Outlet Name,Type,Town,Owner Name,Phone,Onboarded,Credit Days,Latitude,Longitude,Status\n' +
      'OA9999,Mystery Shop,General Trade,Cheenai,Owner,9876543211,05/06/2024,COD,,,Active\n',
    billingCsv: 'Outlet Code,Month,Units,Value\nOA9999,2026-02,1,62000\n',
    visitsCsv: 'Visit ID,BDM Code,BDM Name,Outlet Code,Outlet Name,Visit Date,Check In,Duration (mins),Purpose,Remarks\n',
  });

  assert.equal(result.outlets.length, 0);
  assert.equal(result.unmappedRows.outlets.length, 1);
  assert.equal(result.unmappedRows.outlets[0].raw_town, 'Cheenai');
  assert.equal(result.unmappedRows.billing.length, 1);
});

test('buildImportPayload runs cleanly and deterministically on real /data CSVs', () => {
  const input = {
    bdmsCsv: fs.readFileSync(path.join(DATA_DIR, 'bdms.csv'), 'utf8'),
    outletsCsv: fs.readFileSync(path.join(DATA_DIR, 'outlets.csv'), 'utf8'),
    billingCsv: fs.readFileSync(path.join(DATA_DIR, 'billing-monthly.csv'), 'utf8'),
    visitsCsv: fs.readFileSync(path.join(DATA_DIR, 'visit-log.csv'), 'utf8'),
  };

  const first = buildImportPayload(input);
  const second = buildImportPayload(input);

  // Repeatable output
  assert.deepEqual(first.summary, second.summary);
  assert.deepEqual(first.outlets, second.outlets);

  // Exact counts & rules
  assert.equal(first.users.length, 12);
  assert.equal(first.outlets.length, 820); // flagged, never merged
  assert.equal(first.monthlyBilling.length, 2142);
  assert.equal(first.legacyVisits.length, 5904);
  assert.equal(first.unmappedRows.outlets.length, 0);
  assert.equal(first.unmappedRows.billing.length, 0);
  assert.equal(first.unmappedRows.visits.length, 0);

  // COD, 0, and unknown kept distinct
  assert.equal(first.summary.creditTerms.cod, 103);
  assert.equal(first.summary.creditTerms.zero_days, 99);
  assert.equal(first.summary.creditTerms.unknown, 108);

  // Blank outlet names stay null (never invented)
  assert.equal(first.outlets.filter((o) => o.outlet_name === null).length, 9);

  // All legacy visits are unverified
  assert.ok(first.legacyVisits.every((v) => v.verification_status === 'unverified'));

  // Known duplicate pair OA0806 <-> OA0007 is flagged and NOT merged
  const oa0007 = first.outlets.find((o) => o.outlet_code === 'OA0007');
  const oa0806 = first.outlets.find((o) => o.outlet_code === 'OA0806');
  assert.equal(oa0007.possible_duplicate, true);
  assert.ok(oa0007.duplicate_of_codes.includes('OA0806'));
  assert.equal(oa0806.possible_duplicate, true);
  assert.ok(oa0806.duplicate_of_codes.includes('OA0007'));
});
