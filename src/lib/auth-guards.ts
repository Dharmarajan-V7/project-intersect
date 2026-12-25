import type { AppUser, OutletRow } from './types';

export interface AccessResult {
  allowed: boolean;
  reason?: 'unauthenticated' | 'disabled' | 'wrong_role' | 'not_owner';
  redirectTo?: string;
}

export function evaluateManagerAccess(user: Pick<AppUser, 'role' | 'is_active'> | null): AccessResult {
  if (!user) return { allowed: false, reason: 'unauthenticated', redirectTo: '/login' };
  if (!user.is_active) return { allowed: false, reason: 'disabled', redirectTo: '/login?error=disabled' };
  if (user.role !== 'manager') {
    return { allowed: false, reason: 'wrong_role', redirectTo: '/bdm' };
  }
  return { allowed: true };
}

export function evaluateBdmAccess(user: Pick<AppUser, 'role' | 'is_active'> | null): AccessResult {
  if (!user) return { allowed: false, reason: 'unauthenticated', redirectTo: '/login' };
  if (!user.is_active) return { allowed: false, reason: 'disabled', redirectTo: '/login?error=disabled' };
  if (user.role !== 'bdm') {
    return { allowed: false, reason: 'wrong_role', redirectTo: '/manager' };
  }
  return { allowed: true };
}

export function evaluateOutletAccess(
  user: Pick<AppUser, 'id' | 'role' | 'is_active'> | null,
  outlet: Pick<OutletRow, 'assigned_bdm_id'> | null
): AccessResult {
  if (!user) return { allowed: false, reason: 'unauthenticated', redirectTo: '/login' };
  if (!user.is_active) return { allowed: false, reason: 'disabled', redirectTo: '/login?error=disabled' };
  if (!outlet) return { allowed: false, reason: 'not_owner', redirectTo: user.role === 'manager' ? '/manager' : '/bdm' };
  if (user.role === 'manager') return { allowed: true };
  if (outlet.assigned_bdm_id !== user.id) {
    return { allowed: false, reason: 'not_owner', redirectTo: '/bdm' };
  }
  return { allowed: true };
}
