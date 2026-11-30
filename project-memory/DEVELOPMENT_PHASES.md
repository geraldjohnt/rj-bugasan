# Development Phases

Never mark a phase complete until its acceptance criteria are verified.

## Phase 0 — Requirements & Architecture
- **Objective:** Complete interview; produce and approve the design.
- **Deliverables:** PROJECT_OVERVIEW, REQUIREMENTS, SYSTEM_ARCHITECTURE, DATABASE_DESIGN, DATA_DICTIONARY, BUSINESS_RULES, UI_UX_GUIDELINES, DEVELOPMENT_ROADMAP, TESTING_STRATEGY, FIREBASE_SETUP.
- **Acceptance criteria:** All interview rounds answered ✅ · documents drafted ✅ · approval items in OPEN_QUESTIONS resolved ✅ · user explicitly approves ✅ (D-017).
- **Status:** Complete (2026-11-25).

## Phase 1 — Foundation & Firebase spike
- **Scope:** repo layout, `tools/build.js` (esbuild → IIFE; dev → `/build`, release minified → `/dist` per D-018), dist smoke test, vendored React 18.3.1 UMD, Firebase compat, Inter, icons; `dist/index.html` opens via `file://`; Mock adapter skeleton; spike page.
- **Spike checks (Chrome, Edge, Firefox on Windows; phone deferred per D-014):** compat scripts load; email/password sign-in; session survives restart; Firestore read/write/transaction; persistent cache; offline detection; fonts load.
- **Acceptance:** `dist/index.html` renders a React page by double-click with network disabled; spike results recorded in TESTING_STATUS and KI-001 updated; go/no-go decision recorded in DECISIONS.
- **Status:** In progress (started 2026-11-25).
- **Progress 2026-11-25:**
  - ✅ Build pipeline (`tools/build.cjs`): dev → `/build`, release (minified) → `/dist`.
  - ✅ Vendored React 18.3.1 UMD, Firebase 12.13.0 compat (app/auth/firestore), Inter font, license notices.
  - ✅ Foundation screen with environment checks; Mock adapter (transactions, optimistic concurrency); Firestore adapter (unverified).
  - ✅ Verified: `/build` and `/dist` open from `file://` with network disabled in Chromium (Playwright) — no errors, no network requests.
  - ✅ Firebase spike passed in Chromium (D-019): auth, write, read, transaction, listener, session restore, offline cache.
  - ☐ Manual check in Edge / Chrome / Firefox on the owner's Windows PC.
  - ☐ Icons (moved to Phase 2 with the component library).

