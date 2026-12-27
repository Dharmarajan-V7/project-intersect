'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Search,
  ChevronRight,
  AlertTriangle,
  TrendingDown,
  Clock,
  Sparkles,
  CheckCircle2,
  Circle,
  Filter,
} from 'lucide-react';
import { formatCreditTerms, formatINR } from '@/lib/format';
import type { SuggestedOutlet } from '@/lib/suggestions';
import { OUTLET_TYPES, type OutletRow } from '@/lib/types';

export interface BdmOutletListItem extends OutletRow {
  visitedThisMonth: boolean;
  latestMonthValueInr: number;
  latestMonthUnits: number;
  hasAnyBilling: boolean;
}

interface BdmDashboardClientProps {
  outlets: BdmOutletListItem[];
  suggestions: SuggestedOutlet[];
  currentBillingMonthLabel: string;
}

const STATUS_BADGE: Record<string, string> = {
  active: 'bg-[#166534] text-white border-[#14532D]',
  dormant: 'bg-[#FFC247] text-[#1F0A0D] border-[#92400E]',
  hold: 'bg-[#8E0B21] text-white border-[#3B0610]',
  inactive: 'bg-[#5C1F29] text-white border-[#3B0610]',
  unknown: 'bg-[#3B0610] text-white border-[#3B0610]',
};

const PRIORITY_META: Record<
  SuggestedOutlet['category'],
  { label: string; badge: string; icon: typeof AlertTriangle }
> = {
  action_due: {
    label: 'Overdue',
    badge: 'bg-[#8E0B21] text-white border-[#3B0610]',
    icon: AlertTriangle,
  },
  billing_dropped: {
    label: 'Billing drop',
    badge: 'bg-[#FFC247] text-[#1F0A0D] border-[#92400E]',
    icon: TrendingDown,
  },
  regular_unvisited: {
    label: 'Regular unvisited',
    badge: 'bg-[#3B0610] text-white border-[#3B0610]',
    icon: Clock,
  },
  no_billing_3_months: {
    label: '3+ mo quiet',
    badge: 'bg-[#FFC247] text-[#1F0A0D] border-[#92400E]',
    icon: Clock,
  },
  never_billed: {
    label: 'Never billed',
    badge: 'bg-[#5C1F29] text-white border-[#3B0610]',
    icon: Sparkles,
  },
};

