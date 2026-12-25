# Pilot Checklist — 20 Tagged Outlets (Madurai Territory, Shared-Wall Shops Included)

Run this 1–2 week pilot in **Madurai (`BDM002` — Prakash M)** before rolling out to all 12 BDMs and ~820 outlets.

---

## Pre-Pilot Setup
- [ ] Final production HTTPS domain is live, SSL valid, and `/dev/tap-simulator` returns `404`.
- [ ] Backups enabled on Supabase (DB daily backup / PITR + `visit-photos` Storage export scheduled).
- [ ] Manager has verified `min_visit_minutes = 10` and `max_distance_meters = 200` in `/manager/tags`.
- [ ] All 20 pilot tags are encoded with the **production domain**, locked read-only, and labeled (`MDU-01` .. `MDU-20`).
- [ ] Choose a **representative mix of 20 Madurai outlets**:
  - At least 1 of each outlet type (`General Trade`, `Mobile Specialist`, `Premium Reseller`, `Multi-Yard`).
  - Include **at least 2–3 pairs of shared-wall / adjacent shops** (e.g., side-by-side mobile shops in Town Hall / Anna Nagar / Bypass Road where GPS circles completely overlap!).
  - Include at least 1 flagged possible-duplicate outlet (e.g., `OA0169` / `OA0812` or `OA0329` / `OA0801`) to test Data Quality merge/keep-separate without losing history.
  - Include at least 1 outlet with a missing phone number to test the optional single-detail prompt.
  - Include at least 1 outlet with poor indoor cellular reception to test offline checklist saving & sync.

---

## Tag Installation Day (On-Site With Manager or Supervisor)
- [ ] Mount each tag **inside** the shop behind/near the billing counter (away from bare metal frames; use **anti-metal NTAG 424 DNA tags** if mounting on metal display racks or shutters!).
- [ ] Mount tags at chest/counter height, clearly visible to the BDM, **never** on the shared exterior pillar between two adjacent shops.
- [ ] In `/manager/tags`, link each tag (`Tag Code`, 14-hex `UID`), stand **inside** the shop, and tap **Capture installation GPS**. Confirm GPS accuracy is ideally `≤ 20 m`.
- [ ] Record a baseline test photo of each installed tag location for support reference.

---

## Shared-Wall Shop Verification Tests (Madurai)
Because two adjacent shops sharing a wall have virtually identical GPS coordinates (`< 5–10 m` apart, well inside the 200 m geofence), **GPS alone cannot tell them apart — the cryptographic tag UID must!** Run all 4 checks on-site:
- [ ] **Check 1 (Correct pair)**: Tap Shop A's tag inside Shop A → starts Shop A's visit. Verify outlet code matches Shop A.
- [ ] **Check 2 (Cross-wall swap rejected)**: While Shop A's visit is open, walk next door and tap Shop B's tag attempting to close Shop A (`?outlet=<ShopA>` or end check) → server rejects (`wrong_outlet_tag` / `different_tag_on_end`). Shop A's visit stays open.
- [ ] **Check 3 (Label & visual check)**: Confirm printed tag sticker clearly shows Shop Name + Outlet Code so BDMs never accidentally tap the neighbor's tag in a busy row of shops.
- [ ] **Check 4 (Indoor signal drift)**: Stand inside each shared-wall shop on both **iPhone (Safari)** and **Android (Chrome)** and confirm tap GPS distance stays well under `200 m` (note any shop inside a concrete complex/basement that repeatedly triggers `gps_unavailable` or `>200 m` for review).

---

## Field Workflow Tests (BDM002 on Real Phones)
Test on **both Safari on iPhone and Chrome on Android**:
- [ ] **Sign-in & persistence**: Sign in with `BDM002` + 6-digit PIN; close browser completely and reopen next day → still signed in (30-day session).
- [ ] **First tap**: Tap tag via OS background NFC reader (no app install, no Web NFC API) → opens `/tap?...` → starts visit with server timestamp → loads 5-item checklist.
- [ ] **Type-specific focus question**: Confirm each outlet type displays exactly **5 items** with its focus question embedded *inside* the right item (never a 6th item).
- [ ] **Copied/replayed link test**: Copy the `/tap?picc_data=...&cmac=...` URL from browser history and reopen it → rejected with **`reused_link` (HTTP 409)** and logged in Rejected Tap Attempts.
- [ ] **Phone clock tamper test**: Manually change phone clock forward 2 hours and tap out after 2 minutes → server still measures **2 minutes** and flags **`needs_review (too_short)`**.
- [ ] **Incomplete checklist block**: Attempt second tap with 1+ checklist items unanswered → refused with exact missing item number(s); complete missing items and tap again → closes cleanly.
- [ ] **Valid 10+ min visit**: Two genuine taps on same tag, ≥ 10 min apart, ≤ 200 m, 5/5 checklist saved → **`valid`** and increments BDM dashboard **Done** count.
- [ ] **Couldn't meet**: Trigger `'Couldn't meet'` with reason + photo → skips checklist, appears in `/manager/reviews`, does **NOT** count as completed.
- [ ] **Agreed actions (BDM vs Company), collection, order**: Save one of each, verify company action appears on `/manager` under **Company Actions Waiting**, and verify BDM cannot mark a company action done.
- [ ] **Weak network / airplane mode**: Turn on Airplane mode after caching dashboard, save checklist draft & `'Couldn't meet'` report, confirm unsynced banner lists both, turn connectivity back on → syncs automatically and flags as `needs_review (saved_offline)`.
- [ ] **Optional missing detail**: Enter missing phone number on the optional prompt (outside checklist), confirm visit isn't blocked, confirm outlet only updates after manager approves in `/manager/data-quality`.
- [ ] **Duplicate check**: Verify `BDM002` sees both duplicate records flagged until manager resolves (`Merge` or `Keep separate`); if merged, verify **zero** visits and **zero** billing rows are lost.

---

## Pilot Exit Criteria (Before Full 12-BDM Rollout)
- [ ] ≥ 90% of genuine met visits classify as `valid` without false GPS/timing flags.
- [ ] Zero cross-BDM data leaks or accepted replay/tampered links in `tap_events`.
- [ ] Both iPhone Safari and Android Chrome BDMs complete a full visit in under 30 seconds of app interaction (excluding shop conversation time).
- [ ] Manager successfully reviews flagged visits, exports CSVs, and uploads a test monthly billing CSV with zero errors.
