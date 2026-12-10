# Changelog

## 2026-11-25
- Created project memory structure and root CLAUDE.md protocol.
- Completed requirements interview (8 rounds) and drafted all Phase 0 design documents.
- Added TESTING_STRATEGY.md and FIREBASE_SETUP.md to project-memory.
- Design approved (D-017). Added release rule (D-018).
- Phase 1 foundation: build pipeline, vendored React/Firebase/Inter, Mock + Firestore adapters, foundation screen, tests.
- Connected Firebase project `rj-bugasan` (web config); spike part 1 passed.
- Firebase spike passed (D-019 GO).
- Phase 3 domain core; Phase 2 app shell, authentication, settings, design system; Firestore rules (Phase 2 scope).
- **Release 0.1.0** merged to main via https://github.com/geraldjohnt/rj-bugasan/pull/1 (minified `/dist`).
- **Phase 4 — Inventory:** items (add/edit/archive/restore, sack ↔ per-kg link, opening stock), stock adjustments with reasons, open sack, movements list and item history, stock count (draft → finalize), low stock and valuation, activity-log entries, Firestore rules + indexes, sample data loader (Settings → System). Root README now shows the phase table.
- **Release 0.2.0** (Phase 4 Inventory) via https://github.com/geraldjohnt/rj-bugasan/pull/3 (minified `/dist`).
- **Phase 5 — Customers:** customer list and detail, add/edit with credit limit, alternate contacts (single primary), archive/restore (blocked while a balance is owed), built-in Walk-in customer, search by phone digits and contact names, activity-log entries, Firestore rules for customers, sample customers.
- **Release 0.3.0** (Phase 5 Customers) via https://github.com/geraldjohnt/rj-bugasan/pull/4 (minified `/dist`).
- **Phase 6 — Sales:** New sale screen (customer and item search, live stock check, price override with below-cost warning, whole-sale discount, Full / Partial-pay-later / Installment terms, live schedule preview with editable due dates, credit-limit warning with logged override, delivery status), Sale IDs `RJ-YYYY-NNNNN` from yearly counters, sales list with filters and totals, sale detail, cancel with reason (stock returned, payments refunded, rows cancelled), delivery/notes updates, printable sale receipts, Settings → Sales, sample sales.
- **Phase 7 — Installments, payments, collections:** record payment (oldest installment first, overpayment rejected), void payment with reason, reschedule with revision history, Collections screen (Overdue / Due today / Next 7 days / Later / No due date) with contacts and copy-reminder, payment receipts, customer Sales/Payments/Schedule/Statement tabs with printable statement, reliability counters.
- Firestore rules for counters, sales, installments and payments (35 emulator tests, mutation-checked).
- **Release 0.4.0** (Phases 6–7 Sales, payments, collections) via https://github.com/geraldjohnt/rj-bugasan/pull/5: minified `/dist`, verified (unit 76/76, rules 35/35, dist smoke, E2E 16+15+12+16).
- **Phase 8 — Restocking, suppliers, expenses:** suppliers list/detail with archive, restock orders `RS-YYYY-NNNNN` (new, edit while open, receive partial/full with stock-in movements and the pre-checked "Update item cost", cancel when nothing received, close a short delivery), expenses with void, rules, sample data.
- **Phase 9 — Calendar:** month and agenda views derived from sales, installments (due/overdue), deliveries and restocks, category filters, custom events (add/edit/delete), click-through, overdue banner.
- **Phase 10 — Dashboard & reports:** dashboard KPIs (revenue vs cash, gross/net profit, receivables, overdue, stock value), needs-attention list, 14-day chart, upcoming collections, recent sales, low stock; Reports (Sales, Profit by item, Profit & loss, Cash collected, Receivables aging, Inventory valuation, Movements & losses, Restocks by supplier) with presets, print/PDF and CSV.
- Tests: unit/service 97/97, rules 39/39 (mutation-checked), E2E shell 16 + inventory 15 + customers 12 + sales 16 + restocks 12 + calendar 10 + reports 12 on `/build`. Not yet released.
- **Release 0.5.0** (Phases 8–10) via https://github.com/geraldjohnt/rj-bugasan/pull/6: minified `/dist`, verified (unit 97/97, rules 39/39, dist smoke, E2E 16+15+12+16+12+10+12).
- **Installments:** 2-payment plans added (2, 3, 4 or 5) and **2 is now the default** (D-043).
- **Phase 11:** Activity log screen; Backup (download, 7-day reminder, owner-only restore with typed RESTORE); Opening balances (`OB-YYYY-NNNNN`) with own screen, customer-page button, sample data; rules + index.
- **Phase 12:** in-app User guide (`guide.html`), `npm run deploy:rules`, `npm run verify:release`, go-live checklist.
- Header "Online" indicator is green.
- **Release 0.6.0** (Phases 11–12, 2-payment default, green Online) via https://github.com/geraldjohnt/rj-bugasan/pull/7 (merged; minified `/dist`, all release checks passed).

