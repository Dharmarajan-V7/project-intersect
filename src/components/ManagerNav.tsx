import Link from 'next/link';
import {
  ShieldCheck,
  LayoutDashboard,
  ClipboardCheck,
  DatabaseZap,
  Upload,
  Nfc,
  ClipboardList,
  Wallet,
} from 'lucide-react';
import { LogoutButton } from './LogoutButton';

export type ManagerNavTab =
  | 'dashboard'
  | 'bdms'
  | 'reviews'
  | 'data-quality'
  | 'billing'
  | 'outstanding'
  | 'tags'
  | 'checklists';

const NAV_ITEMS: { key: ManagerNavTab; href: string; label: string; icon: typeof LayoutDashboard }[] = [
  { key: 'dashboard', href: '/manager', label: 'Overview', icon: LayoutDashboard },
  { key: 'reviews', href: '/manager/reviews', label: 'Reviews', icon: ClipboardCheck },
  { key: 'data-quality', href: '/manager/data-quality', label: 'Data Quality', icon: DatabaseZap },
  { key: 'billing', href: '/manager/billing', label: 'Billing CSV', icon: Upload },
  { key: 'outstanding', href: '/manager/outstanding', label: 'Outstanding', icon: Wallet },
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
    <header className="hero-stripes hero-stripes-animated border-b border-[#3B0610]">
      <div className="relative z-10 mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center border border-white/25 bg-white/10 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="text-lg font-light tracking-tight text-white">Manager Console</div>
              <div className="text-xs text-white/75">{managerName}</div>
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
                  className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition ${
                    isActive
                      ? 'border-white bg-white text-[#3B0610]'
                      : 'border-white/20 bg-white/5 text-white/90 hover:border-[#FF5A6E] hover:bg-white/15'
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
