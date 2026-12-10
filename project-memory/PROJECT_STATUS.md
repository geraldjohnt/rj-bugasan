# Project Status

**Last updated:** 2026-12-10 (session 24: fix KI-052 — sale cost now follows a batch cost change even when the sale is dated before the delivery — released as **0.18.1**. Before: session 23: batch cost = cost incl. expenses, D-097 — released as **0.18.0**. Before: session 22: batch codes typed by hand, editable (renamed everywhere) and unique, D-096 — released as **0.17.0**. Before: session 21, D-094/D-095 released as 0.16.0)
**Overall status:** Design approved (D-017). Implementation started.
**Current phase:** Phase 20 (notification bell beside the user name: pinned backup notice, Needs attention, today's items; backup banner off the Dashboard; one-line Search on aging/inventory reports; version in the sidebar; D-087 … D-091) — implemented, tested and **released as 0.15.0** (2026-11-30). Before: Phase 19 (customer Care of + Work details, searchable by Care of name and company; Search on Reports with Care of column, search shown on print/CSV; Due date on Receivables aging; D-083 … D-086) — implemented, tested and **released as 0.14.0** (2026-11-30). Before: Phase 18 (members and permissions: Settings → Members, admin `rjbugasan`, per-page View/Add/Edit/Delete, See costs & profit, set password, delete) — implemented, tested and **released as 0.13.0** (2026-11-30). Before: Phases 16–17 (receipt paper size; customer photos and map pin) — implemented, tested and **released as 0.12.0** (2026-11-30). Before: Phase 15 (per-item expense + credit price at receiving, "Credit price" rename, automatic SKU RJ-<CODE>-NNN, promised payment dates) — implemented, tested and **released as 0.11.0** (2026-11-28). Before: Phase 14 (restock expenses split by value and shown per unit, saved to Expenses as "Restock", received deliveries editable, New item on the restock form) — implemented, tested and **released as 0.10.0** (2026-11-28). Before: Phase 13 (restock batches oldest first + other charges on sales) — implemented, tested and released as 0.8.0 (2026-11-27). Previous: Phases 11 (Activity log, backup/restore, opening balances) and 12 (go-live & release prep) — implemented, tested, released as 0.6.0; all development phases built. Remaining: owner go-live steps (FIREBASE_SETUP "Phases 11–12 — go-live checklist").
**Implementation status:** App shell, login/setup/lock/settings, design system, business calculation core and the Inventory module the Customers module, and Sales / Payments / Collections (new sale, sales list/detail, cancel, delivery, receipts, record/void payment, reschedule, Collections screen, customer statement, Settings → Sales, sample sales), Restocks/Suppliers/Expenses, Calendar, Dashboard and Reports exist and are tested. Phase 11 (Activity log, Backup/restore, Opening balances) and Phase 12 (user guide, deploy/verify scripts, go-live checklist) exist and are tested. Installment plans: 2–5 payments, default 2 (D-043).

## Completed
- Phase 0: requirements interview (8 rounds) and design documents; approved 2026-11-25.
- Phase 1 (partial): build pipeline (`/build` dev, `/dist` minified release), vendored React 18.3.1 + Firebase 12.13.0 compat + Inter,
  Mock adapter with transactions (8/8 tests pass), Firestore adapter (unverified), foundation screen, offline file:// smoke test (passes in Chromium).

## Releases
- 0.18.0 — 2026-12-07 — Batch cost = cost incl. expenses; restock expenses no longer subtracted again in net profit; old deliveries re-costed once (D-097). No rules change. Verified on minified `/dist` (`npm run verify:release`): unit 199/199, rules 74/74, dist smoke, all 16 E2E suites. No APK (on request only).
- 0.17.0 — 2026-12-05 — Batch codes typed by hand, editable (renamed everywhere) and unique (D-096). Rules changed (KI-050). Verified on minified `/dist` (`npm run verify:release`): unit 197/197, rules 74/74, dist smoke, all 16 E2E suites. No APK (on request only).
- 0.16.0 — 2026-12-05 — SKU typed by hand, required and unique (D-094); Reports → Sales one row per batch (D-095). Rules changed (KI-048). Verified on minified `/dist` (`npm run verify:release`): unit 193/193, rules 73/73, dist smoke, all 16 E2E suites. No APK (on request only).
- 0.15.2 — 2026-12-03 — Item expenses at receiving stay on the restock (display only), only the delivery's other expenses go to the Expenses page; older item rows voidable there (D-093). Rules changed (KI-047). Verified on minified `/dist` (`npm run verify:release`): unit 190/190, rules 73/73, dist smoke, all 16 E2E suites. APK `dist/apk/rj-ims-0.15.2.apk` (versionCode 1502) built on request: same signing certificate as every earlier APK, `npm run test:apk` PASS.
- 0.15.1 — 2026-12-03 — Received date of a delivery editable (any past date at Receive; Date received in Edit delivery; batch, expenses and order date follow; D-092). Rules changed (KI-046). Verified on minified `/dist` (`npm run verify:release`): unit 191/191, rules 72/72, dist smoke, all 16 E2E suites. APK `dist/apk/rj-ims-0.15.1.apk` (versionCode 1501) built on request the same day: same signing certificate as 0.8.1/0.9.0 (installs as an update), `npm run test:apk` PASS; committed to the branch, not yet merged to main.
- 0.15.0 — 2026-11-30 — Phase 20: notification bell, one-line report search toolbar, version in the sidebar (D-087 … D-091). Verified on minified `/dist` (`npm run verify:release`): unit 187/187, rules 71/71, dist smoke, all 16 E2E suites (incl. phase20 11 steps). No APK built (on request only).
- 0.14.0 — 2026-11-30 — Phase 19: customer Care of and work details, report search, aging due date (D-083 … D-086). Verified on minified `/dist` (`npm run verify:release`): unit 183/183, rules 71/71, dist smoke, all 15 E2E suites (incl. phase19 12 steps). No APK built (on request only).
- 0.13.0 — 2026-11-30 — Phase 18: members and permissions (D-075 … D-082). Verified on minified `/dist` (`npm run verify:release`): unit 176/176, rules 69/69 (Firestore + Auth emulators), dist smoke, all 14 E2E suites (incl. phase18 12 steps). No APK built (on request only).
- 0.12.1 — 2026-11-30 — Statements, receipts and report printouts stay black on white in the dark theme. Verified on minified `/dist` (`npm run verify:release`): unit 169/169, rules 55/55, dist smoke, all 13 E2E suites (phase16 now 10 steps).
- 0.12.0 — 2026-11-30 — Phases 16–17: receipt paper size, customer photos, map pins (D-070 … D-074). Verified on minified `/dist` (`npm run verify:release`): unit 169/169, rules 55/55, dist smoke, all 13 E2E suites (incl. phase16 9, phase17 14 steps). No APK built (on request only).
- 0.11.0 — 2026-11-28 — Phase 15: item expense + credit price at receiving, Credit price label, automatic SKUs, promised payment dates (D-065 … D-069). Verified on minified `/dist` (`npm run verify:release`): unit 154/154, rules 51/51, dist smoke, all 11 E2E suites (incl. phase15 12 steps). No APK built (on request only).
- 0.10.0 — 2026-11-28 — Phase 14: restock expenses, editable deliveries, New item on the restock form (D-060 … D-064). Verified on minified `/dist` (`npm run verify:release`): unit 142/142, rules 48/48, dist smoke, all 10 E2E suites (incl. restockExpenses 9 steps). No APK built (on request only).
- 0.1.0 — 2026-11-25 — https://github.com/geraldjohnt/rj-bugasan/pull/1 (merged). Verified: unit 35/35, rules 15/15, dist smoke, dist E2E 16/16 (earlier recorded as 17/17; the script has 16 steps).
- 0.2.0 — 2026-11-25 — Phase 4 Inventory — https://github.com/geraldjohnt/rj-bugasan/pull/3. Verified on minified `/dist`: unit 53/53, rules 22/22, dist smoke, E2E shell 16/16 + inventory 15/15.
- 0.4.0 — 2026-11-25 — Phases 6–7 Sales, payments, collections — https://github.com/geraldjohnt/rj-bugasan/pull/5 (merged). Verified on minified `/dist`: unit 76/76, rules 35/35, dist smoke, E2E shell 16/16 + inventory 15/15 + customers 12/12 + sales 16/16.
- 0.5.0 — 2026-11-25 — Phases 8–10 Restocks, suppliers, expenses, calendar, dashboard, reports — https://github.com/geraldjohnt/rj-bugasan/pull/6. Verified on minified `/dist`: unit 97/97, rules 39/39, dist smoke, E2E shell 16/16 + inventory 15/15 + customers 12/12 + sales 16/16 + restocks 12/12 + calendar 10/10 + reports 12/12.
- 0.3.0 — 2026-11-25 — Phase 5 Customers — https://github.com/geraldjohnt/rj-bugasan/pull/4. Verified on minified `/dist`: unit 62/62, rules 28/28, dist smoke, E2E shell 16/16 + inventory 15/15 + customers 12/12.
- 0.6.0 — 2026-11-25 — Phases 11–12 (activity log, backup/restore, opening balances, user guide), 2-payment installments (default), green Online indicator. Verified on minified `/dist` with `npm run verify:release`: unit 104/104, rules 43/43, dist smoke, E2E shell 16 + inventory 15 + customers 12 + sales 16 + restocks 12 + calendar 10 + reports 12 + system 11 (all pass). https://github.com/geraldjohnt/rj-bugasan/pull/7 (merged).
- 0.6.1 — 2026-11-26 — Sidebar shows the business name from Settings. Verified on minified `/dist` (`npm run verify:release`): unit 104/104, rules 43/43, dist smoke, E2E shell 16 + inventory 15 + customers 12 + sales 16 + restocks 12 + calendar 10 + reports 12 + system 11.
- 0.7.0 — 2026-11-26 — Payday price per item (D-046) and Facebook price poster (D-047). Verified on minified `/dist` (`npm run verify:release`): unit 110/110, rules 43/43, dist smoke, E2E shell + inventory + customers + sales + restocks + calendar + reports + system (all pass).
- 0.7.1 — 2026-11-26 — Official logo (favicon, sidebar/sign-in, printed receipts; D-048) and Reschedule dialog fix. Verified on minified `/dist` (`npm run verify:release`): unit 110/110, rules 43/43, dist smoke, all 8 E2E suites (shell 17 steps incl. logo check).
- 0.7.2 — 2026-11-26 — Printed receipts, statements and reports no longer get the browser's URL/date header and footer (zero page margin). Verified on minified `/dist` (`npm run verify:release`): unit 110/110, rules 43/43, dist smoke, all 8 E2E suites.
- 0.9.0 — 2026-11-27 — Android APK (D-058) in `dist/apk/` with download link in Settings → System (D-059). Verified on minified `/dist` (`npm run verify:release`): unit 132/132, rules 46/46, dist smoke, all 9 E2E suites; `npm run test:apk` PASS.
- 0.8.1 — 2026-11-27 — "Load sample data" only in Settings → System, password protected (D-057). Verified on minified `/dist` (`npm run verify:release`): unit 132/132, rules 46/46, dist smoke, all 9 E2E suites.
- 0.8.0 — 2026-11-27 — Phase 13: restock batches oldest first, weighted price, old stock as first batch, other charges on sales (D-050 … D-056). Verified on minified `/dist` (`npm run verify:release`): unit 132/132, rules 46/46, dist smoke, all 9 E2E suites (incl. batches 11 steps).
- 0.7.3 — 2026-11-26 — Calendar entries open a details modal instead of navigating (D-049). Verified on minified `/dist` (`npm run verify:release`): unit 110/110, rules 43/43, dist smoke, all 8 E2E suites (calendar 11 steps).
- GitHub Pages deploy — 2026-11-25 — https://github.com/geraldjohnt/rj-bugasan/pull/2 (merged). `.github/workflows/static.yml` publishes `/dist` on every push to main (D-023). Same checks passed; `/dist` unchanged.

## Completed 2026-11-25 (later)
- Phase 3 domain core (27 tests). Phase 2 shell + auth + settings (17-step E2E in demo mode), Firestore rules for Phase 2 (15 emulator tests).

## In progress
- Phase 1: only the Windows-browser check remains (KI-009); otherwise complete.

## Completed 2026-11-25 (Phase 4)
- Inventory module; Firestore rules + indexes for it; sample data (D-025); root README phase table (D-024). Tests: unit/service 53/53, rules 22/22, E2E shell 16/16 + inventory 15/15.

## Completed 2026-11-25 (Phase 5)
- Customers module; Firestore rules for customers; sample customers. Tests: unit/service 62/62, rules 28/28, E2E shell 16/16 + inventory 15/15 + customers 12/12.

## Completed 2026-11-25 (Phases 6–7, session 4)
- Sales, installments, payments and collections; Firestore rules for counters/sales/installments/payments; sample sales. The session-3 draft (D-028) was used as a starting point, reviewed, completed and tested. Tests: unit/service 76/76, rules 35/35 (mutation-checked), E2E shell 16/16 + inventory 15/15 + customers 12/12 + sales 16/16, offline smoke on `/build`.

## Completed 2026-11-25 (Phases 8–10, session 5)
- Suppliers, restocks (order/edit/receive with cost update/cancel/close), expenses; Calendar (month + agenda, filters, custom events); Dashboard and 8 reports with print and CSV; rules for suppliers/restocks/expenses/calendarEvents; sample data for Phases 8–9. Tests: unit/service 97/97, rules 39/39 (mutation-checked), E2E shell 16 + inventory 15 + customers 12 + sales 16 + restocks 12 + calendar 10 + reports 12, offline smoke on `/build`. Decisions D-038 … D-042.

## Completed 2026-11-25 (Phases 11–12, session 6)
- Activity log screen, backup/restore (D-044), opening balances (D-045), 2-payment plans default 2 (D-043), user guide, `deploy:rules`/`verify:release`, green Online indicator. Tests: unit/service 104/104, rules 43/43, E2E 16+15+12+16+12+10+12+11.

## Completed 2026-11-26 (session 7)
- Payday (installment) price per item and terms-based sale prices (D-046); Items → Price poster PNG for Facebook (D-047). Tests: unit/service 110/110, rules 43/43, all 8 E2E suites on `/build`. Released as 0.7.0.

## Completed 2026-11-30 (Phases 16–17, session 15)
- Receipt paper size A5/A4/Half A5 (D-070); customer photos in Firestore, shrunk in the browser (D-071, D-072); backup photo option (D-073); map pin + Google Maps links + customers map (D-074). Tests: unit 169/169, rules 55/55, 13 E2E suites (new phase16 9, phase17 14).

## Completed 2026-11-28 (Phase 15, session 14)
- Item expense + credit price at receiving and in Edit delivery (D-065, D-066), "Credit price" label, automatic SKUs with back-fill shown everywhere (D-067), promised payment dates with calendar/Collections/schedule/statement, kept/missed/replaced and reliability (D-068, D-069). Tests: unit/service 154/154, rules 51/51, 11 E2E suites on `/build` (new `phase15` 12 steps), offline smoke on `/build`.

## Completed 2026-11-28 (Phase 14, session 13)
- Restock expenses at receiving (D-060), split by value, cost incl. expenses + profit per unit shown (D-061), linked "Restock" expenses with suggestions (D-062), editable deliveries with sale-cost update (D-063), New item on the restock form (D-064). Tests: unit/service 142/142, rules 48/48, E2E 10 suites on `/build` (new `restockExpenses` 9 steps).

## Completed 2026-11-27 (Phase 13, session 10)
- Restock batches oldest first (D-050), batch ids and supplier codes (D-051), weighted price (D-052), old stock as first batch (D-055, supersedes D-053), batch/item price edits (D-056), other charges on sales (D-054). Tests: unit/service 132/132, rules 46/46, E2E 9 suites on `/build` (new `batches` suite 11 steps), offline smoke on `/build`.

## Completed 2026-11-30 (Phase 18, session 16)
- Members and permissions (D-075 … D-082): Settings → Members, member logins on the free plan, per-page permissions in app and rules, costs hidden, live profile, offline profile cache (KI-042 fixed). Tests: unit 176/176, rules 69/69, 14 E2E suites.

## Completed 2026-11-30 (Phase 19, session 17)
- Customer Care of (D-083) and Work details (D-084), searchable by Care of name and company; Reports search with Care of column and search on print/CSV (D-085); Due date on Receivables aging (D-086). Tests: unit 183/183, rules 71/71, 15 E2E suites.

## Completed 2026-11-30 (Phase 20, session 18)
- Notification bell (D-087 … D-089), backup banner off the Dashboard, one-line Search on reports without a period (D-090), version at the bottom of the sidebar (D-091). Tests: unit 187/187, rules 71/71, 16 E2E suites.

## Not started
- None (all phases built; owner go-live / check steps remain).

## Blockers
- None.

## Standing instructions
- APK (D-058, D-059): build only when the user asks (`npm run release` then `npm run apk`); never as part of `npm run release` alone. APKs live in `dist/apk/`; never delete older ones.
- Release rule (D-018): on "create PR and merge to main" → `npm run release` → `npm test` + `npm run test:dist` → commit `/dist` → PR → merge.
- User prefers questions as click-to-answer options with a recommended default.
- Root README phase table must be updated whenever a phase changes (D-024).
- When a phase is done, add sample data for it (D-025).
- Keep the readable source (`/src`) committed; `/dist` is only the minified copy (user asked 2026-11-25; already the case).

## Immediate next actions
14. ✅ 0.18.0 (D-097 batch cost includes restock expenses; old deliveries re-costed once) released. No rules change. Owner: after updating, open Restocks once online so old deliveries are recalculated (KI-051), then check Reports → Profit by item.
13. ✅ 0.17.0 (D-096 typed batch codes) released. Owner: re-publish rules (FIREBASE_SETUP "D-096", KI-050), then receive one delivery with a typed code and try renaming a batch.
12. ✅ 0.16.0 (D-094 manual SKU, D-095 Sales report by batch) released. Owner: re-publish rules (FIREBASE_SETUP "D-094 / D-095", KI-048).
11. ✅ 0.15.2 (D-093, item expenses not on the Expenses page) released with APK. Owner: re-publish rules and void older item expenses if wanted (FIREBASE_SETUP "D-093", KI-047); install `rj-ims-0.15.2.apk` over the old app (KI-026).
10. ✅ 0.15.1 (editable received date, D-092). Owner: re-publish `firebase/firestore.rules` (FIREBASE_SETUP "0.15.1", KI-046), then fix the dates of the old deliveries received today via Edit on each delivery. ✅ Rules published by the owner (2026-12-03). APK 0.15.1 built: install it over the old app on a phone and test (KI-026, KI-036); merge to main when the owner asks.
-9. ✅ Phase 20 released as 0.15.0 (no rules change). Owner: open the bell on the store PC and a phone and check the entries. APK only on request.
-8. ✅ Phase 19 released as 0.14.0. Owner: re-publish `firebase/firestore.rules` (FIREBASE_SETUP "Phase 19", KI-045), then add a Care of / company to one customer and try the Reports search and print. APK only on request.
-7. ✅ Phase 18 released as 0.13.0. Owner: re-publish `firebase/firestore.rules`, **turn Firebase sign-up back on**, add one test member and sign in as it (FIREBASE_SETUP "Phase 18", KI-043). Open the app once online on each device (KI-044). APK only on request.
-6. ✅ Phases 16–17 released as 0.12.0. Owner: re-publish `firebase/firestore.rules` (FIREBASE_SETUP "Phases 16–17"), print one receipt on the store printer (KI-033), check map pictures on PC/phone (KI-034). Next APK (only on request) must compile and test the Android changes (KI-036).
-5. ✅ Phase 15 released as 0.11.0. Owner re-publishes `firebase/firestore.rules` (FIREBASE_SETUP "Phase 15") and opens Items once online so existing items get SKUs.
-4. ✅ Phase 14 released as 0.10.0. Owner: re-publish `firebase/firestore.rules` (`npm run deploy:rules`, FIREBASE_SETUP "Phase 14"), then receive one delivery with an expense. A 0.10.0 APK only if the owner asks.
-3. ✅ 0.9.0 released (APKs in `dist/apk/`, Settings download link, D-059); GitHub Pages republishes `/dist` on merge.
-2. Owner: install `dist/apk/rj-ims-0.9.0.apk` (or download it from Settings → System) on an Android phone and test it (KI-026). Build a new APK only when the owner asks: `npm run apk` (D-058; needs the Android SDK — reinstall in a new cloud session).
-1. ✅ Phase 13 released as 0.8.0. Owner: re-publish `firebase/firestore.rules` (`npm run deploy:rules`), then open Items and Suppliers once online so old stock becomes first batches and suppliers get codes (FIREBASE_SETUP "Phase 13").
0. Firebase project `rj-bugasan` connected; Email/Password enabled; spike passed → GO (D-019).
1. ✅ Release 0.1.0 merged to main (2026-11-25, https://github.com/geraldjohnt/rj-bugasan/pull/1). `/dist` on main is the client folder.
2. Owner: follow FIREBASE_SETUP.md "Phase 2 — go-live of login": publish `firebase/firestore.rules`, create the owner in the app, disable public sign-up (KI-011).
3. Owner: confirm `/dist` works in Edge/Chrome/Firefox on the store PC (KI-009).
3a. Owner: set GitHub Settings → Pages → Source to "GitHub Actions" and add `geraldjohnt.github.io` to Firebase Auth authorized domains, then share https://geraldjohnt.github.io/rj-bugasan/ with the client.
3b. Owner: re-publish `firebase/firestore.rules` and create the two indexes (FIREBASE_SETUP "Phase 4"), then try Inventory (optionally Load sample data).
4. ✅ Phase 4 (Inventory) built and released as 0.2.0 (https://github.com/geraldjohnt/rj-bugasan/pull/3); GitHub Pages republishes `/dist` on merge.
4a. ✅ Phase 5 (Customers) built and released as 0.3.0 (https://github.com/geraldjohnt/rj-bugasan/pull/4); GitHub Pages republishes `/dist` on merge.
4b. Owner: re-publish `firebase/firestore.rules` (FIREBASE_SETUP "Phase 5"), open Customers once online (creates Walk-in).
4c. ✅ Phases 6–7 built, tested and released as 0.4.0; GitHub Pages republishes `/dist` on merge.
4d. Owner: re-publish `firebase/firestore.rules` (FIREBASE_SETUP "Phases 6–7"); optionally review Settings → Sales.
4e. ✅ Phases 8–10 built, tested and released as 0.5.0 (https://github.com/geraldjohnt/rj-bugasan/pull/6); GitHub Pages republishes `/dist` on merge.
4g. Owner (after release): re-publish `firebase/firestore.rules` (FIREBASE_SETUP "Phases 8–10"); try Reports → Export CSV and Print on the store PC (KI-015, KI-019).
4h. ✅ Phases 11–12 built and tested; release 0.6.0 (see Releases).
4i. Owner: go-live checklist in FIREBASE_SETUP "Phases 11–12" (publish rules + `activityLogs` index, owner account, close sign-up, enter opening balances, first backup, store-PC checks).
4k. Owner: re-publish `firebase/firestore.rules` (adds optional `installmentPriceC` on items) once this is released; then set each item's Payday price.
4l. ✅ Calendar entries open a details modal instead of navigating (D-049); released as 0.7.3.
4j. Next development: only what the owner reports after go-live (KI-009/015/018/019/021).
5. (old) Start Phase 2 (design system components, app shell, hash router, login/idle-lock UI on Mock) and Phase 3 (domain core + tests).
