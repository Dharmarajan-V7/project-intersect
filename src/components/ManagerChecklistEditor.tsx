'use client';

import { useState } from 'react';
import { Save, CheckCircle2, AlertCircle, Sparkles } from 'lucide-react';
import { MAX_CHECKLIST_ITEMS } from '@/lib/checklists';
import { OUTLET_TYPES, type ChecklistTemplateRow, type OutletType } from '@/lib/types';

export function ManagerChecklistEditor({
  initialTemplates,
}: {
  initialTemplates: ChecklistTemplateRow[];
}) {
  const [selectedType, setSelectedType] = useState<OutletType>('General Trade');
  const [templates, setTemplates] = useState<ChecklistTemplateRow[]>(initialTemplates);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const itemsForType = templates
    .filter((t) => t.template_key === selectedType)
    .sort((a, b) => a.item_order - b.item_order)
    .slice(0, MAX_CHECKLIST_ITEMS);

  function updateItem(
    itemOrder: number,
    patch: Partial<Pick<ChecklistTemplateRow, 'prompt' | 'helper_prompt' | 'focus_question' | 'options'>>
  ) {
    setTemplates((prev) =>
      prev.map((row) =>
        row.template_key === selectedType && row.item_order === itemOrder
          ? { ...row, ...patch }
          : row
      )
    );
  }

  async function handleSave() {
    setMessage(null);
    setSaving(true);
    try {
      const res = await fetch('/api/manager/checklists', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outletType: selectedType,
          items: itemsForType.map((item) => ({
            item_order: item.item_order,
            prompt: item.prompt,
            helper_prompt: item.helper_prompt,
            focus_question: item.focus_question,
            options: item.options,
            is_required: item.is_required,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage({ kind: 'err', text: data.error ?? 'Failed to save checklist' });
      } else {
        setMessage({ kind: 'ok', text: `Saved ${selectedType} checklist (5 items).` });
      }
    } catch {
      setMessage({ kind: 'err', text: 'Network error saving checklist' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {OUTLET_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => {
                setSelectedType(type);
                setMessage(null);
              }}
              className={`rounded-xl border px-4 py-2 text-sm font-medium transition ${
                selectedType === type
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {type}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {saving ? 'Saving…' : 'Save 5-item checklist'}
        </button>
      </div>

      {message && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
            message.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {message.kind === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{message.text}</span>
        </div>
      )}

      <div className="space-y-4">
        {itemsForType.map((item) => (
          <div
            key={`${selectedType}-${item.item_order}`}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                  {item.item_order}
                </span>
                Checklist Item {item.item_order} of 5
              </span>
              {item.focus_question && (
                <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                  <Sparkles className="h-3 w-3" />
                  Contains focus question
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Item heading
                </label>
                <input
                  type="text"
                  value={item.prompt}
                  onChange={(e) => updateItem(item.item_order, { prompt: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Options (comma separated)
                </label>
                <input
                  type="text"
                  value={(item.options ?? []).join(', ')}
                  onChange={(e) =>
                    updateItem(item.item_order, {
                      options: e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Prompt / guidance
                </label>
                <input
                  type="text"
                  value={item.helper_prompt ?? ''}
                  onChange={(e) =>
                    updateItem(item.item_order, { helper_prompt: e.target.value || null })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-indigo-700">
                  Embedded focus question for {selectedType} (inside item {item.item_order}, never a 6th item)
                </label>
                <input
                  type="text"
                  placeholder="Optional — leave blank if this item has no type-specific focus question"
                  value={item.focus_question ?? ''}
                  onChange={(e) =>
                    updateItem(item.item_order, { focus_question: e.target.value || null })
                  }
                  className="w-full rounded-xl border border-indigo-200 bg-indigo-50/40 px-3 py-2 text-sm text-slate-900"
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
