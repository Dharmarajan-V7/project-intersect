import type { MonthlyBillingRow } from './types';

interface BillingQueryClient {
  from: (table: 'monthly_billing') => {
    select: (columns: string) => {
      order: (
        column: string,
        opts?: { ascending?: boolean }
      ) => {
        order: (
          column: string,
          opts?: { ascending?: boolean }
        ) => {
          range: (
            from: number,
            to: number
          ) => PromiseLike<{ data: MonthlyBillingRow[] | null; error: { message: string } | null }>;
        };
      };
    };
  };
}

/**
 * Fetches all rows from `monthly_billing` in 1,000-row pages so PostgREST's
 * default 1,000-row response limit never silently truncates distributor billing.
 */
export async function fetchAllMonthlyBilling(
  supabase: unknown
): Promise<MonthlyBillingRow[]> {
  const client = supabase as BillingQueryClient;
  const pageSize = 1000;
  const all: MonthlyBillingRow[] = [];

  for (let from = 0; from < 50_000; from += pageSize) {
    const { data, error } = await client
      .from('monthly_billing')
      .select('id, outlet_id, billing_month, units, value_inr')
      .order('billing_month', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);

    if (error || !data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
  }

  return all;
}
