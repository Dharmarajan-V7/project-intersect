export const dynamic = 'force-dynamic';

import { redirect } from 'next/navigation';
import { getCurrentAppUser } from '@/lib/session';

export default async function HomePage() {
  const user = await getCurrentAppUser();
  if (!user) redirect('/login');
  if (!user.is_active) redirect('/login?error=disabled');
  redirect(user.role === 'manager' ? '/manager' : '/bdm');
}
