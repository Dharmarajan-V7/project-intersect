export const TOWN_ALIASES = Object.freeze({
  mdu: 'Madurai',
  madras: 'Chennai',
  nellai: 'Tirunelveli',
  tanjore: 'Thanjavur',
  cbe: 'Coimbatore',
  tiruchirappalli: 'Trichy',
  tiruppur: 'Tirupur',
});

const MONTH_ABBR = Object.freeze({
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
});

const VALID_STATUSES = new Set(['active', 'dormant', 'hold', 'inactive']);

const PURPOSE_MAP = Object.freeze({
  'routine visit': 'routine_visit',
  routine: 'routine_visit',
  'follow up': 'follow_up',
  followup: 'follow_up',
  'new onboarding': 'new_onboarding',
  collection: 'collection',
  order: 'order',
  complaint: 'complaint',
  'stock check': 'stock_check',
});

/**
 * RFC-4180 compliant CSV parser handling CRLF/LF, BOM, and quoted fields.
 */
export function parseCSV(text) {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  while (rows.length > 0 && rows[rows.length - 1].every((c) => c === '')) {
    rows.pop();
  }

  if (rows.length === 0) return { headers: [], records: [] };

  const headers = rows[0].map((h) => h.trim());
  const records = rows.slice(1).map((cols, idx) => {
    const obj = { __line: idx + 2, __colCount: cols.length };
    headers.forEach((h, i) => {
      obj[h] = cols[i] ?? '';
    });
    return obj;
  });

  return { headers, records };
}

export function normalizeNullableText(raw) {
  if (raw == null) return null;
  const trimmed = String(raw).trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * Maps a raw town name to one of the canonical territories in bdms.csv.
 * Matches ignoring case plus the explicit alias list. Returns null for unknown
 * spellings instead of guessing.
 */
export function mapTownToTerritory(rawTown, canonicalTerritories) {
  const cleaned = normalizeNullableText(rawTown);
  if (!cleaned) return null;
  const key = cleaned.toLowerCase();

  const byLower =
    canonicalTerritories instanceof Map
      ? canonicalTerritories
      : new Map(canonicalTerritories.map((t) => [t.trim().toLowerCase(), t.trim()]));

  if (byLower.has(key)) return byLower.get(key);

  const aliasTarget = TOWN_ALIASES[key];
  if (aliasTarget && byLower.has(aliasTarget.toLowerCase())) {
    return byLower.get(aliasTarget.toLowerCase());
  }

  return null;
}

/**
 * Normalizes outlet status. Blank or unknown -> 'unknown' (never guessed as 'active').
 */
export function normalizeStatus(rawStatus) {
  const cleaned = normalizeNullableText(rawStatus);
  if (!cleaned) return { status: 'unknown', unknownRaw: null };
  const lower = cleaned.toLowerCase();
  if (VALID_STATUSES.has(lower)) return { status: lower, unknownRaw: null };
  return { status: 'unknown', unknownRaw: cleaned };
}

/**
 * Normalizes credit days while keeping COD, 0 days, and blank/unknown strictly distinct:
 * - blank  -> { credit_term: 'unknown', credit_days: null }
 * - 'COD'  -> { credit_term: 'cod',     credit_days: null }
 * - '0'    -> { credit_term: 'days',    credit_days: 0 }
 * - '30 days' / '30' -> { credit_term: 'days', credit_days: 30 }
 */
export function normalizeCreditDays(rawCredit) {
  const cleaned = normalizeNullableText(rawCredit);
  if (!cleaned) return { credit_term: 'unknown', credit_days: null, unknownRaw: null };

  const lower = cleaned.toLowerCase();
  if (lower === 'cod') {
    return { credit_term: 'cod', credit_days: null, unknownRaw: null };
  }

  const m = lower.match(/^(\d+)(?:\s*days?)?$/);
  if (m) {
    const days = Number.parseInt(m[1], 10);
    if (Number.isSafeInteger(days) && days >= 0) {
      return { credit_term: 'days', credit_days: days, unknownRaw: null };
    }
  }

  return { credit_term: 'unknown', credit_days: null, unknownRaw: cleaned };
}

/**
 * Normalizes Indian mobile numbers to E.164 (+91XXXXXXXXXX).
 * Blank and literal '0' return null (never invented).
 */
export function normalizePhone(rawPhone) {
  const cleaned = normalizeNullableText(rawPhone);
  if (!cleaned || cleaned === '0') return { phone: null, invalidRaw: null };

  const digits = cleaned.replace(/\D/g, '');
  if (!digits || digits === '0') return { phone: null, invalidRaw: null };

  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return { phone: `+91${digits}`, invalidRaw: null };
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
    return { phone: `+${digits}`, invalidRaw: null };
  }

  return { phone: null, invalidRaw: cleaned };
}

function isValidCalendarDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function formatISODate(year, month, day) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Normalizes dates to YYYY-MM-DD.
 * Slash dates are strictly interpreted as day/month/year (DD/MM/YYYY).
 */
export function normalizeDate(rawDate) {
  const cleaned = normalizeNullableText(rawDate);
  if (!cleaned) return { date: null, format: 'blank', invalidRaw: null };

  // YYYY-MM-DD
  let m = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (isValidCalendarDate(y, mo, d)) {
      return { date: formatISODate(y, mo, d), format: 'iso', invalidRaw: null };
    }
    return { date: null, format: 'invalid', invalidRaw: cleaned };
  }

  // D/M/YYYY or DD/MM/YYYY (strictly day/month/year)
  m = cleaned.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
    if (isValidCalendarDate(y, mo, d)) {
      return {
        date: formatISODate(y, mo, d),
        format: d <= 12 && mo <= 12 ? 'dmy_ambiguous' : 'dmy',
        invalidRaw: null,
      };
    }
    return { date: null, format: 'invalid', invalidRaw: cleaned };
  }

  // DD-Mon-YY or DD-Mon-YYYY
  m = cleaned.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{2}|\d{4})$/);
  if (m) {
    const moStr = MONTH_ABBR[m[2].toLowerCase()];
    if (!moStr) return { date: null, format: 'invalid', invalidRaw: cleaned };
    const d = Number(m[1]);
    const mo = Number(moStr);
    const rawYear = Number(m[3]);
    const y = m[3].length === 2 ? (rawYear <= 30 ? 2000 + rawYear : 1900 + rawYear) : rawYear;
    if (isValidCalendarDate(y, mo, d)) {
      return { date: formatISODate(y, mo, d), format: 'd_mon_y', invalidRaw: null };
    }
    return { date: null, format: 'invalid', invalidRaw: cleaned };
  }

  return { date: null, format: 'invalid', invalidRaw: cleaned };
}

