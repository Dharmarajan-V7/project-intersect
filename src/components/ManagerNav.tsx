import Link from 'next/link';
import {
  ShieldCheck,
  LayoutDashboard,
  ClipboardCheck,
  DatabaseZap,
  Upload,
  Nfc,
  ClipboardList,
} from 'lucide-react';
import { LogoutButton } from './LogoutButton';

export type ManagerNavTab =
  | 'dashboard'
  | 'bdms'
  | 'reviews'
  | 'data-quality'
  | 'billing'
  | 'tags'
  | 'checklists';

const NAV_ITEMS: { key: ManagerNavTab; href: string; label: string; icon: typeof LayoutDashboard }[] = [
  { key: 'dashboard', href: '/manager', label: 'Overview', icon: LayoutDashboard },
  { key: 'reviews', href: '/manager/reviews', label: 'Reviews', icon: ClipboardCheck },
  { key: 'data-quality', href: '/manager/data-quality', label: 'Data Quality', icon: DatabaseZap },
  { key: 'billing', href: '/manager/billing', label: 'Billing CSV', icon: Upload },
  { key: 'tags', href: '/manager/tags', label: 'Tags', icon: Nfc },
  { key: 'checklists', href: '/manager/checklists', label: 'Checklists', icon: ClipboardList },
];

export function ManagerNav({
  active,
  managerName,
}: {
  active: ManagerNavTab;
  managerName: string;
}) {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-3.5">
        <div className="flex flex-wrap items-center gap-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-900">Manager Console</div>
              <div className="text-xs text-slate-500">{managerName}</div>
            </div>
          </div>

          <nav className="flex flex-wrap items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = active === item.key || (item.key === 'dashboard' && active === 'bdms');
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <LogoutButton />
      </div>
    </header>
  );
}
