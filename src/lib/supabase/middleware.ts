import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { BDM_SESSION_MAX_AGE_SECONDS } from '../constants';

type CookieToSet = { name: string; value: string; options: CookieOptions };

export async function updateSessionAndCheckRoute(request: NextRequest) {
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const pathname = request.nextUrl.pathname;

  const isProtectedPage = pathname.startsWith('/bdm') || pathname.startsWith('/manager');

  if (!url || !anonKey) {
    if (isProtectedPage) {
      return NextResponse.redirect(new URL('/login?error=config', request.url));
    }
    return response;
  }

  const baseCookieOptions = {
    path: '/',
    sameSite: 'lax' as const,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    maxAge: BDM_SESSION_MAX_AGE_SECONDS,
  };

  const supabase = createServerClient(url, anonKey, {
    cookieOptions: baseCookieOptions,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: CookieToSet[]) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, {
            ...baseCookieOptions,
            ...options,
            maxAge: options?.maxAge === 0 ? 0 : BDM_SESSION_MAX_AGE_SECONDS,
          });
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (isProtectedPage && !user) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (user && isProtectedPage) {
    const { data: appUser } = await supabase
      .from('users')
      .select('role, is_active')
      .eq('auth_user_id', user.id)
      .maybeSingle();

    if (!appUser || !appUser.is_active) {
      const loginUrl = new URL('/login?error=disabled', request.url);
      const redirectResp = NextResponse.redirect(loginUrl);
      await supabase.auth.signOut();
      return redirectResp;
    }

    if (pathname.startsWith('/manager') && appUser.role !== 'manager') {
      return NextResponse.redirect(new URL('/bdm', request.url));
    }
    if (pathname.startsWith('/bdm') && appUser.role !== 'bdm') {
      return NextResponse.redirect(new URL('/manager', request.url));
    }
  }

  return response;
}
