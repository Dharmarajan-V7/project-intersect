# Field Visit App — Tamil Nadu iPhone Distribution

A mobile-first field visit app for **12 Business Development Managers (BDMs)** visiting **~820 retail outlets** across Tamil Nadu, paired with a desktop-first **Manager Console**.

- **Live App**: https://project-intersect.vercel.app
- **Stack**: Next.js (App Router), TypeScript, Tailwind CSS, Supabase (Postgres, Auth, Row Level Security), Vercel
- **Locale**: `Asia/Kolkata` timezone · Indian Rupee (`INR` / `₹`) formatting
- **Platform Compatibility**: Works in **Safari on iPhone** and **Chrome on Android** (does not use the Web NFC API)

---

## NFC Tag Validation & Current Simulation Mode

The app is designed around **physical NFC tags** (NTAG424 DNA signed URLs, with QR fallback) mounted inside each retail outlet:

- Tapping a tag starts a visit with a **server-controlled timestamp** and validates the exact outlet (preventing reused links and distinguishing shared-wall shops).
- Tapping the tag again at the end closes the visit and checks duration, GPS proximity, and checklist completion.

> **Current Testing Setup (`SIMULATION_MODE`)**  
> Because physical NFC tags are not installed yet, we temporarily use **Simulate start tap** and **Simulate end tap** buttons on the outlet screen instead of NFC taps.
>
> - Controlled strictly by the server-side `SIMULATION_MODE=true` environment variable (clearly highlighted by an amber **Test mode** banner).
> - Simulated visits are labelled **`SIMULATED`** and skip the GPS check *only* (real NFC visits always enforce GPS checks).
> - All other rules remain active: server timestamps, minimum visit time, and all 5 required checklist items.
> - When `SIMULATION_MODE` is turned off, simulated taps are rejected and simulated visits/actions/collections/orders are excluded from real totals.

### Minimum Visit Time

- **For testing right now**: set to **30 seconds** (`min_visit_seconds = 30`), with a live countdown timer after the start tap (visits never auto-end).
  - Under 30 seconds → marked **Needs review**
  - 30 seconds or more with all 5 checklist items answered → marked **Valid**
- **For real-world production**: this will be increased to **5 minutes or more** directly from the Manager Console (**Tags & Settings**) without changing code.

---

## Separate Credentials & Access Control

The app uses separate login flows and strict database-level **Row Level Security (RLS)**:

- **BDMs (`BDM001`–`BDM012`)**: sign in with their **BDM code** and a **6-digit PIN** (scrypt-hashed, rate-limited against repeated wrong attempts, 30-day session on the phone).
  - Each BDM can read and act **only on their own assigned outlets and visits**.
- **Manager**: signs in with **email and password**.
  - Has full visibility across all BDMs, outlets, reviews, billing, outstanding balances, and settings.

Secrets live only in `.env.local` (and Vercel Environment Variables). Local PIN files (`bdm-pins.local.txt`) are excluded from git.

---

## BDM Screens (Mobile-First)

### 1. BDM Dashboard (`/bdm`)
- **Monthly progress summary**:
  - **Total**: all outlets assigned to the BDM
  - **Valid**: outlets with a valid completed visit this month
  - **Yet to visit**: outlets still remaining to be visited
- **Suggested for today** (up to 8 outlets), prioritised by:
  1. Overdue / action due
  2. Billing drop vs previous month
  3. Regular biller not yet visited
  4. 3+ months quiet
  5. Never billed
- **Weekly Beat Plan (`/bdm/beat-plan`)**: plan and manage upcoming outlet visits across the week.
- Search and filter across all assigned outlets, with offline draft syncing support for weak networks.

### 2. Outlet & Visit Screen (`/bdm/outlets/[id]`)
- **Outlet details**: owner name, tap-to-call phone button, outlet type, credit terms (`COD`, `0 days`, positive days, or `Unknown` kept distinct), status, and duplicate record warnings.
- **Outstanding Balance**: shows the amount the shop currently owes to the company (manually entered by the manager; **never estimated from billing**).
  - Displays **Entered amount**, **Collected since** the exact save timestamp, and **Real balance**.
  - Shows **`Balance not available`** when no figure has been entered (never `₹0`).
  - While `SIMULATION_MODE` is on, shows a separate **`Test balance`** that also subtracts simulated collections without changing the real balance.
  - Warns the BDM before saving if a collection exceeds the balance.
