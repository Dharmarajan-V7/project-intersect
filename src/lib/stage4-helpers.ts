/**
 * Pure Stage 4 helpers: phone validation, optional single missing-detail selector,
 * weekly beat plan pre-fill, "where time goes" bucket math, and safe CSV export escaping.
 */

export const TN_TERRITORIES = [
  'Chennai', 'Madurai', 'Karur', 'Tirupur', 'Vellore', 'Thanjavur',
  'Dindigul', 'Coimbatore', 'Trichy', 'Tirunelveli', 'Erode', 'Salem',
] as const;

export const OUTLET_STATUS_OPTIONS = [
  'active', 'dormant', 'hold', 'inactive', 'unknown',
] as const;

export const PAYMENT_MODES = [
  { value: 'upi', label: 'UPI' },
  { value: 'neft_rtgs', label: 'NEFT / RTGS' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'other', label: 'Other' },
] as const;

export function validateAndNormalizeIndianPhone(raw: string): string | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
    return `+${digits}`;
  }
  return null;
}

/**
 * Returns AT MOST ONE missing detail to optionally ask the BDM during a visit,
 * outside the 5 checklist items. Never blocks a visit.
 */
export function pickSingleMissingDetailPrompt(outlet: {
  phone: string | null;
  outlet_name: string | null;
}): { field: 'phone' | 'outlet_name'; label: string; placeholder: string } | null {
  if (!outlet.phone || outlet.phone.trim() === '') {
    return {
      field: 'phone',
      label: 'Phone number',
      placeholder: '10-digit mobile number (optional)',
    };
  }
  if (!outlet.outlet_name || outlet.outlet_name.trim() === '') {
    return {
      field: 'outlet_name',
      label: 'Shop name',
      placeholder: 'Registered shop name (optional)',
    };
  }
  return null;
}

export type TimeBucket = 'billed_last_month' | 'quiet' | 'never_billed';

export interface TimeBucketStats {
  billed_last_month: { visits: number; minutes: number };
  quiet: { visits: number; minutes: number };
  never_billed: { visits: number; minutes: number };
}

export function classifyOutletBillingBucket(
  outletBillingRows: { billing_month: string; value_inr: number; units: number }[],
  lastMonthKey: string | null
): TimeBucket {
  const positiveRows = outletBillingRows.filter((r) => Number(r.value_inr) > 0 || Number(r.units) > 0);
  if (positiveRows.length === 0) return 'never_billed';
  if (lastMonthKey && positiveRows.some((r) => r.billing_month.slice(0, 7) === lastMonthKey)) {
    return 'billed_last_month';
  }
  return 'quiet';
}

export function computeWhereTimeGoes(
  visits: { outlet_id: string; duration_seconds: number | null }[],
  bucketByOutlet: Map<string, TimeBucket>
): TimeBucketStats {
  const stats: TimeBucketStats = {
    billed_last_month: { visits: 0, minutes: 0 },
    quiet: { visits: 0, minutes: 0 },
    never_billed: { visits: 0, minutes: 0 },
  };
  for (const v of visits) {
    const bucket = bucketByOutlet.get(v.outlet_id) ?? 'never_billed';
    stats[bucket].visits += 1;
    stats[bucket].minutes += Math.round((v.duration_seconds ?? 0) / 60);
  }
  return stats;
}

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  // Neutralize CSV formula injection (Excel / Google Sheets)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

/**
 * Simple RFC-4180 CSV line parser supporting quoted fields and escaped quotes.
 */
export function parseRfc4180Csv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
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
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (src[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c !== '')) rows.push(row);
  }
  return rows;
}

/**
 * Verifies magic bytes of uploaded image buffers (JPEG, PNG, WebP).
 */
export function hasValidImageMagicBytes(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) return true;
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) return true;
  return false;
}

export function buildCsv(headers: string[], rows: unknown[][]): string {
  return [
    headers.map(csvCell).join(','),
    ...rows.map((r) => r.map(csvCell).join(',')),
  ].join('\r\n');
}

/**
 * Generates Mon..Sat dates (YYYY-MM-DD) for the week starting from a given IST date.
 */
export function getWeekDatesIST(todayIST: string, days = 6): string[] {
  const [y, m, d] = todayIST.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const out: string[] = [];
  for (let i = 0; i < days; i++) {
    const cur = new Date(dt.getTime() + i * 86400000);
    out.push(cur.toISOString().slice(0, 10));
  }
  return out;
}

export function prefillWeeklyBeatPlan(
  suggestedOutletIds: string[],
  weekDates: string[]
): { planned_date: string; outlet_id: string; stop_sequence: number }[] {
  if (weekDates.length === 0) return [];
  const seqPerDay = new Map<string, number>();
  return suggestedOutletIds.map((outletId, idx) => {
    const date = weekDates[idx % weekDates.length];
    const seq = (seqPerDay.get(date) ?? 0) + 1;
    seqPerDay.set(date, seq);
    return {
      planned_date: date,
      outlet_id: outletId,
      stop_sequence: seq,
    };
  });
}
