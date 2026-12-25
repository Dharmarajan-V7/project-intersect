import type { NextRequest } from 'next/server';
import { updateSessionAndCheckRoute } from '@/lib/supabase/middleware';

export async function middleware(request: NextRequest) {
  return updateSessionAndCheckRoute(request);
}

export const config = {
  matcher: ['/bdm/:path*', '/manager/:path*', '/login'],
};
