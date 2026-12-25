import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { evaluateManagerAccess } from '@/lib/auth-guards';
import { MAX_CHECKLIST_ITEMS } from '@/lib/checklists';
import { getCurrentAppUser } from '@/lib/session';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { OUTLET_TYPES } from '@/lib/types';

const checklistItemSchema = z.object({
  item_order: z.number().int().min(1).max(MAX_CHECKLIST_ITEMS),
  prompt: z.string().trim().min(2).max(160),
  helper_prompt: z.string().trim().max(300).nullable().optional(),
  focus_question: z.string().trim().max(240).nullable().optional(),
  options: z.array(z.string().trim().min(1).max(80)).max(8).nullable().optional(),
  is_required: z.boolean().optional(),
});

const updateChecklistSchema = z.object({
  outletType: z.enum(OUTLET_TYPES as unknown as [string, ...string[]]),
  items: z.array(checklistItemSchema).min(1).max(MAX_CHECKLIST_ITEMS),
});

export async function PUT(request: NextRequest) {
  const actor = await getCurrentAppUser();
  const access = evaluateManagerAccess(actor);
  if (!access.allowed) {
    return NextResponse.json(
      { error: access.reason === 'unauthenticated' ? 'Authentication required' : 'Manager access required' },
      { status: access.reason === 'unauthenticated' ? 401 : 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const parsed = updateChecklistSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid checklist payload (max 5 items allowed)' },
      { status: 400 }
    );
  }

  const orders = new Set(parsed.data.items.map((i) => i.item_order));
  if (orders.size !== parsed.data.items.length) {
    return NextResponse.json({ error: 'Each item order (1-5) must be unique' }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();

  for (const item of parsed.data.items) {
    const { error } = await supabase
      .from('checklist_templates')
      .update({
        prompt: item.prompt,
        helper_prompt: item.helper_prompt?.trim() ? item.helper_prompt.trim() : null,
        focus_question: item.focus_question?.trim() ? item.focus_question.trim() : null,
        options: item.options ?? null,
        is_required: item.is_required ?? true,
        outlet_type: parsed.data.outletType,
      })
      .eq('template_key', parsed.data.outletType)
      .eq('item_order', item.item_order);

    if (error) {
      return NextResponse.json({ error: `Failed saving item ${item.item_order}: ${error.message}` }, { status: 500 });
    }
  }

  return NextResponse.json({ ok: true });
}
