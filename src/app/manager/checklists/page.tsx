export const dynamic = 'force-dynamic';

import { ManagerChecklistEditor } from '@/components/ManagerChecklistEditor';
import { ManagerNav } from '@/components/ManagerNav';
import { requireManagerUser } from '@/lib/session';
import type { ChecklistTemplateRow } from '@/lib/types';

export default async function ManagerChecklistsPage() {
  const { user, supabase } = await requireManagerUser();

  const { data } = await supabase
    .from('checklist_templates')
    .select(
      'id, template_key, outlet_type, item_order, prompt, helper_prompt, focus_question, answer_type, options, is_required, is_active, config'
    )
    .order('template_key', { ascending: true })
    .order('item_order', { ascending: true });

  return (
    <div className="min-h-screen bg-[#f6f7f9]">
      <ManagerNav active="checklists" managerName={user.full_name} />

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Visit Checklists by Outlet Type
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Exactly 5 required items per outlet type: shared items 1–3 (sales vs last month, what
            is holding sales back, what we will do to help with owner &amp; due date) plus
            type-specific items 4–5.
          </p>
        </div>

        <ManagerChecklistEditor initialTemplates={(data ?? []) as ChecklistTemplateRow[]} />
      </main>
    </div>
  );
}