## Phase 2 — Design system & app shell
- **Scope:** tokens.css, components (Button, Input, MoneyInput, QtyInput, Select, Combobox, Table, Dialog, Toast, Badge, EmptyState, Skeleton, Tabs), layout, hash router, route guard, login page, idle lock, change password, theme/palette/density settings, offline & demo banners, general settings.
- **Acceptance:** all components shown on an internal "kitchen sink" page in light/dark × 5 palettes; unauthenticated access redirects to login; idle lock works; keyboard navigation verified.
- **Status:** Implemented and tested in demo mode (2026-11-25). Remaining for completion: real-Firebase login check after the owner publishes rules and runs setup; manual keyboard pass; Combobox/MoneyInput/QtyInput components move to Phases 4–6 where first needed.
- **Built:** components (Button, IconButton, TextField, PasswordField, SelectField, TextAreaField, Segmented, Badge, Banner, Spinner, EmptyState, PageHeader, Panel, Tabs, DataTable, Dialog, Toast, Icon), hash router, app shell (sidebar groups, collapsible, phone drawer, top bar, user menu, online status, demo/offline banners), auth (username login, first-time owner setup, forgot password, idle lock, change password, sign out), settings (General, Appearance, Account, System), public System check page, dev-only UI reference (#/dev/ui), Firestore rules for Phase 2 collections.

## Phase 3 — Domain core
- **Scope:** money.js, quantity.js, dates.js (Asia/Manila business dates, 15th/EOM candidates), schedule.js, allocation.js, saleTotals.js, reports.js.
- **Acceptance:** unit tests for every BR in §0, §3–5, §7 pass, including rounding (sum = financed), Feb/leap years, semi-monthly, overpayment allocation, void reversal.
- **Status:** Complete (2026-11-25) for money, quantity, dates, schedule, allocation/void, sale totals/discount/terms, credit-limit, reliability, aging, doc numbers — 27 tests pass. Report aggregation functions deferred to Phase 10 (they depend on stored data shapes).

## Phase 4 — Inventory
- **Scope:** item CRUD/archive, sack–kg link, movements list, item history, adjustments with reasons, open sack, stock count, low-stock, valuation.
- **Acceptance:** every quantity change produces a movement ✅ (ledger invariant checked in service tests); negative stock impossible ✅ (domain, transaction and rules); open sack atomic ✅; count finalize creates correct adjustments ✅.
- **Status:** Implemented and tested (2026-11-25) in demo mode (unit/service tests, E2E 15/15) and against the Firestore emulator (real services through the rules, 7 tests). Remaining for "Verified": owner publishes rules + indexes (FIREBASE_SETUP "Phase 4") and tries it on the real database.
- **Built:** item list (search, status/unit/stock filters, low/out-of-stock badges, value at cost, totals, summary strip), item add/edit dialog (sack weight, link per-kg ↔ sack, opening stock, price-below-cost warning), item detail (stats, details, stock history), archive/restore, stock adjustment (reason list, note for Other, preview), open sack (default kg cost, override, preview), Movements page (type/date/item filters, show more), Stock count (draft, save, discard, finalize with confirmation, read-only after), activity-log entries for every action, sample data (D-025), Firestore rules + indexes for Phase 4.
- **Decisions in this phase:** stock count compares counted quantities with stock *at finalize time*, not at draft creation (sales may happen during counting); uncounted lines are ignored. KG item cost is set to the confirmed value when a sack is opened (BR-016).

## Phase 5 — Customers
- **Scope:** customer CRUD/archive, alternate contacts, type, credit limit, search, detail page shell, Walk-in system customer.
- **Acceptance:** contact number required (A-008) ✅; Walk-in cannot be edited/archived (BR-020) ✅ (service + rules); customer with a balance cannot be archived (BR-026) ✅ (service + rules); one primary alternate contact ✅; every change in the activity log ✅.
- **Status:** Implemented and tested (2026-11-25) in demo mode (service tests 9, E2E 12/12) and against the Firestore emulator (real services through the rules, 6 tests, mutation-checked). Released as 0.3.0. Remaining for "Verified": owner re-publishes rules (FIREBASE_SETUP "Phase 5") and tries it on the real database.
- **Built:** customer list (search by name/phone digits/address/alternate contact, type/balance/status filters, outstanding, credit limit with over-limit flag, total purchases, last sale, reliability badge, summary strip), add/edit dialog (duplicate-name warning), detail page (balance, credit limit + available, total purchases, % paid on time; tabs Summary, Contacts, and Sales/Payments/Schedule placeholders for Phases 6–7; tab in URL), alternate contacts (add/edit/remove, single primary), archive/restore, built-in Walk-in customer, activity-log entries, sample customers (D-025), Firestore rules for `customers`.
- **Not in this phase (by design):** summary fields (outstanding, total purchases, last sale, reliability counters) are written by the sale/payment services of Phases 6–7; until then they stay 0 / "New payer".

## Phase 6 — Sales
- **Scope:** new sale form, Sale ID generation, discount, terms (full/open balance/installment), stock re-validation in transaction, sales list/detail, cancel with reversal, delivery status, receipts.
- **Acceptance:** concurrent-sale test cannot oversell ✅ (Mock adapter: 3 concurrent sales of the last sack → exactly 1 succeeds; emulator: sale after stock ran out refused); IDs never duplicate ✅ (counter inside the transaction + ID as document key + rules allow the counter only +1); cancel restores stock and voids payments exactly ✅ (ledger and receivable invariants checked after every service scenario).
- **Status:** Implemented and tested (2026-11-25) in demo mode (service tests, E2E 16/16) and against the Firestore emulator (real services through the rules, mutation-checked). Released as 0.4.0. Remaining for "Verified": owner re-publishes rules (FIREBASE_SETUP "Phases 6–7") and tries it on the real database.
- **Built:** New sale (customer search incl. phone, quick "New customer", item search showing stock and price, multiple lines, live stock check across lines, unit-price override with list price/below-cost hints, % or ₱ discount, terms Paid in full / Partial-pay later (optional due date) / Installment (3–5, frequency, down payment, live schedule with editable dates), method Cash/Bank/E-wallet + reference, credit-limit warning with explicit override, delivery status/date, notes, Walk-in locked to full payment); Sales list (search, status/payment/terms/delivery/date filters, totals excluding cancelled, show more); Sale detail (lines with cost and margin, schedule, payments, details, delivery dialog, cancel dialog stating the consequence, print receipt); Settings → Sales; Combobox component; print stylesheet; sample sales (D-025); rules for counters and sales.
- **Decisions:** D-032, D-033, D-035, D-037.

## Phase 7 — Installments, payments, collections
- **Scope:** schedule creation and preview, payment recording with allocation, void, reschedule with revisions, collections screen, reminder copy, customer statement data.
- **Acceptance:** allocation oldest-first with overflow ✅; overpayment rejected (change shown) ✅; void reverses allocations and reliability ✅; reschedule keeps the total, cannot go below paid, keeps revision history ✅; collections grouped with overdue first ✅; statement closing balance equals outstanding ✅ (invariant in service tests).
- **Status:** Implemented and tested (2026-11-25) together with Phase 6 (same test runs). Released as 0.4.0.
- **Built:** Record payment dialog (prefilled with the next amount due, allocation preview, change warning), void dialog (reason), reschedule dialog (dates + amounts, live total check, reason), Collections page (Overdue / Due today / Next 7 days / Later / No due date with counts and totals, search, contacts incl. alternate contacts, copy reminder from the Settings template, record payment), payment receipts, customer detail tabs Sales / Payments / Schedule / Statement (printable) and "Unpaid sales" on Summary, reliability counters (BR-025, D-034), rules for installments and payments.
- **Decisions:** D-034, D-036.

## Phase 8 — Restocking, suppliers, expenses
- **Scope:** suppliers (CRUD, archive), restock orders (`RS-YYYY-NNNNN`), edit open orders, receive (partial/full) with stock-in movements and the pre-checked "Update item cost" prompt, cancel (nothing received), close a short delivery, expenses (add, void), rules, sample data.
- **Acceptance:** stock rises only on receipt, through RESTOCK_RECEIPT movements ✅ (ledger invariant in service tests); received ≤ ordered ✅ (domain + service; receipts only grow in rules); cancel only while nothing received ✅ (service + rules); cost update only when ticked ✅; expenses voided, never edited/deleted ✅ (service + rules, mutation-checked); every action in the activity log ✅.
- **Status:** Implemented and tested (2026-11-25) in demo mode (domain 6, service 5 tests, E2E 12/12) and against the Firestore emulator (real services through the rules, mutation-checked). Released as 0.5.0. Remaining for "Verified": owner re-publishes rules (FIREBASE_SETUP "Phases 8–10") and tries it on the real database.
- **Built:** Suppliers list (search, status, open orders, last delivery, received value) and detail (stats, details, its restocks, New restock, edit, archive/restore); Restocks list (Open/status/date filters, late flag, value still to receive); New/Edit restock form (supplier search + quick add, item lines with cost prefilled, live total, expected date); Restock detail (ordered/received/remaining, deliveries history, Receive dialog with per-line qty, cost and pre-checked cost update, Cancel order, Close order); Expenses page (period/category/status filters, totals, add dialog, void with reason); rules for suppliers, restocks, expenses and the `restock-YYYY` counter; sample suppliers, restocks (every status) and expenses (one voided).
- **Decisions:** D-038, D-039.

## Phase 9 — Calendar
- **Scope:** Month and Agenda views, filters (Sales, Payment due, Overdue, Restocking, Deliveries, Other), custom events, details modal per entry with optional open-record button (RQ-035, D-049).
- **Acceptance:** entries derived live from sales/installments/restocks ✅ (domain tests); overdue shown as its own category ✅; paid rows, cancelled sales/restocks and opening balances hidden ✅; custom events add/edit/delete, logged ✅; filters remembered ✅; month navigation incl. leap February ✅.
- **Status:** Implemented and tested (2026-11-25): domain 3 tests, service 1, rules 1, E2E 10/10. Released as 0.5.0.
- **Built:** `#/calendar/{month|agenda}?m=YYYY-MM`; month grid (Sunday first, today highlighted, 3 chips per day + "+n more", day dialog with "Add event on this day"); agenda list per day; category filter chips with counts (remembered in this browser); overdue banner linking to Collections; Add/Edit/Delete event dialog (title, date, optional time, note); sample events.
- **Decisions:** D-040.

## Phase 10 — Dashboard & reports
- **Scope:** dashboard KPIs and alerts; reports Sales, Profit by item, Profit & loss (net profit), Cash collected, Receivables aging, Inventory valuation, Movements & losses, Restocks by supplier; date presets; print/PDF; CSV (RQ-036 … RQ-039). Customer statement already exists on the customer page (Phase 7).
- **Acceptance:** revenue/COGS/gross/net follow BUSINESS_RULES §7 with cancelled sales, voided payments/expenses and opening balances excluded ✅ (domain tests); per-item revenue adds up to revenue (discount spread) ✅; aging buckets Current/1–30/31–60/61+ ✅; dashboard KPIs equal the matching report figures ✅ (E2E cross-check); CSV has header and plain numbers ✅; print shows business header and period ✅.
- **Status:** Implemented and tested (2026-11-25): domain 6 tests, E2E 12/12. Released as 0.5.0. Phase 10 needs no sample data of its own (it reads all earlier sample data — D-025 satisfied by Phases 4–9 sets).
- **Built:** Dashboard (8 KPI tiles linking to their screens, Needs attention list, 14-day revenue vs cash bar chart with hover and table view, collections coming up, recent sales, low/out-of-stock); Reports page with tabs, period presets (Today, Last 7 days, This month, Last month, Last 30 days, This year, Custom) in the URL, stat strip, tables with totals, Print / PDF, Export CSV (UTF-8 with BOM for Excel).
- **Decisions:** D-041, D-042.
## Phase 11 — Activity log UI, backup/restore, opening balances
- **Scope:** Activity log screen (RQ-043), backup download + 7-day reminder + owner-only restore with typed RESTORE (RQ-042, BR-094), opening balances for Excel receivables (RQ-007, BR-081). Opening stock already exists on the item form (Phase 4).
- **Acceptance:** log is owner-only, newest first, searchable, filterable by area/date, read-only ✅ (rules + E2E); backup contains every business collection and no sign-in data ✅; restore makes the data equal to the backup ✅ (service test compares snapshots; emulator round-trip with paid installments and timestamps); restore refused without `RESTORE` ✅; restore writes refused outside the window and for staff ✅ (rules, mutation-checked); reminder when no backup or older than 7 days ✅; opening balances create receivables, no stock, no revenue, no purchase total ✅ (service + rules); payments/reschedule/cancel work on them ✅.
- **Status:** Implemented and tested (2026-11-25): domain/service 6 tests, rules 4, E2E 11/11. Remaining for "Verified": owner publishes rules + index (FIREBASE_SETUP "Phases 11–12").
- **Built:** `/activity` (search, area, from/to, show older, links to records), `/backup` (download, last-backup info, choose file, record counts, typed RESTORE with progress, interrupted-restore warning), dashboard backup reminder, `/opening-balances` (list + totals, add dialog with 1–5 rows and Split evenly) and the customer-page button, opening-balance view of the sale page, sample opening balances (D-025).
- **Decisions:** D-044, D-045 (and D-043: 2-payment plans, default 2).

## Phase 12 — Firebase go-live & release
- **Scope:** deploy rules & indexes, create owner account + username, optional Hosting deploy, E2E suite on `file://` build, release folder, user guide.
- **Built (2026-11-25):** user guide `src/guide.html` → `guide.html` in `/build` and `/dist` (opened from the user menu, offline, printable); `npm run deploy:rules` (rules + indexes via Firebase CLI on the owner/developer machine); `npm run verify:release` (every release check in one command); go-live checklist in FIREBASE_SETUP "Phases 11–12 — go-live"; system E2E added to the release procedure; GitHub Pages deploy already in place (D-023).
- **Status:** Implemented; release 0.6.0. Remaining for "Verified" (owner actions, cannot be done from the development container): publish rules + indexes to project `rj-bugasan`, create the owner account in the app, disable public sign-up (KI-011), check on Windows browsers (KI-009), print/CSV/backup on the store PC (KI-015, KI-019, KI-021).

## Phase 13 — Restock batches (oldest first) and other charges on sales
- **Scope:** batch per restock delivery with its own cost and cash price (D-050), ids `RJ-RS-<supplier code>-NNNN` and supplier codes (D-051), oldest-first sales with owner override, weighted price for lines spanning batches (D-052), old stock as first batch (D-055), batch edits and item-price propagation (D-056), free-text charges on sales (D-054); reports, receipts, rules, sample data, guide.
- **Acceptance:** receipts create one batch id per delivery, counted per supplier ✅; sales take oldest first and record exact batch cost ✅; picked batch honoured ✅; weighted price (2 × ₱1,500 + 3 × ₱1,550 → ₱1,530) ✅; cancel returns stock to the same batches ✅; old stock registered as first batch, nothing blocked ✅; open sack carries batch cost ✅; charges added after discount, in balance, separate in reports ✅; rules accept the services and reject bad charges/codes/counters ✅ (all by tests, see TESTING_STATUS).
- **Status:** Implemented and tested (2026-11-27) in demo mode, Mock adapter and the Firestore emulator; released as 0.8.0. Remaining for "Verified": owner re-publishes rules and checks on the real database (FIREBASE_SETUP "Phase 13").
- **Built:** `src/domain/batches.js`; batch-aware `planSale`/`suggestedPrices`, `computeTotals` charges; services: `coverItemsIn`, `ensureBatches`, `updateBatch`, `supplierCodeIn`, `ensureSupplierCodes`, batch-aware receive/sale/cancel/adjust/count/open-sack/create-item; New sale (batch line info + picker, Other charges with suggestions), sale detail + receipt, receive dialog (cash price, defaults checkbox), restock deliveries (batch column), item page Batches panel + edit dialog, Items list (oldest-batch price + next), adjust dialog batch picker, open sack automatic cost, suppliers codes, reports (Other charges column, P&L lines), poster prices, sample data (NFA newer batch + spanning sale with delivery fee), user guide.
- **Decisions:** D-050 … D-056.

## Phase 14 — Restock expenses, delivery edits, new item from a restock
- **Scope:** free-text expense lines when receiving (D-060), split by value with cost incl. expenses and profit per unit shown in the Receive dialog (D-061), saved as linked "Restock" expenses with name suggestions (D-062), editing a received delivery's cost/price/expenses incl. past sale costs (D-063), "New item" with the full item form on the restock order form (D-064); rules, sample data, guide.
- **Acceptance:** owner example 150 × ₱2,500 + ₱6,000 → ₱40/sack, ₱2,540 ✅; batch cost unchanged ✅; expenses linked, not voidable from Expenses ✅; edit updates batch, ACTIVE sale costs, expenses in place / voided / added, logged ✅; works on fully received orders ✅; new item lands on the order line ✅; rules accept the services and reject unlinked Restock expenses, other edits of received orders, sale total changes ✅ (see TESTING_STATUS).
- **Status:** Implemented and tested (2026-11-28) in demo mode, Mock adapter and the Firestore emulator. Released as 0.10.0 (2026-11-28). Remaining for "Verified": owner re-publishes rules (FIREBASE_SETUP "Phase 14").
- **Built:** `parseExpenseLines`, `splitByValue`, `expenseBreakdown`, `planReceiptEdit`, `expenseNameSuggestions` (domain/purchasing.js); `receiveRestock` expenses, `editReceipt`, `voidExpense` guard (purchasingService); Receive dialog expenses + landed cost, Edit delivery dialog, deliveries table (expenses, Edit), Expenses stat; `ExpenseLinesEditor`; Expenses page links; restock form New item; rules (restocks RECEIVED edit, expenses Restock create/update, sales cost update); sample data (expenses on two deliveries, one edited); user guide.
- **Decisions:** D-060 … D-064.

## Phase 15 — Item expense & credit price at receiving, automatic SKU, promised payment dates
- **Scope:** per-item Expense and Credit price in Receive / Edit delivery (D-065, D-066); "Payday price" renamed "Credit price" (D-066); automatic editable SKU RJ-<CODE>-NNN with back-fill, shown and searchable everywhere items appear (D-067); required promised date on partial payments of due/overdue rows, extra calendar entries, kept/missed, reliability (D-068, D-069); rules, sample data, guide, tests.
- **Acceptance:** Receive dialog has Received / Unit cost / Expense / Cash price / Credit price, item expense in cost incl. expenses and saved as a linked Restock expense, other expenses below ✅; credit price updates the item; Edit delivery edits both ✅; "Credit price" label everywhere ✅; SKU RJ-<CODE>-NNN automatic, unique, back-filled, searchable in pickers/Items/Movements, shown in lists, details, reports/CSV, receipts ✅; partial payment of a due row requires a promised date, added without changing due dates, own calendar entry (2 entries on a shared day), Collections → Promised, sale schedule, statement, kept/missed/replaced, Add promise, void removes it, kept promise counts on time ✅ (see TESTING_STATUS).
- **Status:** Implemented and tested (2026-11-28) in demo mode, Mock adapter and the Firestore emulator. Released as 0.11.0 (2026-11-28). Remaining for "Verified": owner re-publishes rules (FIREBASE_SETUP "Phase 15").
- **Built:** `checkItemExpense`, `checkCreditPrice`, item expense in `expenseBreakdown` / `planReceipt` / `planReceiptEdit` (domain/purchasing.js); `receiveRestock` / `editReceipt` item expenses + credit price; SKU helpers (domain/inventory.js), `reserveSku`, `ensureSkus`, uniqueness (inventoryService); `useSkus` hook; `domain/promises.js`; `recordPayment` promise, `addPromise`, `voidPayment` removes promises (paymentService); promise-aware `paidOnTime`; calendar PROMISE category; Record payment promise box, Add promise dialog, schedule Promised column, Collections Promised tab, statement section; rules (expenses.itemId, sku counters, installments.promises); sample data; guide; tests.
- **Decisions:** D-065 … D-069.

## Phase 16 — Receipt paper size
- **Scope:** Settings → Sales "Receipt paper size" (A5 default, A4, Half A5 148 × 105 mm) (D-070); sale and payment receipts print at that size with `@page size` and a fitting layout (compact for Half A5); statements/reports unchanged; sample data (setting left at A5); guide; tests.
- **Acceptance:** setting saved and shown; each receipt prints at the chosen size (print preview in Chrome/Edge); Half A5 layout readable and runs onto a second page when long; statements/reports still A4.
- **Status:** Planned (awaiting approval GQ-1).
- **Decisions:** D-070.

## Phase 17 — Customer photos and location
- **Scope:** up to 3 labelled photos per customer, shrunk in the browser and stored in Firestore `customerPhotos` (D-071, D-072); replace/delete removes the old document, deleting/archiving rules for the customer; main photo as avatar; backup checkbox (D-073); customer pin via in-app Leaflet/OpenStreetMap map, GPS or pasted Google Maps link; Open in Google Maps / Directions; Customers → Map (D-074); Firestore rules (photo size limit, owner-only write); Mock adapter support; APK camera/location permissions; sample data; guide; tests (unit for shrink/parse, rules, E2E).
- **Acceptance:** a 5 MB photo is saved at ≤ 700 KB; replace leaves one document; delete leaves none; avatar shows in lists; ID photo readable only when signed in; pin set by map, GPS and pasted link; Google Maps buttons open the right place; Map view shows pinned customers; works offline except map tiles.
- **Status:** Planned (awaiting approval GQ-1).
- **Decisions:** D-071 … D-074.
