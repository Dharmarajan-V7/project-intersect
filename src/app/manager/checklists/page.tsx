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
            Checklists by Outlet Type
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Hard limit of 5 items per outlet type (enforced in Postgres and API). Type-specific
            focus questions live inside their item — never as a 6th item.
          </p>
        </div>

        <ManagerChecklistEditor initialTemplates={(data ?? []) as ChecklistTemplateRow[]} />
      </main>
    </div>
  );
}
