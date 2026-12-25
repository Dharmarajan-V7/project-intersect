import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const managerLoginSchema = z.object({
  email: z.string().email('Enter a valid manager email address'),
  password: z.string().min(6, 'Enter your password'),
});

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const parsed = managerLoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid email or password' },
      { status: 400 }
    );
  }

  let supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return NextResponse.json(
      { error: 'Supabase credentials are not configured in .env.local' },
      { status: 503 }
    );
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email.trim().toLowerCase(),
    password: parsed.data.password,
  });

  if (error || !data.user) {
    return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 });
  }

  const { data: appUser } = await supabase
    .from('users')
    .select('role, is_active')
    .eq('auth_user_id', data.user.id)
    .maybeSingle();

  if (!appUser || appUser.role !== 'manager' || !appUser.is_active) {
    await supabase.auth.signOut();
    return NextResponse.json(
      { error: 'Manager access is required for email login.' },
      { status: 403 }
    );
  }

  return NextResponse.json({ ok: true, redirectTo: '/manager' });
}
