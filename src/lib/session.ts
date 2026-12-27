import { redirect } from 'next/navigation';
import { evaluateBdmAccess, evaluateManagerAccess } from './auth-guards';
import { createSupabaseServerClient } from './supabase/server';
import type { AppUser } from './types';

export async function getCurrentAppUser(): Promise<AppUser | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return null;
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: appUser } = await supabase
    .from('users')
    .select('id, auth_user_id, bdm_code, full_name, role, territory, is_active, is_demo, joined_date, pin_updated_at, disabled_at')
    .eq('auth_user_id', user.id)
    .maybeSingle();

  return (appUser as AppUser | null) ?? null;
}

export async function requireBdmUser(): Promise<{ user: AppUser; supabase: Awaited<ReturnType<typeof createSupabaseServerClient>> }> {
  const user = await getCurrentAppUser();
  const access = evaluateBdmAccess(user);
  if (!access.allowed || !user) {
    redirect(access.redirectTo ?? '/login');
  }
  const supabase = await createSupabaseServerClient();
  return { user, supabase };
}

export async function requireManagerUser(): Promise<{ user: AppUser; supabase: Awaited<ReturnType<typeof createSupabaseServerClient>> }> {
  const user = await getCurrentAppUser();
  const access = evaluateManagerAccess(user);
  if (!access.allowed || !user) {
    redirect(access.redirectTo ?? '/login');
  }
  const supabase = await createSupabaseServerClient();
  return { user, supabase };
}