## 2026-11-26
- Sidebar brand (`.brand-name`) shows the business name from Settings → General (falls back to "RJ Inventory & Sales"; long names are cut with "…").
- **Release 0.6.1** (sidebar business name): `/dist` rebuilt and verified (unit 104/104, rules 43/43, smoke, all 8 E2E suites).
- Items have a **Payday price** beside the cash price (D-046); new sales use it for Open balance and Installment terms. Items list/detail show both; changes are activity-logged; Firestore rules accept the field.
- Items page → **Price poster** (D-047): downloadable Facebook "Price update" PNG with Cash price and Payday option panels; no-stock items crossed out (or left out). Inter 800/900 weights vendored.
- Two E2E timing races fixed (inventory focus check, system opening-balance preselect) — both also failed on the unchanged code.
- **Release 0.7.0** (payday price, price poster): `/dist` rebuilt and verified (unit 110/110, rules 43/43, smoke, all 8 E2E suites).
- Official R&J Bugasan logo (D-048): favicon, sidebar and sign-in brand, and the header of printed receipts and statements.
- Fixed: Reschedule dialog could lose a row's amount when the rows loaded after the dialog opened (React "controlled to uncontrolled" warning; caused an intermittent sales E2E failure).
- **Release 0.7.1** (official logo, reschedule fix): `/dist` rebuilt and verified (unit 110/110, rules 43/43, smoke, all 8 E2E suites).
- Printing: browser header/footer (page URL, date) no longer printed on receipts, statements and reports (`@page` margin 0, spacing moved inside the document).
- **Release 0.7.2**: `/dist` rebuilt and verified (unit 110/110, rules 43/43, smoke, all 8 E2E suites).
- Calendar: clicking an entry now pops up a details modal instead of leaving the calendar (D-049); "Open sale" / "Open restock" in the modal opens the full record, custom events get an Edit button.
- **Release 0.7.3** (calendar details modal): `/dist` rebuilt and verified (unit 110/110, rules 43/43, smoke, all 8 E2E suites).

## 2026-11-27
- **Phase 13 — Restock batches and other charges** (not yet released): every restock delivery is a batch `RJ-RS-<supplier code>-NNNN` with its own cost and cash price; sales take the oldest batch first (owner can pick a batch), lines across batches use the weighted price, profit uses the real batch cost, cancel returns stock to the same batches; old stock registered automatically as each item's first batch; batches shown and editable on the item page; supplier codes SUP001…; New sale **Other charges** (delivery fee etc.) with suggestions, on receipts and reports; Firestore rules, sample data and user guide updated. Decisions D-050 … D-056 (D-007 and D-053 superseded).
- **Release 0.8.0** (Phase 13): minified `/dist`, Verified on minified `/dist` (`npm run verify:release`): unit 132/132, rules 46/46, dist smoke, all 9 E2E suites (incl. batches 11 steps).
- "Load sample data" removed from every page's empty state; it is only in Settings → System and asks for the password first (D-057).
- **Release 0.8.1** (D-057): Verified on minified `/dist` (`npm run verify:release`): unit 132/132, rules 46/46, dist smoke, all 9 E2E suites.

