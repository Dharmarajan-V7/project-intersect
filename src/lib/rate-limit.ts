export const MAX_FAILED_PIN_ATTEMPTS = 5;
export const ATTEMPT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes

export interface AttemptRecord {
  failed_count: number;
  first_failed_at: string;
  last_failed_at: string;
  locked_until: string | null;
}

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
  remainingAttempts: number;
}

export function checkPinRateLimit(
  record: AttemptRecord | null,
  nowMs: number = Date.now()
): RateLimitDecision {
  if (!record) {
    return { allowed: true, retryAfterSeconds: 0, remainingAttempts: MAX_FAILED_PIN_ATTEMPTS };
  }

  if (record.locked_until) {
    const lockedMs = new Date(record.locked_until).getTime();
    if (lockedMs > nowMs) {
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil((lockedMs - nowMs) / 1000),
        remainingAttempts: 0,
      };
    }
  }

  const firstMs = new Date(record.first_failed_at).getTime();
  if (nowMs - firstMs > ATTEMPT_WINDOW_MS) {
    return { allowed: true, retryAfterSeconds: 0, remainingAttempts: MAX_FAILED_PIN_ATTEMPTS };
  }

  const remaining = Math.max(0, MAX_FAILED_PIN_ATTEMPTS - record.failed_count);
  return {
    allowed: remaining > 0,
    retryAfterSeconds: remaining > 0 ? 0 : Math.ceil(LOCKOUT_DURATION_MS / 1000),
    remainingAttempts: remaining,
  };
}

export function nextFailureState(
  existing: AttemptRecord | null,
  nowMs: number = Date.now()
): AttemptRecord {
  const nowIso = new Date(nowMs).toISOString();

  const shouldReset =
    !existing ||
    nowMs - new Date(existing.first_failed_at).getTime() > ATTEMPT_WINDOW_MS ||
    (existing.locked_until !== null && new Date(existing.locked_until).getTime() <= nowMs);

  const failedCount = shouldReset ? 1 : existing.failed_count + 1;
  const firstFailedAt = shouldReset ? nowIso : existing.first_failed_at;
  const lockedUntil =
    failedCount >= MAX_FAILED_PIN_ATTEMPTS
      ? new Date(nowMs + LOCKOUT_DURATION_MS).toISOString()
      : null;

  return {
    failed_count: failedCount,
    first_failed_at: firstFailedAt,
    last_failed_at: nowIso,
    locked_until: lockedUntil,
  };
}

export function getClientIp(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return 'unknown';
}