export function normalizeTime(rawTime) {
  const cleaned = normalizeNullableText(rawTime);
  if (!cleaned) return { time: null, invalidRaw: null };

  const m = cleaned.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return { time: null, invalidRaw: cleaned };

  const hh = Number(m[1]), mm = Number(m[2]), ss = Number(m[3] ?? '0');
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) {
    return { time: null, invalidRaw: cleaned };
  }
  return {
    time: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`,
    invalidRaw: null,
  };
}

export function normalizePurpose(rawPurpose) {
  const cleaned = normalizeNullableText(rawPurpose);
  if (!cleaned) return { purpose: null, unknownRaw: null };
  const mapped = PURPOSE_MAP[cleaned.toLowerCase()];
  if (mapped) return { purpose: mapped, unknownRaw: null };
  return { purpose: 'other', unknownRaw: cleaned };
}

export function normalizeOutletNameForDupCheck(name) {
  if (!name) return null;
  const cleaned = name
    .toLowerCase()
    .replace(/\s*-\s*branch\b/g, '')
    .replace(/\bbranch\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return cleaned === '' ? null : cleaned;
}

export function hasBranchSuffix(name) {
  if (!name) return false;
  return /\s*-\s*branch\b/i.test(name);
}

/**
 * Normalizes and validates all four CSV datasets in memory without modifying source files.
 */
export function buildImportPayload({ bdmsCsv, outletsCsv, billingCsv, visitsCsv }) {
  const bdmsParsed = parseCSV(bdmsCsv);
  const outletsParsed = parseCSV(outletsCsv);
  const billingParsed = parseCSV(billingCsv);
  const visitsParsed = parseCSV(visitsCsv);

  const unmappedRows = {
    bdms: [],
    outlets: [],
    billing: [],
    visits: [],
  };

  const anomalies = {
    bdmMissingOrInvalidPhone: [],
    outletBlankNames: [],
    outletTrimmedNames: [],
    outletMissingCoords: [],
    outletInvalidCoords: [],
    outletInvalidPhone: [],
    outletInvalidDate: [],
    outletUnknownStatus: [],
    outletUnknownCredit: [],
    billingZeroRows: [],
    billingInvalidRows: [],
    visitBlankOutletName: [],
    visitBlankCheckIn: [],
    visitInvalidCheckIn: [],
    visitInvalidDate: [],
    visitInvalidDuration: [],
    visitUnknownPurpose: [],
    visitTerritoryMismatchCount: 0,
    visitSuspiciousTimeCount: 0,
    visitDuplicateSameDayOutletCount: 0,
    visitOverlappingCheckInCount: 0,
  };

  // 1. BDMs -> users
  const users = [];
  const territoryMap = new Map(); // lower -> canonical
  const bdmByCode = new Map();
  const bdmByTerritory = new Map();

  for (const r of bdmsParsed.records) {
    const bdm_code = normalizeNullableText(r['BDM Code']);
    const full_name = normalizeNullableText(r.Name);
    const territory = normalizeNullableText(r.Territory);
    const { phone, invalidRaw } = normalizePhone(r.Phone);
    const { date: joined_date, invalidRaw: badDate } = normalizeDate(r.Joined);

    if (!bdm_code || !full_name || !territory || badDate) {
      unmappedRows.bdms.push({ line: r.__line, row: r, reason: 'missing_required_or_bad_date' });
      continue;
    }

    if (invalidRaw || !phone) {
      anomalies.bdmMissingOrInvalidPhone.push({ bdm_code, full_name, raw_phone: r.Phone });
    }

    const user = {
      bdm_code,
      full_name,
      role: 'bdm',
      territory,
      phone,
      joined_date,
    };
    users.push(user);
    territoryMap.set(territory.toLowerCase(), territory);
    bdmByCode.set(bdm_code, user);
    bdmByTerritory.set(territory, user);
  }

  // 2. Outlets
  const outlets = [];
  const outletByCode = new Map();

  for (const r of outletsParsed.records) {
    const outlet_code = normalizeNullableText(r['Outlet Code']);
    const raw_town = r.Town ?? '';
    const territory = mapTownToTerritory(raw_town, territoryMap);

    if (!outlet_code) {
      unmappedRows.outlets.push({ line: r.__line, outlet_code: null, raw_town, reason: 'missing_outlet_code' });
      continue;
    }
    if (!territory) {
      unmappedRows.outlets.push({
        line: r.__line,
        outlet_code,
        outlet_name: r['Outlet Name'],
        raw_town,
        reason: 'unknown_town_spelling',
      });
      continue;
    }

    const assignedBdm = bdmByTerritory.get(territory);
    if (!assignedBdm) {
      unmappedRows.outlets.push({
        line: r.__line,
        outlet_code,
        raw_town,
        territory,
        reason: 'no_bdm_for_territory',
      });
      continue;
    }

    const rawName = r['Outlet Name'] ?? '';
    const outlet_name = normalizeNullableText(rawName);
    if (!outlet_name) {
      anomalies.outletBlankNames.push(outlet_code);
    } else if (rawName !== outlet_name) {
      anomalies.outletTrimmedNames.push(outlet_code);
    }

    const { status, unknownRaw: unknownStatus } = normalizeStatus(r.Status);
    if (unknownStatus) anomalies.outletUnknownStatus.push({ outlet_code, raw: unknownStatus });

    const { credit_term, credit_days, unknownRaw: unknownCredit } = normalizeCreditDays(r['Credit Days']);
    if (unknownCredit) anomalies.outletUnknownCredit.push({ outlet_code, raw: unknownCredit });

    const { phone, invalidRaw: badPhone } = normalizePhone(r.Phone);
    if (badPhone) anomalies.outletInvalidPhone.push({ outlet_code, raw: badPhone });

    const { date: onboarded_date, invalidRaw: badDate } = normalizeDate(r.Onboarded);
    if (badDate) anomalies.outletInvalidDate.push({ outlet_code, raw: badDate });

    const latRaw = normalizeNullableText(r.Latitude);
    const lngRaw = normalizeNullableText(r.Longitude);
    let latitude = null;
    let longitude = null;
    if (latRaw === null && lngRaw === null) {
      anomalies.outletMissingCoords.push(outlet_code);
    } else if (latRaw === null || lngRaw === null) {
      anomalies.outletInvalidCoords.push({ outlet_code, latRaw, lngRaw, reason: 'partial_coords' });
    } else {
      const lat = Number(latRaw);
      const lng = Number(lngRaw);
      if (Number.isNaN(lat) || Number.isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        anomalies.outletInvalidCoords.push({ outlet_code, latRaw, lngRaw, reason: 'out_of_range' });
      } else {
        latitude = lat;
        longitude = lng;
      }
    }

    const outlet = {
      outlet_code,
      outlet_name,
      outlet_type: normalizeNullableText(r.Type),
      raw_town: raw_town.trim(),
      territory,
      assigned_bdm_code: assignedBdm.bdm_code,
      owner_name: normalizeNullableText(r['Owner Name']),
      phone,
      onboarded_date,
      credit_term,
      credit_days,
      latitude,
      longitude,
      status,
      possible_duplicate: false,
      duplicate_reasons: [],
      duplicate_group_keys: [],
      duplicate_of_codes: [],
    };

    outlets.push(outlet);
    outletByCode.set(outlet_code, outlet);
  }

  // Flag possible duplicate outlets WITHOUT merging them
  const byPhone = new Map();
  const byNameTerritory = new Map();

  for (const o of outlets) {
    if (o.phone) {
      if (!byPhone.has(o.phone)) byPhone.set(o.phone, []);
      byPhone.get(o.phone).push(o);
    }
    const normName = normalizeOutletNameForDupCheck(o.outlet_name);
    if (normName) {
      const key = `${o.territory.toLowerCase()}::${normName}`;
      if (!byNameTerritory.has(key)) byNameTerritory.set(key, []);
      byNameTerritory.get(key).push(o);
    }
  }

  const addDupFlag = (outlet, reason, groupKey, peers) => {
    outlet.possible_duplicate = true;
    if (!outlet.duplicate_reasons.includes(reason)) outlet.duplicate_reasons.push(reason);
    if (!outlet.duplicate_group_keys.includes(groupKey)) outlet.duplicate_group_keys.push(groupKey);
    for (const p of peers) {
      if (p.outlet_code !== outlet.outlet_code && !outlet.duplicate_of_codes.includes(p.outlet_code)) {
        outlet.duplicate_of_codes.push(p.outlet_code);
      }
    }
  };

  let phoneDupGroupCount = 0;
  for (const [phone, group] of byPhone.entries()) {
    if (group.length > 1) {
      phoneDupGroupCount++;
      for (const o of group) {
        addDupFlag(o, 'shared_phone', `phone:${phone}`, group);
      }
    }
  }

  let nameTerrDupGroupCount = 0;
  for (const [key, group] of byNameTerritory.entries()) {
    if (group.length > 1) {
      nameTerrDupGroupCount++;
      for (const o of group) {
        addDupFlag(o, 'same_name_and_territory', `name_terr:${key}`, group);
        if (hasBranchSuffix(o.outlet_name) && !o.duplicate_reasons.includes('branch_suffix')) {
          o.duplicate_reasons.push('branch_suffix');
        }
      }
    }
  }

  for (const o of outlets) {
    o.duplicate_of_codes.sort();
    o.duplicate_reasons.sort();
    o.duplicate_group_keys.sort();
  }

  // 3. Monthly billing
  const monthlyBilling = [];
  for (const r of billingParsed.records) {
    const outlet_code = normalizeNullableText(r['Outlet Code']);
    const monthRaw = normalizeNullableText(r.Month);
    if (!outlet_code || !outletByCode.has(outlet_code)) {
      unmappedRows.billing.push({
        line: r.__line,
        outlet_code,
        month: monthRaw,
        reason: 'unknown_outlet_code',
      });
      continue;
    }

    if (!monthRaw || !/^\d{4}-\d{2}$/.test(monthRaw)) {
      anomalies.billingInvalidRows.push({ line: r.__line, outlet_code, month: monthRaw, reason: 'invalid_month' });
      continue;
    }
    const billing_month = `${monthRaw}-01`;
    const units = Number(r.Units);
    const value_inr = Number(r.Value);
    if (
      r.Units.trim() === '' ||
      !Number.isInteger(units) ||
      units < 0 ||
      r.Value.trim() === '' ||
      Number.isNaN(value_inr) ||
      value_inr < 0
    ) {
      anomalies.billingInvalidRows.push({
        line: r.__line,
        outlet_code,
        month: monthRaw,
        units: r.Units,
        value: r.Value,
        reason: 'invalid_numeric',
      });
      continue;
    }

    if (units === 0 || value_inr === 0) {
      anomalies.billingZeroRows.push({ outlet_code, month: monthRaw, units, value_inr });
    }

    monthlyBilling.push({ outlet_code, billing_month, units, value_inr });
  }

  // 4. Legacy visits (ALWAYS verification_status = 'unverified')
  const legacyVisits = [];
  const sameDayOutletGroups = new Map();
  const sameTimeBdmGroups = new Map();

  for (const r of visitsParsed.records) {
    const legacy_visit_id = normalizeNullableText(r['Visit ID']);
    const bdm_code = normalizeNullableText(r['BDM Code']);
    const outlet_code = normalizeNullableText(r['Outlet Code']);

    if (!legacy_visit_id || !bdm_code || !outlet_code) {
      unmappedRows.visits.push({ line: r.__line, legacy_visit_id, bdm_code, outlet_code, reason: 'missing_key' });
      continue;
    }
    if (!bdmByCode.has(bdm_code)) {
      unmappedRows.visits.push({ line: r.__line, legacy_visit_id, bdm_code, outlet_code, reason: 'unknown_bdm_code' });
      continue;
    }
    if (!outletByCode.has(outlet_code)) {
      unmappedRows.visits.push({ line: r.__line, legacy_visit_id, bdm_code, outlet_code, reason: 'unknown_outlet_code' });
      continue;
    }

    const { date: visit_date, invalidRaw: badDate } = normalizeDate(r['Visit Date']);
    if (!visit_date || badDate) {
      anomalies.visitInvalidDate.push({ legacy_visit_id, raw: r['Visit Date'] });
      unmappedRows.visits.push({
        line: r.__line,
        legacy_visit_id,
        bdm_code,
        outlet_code,
        raw_date: r['Visit Date'],
        reason: 'invalid_visit_date',
      });
      continue;
    }

    const { time: check_in_time, invalidRaw: badTime } = normalizeTime(r['Check In']);
    if (!check_in_time) {
      if (badTime) anomalies.visitInvalidCheckIn.push({ legacy_visit_id, raw: badTime });
      else anomalies.visitBlankCheckIn.push(legacy_visit_id);
    }

    const durRaw = normalizeNullableText(r['Duration (mins)']);
    let duration_mins = null;
    if (durRaw !== null) {
      const d = Number(durRaw);
      if (!Number.isInteger(d) || d < 0) {
        anomalies.visitInvalidDuration.push({ legacy_visit_id, raw: durRaw });
      } else {
        duration_mins = d;
      }
    }

    const { purpose, unknownRaw: unknownPurpose } = normalizePurpose(r.Purpose);
    if (unknownPurpose) anomalies.visitUnknownPurpose.push({ legacy_visit_id, raw: unknownPurpose });

    const csv_outlet_name = normalizeNullableText(r['Outlet Name']);
    if (!csv_outlet_name) anomalies.visitBlankOutletName.push(legacy_visit_id);

    const bdm = bdmByCode.get(bdm_code);
    const outlet = outletByCode.get(outlet_code);
    const territory_mismatch = bdm.territory !== outlet.territory;
    if (territory_mismatch) anomalies.visitTerritoryMismatchCount++;

    let suspicious_time = false;
    if (check_in_time) {
      const hour = Number(check_in_time.slice(0, 2));
      suspicious_time = hour < 8 || hour >= 18;
      if (suspicious_time) anomalies.visitSuspiciousTimeCount++;
    }

    const visit = {
      legacy_visit_id,
      bdm_code,
      outlet_code,
      csv_outlet_name,
      visit_date,
      check_in_time,
      duration_mins,
      purpose,
      raw_purpose: normalizeNullableText(r.Purpose),
      remarks: normalizeNullableText(r.Remarks),
      raw_visit_date: normalizeNullableText(r['Visit Date']),
      raw_check_in: normalizeNullableText(r['Check In']),
      verification_status: 'unverified',
      territory_mismatch,
      suspicious_time,
      duplicate_same_day_outlet: false,
      overlapping_checkin: false,
    };

    legacyVisits.push(visit);

    const k1 = `${bdm_code}::${outlet_code}::${visit_date}`;
    if (!sameDayOutletGroups.has(k1)) sameDayOutletGroups.set(k1, []);
    sameDayOutletGroups.get(k1).push(visit);

    if (check_in_time) {
      const k2 = `${bdm_code}::${visit_date}::${check_in_time}`;
      if (!sameTimeBdmGroups.has(k2)) sameTimeBdmGroups.set(k2, []);
      sameTimeBdmGroups.get(k2).push(visit);
    }
  }

  for (const group of sameDayOutletGroups.values()) {
    if (group.length > 1) {
      for (const v of group) {
        v.duplicate_same_day_outlet = true;
        anomalies.visitDuplicateSameDayOutletCount++;
      }
    }
  }

  for (const group of sameTimeBdmGroups.values()) {
    if (group.length > 1) {
      for (const v of group) {
        v.overlapping_checkin = true;
        anomalies.visitOverlappingCheckInCount++;
      }
    }
  }

  // Build per-territory summary
  const territoryCounts = new Map();
  for (const u of users) {
    territoryCounts.set(u.territory, {
      territory: u.territory,
      bdm_code: u.bdm_code,
      bdm_name: u.full_name,
      outlets: 0,
      active: 0,
      dormant: 0,
      hold: 0,
      inactive: 0,
      unknown_status: 0,
      flagged_duplicates: 0,
      billing_rows: 0,
      legacy_visits_by_outlet: 0,
      legacy_visits_by_bdm: 0,
    });
  }

  for (const o of outlets) {
    const s = territoryCounts.get(o.territory);
    s.outlets++;
    if (o.status === 'unknown') s.unknown_status++;
    else s[o.status]++;
    if (o.possible_duplicate) s.flagged_duplicates++;
  }
  for (const b of monthlyBilling) {
    const o = outletByCode.get(b.outlet_code);
    territoryCounts.get(o.territory).billing_rows++;
  }
  for (const v of legacyVisits) {
    const o = outletByCode.get(v.outlet_code);
    const b = bdmByCode.get(v.bdm_code);
    territoryCounts.get(o.territory).legacy_visits_by_outlet++;
    territoryCounts.get(b.territory).legacy_visits_by_bdm++;
  }

  const flaggedOutletsCount = outlets.filter((o) => o.possible_duplicate).length;

  return {
    users,
    outlets,
    monthlyBilling,
    legacyVisits,
    unmappedRows,
    anomalies,
    summary: {
      counts: {
        users: users.length,
        outlets: outlets.length,
        flagged_duplicate_outlets: flaggedOutletsCount,
        phone_duplicate_groups: phoneDupGroupCount,
        name_territory_duplicate_groups: nameTerrDupGroupCount,
        monthly_billing: monthlyBilling.length,
        legacy_visits: legacyVisits.length,
        unmapped_bdms: unmappedRows.bdms.length,
        unmapped_outlets: unmappedRows.outlets.length,
        unmapped_billing: unmappedRows.billing.length,
        unmapped_visits: unmappedRows.visits.length,
      },
      creditTerms: {
        cod: outlets.filter((o) => o.credit_term === 'cod').length,
        zero_days: outlets.filter((o) => o.credit_term === 'days' && o.credit_days === 0).length,
        positive_days: outlets.filter((o) => o.credit_term === 'days' && o.credit_days > 0).length,
        unknown: outlets.filter((o) => o.credit_term === 'unknown').length,
      },
      territoryBreakdown: [...territoryCounts.values()],
    },
  };
}