- **6-Month Billing History**: monthly units and `₹` value with month-over-month change.
- **A. Checklist (exactly 5 required items per outlet type)**:
  - **Shared items 1–3** (all outlet types):
    1. **Sales against last month** (`Up` / `Same` / `Down`, with last 2 months billing shown)
    2. **What is holding sales back** (`Stock`, `Margin`, `Demand`, `Price`, `Display`, `None` + optional note)
    3. **What we will do to help** — enter action text, select **BDM** or **Company** button, and due date (or choose **`No help needed`**, which completes item 3 and creates no action)
  - **Type-specific items 4–5**:
    - **General Trade**: *Stock of fast-selling models*; *Scheme explained*
    - **Mobile Specialist**: *Missing models or variants*; *Counter staff training*
    - **Premium Reseller**: *Display to norms*; *Demo units working*
    - **Multi-Yard**: *Our sales against other brands*; *Our counter space*
  - Past visit answers keep their original question text in history whenever checklist wording changes.
- **B. Record Collection**: separate payment capture (amount, mode, optional reference), refreshing the outstanding balance immediately.
- **C. Next Order**: separate order capture (units, estimated value, notes). Entering `0` units requires a short reason.
- **Agreed Actions (Action Required / Problem Solving)**: a dedicated block to track problems and agreed solutions with a due date and owner (**BDM** or **Company**), monitored by both the manager and the BDM:
  - **BDM actions**: only the assigned BDM sees **Mark done** (with confirmation and optional note).
  - **Company actions**: only the manager sees **Mark done** (with confirmation and optional note).
  - Permissions are enforced on both the UI and the server. Every completion records who completed it, when (`Asia/Kolkata`), and the optional note in history.

---

## Manager Console (Desktop-First)

The manager oversees all 12 BDMs, ~820 outlets, exceptions, and follow-ups from a single console:

- **Overview (`/manager`)**:
  - **Live Today Status**: shows each BDM's current state (*In a visit now*, *visits done today*, and *last tap* timestamp).
  - **Month per BDM table**: factual counts — *Assigned*, *Covered*, *Yet*, *Valid*, *Needs review*, *Rejected*, *Avg Min*, *Collections*, *Orders*, and *Overdue actions*.
  - **Where Time Goes**: breaks down current-month visits and minutes across *Billed last month*, *Quiet*, and *Never billed* outlets.
  - **Company Actions Waiting**: lists all open company-owned actions with **Mark done** (confirmation + optional note), refreshing counts and dashboards immediately.
  - **Priority Outlets Not Visited**: highlights important outlets needing attention.
  - **BDMs & Login Access**: reset a BDM's PIN (clears lockouts and signs out old sessions) or disable/re-enable a BDM account.
  - **CSV Exports**: export *outlets*, *visits*, *actions*, *collections*, and *orders*.
