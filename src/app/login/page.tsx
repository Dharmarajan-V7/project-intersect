import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/LoginForm';
import { getCurrentAppUser } from '@/lib/session';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const user = await getCurrentAppUser();

  if (user && user.is_active) {
    redirect(user.role === 'manager' ? '/manager' : '/bdm');
  }

  let initialError: string | undefined;
  if (params.error === 'disabled') {
    initialError = 'Your account has been disabled. Please contact your manager.';
  } else if (params.error === 'config') {
    initialError = 'Supabase environment variables are not configured in .env.local yet.';
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <LoginForm initialError={initialError} />
    </main>
  );
}
