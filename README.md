# Field Visit App — Tamil Nadu iPhone Distribution

Mobile-first field visit app for **12 BDMs** covering **~820 retail outlets**, plus a desktop-first **Manager Console**.

- **Live**: https://project-intersect.vercel.app
- **Stack**: Next.js, TypeScript, Tailwind CSS, Supabase (Postgres, Auth, RLS), Vercel
- **Standards**: `Asia/Kolkata` timezone · `INR` (`₹`) · Works on iPhone Safari & Android Chrome (no Web NFC API)

---

## NFC Validation & Test Mode
- **Planned**: Physical NTAG424 DNA NFC tags (signed URLs + QR fallback) to verify visits, prevent reused links, and tell apart shared-wall shops.
- **Current workaround**: Physical tags aren't deployed yet, so **`SIMULATION_MODE=true`** adds **Simulate start tap** / **Simulate end tap** buttons (with amber **Test mode** banner).
- **Isolation**: Simulated visits are tagged `SIMULATED`, skip GPS checks *only*, and are excluded from real totals when test mode is off.
- **Minimum visit time**: **30 seconds** for testing (live countdown, never auto-ends). Will be raised to **5 minutes or more** in production via Manager Settings.

---

## Credentials & Security
- **BDMs (`BDM001`–`BDM012`)**: BDM code + 6-digit PIN (scrypt-hashed, rate-limited, 30-day session).
- **Manager**: Email + password.
- **Database RLS**: Each BDM reads and writes only their own assigned outlets and visits.
- **Secrets**: Stored only in `.env.local` and Vercel env vars — never committed to git.

---

## BDM App (Mobile-First)
- **Dashboard (`/bdm`)**: **Total**, **Valid**, and **Yet to visit** counts; up to 8 **Suggested for today** outlets (prioritised by overdue actions, billing drop, regular unvisited, quiet, never billed); **Weekly Beat Plan**.
- **Visit Screen (`/bdm/outlets/[id]`)**:
  - Owner details, tap-to-call, credit terms (`COD`, `0 days`, days, or `Unknown`), and 6-month billing history.
  - **Outstanding balance**: Manager-entered figure minus collections after exact save time (or **`Balance not available`**, never `₹0`; never estimated from billing). Shows separate **Test balance** in test mode; warns on over-collection.
  - **A. Checklist (5 required items per outlet type)**:
    - *Shared 1–3*: Sales vs last month · What is holding sales back · What we will do to help (**BDM** / **Company** buttons + due date, or **No help needed**).
    - *General Trade 4–5*: Stock of fast-selling models · Scheme explained.
    - *Mobile Specialist 4–5*: Missing models or variants · Counter staff training.
    - *Premium Reseller 4–5*: Display to norms · Demo units working.
    - *Multi-Yard 4–5*: Our sales against other brands · Our counter space.
  - **B. Record Collection** & **C. Next Order**: Separate fields (`0` units requires a short reason).
  - **Agreed Actions**: Problem-solving tracker. Only the assigned BDM marks **BDM** actions done; only the manager marks **Company** actions done (confirmation + optional note, saved in history).

---

## Manager Console (Desktop-First)
- **Overview (`/manager`)**: Live today status per BDM, monthly facts table, **Where Time Goes**, **Company Actions Waiting** (with **Mark done**), priority unvisited outlets, BDM login management (reset PIN / disable), and CSV exports.
- **Reviews (`/manager/reviews`)**: Approve/reject `needs_review` visits with checklist answers visible.
- **Data Quality (`/manager/data-quality`)**: Review BDM change requests, duplicates, safe merges (preserves visits & billing), and audit history.
- **Billing CSV (`/manager/billing`)**: Monthly billing upload; flags unknown outlet codes instead of guessing.
- **Outstanding (`/manager/outstanding`)**: Searchable shop list with manual **Edit balance** (exact save time recorded automatically; previous entries kept in history).
- **Tags (`/manager/tags`)**: Assign/revoke NFC tags and adjust `min_visit_seconds` / `max_distance_meters`.
- **Checklists (`/manager/checklists`)**: Edit the 5 required items per outlet type (past answers retain original question text).
- **Outlet History (`/manager/outlets/[id]`)**: Full timeline of visits, answers, billing, collections, orders, actions, and edits.

---

## What We Assumed
- Simulated start/end taps stand in for physical NFC tags until hardware is installed.
- 30s minimum visit time is for testing only; production will use 5+ minutes.
- Outstanding balance is entered manually with server save timestamp (never inferred from billing).
- Blank/unknown fields and duplicates are flagged, never guessed or silently merged.
- All 4 outlet types share items 1–3 and have 2 specific items (5 required items max).
- Strict ownership: BDM closes **BDM** actions; manager closes **Company** actions.
- Timezone `Asia/Kolkata`, currency `INR` (`₹`), mobile BDM, desktop manager.

---

## What We Left Out
- Physical NFC tag provisioning, mounting, and on-site GPS calibration.
- Web NFC API (unsupported in iPhone Safari).
- Live ERP/Tally integration and outstanding CSV upload (manual entry only).
- Push / WhatsApp / SMS reminders and notifications.
- Multi-manager hierarchies, BDM performance scores, and mandatory photo/AI shelf checks.
- Secrets (`.env.local`, `bdm-pins.local.txt`) excluded from git.

---

## What We Would Do Next
- Encode and install physical NTAG424 DNA tags + QR backups in outlets; calibrate GPS radius.
- Turn off `SIMULATION_MODE` and raise `min_visit_seconds` to `300+` (5+ minutes).
- Run a field pilot on physical iPhones (Safari) and Android phones (Chrome) in low-network areas.
- Automate ERP/accounting sync for billing and outstanding balances.
- Add reminders for overdue actions, daily beat plans, and `needs_review` spikes.
- Run the remaining `orders_units_check` SQL update (`0011_display_q5_and_zero_order_reason.sql`) and add GitHub Actions CI (`typecheck` + `test:all`).

---

## Quick Start
```bash
npm install
npm run dev        # Local server
npm run typecheck  # TypeScript check
npm run test:all   # Unit tests
```
See `.env.example` for required environment variable names.
