import { Wallet } from 'lucide-react';
import { formatDateIST, formatDateTimeIST, formatINR } from '@/lib/format';
import type { OutletBalanceSummary } from '@/lib/outstanding';

export function OutstandingBalanceCard({
  balance,
  simMode,
  compact = false,
}: {
  balance: OutletBalanceSummary;
  simMode: boolean;
  compact?: boolean;
}) {
  const timeLabel = balance.hasBalance
    ? balance.isDateOnlyLegacy
      ? `As of ${formatDateIST(balance.asOfDate)}`
      : `Updated ${formatDateTimeIST(balance.updatedAt)}`
    : null;

  return (
    <div
      className={
        compact
          ? 'border border-[#E6DEDE] bg-[#FAF7F7] p-3 text-xs'
          : 'border border-[#E6DEDE] bg-white p-4'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          {!compact && <Wallet className="h-4 w-4 text-slate-500" />}
          <span>Outstanding balance</span>
        </div>
        {timeLabel && <span className="text-[11px] text-slate-500">{timeLabel}</span>}
      </div>

      {!balance.hasBalance ? (
        <p className="mt-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600">
          Balance not available
        </p>
      ) : (
        <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
          <div className="rounded-lg border border-slate-100 bg-white px-2.5 py-2">
            <div className="text-[11px] text-slate-500">Entered amount</div>
            <div className="mt-0.5 font-semibold tabular-nums text-slate-900">
              {formatINR(balance.openingInr)}
            </div>
          </div>
          <div className="rounded-lg border border-slate-100 bg-white px-2.5 py-2">
            <div className="text-[11px] text-slate-500">Collected since</div>
            <div className="mt-0.5 font-semibold tabular-nums text-emerald-700">
              {formatINR(balance.collectedSinceInr)}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
            <div className="text-[11px] text-slate-500">Real balance</div>
            <div
              className={`mt-0.5 text-sm font-semibold tabular-nums ${
                (balance.balanceLeftInr ?? 0) < 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {formatINR(balance.balanceLeftInr)}
            </div>
          </div>
        </div>
      )}

      {simMode && balance.hasBalance && (
        <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-semibold">
              <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">
                TEST MODE
              </span>
              <span>Test balance</span>
            </span>
            <strong className="text-sm tabular-nums">
              {formatINR(balance.testBalanceLeftInr)}
            </strong>
          </div>
          <div className="mt-0.5 text-amber-900">
            Simulated collections since update:{' '}
            <strong>{formatINR(balance.simulatedCollectedSinceInr)}</strong> — never changes real
            balance.
          </div>
        </div>
      )}
    </div>
  );
}
