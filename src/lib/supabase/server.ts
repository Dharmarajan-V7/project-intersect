import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { BDM_SESSION_MAX_AGE_SECONDS } from '../constants';

type CookieToSet = { name: string; value: string; options: CookieOptions };

export function getSupabaseCookieOptions() {
  return {
    path: '/',
    sameSite: 'lax' as const,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    maxAge: BDM_SESSION_MAX_AGE_SECONDS, // 30 days
  };
}

export async function createSupabaseServerClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local');
  }

  const cookieStore = await cookies();
  const baseOptions = getSupabaseCookieOptions();

  return createServerClient(url, anonKey, {
    cookieOptions: baseOptions,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: CookieToSet[]) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, {
              ...baseOptions,
              ...options,
              maxAge: options?.maxAge === 0 ? 0 : BDM_SESSION_MAX_AGE_SECONDS,
            });
          }
        } catch {
          // Called from a Server Component where mutating cookies is disallowed; middleware refreshes session.
        }
      },
    },
  });
}
