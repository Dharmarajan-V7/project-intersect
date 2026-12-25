import type { CreditTerm, MonthlyBillingRow } from './types';

export const APP_TIMEZONE = 'Asia/Kolkata';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const numberFormatter = new Intl.NumberFormat('en-IN');

export function formatINR(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return '—';
  }
  return inrFormatter.format(Number(value));
}

export function formatIndianNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return '—';
  }
  return numberFormatter.format(Number(value));
}

/**
 * Keeps COD, 0 days, positive days, and unknown/blank strictly distinct.
 */
export function formatCreditTerms(term: CreditTerm, days: number | null): string {
  if (term === 'cod') return 'COD';
  if (term === 'days' && days !== null) {
    return days === 0 ? '0 days' : `${days} days`;
  }
  return 'Unknown';
}

export function getTodayIST(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * Converts YYYY-MM-01 into e.g. "July 2026" using Asia/Kolkata safely.
 */
export function formatBillingMonth(billingMonth: string | null | undefined): string {
  if (!billingMonth) return 'No billing data';
  const match = billingMonth.match(/^(\d{4})-(\d{2})/);
  if (!match) return billingMonth;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const dt = new Date(Date.UTC(year, month - 1, 15));
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: APP_TIMEZONE,
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

export function formatBillingMonthShort(billingMonth: string): string {
  const match = billingMonth.match(/^(\d{4})-(\d{2})/);
  if (!match) return billingMonth;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 15));
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: APP_TIMEZONE,
    month: 'short',
    year: '2-digit',
  }).format(dt);
}

export function formatDateIST(isoDateOrTimestamp: string | null | undefined): string {
  if (!isoDateOrTimestamp) return '—';
  const dateOnly = isoDateOrTimestamp.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dt = dateOnly
    ? new Date(Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 6, 0, 0))
    : new Date(isoDateOrTimestamp);
  if (Number.isNaN(dt.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: APP_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(dt);
}

export function formatDateTimeIST(isoTimestamp: string | null | undefined): string {
  if (!isoTimestamp) return '—';
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: APP_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(dt);
}

/**
 * Steps backward by N calendar months from a YYYY-MM-01 date string.
 */
export function shiftMonth(billingMonth: string, deltaMonths: number): string {
  const match = billingMonth.match(/^(\d{4})-(\d{2})/);
  if (!match) throw new Error(`Invalid billing month: ${billingMonth}`);
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1 + deltaMonths, 1));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}-01`;
}

export function getLastNMonths(latestMonth: string, count: number): string[] {
  const months: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    months.push(shiftMonth(latestMonth, -i));
  }
  return months;
}

export interface SixMonthSeriesPoint {
  month: string;
  label: string;
  units: number;
  valueInr: number;
  hasRow: boolean;
}

export interface MoMChange {
  latestMonth: string;
  previousMonth: string;
  unitsDelta: number;
  valueDelta: number;
  valuePct: number | null; // null when previous value is 0
}

export function buildSixMonthBillingSummary(
  rows: Pick<MonthlyBillingRow, 'billing_month' | 'units' | 'value_inr'>[],
  latestMonth: string
): { series: SixMonthSeriesPoint[]; mom: MoMChange } {
  const byMonth = new Map(rows.map((r) => [r.billing_month.slice(0, 7), r]));
  const months = getLastNMonths(latestMonth, 6);

  const series: SixMonthSeriesPoint[] = months.map((m) => {
    const row = byMonth.get(m.slice(0, 7));
    return {
      month: m,
      label: formatBillingMonthShort(m),
      units: row ? Number(row.units) : 0,
      valueInr: row ? Number(row.value_inr) : 0,
      hasRow: Boolean(row),
    };
  });

  const latest = series[series.length - 1];
  const prev = series[series.length - 2];
  const unitsDelta = latest.units - prev.units;
  const valueDelta = latest.valueInr - prev.valueInr;
  const valuePct = prev.valueInr > 0 ? (valueDelta / prev.valueInr) * 100 : null;

  return {
    series,
    mom: {
      latestMonth: latest.month,
      previousMonth: prev.month,
      unitsDelta,
      valueDelta,
      valuePct,
    },
  };
}
