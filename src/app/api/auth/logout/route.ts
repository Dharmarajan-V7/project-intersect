import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function POST() {
  try {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
  } catch {
    // Allow logout redirect even when env is unconfigured in local dev
  }
  return NextResponse.json({ ok: true, redirectTo: '/login' });
}