## 2026-11-27 — Android APK (D-058)
- New `android/` wrapper (WebView activity, print/download/file-picker bridge), `tools/build-apk.cjs`, `npm run apk`, `npm run test:apk` (`tests/smoke/apk-check.js`).
- Built `apk/rj-ims-0.8.1.apk` from the current `/dist` for owner testing. APK builds run only when the owner asks (not part of `npm run release`). `/dist` and the app version unchanged.

## 2026-11-27 — 0.9.0: Android app download in Settings (D-059)
- APKs now live in `dist/apk/` (0.8.1 moved there); the release build keeps that folder.
- Settings → System → **Android app**: "Download Android app" (newest APK) and "Earlier versions".
- Built `dist/apk/rj-ims-0.9.0.apk`. **Release 0.9.0** merged to main.

## 2026-11-28 — 0.10.0: Phase 14 restock expenses
- Receive dialog: expense lines (free text, suggestions), split by value, cost incl. expenses and profit per unit shown (D-060, D-061).
- Restock expenses saved to Expenses as category "Restock", linked to the restock; changed only from the restock (D-062).
- Received deliveries editable: unit cost, cash price, expenses; cost changes update past sale costs from that batch (D-063).
- "New item" (full item form) on the restock order form (D-064).
- Rules, sample data, user guide, tests (unit 142, rules 48, new E2E `restockExpenses` 9 steps).
- **Release 0.10.0:** `npm run release` + `npm run verify:release` passed on `/dist`; PR created and merged to main.

## 2026-11-28 — Phase 15 (released as 0.11.0)
- Receive / Edit delivery: each item line has **Expense** (its own, total for the line) and **Credit price**; other delivery expenses stay below and are split by value. Item expenses are linked "Restock" expenses; a changed credit price updates the item (D-065, D-066).
- "Payday price" renamed **Credit price** everywhere (items, sales, poster, guide) (D-066).
- **Automatic SKUs** `RJ-<CODE>-NNN` (variety or name letters), unique, editable, back-filled for existing items; shown and searchable in item pickers, Items, Movements; shown on sale/restock/stock-count lines, reports + CSV, dashboard, printed receipts (D-067).
- **Promised payment dates:** a partial payment that leaves a due installment unpaid asks for the promised date of the rest; promises are added (due dates unchanged), shown as their own calendar entries, in Collections → Promised, the sale schedule (Add promise) and the customer statement; kept / missed / replaced; a kept promise counts as paid on time; voiding the payment removes its promise (D-068, D-069).
- Rules (expenses.itemId, sku counters, installments.promises), sample data, user guide, tests (unit 154, rules 51, new E2E `phase15` 12 steps).
- **Release 0.11.0:** merged main, `npm run release` + `npm run verify:release` passed on `/dist`; PR created and merged to main. No APK (not asked).

## 2026-11-30 — Planning Phases 16–17
- Interview Round 14: receipt paper size, customer photos, customer location. Proposed D-070 … D-074; approval item GQ-1. Added Phases 16–17 (Planned). No code changed.

## 2026-11-30 — Phases 16–17 (released as 0.12.0)
- **Receipt paper size** in Settings → Sales: A5 (default), A4, Half A5 (148 × 105 mm) for sale and payment receipts; compact Half A5 layout; statements/reports unchanged (D-070).
- **Customer photos**: up to 3 labelled photos (Customer, House / Store, ID), shrunk in the browser (≈ 150–400 KB, max 700 KB) and saved in Firestore `customerPhotos`; replace overwrites, delete removes; main photo as avatar in the Customers list and customer page (D-071, D-072).
- **Backup** option "Include customer photos" (on by default); restoring a backup without photos keeps the saved photos (D-073).
- **Map pin**: set on an in-app map (Leaflet + OpenStreetMap / satellite), with "Use my location" or a pasted Google Maps link; Open in Google Maps / Directions (no API key); Customers → Map (D-074).
- Rules (`customerPhotos`, customer photos/main/location, restore), Android image picker / location permission / receipt paper, sample pins + photo, user guide, tests (unit 169, rules 55, new E2E `phase16` 9 and `phase17` 14 steps).
- **Release 0.12.0:** merged main, `npm run release` + `npm run verify:release` passed on `/dist`; PR created and merged to main. No APK (not asked).

