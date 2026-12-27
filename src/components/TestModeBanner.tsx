import { FlaskConical } from 'lucide-react';

export function TestModeBanner({ scope = 'bdm' }: { scope?: 'bdm' | 'manager' }) {
  return (
    <div className="mb-4 flex items-start gap-2.5 rounded-2xl border-2 border-amber-400 bg-amber-50 px-4 py-3 text-xs text-amber-950 shadow-sm">
      <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
      <div>
        <span className="font-bold uppercase tracking-wide">Test mode</span>
        {' — '}
        {scope === 'manager' ? (
          <span>
            <code>SIMULATION_MODE</code> is ON. Visits marked <strong>SIMULATED</strong> (and their
            actions, collections, and orders) are visible for testing and are automatically excluded
            from all real totals once Test mode is switched off. Billing data and outlet details are
            never changed by test visits.
          </span>
        ) : (
          <span>
            <code>SIMULATION_MODE</code> is ON. Use <strong>Simulate start tap</strong> and{' '}
            <strong>Simulate end tap</strong> on your own outlets. All rules apply (5 checklist
            items, minimum visit time, server time). Billing and outlet details are never changed by
            test visits.
          </span>
        )}
      </div>
    </div>
  );
}
