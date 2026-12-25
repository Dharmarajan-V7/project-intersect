/**
 * Provision BDM Supabase Auth accounts + random initial 6-digit PINs.
 * Intentionally NEVER reads or uses phone numbers from bdms.csv.
 *
 * Usage (requires .env.local with NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY):
 *   node scripts/provision-bdms.mjs
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function loadDotEnvLocal() {
  const envPath = path.join(ROOT_DIR, '.env.local');
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function deriveInternalPassword(bdmCode, secret) {
  return crypto
    .createHmac('sha256', secret)
    .update(`intersect-bdm-auth-v1:${bdmCode.toUpperCase()}`)
    .digest('base64url');
}

function generateSixDigitPin() {
  return String(crypto.randomInt(100000, 1000000));
}

async function main() {
  loadDotEnvLocal();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const secret = process.env.BDM_AUTH_SECRET || serviceKey;

  if (!url || !serviceKey || !secret) {
    console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
    process.exit(1);
  }

  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: bdms, error } = await admin
    .from('users')
    .select('id, bdm_code, full_name, territory, auth_user_id, pin_hash')
    .eq('role', 'bdm')
    .order('bdm_code', { ascending: true });

  if (error) throw error;

  console.log('Provisioning BDMs (using synthetic emails, never phone numbers):');
  for (const bdm of bdms ?? []) {
    if (!bdm.bdm_code) continue;
    const email = `${bdm.bdm_code.toLowerCase()}@bdm.intersect.internal`;
    const password = deriveInternalPassword(bdm.bdm_code, secret);

    let authUserId = bdm.auth_user_id;
    if (!authUserId) {
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        app_metadata: { role: 'bdm', bdm_code: bdm.bdm_code },
      });
      if (createErr) throw createErr;
      authUserId = created.user.id;
    }

    const updates = { auth_user_id: authUserId };
    let printedPin = '(unchanged)';
    if (!bdm.pin_hash) {
      const pin = generateSixDigitPin();
      updates.pin_hash = hashPin(pin);
      updates.pin_updated_at = new Date().toISOString();
      printedPin = pin;
    }

    const { error: updateErr } = await admin.from('users').update(updates).eq('id', bdm.id);
    if (updateErr) throw updateErr;

    console.log(`${bdm.bdm_code} | ${bdm.full_name} | ${bdm.territory} | initial PIN: ${printedPin}`);
  }

  console.log('\nDone. Share initial PINs securely; BDMs can be reset or disabled anytime from /manager.');
}

main().catch((err) => {
  console.error('Provisioning failed:', err.message);
  process.exit(1);
});
