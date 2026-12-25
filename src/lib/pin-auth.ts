import crypto from 'node:crypto';
import { BDM_CODE_REGEX, BDM_SESSION_MAX_AGE_SECONDS, PIN_REGEX } from './constants.ts';

export { BDM_CODE_REGEX, BDM_SESSION_MAX_AGE_SECONDS, PIN_REGEX };

/**
 * Normalizes a BDM code (e.g., "bdm001 " -> "BDM001").
 */
export function normalizeBdmCode(raw: string): string {
  return raw.trim().toUpperCase();
}

/**
 * Maps a BDM code to a synthetic internal Supabase Auth email.
 * Intentionally NEVER uses phone numbers from bdms.csv.
 */
export function bdmCodeToAuthEmail(bdmCode: string): string {
  const normalized = normalizeBdmCode(bdmCode).toLowerCase();
  if (!/^bdm\d{3,}$/.test(normalized)) {
    throw new Error(`Invalid BDM code: ${bdmCode}`);
  }
  return `${normalized}@bdm.intersect.internal`;
}

/**
 * Hashes a 6-digit PIN using scrypt with a unique random salt.
 */
export function hashPin(pin: string): string {
  if (!PIN_REGEX.test(pin)) {
    throw new Error('PIN must be exactly 6 digits');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/**
 * Verifies a 6-digit PIN against a stored scrypt hash using timing-safe comparison.
 */
export function verifyPin(pin: string, storedHash: string | null | undefined): boolean {
  if (!PIN_REGEX.test(pin) || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(pin, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Derives an unguessable server-only Supabase Auth password for a BDM user.
 * This ensures nobody can bypass our rate-limited PIN login endpoint by calling
 * Supabase Auth directly with a 6-digit PIN.
 */
export function deriveBdmInternalPassword(bdmCode: string, secret: string): string {
  if (!secret || secret.length < 16) {
    throw new Error('Server auth secret is missing or too short');
  }
  const normalized = normalizeBdmCode(bdmCode);
  return crypto
    .createHmac('sha256', secret)
    .update(`intersect-bdm-auth-v1:${normalized}`)
    .digest('base64url');
}

export function getBdmAuthSecret(): string {
  const secret = process.env.BDM_AUTH_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!secret) {
    throw new Error('Missing BDM_AUTH_SECRET or SUPABASE_SERVICE_ROLE_KEY in environment');
  }
  return secret;
}
