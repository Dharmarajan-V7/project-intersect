export interface CollectionForBalance {
  id?: string;
  visit_id?: string | null;
  amount_inr: number | string;
  collected_date_ist?: string | null; // YYYY-MM-DD (used for legacy date-only entries)
  collected_at?: string | null; // ISO timestamp (server-controlled)
  status?: string | null;
}

export interface OutletBalanceSummary {
  hasBalance: boolean;
  openingInr: number | null;
  updatedAt: string | null; // Exact server save timestamp (ISO) for manual entries
  asOfDate: string | null; // Legacy date-only fallback (YYYY-MM-DD) when updatedAt is null
  isDateOnlyLegacy: boolean;
  collectedSinceInr: number; // Real collections after save time (or after legacy date)
  simulatedCollectedSinceInr: number; // Simulated collections after save time
  balanceLeftInr: number | null; // Real balance = openingInr - collectedSinceInr
  testBalanceLeftInr: number | null; // Test balance = real balance - simulatedCollectedSinceInr
}

function roundInr(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Computes an outlet's outstanding balance from its manually entered amount:
 * - For timestamped entries (`updatedAt` present): subtracts collections whose `collected_at`
 *   is strictly AFTER `updatedAt`. So saving a new balance replaces it from that exact moment.
 * - For legacy date-only entries (`updatedAt` missing, `asOfDate` present): treats the entry
 *   as including all collections on that date (subtracts only `collected_date_ist > asOfDate`).
 * - Simulated collections NEVER change the real balance; in SIMULATION_MODE they are subtracted
 *   from the separate `testBalanceLeftInr` ("Test balance").
 * - When no figure has been entered, returns `hasBalance: false` and `null` balances (never ₹0).
 */
export function computeOutletBalance(params: {
  openingInr: number | string | null | undefined;
  updatedAt?: string | null | undefined;
  asOfDate?: string | null | undefined;
  collections: CollectionForBalance[];
  simulatedVisitIds: Set<string>;
}): OutletBalanceSummary {
  const { openingInr, updatedAt, asOfDate, collections, simulatedVisitIds } = params;

  const hasOpening =
    openingInr !== null &&
    openingInr !== undefined &&
    openingInr !== '' &&
    Number.isFinite(Number(openingInr)) &&
    Number(openingInr) >= 0;

  const updatedMs = updatedAt ? new Date(updatedAt).getTime() : Number.NaN;
  const hasUpdatedAt = Number.isFinite(updatedMs);

  const normalizedDate = asOfDate ? asOfDate.trim().slice(0, 10) : '';
  const hasAsOfDate = isValidIsoDate(normalizedDate);

  if (!hasOpening || (!hasUpdatedAt && !hasAsOfDate)) {
    return {
      hasBalance: false,
      openingInr: null,
      updatedAt: null,
      asOfDate: null,
      isDateOnlyLegacy: false,
      collectedSinceInr: 0,
      simulatedCollectedSinceInr: 0,
      balanceLeftInr: null,
      testBalanceLeftInr: null,
    };
  }

  const opening = roundInr(Number(openingInr));
  const isDateOnlyLegacy = !hasUpdatedAt && hasAsOfDate;
  let realTotal = 0;
  let simTotal = 0;

  for (const col of collections) {
    const status = col.status ?? 'recorded';
    if (status === 'bounced' || status === 'cancelled') continue;

    const amt = Number(col.amount_inr);
    if (!Number.isFinite(amt) || amt <= 0) continue;

    let isAfter = false;
    if (hasUpdatedAt) {
      if (col.collected_at) {
        const colMs = new Date(col.collected_at).getTime();
        if (Number.isFinite(colMs)) {
          isAfter = colMs > updatedMs;
        }
      } else if (col.collected_date_ist && hasAsOfDate) {
        isAfter = col.collected_date_ist.slice(0, 10) > normalizedDate;
      }
    } else if (col.collected_date_ist) {
      // Legacy date-only entry: includes all collections on that date
      isAfter = col.collected_date_ist.slice(0, 10) > normalizedDate;
    }

    if (!isAfter) continue;

    const isSim = Boolean(col.visit_id && simulatedVisitIds.has(col.visit_id));
    if (isSim) {
      simTotal += amt;
    } else {
      realTotal += amt;
    }
  }

  const collectedSinceInr = roundInr(realTotal);
  const simulatedCollectedSinceInr = roundInr(simTotal);
  const balanceLeftInr = roundInr(opening - collectedSinceInr);
  const testBalanceLeftInr = roundInr(balanceLeftInr - simulatedCollectedSinceInr);

  return {
    hasBalance: true,
    openingInr: opening,
    updatedAt: hasUpdatedAt ? new Date(updatedMs).toISOString() : null,
    asOfDate: hasAsOfDate ? normalizedDate : null,
    isDateOnlyLegacy,
    collectedSinceInr,
    simulatedCollectedSinceInr,
    balanceLeftInr,
    testBalanceLeftInr,
  };
}

/**
 * Returns true if the entered collection amount exceeds the balance left.
 */
export function isOverCollection(
  amountInr: number | string,
  balance: Pick<OutletBalanceSummary, 'hasBalance' | 'balanceLeftInr' | 'testBalanceLeftInr'>,
  useTestBalance = false
): boolean {
  if (!balance.hasBalance) return false;
  const target = useTestBalance ? balance.testBalanceLeftInr : balance.balanceLeftInr;
  if (target === null) return false;
  const amt = Number(amountInr);
  if (!Number.isFinite(amt) || amt <= 0) return false;
  return amt > target;
}
