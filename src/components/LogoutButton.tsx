'use client';

import { useRouter } from 'next/navigation';
import { LogOut } from 'lucide-react';

export function LogoutButton({ className = '' }: { className?: string }) {
  const router = useRouter();

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={handleLogout}
      className={`inline-flex min-h-[38px] items-center gap-1.5 border border-white/40 bg-transparent px-3 py-1.5 text-xs font-medium text-white transition hover:border-white hover:bg-white/15 ${className}`}
    >
      <LogOut className="h-3.5 w-3.5" />
      Sign out
    </button>
  );
}
