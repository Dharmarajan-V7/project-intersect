export const dynamic = 'force-dynamic';

import { redirect } from 'next/navigation';
import { TapVerifierClient } from '@/components/TapVerifierClient';
import { evaluateBdmAccess } from '@/lib/auth-guards';
import { getCurrentAppUser } from '@/lib/session';

export default async function TapPage({
  searchParams,
}: {
  searchParams: Promise<{ picc_data?: string; cmac?: string; outlet?: string }>;
}) {
  const params = await searchParams;
  const user = await getCurrentAppUser();
  const access = evaluateBdmAccess(user);
  if (!access.allowed) {
    redirect(access.redirectTo ?? '/login');
  }

  const piccData = params.picc_data ?? '';
  const cmac = params.cmac ?? '';

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f6f7f9] px-4 py-10">
      <TapVerifierClient
        piccData={piccData}
        cmac={cmac}
        expectedOutletId={params.outlet ?? null}
      />
    </main>
  );
}
