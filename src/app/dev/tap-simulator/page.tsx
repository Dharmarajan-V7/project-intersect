export const dynamic = 'force-dynamic';

import { notFound } from 'next/navigation';
import { DevTapSimulatorClient } from '@/components/DevTapSimulatorClient';
import { isDevTapSimulatorEnabled } from '@/lib/dev-guard';

export default function DevTapSimulatorPage() {
  // Hard production lock: impossible to enable via env vars in production
  if (!isDevTapSimulatorEnabled()) {
    notFound();
  }

  return (
    <main className="min-h-screen bg-[#f6f7f9] px-4 py-10">
      <DevTapSimulatorClient />
    </main>
  );
}
