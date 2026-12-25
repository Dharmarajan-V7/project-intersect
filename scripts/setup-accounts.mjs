/**
 * One-command account setup & login verification script:
 * - Creates/updates 1 Manager account using MANAGER_EMAIL and MANAGER_PASSWORD from .env.local
 * - Creates/updates BDM001..BDM012 accounts, each with a UNIQUE random 6-digit PIN
 *   (NEVER uses phone numbers from bdms.csv)
 * - Saves generated BDM PINs to bdm-pins.local.txt (excluded from git via .gitignore)
 * - Verifies that the Manager and one BDM (BDM001) can actually sign in
 *
 * Usage:
 *   npm run setup:accounts                (keeps existing BDM PINs if already set)
 *   node scripts/setup-accounts.mjs --rotate-pins   (generates brand-new PINs for all 12 BDMs)
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const ENV_LOCAL_PATH = path.join(ROOT_DIR, '.env.local');
const PINS_OUTPUT_PATH = path.join(ROOT_DIR, 'bdm-pins.local.txt');

function loadDotEnvLocal() {
  if (!fs.existsSync(ENV_LOCAL_PATH)) return;
  for (const rawLine of fs.readFileSync(ENV_LOCAL_PATH, 'utf8').split(/\r?\n/)) {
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

function verifyPin(pin, storedHash) {
  if (!/^\d{6}$/.test(pin) || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(pin, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

function deriveInternalPassword(bdmCode, secret) {
  return crypto
    .createHmac('sha256', secret)
    .update(`intersect-bdm-auth-v1:${bdmCode.toUpperCase()}`)
    .digest('base64url');
}

function generateUniqueSixDigitPin(usedSet) {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const pin = String(crypto.randomInt(100000, 1000000));
    if (!usedSet.has(pin)) {
      usedSet.add(pin);
      return pin;
    }
  }
  throw new Error('Could not generate a unique 6-digit PIN');
}

async function findAuthUserByEmail(admin, email) {
  const target = email.toLowerCase();
  let page = 1;
  while (page <= 20) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const found = (data?.users ?? []).find((u) => (u.email ?? '').toLowerCase() === target);
    if (found) return found;
    if (!data?.users || data.users.length < 200) break;
    page++;
  }
  return null;
}

function assertRequiredEnv() {
  const required = [
    'NEXT_PUBLIC_SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'MANAGER_EMAIL',
    'MANAGER_PASSWORD',
  ];
  const missing = required.filter((k) => !process.env[k] || !process.env[k].trim());
  if (missing.length > 0) {
    console.error('Missing required values in .env.local:');
    for (const k of missing) console.error(`  - ${k}`);
    console.error(`\nEdit: ${ENV_LOCAL_PATH}`);
    console.error('Fill in those values, then re-run: npm run setup:accounts');
    process.exit(1);
  }
  if (!/^https?:\/\//.test(process.env.NEXT_PUBLIC_SUPABASE_URL)) {
    console.error('NEXT_PUBLIC_SUPABASE_URL must start with https:// (your Supabase Project URL).');
    process.exit(1);
  }
  if (!process.env.MANAGER_EMAIL.includes('@')) {
    console.error('MANAGER_EMAIL must be a valid email address.');
    process.exit(1);
  }
  if (process.env.MANAGER_PASSWORD.length < 8) {
    console.error('MANAGER_PASSWORD must be at least 8 characters long.');
    process.exit(1);
  }
}

async function main() {
  loadDotEnvLocal();
  assertRequiredEnv();

  const rotatePins = process.argv.includes('--rotate-pins');
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY.trim();
  const bdmAuthSecret = (process.env.BDM_AUTH_SECRET || serviceKey).trim();
  const managerEmail = process.env.MANAGER_EMAIL.trim().toLowerCase();
  const managerPassword = process.env.MANAGER_PASSWORD;
  const managerName = (process.env.MANAGER_NAME || 'Manager').trim() || 'Manager';

  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Setup ONE Manager account
  console.log('1) Setting up Manager account...');
  let managerAuthUser = await findAuthUserByEmail(admin, managerEmail);
  if (!managerAuthUser) {
    const { data, error } = await admin.auth.admin.createUser({
      email: managerEmail,
      password: managerPassword,
      email_confirm: true,
      app_metadata: { role: 'manager' },
    });
    if (error) throw new Error(`Failed creating manager Auth user: ${error.message}`);
    managerAuthUser = data.user;
  } else {
    const { error } = await admin.auth.admin.updateUserById(managerAuthUser.id, {
      password: managerPassword,
      email_confirm: true,
      app_metadata: { role: 'manager' },
    });
    if (error) throw new Error(`Failed updating manager Auth user: ${error.message}`);
  }

  const { data: existingMgrRow } = await admin
    .from('users')
    .select('id')
    .eq('auth_user_id', managerAuthUser.id)
    .maybeSingle();

  if (!existingMgrRow) {
    const { error } = await admin.from('users').insert({
      auth_user_id: managerAuthUser.id,
      full_name: managerName,
      role: 'manager',
      is_active: true,
    });
    if (error) throw new Error(`Failed inserting manager row in public.users: ${error.message}`);
  } else {
    const { error } = await admin
      .from('users')
      .update({ full_name: managerName, role: 'manager', is_active: true, disabled_at: null })
      .eq('id', existingMgrRow.id);
    if (error) throw new Error(`Failed updating manager row in public.users: ${error.message}`);
  }
  console.log(`   Manager ready: ${managerEmail}`);

  // 2. Setup BDM001..BDM012 with unique random 6-digit PINs (never phone numbers)
  console.log('\n2) Setting up BDM001..BDM012 accounts...');
  const { data: bdms, error: bdmLoadErr } = await admin
    .from('users')
    .select('id, bdm_code, full_name, territory, auth_user_id, pin_hash')
    .eq('role', 'bdm')
    .order('bdm_code', { ascending: true });

  if (bdmLoadErr) throw new Error(`Failed loading BDMs: ${bdmLoadErr.message}`);
  if (!bdms || bdms.length === 0) {
    throw new Error('No BDMs found in public.users. Run `npm run import:apply` first.');
  }

  const existingPinsByCode = new Map();
  if (fs.existsSync(PINS_OUTPUT_PATH)) {
    for (const line of fs.readFileSync(PINS_OUTPUT_PATH, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^(BDM\d{3,})\s*\|\s*[^|]*\|\s*[^|]*\|\s*(\d{6})\s*$/i);
      if (m) existingPinsByCode.set(m[1].toUpperCase(), m[2]);
    }
  }

  const usedPins = new Set();
  const pinLines = [
    '# Local BDM Login PINs — DO NOT COMMIT OR SHARE PUBLICLY',
    `# Generated: ${new Date().toISOString()}`,
    '# Format: BDM_CODE | NAME | TERRITORY | PIN',
    '',
  ];

  let testBdm = null;

  for (const bdm of bdms) {
    if (!bdm.bdm_code) continue;
    const code = bdm.bdm_code.toUpperCase();
    const authEmail = `${code.toLowerCase()}@bdm.intersect.internal`;
    const internalPassword = deriveInternalPassword(code, bdmAuthSecret);

    let authUserId = bdm.auth_user_id;
    if (!authUserId) {
      const existingAuth = await findAuthUserByEmail(admin, authEmail);
      if (existingAuth) {
        authUserId = existingAuth.id;
        await admin.auth.admin.updateUserById(authUserId, {
          password: internalPassword,
          email_confirm: true,
          app_metadata: { role: 'bdm', bdm_code: code },
        });
      } else {
        const { data: created, error: createErr } = await admin.auth.admin.createUser({
          email: authEmail,
          password: internalPassword,
          email_confirm: true,
          app_metadata: { role: 'bdm', bdm_code: code },
        });
        if (createErr) throw new Error(`Failed creating Auth user for ${code}: ${createErr.message}`);
        authUserId = created.user.id;
      }
    } else {
      await admin.auth.admin.updateUserById(authUserId, {
        password: internalPassword,
        email_confirm: true,
        app_metadata: { role: 'bdm', bdm_code: code },
      });
    }

    const updates = { auth_user_id: authUserId, is_active: true, disabled_at: null };
    let plainPin = null;

    if (!bdm.pin_hash || rotatePins) {
      plainPin = generateUniqueSixDigitPin(usedPins);
      updates.pin_hash = hashPin(plainPin);
      updates.pin_updated_at = new Date().toISOString();
    }

    const { error: updErr } = await admin.from('users').update(updates).eq('id', bdm.id);
    if (updErr) throw new Error(`Failed updating ${code}: ${updErr.message}`);

    await admin.from('pin_login_attempts').delete().eq('bdm_code', code);

    const savedPin = plainPin ?? existingPinsByCode.get(code) ?? null;
    pinLines.push(
      `${code} | ${bdm.full_name} | ${bdm.territory} | ${savedPin ?? '(unchanged — run with --rotate-pins to regenerate)'}`
    );

    if (!testBdm) {
      testBdm = {
        code,
        authEmail,
        internalPassword,
        pin: savedPin,
        pinHash: updates.pin_hash ?? bdm.pin_hash,
      };
    }

    console.log(`   ${code} (${bdm.territory}): ready${plainPin ? ' [new PIN saved]' : ' [existing PIN kept]'}`);
  }

  fs.writeFileSync(PINS_OUTPUT_PATH, `${pinLines.join('\n')}\n`, 'utf8');
  console.log(`\nSaved BDM PINs to git-ignored file: ${PINS_OUTPUT_PATH}`);

  // 3. Verify Manager login against Supabase Auth
  console.log('\n3) Verifying Manager login...');
  const mgrClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: mgrLogin, error: mgrLoginErr } = await mgrClient.auth.signInWithPassword({
    email: managerEmail,
    password: managerPassword,
  });
  if (mgrLoginErr || !mgrLogin.user) {
    throw new Error(`Manager login check FAILED: ${mgrLoginErr?.message ?? 'no user'}`);
  }
  const { data: mgrProfile } = await mgrClient
    .from('users')
    .select('role, is_active')
    .eq('auth_user_id', mgrLogin.user.id)
    .maybeSingle();
  if (!mgrProfile || mgrProfile.role !== 'manager' || !mgrProfile.is_active) {
    throw new Error('Manager Auth succeeded, but public.users row is missing or not active manager.');
  }
  await mgrClient.auth.signOut();
  console.log(`   PASS: Manager (${managerEmail}) signed in and verified via RLS.`);

  // 4. Verify one BDM (BDM001) login
  console.log('\n4) Verifying BDM login...');
  if (!testBdm) throw new Error('No BDM available to verify.');

  if (testBdm.pin) {
    if (!verifyPin(testBdm.pin, testBdm.pinHash)) {
      throw new Error(`BDM ${testBdm.code} PIN hash verification FAILED.`);
    }
  }

  const bdmClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: bdmLogin, error: bdmLoginErr } = await bdmClient.auth.signInWithPassword({
    email: testBdm.authEmail,
    password: testBdm.internalPassword,
  });
  if (bdmLoginErr || !bdmLogin.user) {
    throw new Error(`BDM ${testBdm.code} Auth login check FAILED: ${bdmLoginErr?.message ?? 'no user'}`);
  }
  const { data: bdmProfile } = await bdmClient
    .from('users')
    .select('bdm_code, role, is_active')
    .eq('auth_user_id', bdmLogin.user.id)
    .maybeSingle();
  if (!bdmProfile || bdmProfile.role !== 'bdm' || !bdmProfile.is_active) {
    throw new Error(`BDM ${testBdm.code} Auth succeeded, but public.users profile failed RLS check.`);
  }
  await bdmClient.auth.signOut();
  console.log(`   PASS: ${testBdm.code} signed in (${testBdm.pin ? 'PIN hash + ' : ''}Supabase Auth + RLS verified).`);

  // Also test the live local /api/auth/bdm-login endpoint if dev server is running
  if (testBdm.pin) {
    try {
      const apiRes = await fetch('http://127.0.0.1:3000/api/auth/bdm-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bdmCode: testBdm.code, pin: testBdm.pin }),
      });
      if (apiRes.ok) {
        console.log(`   PASS: Live POST http://127.0.0.1:3000/api/auth/bdm-login succeeded for ${testBdm.code}.`);
      } else {
        const body = await apiRes.text();
        console.log(`   INFO: Local server returned HTTP ${apiRes.status} for ${testBdm.code}: ${body}`);
      }
    } catch {
      console.log('   INFO: Local dev server not reachable on port 3000; skipped HTTP endpoint check.');
    }
  }

  console.log('\nSetup complete!');
}

main().catch((err) => {
  console.error('\nSetup failed:', err.message);
  process.exit(1);
});
