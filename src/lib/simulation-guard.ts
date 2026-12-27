/**
 * Server-only SIMULATION_MODE guard & shared SIMULATED visit helper.
 * Enabled ONLY when SIMULATION_MODE is strictly "true" on the server.
 * Never use NEXT_PUBLIC_SIMULATION_MODE so clients cannot spoof or cache it.
 *
 * Simulated visits are stored using existing DB columns (no DDL migration required):
 *   checkin_method = 'manual_override'
 *   visit_outcome  = 'met'
 *   review_reasons includes 'simulated'
 */
export function isSimulationModeEnabled(): boolean {
  return process.env.SIMULATION_MODE === 'true';
}

export function isSimulatedVisit(
  v:
    | {
        checkin_method?: string | null;
        visit_outcome?: string | null;
        review_reasons?: unknown;
      }
    | null
    | undefined
): boolean {
  if (!v) return false;
  if (v.visit_outcome === 'could_not_meet') return false;
  if (v.checkin_method !== 'manual_override') return false;
  return Array.isArray(v.review_reasons) && v.review_reasons.includes('simulated');
}
