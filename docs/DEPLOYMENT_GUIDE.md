# Deployment Guide — Supabase + Vercel (Before Programming NTAG 424 DNA Tags)

Follow these steps in order. **Do NOT program physical NTAG 424 DNA tags until your final HTTPS domain is live and locked in (Step 5).**

---

## 1. Create Supabase Project & Configure Region/Backups
1. Create a new Supabase project in the closest region to Tamil Nadu (**ap-south-1 — Mumbai**).
2. Enable **Backups** immediately:
   - **Pro plan**: verify **Daily Backups** are active and consider enabling **Point-in-Time Recovery (PITR)** before scaling to all 820 outlets.
   - **Storage backups**: note that Supabase DB backups do *not* automatically snapshot Storage objects — schedule a periodic backup of the private `visit-photos` bucket (e.g., weekly `rclone`/S3 sync or export).
3. In **Authentication → Providers → Email**, keep Email enabled for the Manager account and internal BDM Auth identities. Disable **public sign-ups** (*Allow new users to sign up = OFF*).
4. In **Storage**, confirm the private bucket `visit-photos` exists (Public = **OFF**).

---

## 2. Run Database Migrations (In Order)
Run these 5 SQL files in the Supabase SQL Editor (or via `supabase db push`):
1. `supabase/migrations/0001_initial_schema.sql`
2. `supabase/migrations/0002_stage2_auth_and_checklists.sql`
3. `supabase/migrations/0003_stage3_sdm_tags_and_reviews.sql`
4. `supabase/migrations/0004_stage4_actions_beat_dq.sql`
5. `supabase/migrations/0005_stage5_security_hardening.sql`

Verify in Table Editor that all tables have **RLS enabled** and `pin_login_attempts`, `tap_events`, `legacy_visits` are locked down.

---

## 3. Generate Production Secrets & Set `.env.local` (Local Import) / Vercel Env Vars
Generate strong random values **locally** (never commit them):
- `SDM_META_READ_KEY`: 32 hex chars (16 random bytes for AES-128) — **back this up in a password manager!**
- `SDM_FILE_READ_KEY`: 32 hex chars (16 random bytes for AES-128) — **back this up in a password manager!**
- `BDM_AUTH_SECRET`: 64 hex chars (32 random bytes for HMAC internal BDM passwords)

Run in PowerShell or Node:
```powershell
node -e "const c=require('crypto'); console.log('SDM_META_READ_KEY='+c.randomBytes(16).toString('hex')); console.log('SDM_FILE_READ_KEY='+c.randomBytes(16).toString('hex')); console.log('BDM_AUTH_SECRET='+c.randomBytes(32).toString('hex'));"
```

Add these to **both** `.env.local` (for local import/provisioning) and **Vercel → Project Settings → Environment Variables** (**Production** scope):
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` *(Server only — NEVER prefix with `NEXT_PUBLIC_`)*
- `BDM_AUTH_SECRET` *(Server only)*
- `SDM_META_READ_KEY` *(Server only)*
- `SDM_FILE_READ_KEY` *(Server only)*

> **Key safety warning**: If you rotate `SDM_META_READ_KEY` or `SDM_FILE_READ_KEY` after programming physical NTAG 424 DNA tags, every programmed tag will stop verifying until physically re-encoded with the new key.

---

## 4. Import Data, Create Manager & Provision 12 BDMs
With `.env.local` populated:
1. Dry run first: `npm run import:dry-run` (confirm 12 users, 820 outlets, 2,142 billing rows, 5,904 unverified legacy visits, 0 unmapped rows).
2. Import into Supabase: `npm run import:apply` (idempotent — safe to re-run).
3. Create the Manager Auth account in **Supabase → Authentication → Users → Add user** (email + strong password, auto-confirm). Then insert the matching row in `public.users`:
   ```sql
   INSERT INTO public.users (auth_user_id, full_name, role, is_active)
   VALUES ('<AUTH-USER-UUID>', 'Manager Name', 'manager', true);
   ```
4. Provision the 12 BDM Auth accounts + random initial 6-digit PINs (never uses phone numbers from `bdms.csv`):
   ```powershell
   npm run provision:bdms
   ```
   Record the printed initial PINs in a secure vault and share individually with each BDM.

---

## 5. Deploy to Vercel & Lock In Final Domain BEFORE Programming Tags
1. Push repository to GitHub (confirm `.gitignore` excludes `.env.local`, `node_modules/`, `.next/`).
2. Import repo into Vercel (`Framework: Next.js`, default build command `next build`).
3. **Attach and verify your final custom HTTPS domain** (e.g., `https://visits.yourdistributor.in`) BEFORE encoding a single NTAG 424 DNA tag!
   - Why: Each physical tag stores the exact NDEF URL prefix:
     ```
     https://visits.yourdistributor.in/tap?picc_data=00000000000000000000000000000000&cmac=0000000000000000
     ```
   - Changing the domain later forces you to physically re-encode every deployed shop tag.
4. Set **Supabase → Authentication → URL Configuration → Site URL** to your final HTTPS domain and add it to **Redirect URLs**.
5. Smoke test on production:
   - Confirm `https://<domain>/dev/tap-simulator` returns **404**.
   - Confirm `https://<domain>/api/dev/simulate-tap` returns **404**.
   - Sign in as Manager, check `/manager`, `/manager/reviews`, `/manager/data-quality`, `/manager/billing`, `/manager/tags`, `/manager/checklists`.
   - Sign in as a test BDM on **both iPhone (Safari) and Android (Chrome)**, confirm 30-day cookie persists after closing browser, confirm `/manager` redirects back to `/bdm`, confirm opening another BDM's outlet UUID redirects back to `/bdm`.

---

## 6. NTAG 424 DNA Tag Encoding Spec (Per AN12196)
Encode every pilot tag with:
- NDEF URL template: `https://<FINAL-DOMAIN>/tap?picc_data=<32-zero-hex>&cmac=<16-zero-hex>`
- SDM enabled, `PICCData` mirrored (`0xC7`: 7-byte UID + 3-byte LSB-first `SDMReadCtr`), encrypted with `SDM_META_READ_KEY`.
- `SDMMAC` mirrored (8-byte odd-indexed truncation), signed with `SDM_FILE_READ_KEY` using `SV2` session key derivation.
- **Lock configuration** (read-only NDEF file) after testing tap #1 so tags cannot be overwritten in the field.
- Test 1 encoded tag against production URL **before** encoding the remaining 19 pilot tags.