- **Reviews (`/manager/reviews`)**: inspect and approve/reject visits flagged **Needs review** (too short, GPS far/unavailable, offline save, or *Couldn't meet*), including their saved checklist answers.
- **Data Quality (`/manager/data-quality`)**: review BDM suggestions for missing phone/shop names, resolve possible duplicate outlets (safe merge RPC that preserves all visits and billing), and inspect audit history.
- **Billing CSV (`/manager/billing`)**: idempotently upload monthly billing CSV files (`Outlet Code, Month, Units, Value`). Unknown outlet codes are reported instead of guessed.
- **Outstanding (`/manager/outstanding`)**: searchable list of all shops by name, code, or BDM with manual **Edit balance** → **Save**. Records the exact server save time automatically and preserves previous entries in history.
- **Tags (`/manager/tags`)**: assign/revoke NFC tags and adjust server validation thresholds (including `min_visit_seconds` and `max_distance_meters`).
- **Checklists (`/manager/checklists`)**: edit prompts, guidance, and options for the 5 required checklist items of each outlet type.
- **Outlet History (`/manager/outlets/[id]`)**: full record of an outlet's visits, checklist answers, monthly billing, collections, orders, agreed actions (with completion details), outstanding balance history, and change audit log.

---

## What We Assumed

- **Simulated NFC taps during testing**: Because physical NFC tags are not available yet, we assumed **Simulate start tap** / **Simulate end tap** (`SIMULATION_MODE=true`) as a temporary substitute to validate the full visit workflow end-to-end while keeping GPS checks active for real NFC taps.
- **Visit duration threshold**: Currently set to **30 seconds** purely for fast testing; in real-world deployment we will raise it to **5 minutes or more** in Manager Settings.
- **Manual outstanding balance**: Because there is no live ERP/accounting feed yet, the manager enters each shop's outstanding amount manually. We record the exact server save time automatically and subtract only collections saved after that time. Legacy date-only entries include all collections from that date. Billing value is never assumed to be outstanding.
- **Data integrity without guessing**: Blank shop names, missing phones, `COD` vs `0 days` vs blank credit terms, and possible duplicate outlets are kept distinct and flagged for manager review rather than guessed or silently merged.
- **Outlet types & checklists**: We assumed the 4 outlet types (`General Trade`, `Mobile Specialist`, `Premium Reseller`, `Multi-Yard`) share 3 core visit questions and each have 2 type-specific items (strictly 5 required items total per outlet type).
- **Separate ownership for actions**: When an action is created during a visit, the BDM explicitly chooses **BDM** or **Company** (or **No help needed**). Only the assigned BDM marks BDM actions done; only the manager marks Company actions done.
- **Locale & devices**: All business dates and timestamps assume `Asia/Kolkata` (IST), currency assumes `INR` (`₹`), BDMs use mobile browsers (iPhone Safari / Android Chrome), and the manager uses desktop.

---

## What We Left Out

- **Physical NFC hardware & field rollout**: No real NTAG424 DNA tags have been encoded, shipped, or mounted at retail outlets yet, and no on-site GPS radius calibration has been performed.
- **Web NFC API**: Intentionally excluded because it does not work in Safari on iPhone.
- **Live ERP / Tally / accounting integration**: No automated sync for outstanding balances, invoices, or payments; no CSV upload for outstanding balances (intentionally manual entry only).
- **Automated reminders & messaging**: No WhatsApp, SMS, email, or push notifications for overdue actions, beat plans, or missed visits.
- **Multi-manager / regional hierarchy**: Built for one manager overseeing 12 BDMs; no separate ASM/ZSM/admin permission tiers.
- **BDM scoring or leaderboards**: The manager overview intentionally shows factual activity counts only, not composite performance scores.
- **Photo/AI shelf auditing**: Display and demo unit checks are structured Yes/No responses rather than mandatory photo uploads or automated image checks.
- **Committed secrets**: `.env.local` and `bdm-pins.local.txt` are intentionally excluded from git for security.

---

## What We Would Do Next

1. **Deploy physical NFC tags & QR fallbacks**: Encode NTAG424 DNA tags (with signed URLs and tamper/replay protection), mount them inside each outlet to distinguish shared-wall shops, and test real GPS accuracy on site.
2. **Switch to production visit rules**: Set `SIMULATION_MODE=false` in Vercel Production and raise `min_visit_seconds` from `30` to `300+` (**5 minutes or more**) in Manager Settings.
3. **Run a live field pilot**: Test end-to-end with real BDMs on physical iPhones (Safari) and Android phones (Chrome), especially in weak-network areas to validate offline draft syncing.
4. **Automate billing & outstanding feeds**: Connect the distributor's accounting/ERP system (or scheduled export) so outstanding balances and monthly billing stay current without manual entry.
5. **Add proactive notifications**: Send WhatsApp/push reminders to BDMs for overdue actions and daily beat plans, and alert the manager on high-priority Company actions or `needs_review` spikes.
6. **Complete database & CI housekeeping**: Run the remaining `orders_units_check` update from `supabase/migrations/0011_display_q5_and_zero_order_reason.sql` in Supabase SQL Editor and add automated GitHub Actions CI checks (`typecheck` + `test:all`) on every push.

---

## Local Development & Tests

```bash
# Install dependencies
npm install

# Run local development server
npm run dev

# Type-check TypeScript
npm run typecheck

# Run all unit tests
npm run test:all
```

### Key Environment Variables (`.env.local` / Vercel)
See `.env.example` for the full list of required keys:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `BDM_AUTH_SECRET`
- `SDM_META_READ_KEY` / `SDM_FILE_READ_KEY`
- `SIMULATION_MODE` (`true` for testing without NFC tags; `false` in live production)
