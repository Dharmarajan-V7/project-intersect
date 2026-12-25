export const dynamic = 'force-dynamic';

import { ManagerBillingUploadClient } from '@/components/ManagerBillingUploadClient';
import { ManagerNav } from '@/components/ManagerNav';
import { requireManagerUser } from '@/lib/session';

export default async function ManagerBillingPage() {
  const { user } = await requireManagerUser();

  return (
    <div className="min-h-screen bg-[#f6f7f9]">
      <ManagerNav active="billing" managerName={user.full_name} />
      <main className="mx-auto max-w-4xl space-y-6 px-6 py-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Monthly Billing Upload
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Idempotently upsert monthly billing rows into Supabase. Existing months update cleanly;
            unknown outlet codes are reported without guessing.
          </p>
        </div>
        <ManagerBillingUploadClient />
      </main>
    </div>
  );
}
