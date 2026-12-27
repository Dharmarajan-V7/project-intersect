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
    <main className="hero-stripes hero-stripes-animated flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="mb-8 text-center">
        <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-[#FF5A6E]">
          Tamil Nadu iPhone Distribution
        </p>
        <h1 className="mt-2 text-4xl font-light tracking-tight text-white sm:text-5xl">
          Field Visit App
        </h1>
      </div>
      <LoginForm initialError={initialError} />
    </main>
  );
}
