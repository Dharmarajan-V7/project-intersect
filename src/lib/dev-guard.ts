/**
 * Development-only tap simulator guard.
 * Intentionally ignores ALL custom env flags so it is IMPOSSIBLE to enable
 * in production builds (`next build` / `next start` / Vercel).
 */
export function isDevTapSimulatorEnabled(): boolean {
  return process.env.NODE_ENV === 'development';
}