export function BdmDashboardClient({
  outlets,
  suggestions,
  currentBillingMonthLabel,
}: BdmDashboardClientProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [visitFilter, setVisitFilter] = useState<'all' | 'yet_to_visit' | 'completed'>('all');
  const [showFilters, setShowFilters] = useState(false);

  const totalOutlets = outlets.length;
  const completedCount = useMemo(
    () => outlets.filter((o) => o.visitedThisMonth).length,
    [outlets]
  );
  const yetToVisitCount = Math.max(0, totalOutlets - completedCount);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return outlets.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (typeFilter !== 'all' && o.outlet_type !== typeFilter) return false;
      if (visitFilter === 'completed' && !o.visitedThisMonth) return false;
      if (visitFilter === 'yet_to_visit' && o.visitedThisMonth) return false;
      if (!q) return true;
      return (
        o.outlet_code.toLowerCase().includes(q) ||
        (o.outlet_name ?? '').toLowerCase().includes(q) ||
        (o.owner_name ?? '').toLowerCase().includes(q)
      );
    });
  }, [outlets, search, statusFilter, typeFilter, visitFilter]);

  return (
    <div className="space-y-5">
      {/* KPI Summary */}
      <section aria-label="Monthly visit progress">
        <div className="mb-2 flex items-center justify-between text-xs text-[#5C1F29]">
          <span>
            Current month: <strong className="font-semibold text-[#3B0610]">{currentBillingMonthLabel}</strong>
          </span>
          <span className="border border-[#166534] bg-[#166534] px-2 py-0.5 text-[11px] font-semibold text-white">
            Valid visits only
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className="border border-[#C8102E] bg-[#FFF5F6] p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#5C1F29]">Total</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-[#3B0610]">{totalOutlets}</div>
          </div>
          <div className="border border-[#166534] bg-[#E8F7EE] p-3.5">
            <div className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-[#14532D]">
              <CheckCircle2 className="h-3.5 w-3.5" /> Valid
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-[#14532D]">{completedCount}</div>
          </div>
          <div className="border border-[#C8102E] bg-[#FFF5F6] p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#5C1F29]">Yet to visit</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-[#3B0610]">{yetToVisitCount}</div>
          </div>
        </div>
      </section>

      {/* Up to 8 Suggested Outlets for Today */}
      <section aria-label="Suggested outlets for today" className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Suggested for today ({suggestions.length}/8)
          </h2>
          <span className="text-[11px] text-slate-500">Priority ranked</span>
        </div>

        {suggestions.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
            No suggested outlets right now.
          </div>
        ) : (
          <div className="space-y-2">
            {suggestions.map((item) => {
              const meta = PRIORITY_META[item.category];
              const Icon = meta.icon;
              return (
                <Link
                  key={item.outlet.id}
                  href={`/bdm/outlets/${item.outlet.id}`}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm transition active:scale-[0.99] hover:border-slate-300"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${meta.badge}`}
                      >
                        <Icon className="h-3 w-3" />
                        {meta.label}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">
                        {item.outlet.outlet_code}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-sm font-semibold text-slate-900">
                      {item.outlet.outlet_name ?? '(Unnamed outlet)'}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-600">{item.reason}</div>
                    {item.secondary && (
                      <div className="mt-0.5 text-[11px] text-slate-400">{item.secondary}</div>
                    )}
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* Search & Filters + Full Outlet List */}
      <section aria-label="All assigned outlets" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            All outlets ({filtered.length})
          </h2>
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
          >
            <Filter className="h-3.5 w-3.5" />
            Filters
          </button>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            placeholder="Search outlet name, code, or owner…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
          />
        </div>

        {showFilters && (
          <div className="grid grid-cols-1 gap-2 rounded-2xl border border-slate-200 bg-white p-3 sm:grid-cols-3">
            <select
              aria-label="Filter by visit status"
              value={visitFilter}
              onChange={(e) => setVisitFilter(e.target.value as typeof visitFilter)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800"
            >
              <option value="all">All visits</option>
              <option value="yet_to_visit">Yet to visit</option>
              <option value="completed">Completed this month</option>
            </select>

            <select
              aria-label="Filter by outlet status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800"
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="dormant">Dormant</option>
              <option value="hold">Hold</option>
              <option value="inactive">Inactive</option>
              <option value="unknown">Unknown</option>
            </select>

            <select
              aria-label="Filter by outlet type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800"
            >
              <option value="all">All outlet types</option>
              {OUTLET_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="space-y-2">
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
              No outlets match your search or filters.
            </div>
          ) : (
            filtered.map((o) => (
              <Link
                key={o.id}
                href={`/bdm/outlets/${o.id}`}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm transition active:scale-[0.99] hover:border-slate-300"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {o.visitedThisMonth ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-slate-300" />
                    )}
                    <span className="truncate text-sm font-semibold text-slate-900">
                      {o.outlet_name ?? '(Unnamed outlet)'}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                    <span className="font-mono">{o.outlet_code}</span>
                    <span>•</span>
                    <span>{o.outlet_type ?? 'Unknown type'}</span>
                    <span>•</span>
                    <span>{formatCreditTerms(o.credit_term, o.credit_days)}</span>
                    <span
                      className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium capitalize ${STATUS_BADGE[o.status] ?? STATUS_BADGE.unknown}`}
                    >
                      {o.status}
                    </span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-semibold tabular-nums text-slate-900">
                    {o.hasAnyBilling ? formatINR(o.latestMonthValueInr) : 'Never billed'}
                  </div>
                  {o.hasAnyBilling && (
                    <div className="text-[11px] text-slate-400">
                      {o.latestMonthUnits} units
                    </div>
                  )}
                </div>
              </Link>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