## 2026-11-30 — Documents always white
- Statements, sale receipts, payment receipts and report printouts (`.doc`) always have a white background with black text, also on screen in the dark theme (owner's report: the statement preview was black text on a dark background). The on-screen statement preview is framed like a sheet of paper.
- **Release 0.12.1:** merged main, `npm run release` + `npm run verify:release` passed on `/dist`; PR created and merged to main. No APK (not asked).

## 2026-11-30 (session 16)
- Planned Phase 18 Members and permissions (Round 15, D-075 … D-081); awaiting approval. No code changed.- Phase 18 approved and built: Settings → Members, per-page permissions (app + rules), See costs & profit, Set password, Delete, sample members (demo), guide section. **Release 0.13.0.**

## 2026-11-30 (session 17) — Phase 19
- **Customers:** optional **Care of** (name, number, notes) and **Work details** (company, position, department, work address/branch, payday schedule, notes; no pay amounts). Shown on details and as list sub-text; company and position suggested from other customers. Searching by Care of name or company works in Customers, New sale and Opening balance pickers, Collections and Reports.
- **Reports:** Search on every report except Profit & loss (filters rows and totals); Care of column in Sales, Cash collected and Receivables aging when a shown customer has one; Print / PDF and Export CSV state the search; Receivables aging shows a Due date (earliest unpaid due date).
- Firestore rules accept `careOf` and `work` on customers; sample data, user guide, tests (unit 183, rules 71, E2E phase19 12 steps).
- **Release 0.14.0:** `npm run release` + `npm run verify:release` passed; PR created and merged. No APK (not asked).

## 2026-11-30 (session 18) — Phase 20
- **Notification bell** in the top bar beside the user name, with a count: pinned backup reminder (owner) with "Back up now", Needs attention, and Today (payments due, promised payments, deliveries and restocks scheduled today, calendar events). Live, nothing stored; members see only what their pages allow; full-width panel on phones.
- Backup reminder removed from the Dashboard (still on the Backup page); Dashboard keeps Needs attention.
- Reports: Receivables aging and Inventory valuation show "Search [box] As of …" on one line.
- Sidebar: app version at the bottom (after the menu when it scrolls).
- Sample data: a calendar event on the load day. Guide updated. Tests: unit 187, E2E phase20 11 steps; system E2E checks the backup reminder in the bell.
- **Release 0.15.0:** `npm run release` + `npm run verify:release` passed; PR created and merged. No APK (not asked).

## 2026-12-03 (session 19) — editable received date
- **Restocks:** Receive goods accepts any date up to today, also before the order date (the order date moves back). Edit delivery has a **Date received** field: the batch moves to its oldest-first place and the delivery's expenses follow the new date (D-092).
- Firestore rules: a received order may change its order date; a Restock expense may change its date. Owner re-publishes rules (KI-046).
- Fixed two tests that depended on the real date: `tests/services/promises.test.js` passes its own "today"; `tests/e2e/restocks.e2e.js` uses an expected date 7 days after today instead of 2026-12-01.
- Tests: unit 191, rules 72, E2E restockExpenses 10 steps.
- **Release 0.15.1:** `npm run release` + `npm run verify:release`; PR created and merged. No APK (not asked).
- **APK 0.15.1** (on request): `dist/apk/rj-ims-0.15.1.apk`, signed with the same key as earlier APKs so it installs as an update. The build now refuses to make a new key once APKs exist; `test:apk` checks the certificate matches every earlier APK.

## 2026-12-03 (session 20) — item expenses stay on the restock
- **Restocks:** an item's own Expense at receiving / Edit delivery is no longer saved on the Expenses page; it only shows in the item's cost and profit per unit. Only the "Other expenses of this delivery" lines go to the Expenses page. The restock's Expenses stat counts only those (D-093).
- **Expenses page:** item expenses saved by older versions stay and show "item expense (no longer added here; void it if not needed)"; they can be voided there.
- Firestore rules: older item expenses are voided with Expenses → Delete and are no longer changed from the restock (KI-047).
- Guide and BR-068 updated. Tests: unit 190, rules 73; E2E phase15, restockExpenses, restocks, batches on `/build`.
- **Release 0.15.2:** `npm run release` + `npm run verify:release` (unit 190, rules 73, dist smoke, 16 E2E suites) passed; PR created and merged. **APK 0.15.2** built on request (`test:apk` PASS, same signing key).

## 2026-12-05 (session 21) — SKUs typed by hand, Sales report by batch
- **Items:** the SKU is typed by hand and required (D-094); no more automatic `RJ-<CODE>-NNN` SKUs or back-fill. Duplicate SKUs (any item, archived too, any letter case) are flagged as you type and refused on save. Existing SKUs stay.
- **Reports → Sales:** one row per stock batch for the period — batch, batch date, item + SKU, supplier/source, quantity, number of sales, revenue, cost, gross profit, margin (D-095). Print and CSV follow; CSV also has Unit and SKU columns. Search also finds batch ids and suppliers.
- Report columns can be `csvOnly` (left off screen and print).
- Firestore rules: `sku` only changed by Items add/edit, ≤ 30 chars (KI-048). Guide, BR-070, RQ-059 updated; sample data uses fixed SKUs.
- **Release 0.16.0:** `npm run release` + `npm run verify:release` (unit 193, rules 73, dist smoke, 16 E2E suites) passed; PR created and merged. No APK.

## 2026-12-05 (session 22) — Batch codes typed by hand (D-096) — release 0.17.0
- **Restocks → Receive goods:** a required **Batch code** for the delivery (shared by its items) replaces the automatic `RJ-RS-SUPnnn-NNNN` number. Codes already used anywhere (any letter case) are flagged as you type and refused on save.
- **Items → Add item:** opening stock needs a batch code; it becomes the item's first batch.
- **Edit a batch code:** Items → item → Batches → Edit, or Restocks → Edit delivery. The new code replaces the old one on every item's batch, the delivery, its expenses and sales made from it; stock movement history and cancelled sales keep the old code (logged as BATCH_RENAME).
- Old stock without a batch still gets `RJ-RS-OLD-NNNN` automatically (reserved pattern, renameable).
- Firestore rules: batch-code rename branches for restocks, sales and Restock expenses (KI-050). Guide, BR-062b, RQ-078, sample data (typed codes and one corrected code) updated.

## 2026-12-07 (session 23) — Batch cost includes the restock expenses (D-097) — release 0.18.0
- **Restocks → Receive goods / Edit delivery:** the *cost incl. expenses* shown on each line (supplier price + the item's own expense + its share of the delivery's other expenses, per unit) is now saved as the **batch cost**, so sales, Reports → Sales / Profit by item and the item's Batches use it. The delivery row shows "(cost incl. expenses ₱…)" next to the supplier price.
- **Net profit** (Reports → Profit & loss, Dashboard) no longer subtracts restock-linked expenses again; they stay on the Expenses page and the Expenses report. P&L shows a note line with that amount.
- **Old deliveries** are recalculated once automatically (batch, sales made from it), logged as RESTOCK_RECOST.
- Guide and Expenses page text updated. No rules change.
- **Release 0.18.0:** `npm run release` + `npm run verify:release` (unit 199, rules 74, dist smoke, 16 E2E suites) passed; PR created and merged. No APK.

## 2026-12-10 (session 24) — Fix: sale cost follows the batch cost when the sale is dated before the delivery (KI-052)
- **Restocks → Edit delivery:** a new cost incl. expenses now updates every ACTIVE sale made from that batch, whatever its date (before, sales dated earlier than the received date were skipped).
- **Repair:** sales already missed are updated once automatically (`syncEarlySaleCosts`, run with the D-097 back-fill when Restocks or Reports is opened online by a user with Restocks → Edit), logged as RESTOCK_RECOST.
- No rules change.
- **Release 0.18.1:** `npm run release` + `npm run verify:release` (unit 200, rules 74, dist smoke, 16 E2E suites) passed; PR created and merged. No APK.
