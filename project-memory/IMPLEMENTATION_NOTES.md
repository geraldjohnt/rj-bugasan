# Implementation Notes

**Last updated:** 2026-11-25

## Commands (developer machine; Node 22+)
| Command | Purpose |
|---|---|
| `npm install` | Install dev dependencies (esbuild, React, Firebase, Inter) |
| `npm run build` | Dev build → `/build` (readable, inline source maps, includes `spike.html`) |
| `npm run release` | Release build → `/dist` (minified, no maps, no spike) — only when releasing (D-018) |
| `npm test` | Unit/service tests (`node --test "tests/**/*.test.js"`) |
| `npm run test:build` / `test:dist` | Smoke test: opens folder via file:// in Chromium, offline; fails on any error, missing file or network request |

## Additional commands
| `npm run test:e2e` | Click-through test of the shell in demo mode against `/build` (pass `dist` as arg for release) |
| `npm run test:rules` | Firestore rules tests in the emulator (needs Java; downloads the emulator once) |

## Code locations
- `tools/build.cjs` — build script (CommonJS because package.json is `"type": "module"`).
- `src/index.html` — HTML template (classic script tags only).
- `src/main.jsx` — entry; picks adapter via `src/data/adapter.js`.
- `src/data/mockAdapter.js` — demo/dev adapter with Firestore-like transactions.
- `src/data/firestoreAdapter.js` — Firestore compat wrapper (not yet verified, TQ-1).
- `src/app/App.jsx` — providers + route guard; `src/app/Shell.jsx` sidebar/top bar; `src/app/routes.js` menu + phase map.
- `src/app/router.jsx` (hash router), `src/app/prefs.jsx` (appearance; pre-paint copy in `src/index.html`).
- `src/auth/` — `authService.js` (Firebase + demo), `AuthContext.jsx` (session + idle lock), `AuthPages.jsx` (login, setup, lock, reset, change password).
- `src/components/` — shared UI. `src/features/` — pages (settings, system check, placeholder, dev UI reference).
- `src/domain/` — pure business logic (Phase 3); `inventory.js` (Phase 4 rules: item form validation, applyDelta, adjustments, open-sack plan, count plan, stock status, valuation).
- `src/data/inventoryService.js` — inventory transactions (create/update/archive item, adjust, open sack, counts). Every quantity change writes item + movement + activity log in one transaction.
- `src/data/activityLog.js` (log entry inside a transaction), `src/data/useData.js` (live `useQuery`/`useDoc` hooks, `actorOf`, `errorMessage`), `src/data/sampleData.js` (D-025).
- `src/features/inventory/` — ItemsPage, ItemDetailPage, MovementsPage (+ MovementsTable), StockCountPages, InventoryDialogs (item form, adjust, open sack, confirm, StockBadge).
- `src/features/system/SampleData.jsx` — "Load sample data" button/panel. `src/app/format.js` — timestamp display (Firestore Timestamp or ISO).
- `firebase/firestore.indexes.json` — composite indexes (referenced from firebase.json).
- `wrapFirestore(db, FieldValue)` in firestoreAdapter.js wraps any compat Firestore (used by rules tests to run real services in the emulator).
- `firebase/firestore.rules`, `firebase.json` (emulator on port 8085).
- `src/styles/` — `tokens.css` (design tokens), `fonts.css`, `base.css`.
- `src/spike/` — Firebase file:// spike page (dev build only).
- `config/firebase-config.js` — `window.RJ_FIREBASE_CONFIG` (null = demo mode). Not a secret.
- `tests/services/`, `tests/smoke/dist-smoke.js`.

## Firebase
- Project `rj-bugasan`; config in `config/firebase-config.js` (committed; not a secret). With a config present the app uses the Firestore adapter; set to `null` for demo mode.
- Probing from this cloud container: launch Chromium with `proxy: { server: process.env.HTTPS_PROXY }` (CA already trusted in NSS; never disable TLS checks).
- Analytics is deliberately not loaded.
- Spike finding: the first `onSnapshot` event and cache reads can show pre-transaction values (local cache first, server update after). UI must render from listeners (and may show "syncing" when `metadata.fromCache`/`hasPendingWrites`); never assume a cache read right after a transaction is current.
- Offline transactions do not reject quickly; they hang until the server is reachable. Services must check `navigator.onLine` (and the offline banner state) before starting a write and use a timeout.
- The offline smoke test forbids network requests; once screens load data at startup, it must allow (and expect failures from) Firestore/Auth hosts while offline.

## Patterns and gotchas
- Files containing JSX must be `.jsx` (esbuild only enables JSX for that extension).
- Demo mode for tests: inject `Object.defineProperty(window, 'RJ_FIREBASE_CONFIG', { get: () => null, set: () => {} })` via `addInitScript`.
- Demo credentials: owner / demo1234 (demo only; shown on the login page).
- `html[data-app-ready="true"]` is set once the session state is known (tests wait on it).
- Layout gotcha found by E2E: any extra direct child of `.shell` takes a grid cell (the drawer scrim must be `display:none` on desktop).
- `@firebase/rules-unit-testing` 6.x needs Firebase 13; we use 5.x with Firebase 12.13.0.
- No imports of React: JSX compiles to `React.createElement` against the global from `vendor/react.js`.
- React 18.3.1 is the last version with UMD builds; do not upgrade to 19 without replacing the loading strategy.
- Firebase 12.13.0 still ships `firebase-*-compat.js` UMD files at the package root. The npm package has no LICENSE file; the build writes a notice from package.json.
- Node 22 `--test` needs a glob, not a directory.
- Bootstrap of the first `users/{uid}` and `usernames/{username}` docs is still to be designed (Firestore console entry or one-time setup flow guarded by a bootstrap flag).

## Release procedure (D-018)
See root CLAUDE.md "Release procedure".

## Phase 4 notes
- Adapters now also provide `subscribeDoc(col, id, cb, onError)`; the Firestore adapter reads with `serverTimestamps: 'estimate'` so freshly written docs sort and display correctly before the server confirms.
- Rules test files share one emulator project: run them serially (`--test-concurrency=1`), otherwise `clearFirestore` in one file wipes the other's data.
- Grid children default to `min-width: auto`; a wide table then pushes the page sideways on phones. `.stack > *, .panel, .page { min-width: 0 }` keeps tables inside their scroll wrapper.
- E2E field helper: locate inputs by the start of their label text (`.field-label` regex), scoped to `.dialog` or `.toolbar`.

## Phase 5 notes
- `src/domain/customers.js` — form/contact validation, `upsertContact` (single primary), `matchesCustomer` (search incl. phone digits), `assertEditable`/`assertArchivable`, `WALK_IN` template, reliability label.
- `src/data/customerService.js` — `ensureWalkIn`, `createCustomer`, `updateCustomer`, `setCustomerStatus`, `saveContact`, `removeContact`; each with an activity-log entry in the same transaction. Summary fields are never written by the customer form (BR-023); Phases 6–7 services own them.
- `src/features/customers/` — CustomersPage (+ `useCustomers` hook, which calls `ensureWalkIn` once when online), CustomerDetailPage (tab in URL: `#/customers/{id}/{tab}`), CustomerDialogs, CustomerBadges (reliability).
- Routes: `/customers`, `/customers/:id`, `/customers/:id/:tab` in `src/app/App.jsx`.
- No composite index is needed for Phase 5 (list query is a single `orderBy nameLower`).
- (Phases 6–7 followed the plan noted here earlier: `paymentIds` + `installmentCount` on the sale (D-033), one movement per item per sale, at-sale payments reversed only by cancel (D-032).)

## Phases 6–7 notes
- `src/domain/sales.js` — `planSale()` turns the New Sale form into a validated plan (lines with snapshots, totals, paid now, receivable rows, credit warning). The form calls it live and `createSale` calls it again inside the transaction with fresh item/customer data, so the screen shows exactly what is saved. Also labels, `DEFAULT_SALES_SETTINGS`, `validateSalesSettings`, `paymentStatusOf`, `nextSeq`.
- `src/domain/collections.js` — `groupCollections` (D-036), `reminderText` (template placeholders), `reliabilityDelta` (D-034), `buildStatement` (closing balance = outstanding).
- `src/data/salesService.js` — `createSale` (counter, items, movements, payment, rows, sale, customer summary, activity log; creates Walk-in if missing — D-029), `cancelSale`, `updateFulfillment`; helpers `readSale`, `readRows`, `paymentDoc`.
- `src/data/paymentService.js` — `recordPayment`, `voidPayment`, `reviseSchedule`. Revision `at` is a client ISO string because `serverTimestamp()` is not allowed inside arrays.
- `src/data/settingsRepo.js` — `loadSalesSettings` / `saveSalesSettings` (`settings/sales`).
- `src/components/Combobox.jsx` — searchable select (↑/↓/Enter/Esc), used for customers and items.
- `src/features/sales/` — NewSalePage, SalesPage, SaleDetailPage (+ cancel/delivery dialogs), SaleTables (sales/payments/schedule tables, status badges), PaymentDialogs (record, void, reschedule), CollectionsPage (+ `copyText` with clipboard fallback), Print (`usePrint`, `useBusiness`, SaleReceipt, PaymentReceipt, StatementDoc).
- Printing: `usePrint()` portals the document into `.print-root` on `<body>` and calls `window.print()`; `@media print` hides everything else. E2E stubs `window.print` and records the printed text.
- Routes: `/sales/new` (`?customer=` preselects), `/sales`, `/sales/:id`, `/collections`, `/collections/:tab` (overdue, today, week, later, no-date), `/settings/sales`.
- E2E helper: the Combobox is driven by clicking its input, typing, then clicking `.combobox-option`.
- Rules: counters accept only `sale-YYYY` / `payment-YYYY` and only `next + 1`; sales are locked except payment totals, delivery, notes and cancellation; installments keep `paidC ≤ amountC` and a status that matches; payments only ACTIVE → VOIDED.

## Phases 8–10 notes
- `src/domain/purchasing.js` — supplier/restock/expense validation, `planReceipt` (received ≤ remaining, status), `statusFromLines`, `costDiffers` (BR-062), `EXPENSE_CATEGORIES`.
- `src/data/purchasingService.js` — suppliers (create/update/archive), restocks (`createRestock` with counter `restock-YYYY`, `updateRestock`, `receiveRestock` → RESTOCK_RECEIPT movements via `writeItemMovement` from salesService + optional cost update, `cancelRestock`, `closeRestock` D-038), expenses (`createExpense`, `voidExpense`). Receipt `at` is a client ISO string (no serverTimestamp inside arrays).
- `src/domain/calendar.js` — `monthGrid`, `gridRange`, `buildEvents` (derived entries, D-040), `eventsByDate`, `validateEventForm`. `src/data/calendarService.js` — custom events create/update/delete.
- `src/domain/reports.js` — all report aggregation (BUSINESS_RULES §7), `netLineRevenue` (D-042), `receivablesAging`, `movementReport`, `restocksBySupplier`, `dailySeries`, `presets`, `toCsv`.
- `useQuery(adapter, col, null, key)` now means "no listener, rows = []" (reports load only what the open tab needs while keeping hook order fixed).
- Screens: `src/features/purchasing/` (SuppliersPage + SupplierDetailPage, RestocksPage + RestockFormPage, RestockDetailPage with ReceiveDialog/ReasonDialog, ExpensesPage, PurchasingParts), `src/features/calendar/CalendarPage.jsx`, `src/features/dashboard/DashboardPage.jsx` (`RevenueCashChart`: SVG grouped bars, one axis, hover tooltip, table view; series colours validated with the dataviz validator — light contrast WARN covered by the table view), `src/features/reports/ReportsPage.jsx` (`buildReport` per tab, `downloadText` for CSV with BOM, `ReportDoc` print).
- Routes: `/` dashboard, `/calendar/:view?m=YYYY-MM`, `/reports/:tab?from&to`, `/suppliers`, `/suppliers/:id`, `/restocks`, `/restocks/new?supplier=`, `/restocks/:id`, `/restocks/:id/edit`, `/expenses`.
- Restock form and receive rows reuse the `.sale-line` grid from New sale.
- E2E: `restocks.e2e.js`, `calendar.e2e.js` (dates computed in Asia/Manila), `reports.e2e.js` (uses `acceptDownloads` for CSV).

## Phases 11–12 notes
- `src/domain/backup.js` — file format, `encodeValue`/`decodeValue` (`{$ts}`), `buildBackup`, `parseBackup` (plain-language errors, strips BOM), `planRestore` (replace: deletes extras), `backupAge`/`backupIsDue`. `src/data/backupService.js` — `exportBackup` (records `settings/backup`, logs), `restoreBackup` (opens/closes `settings/restore` window, batches of 400, progress callback, logs).
- Adapters gained `batchWrite(ops)`, `isTimestamp(v)`, `timestampFromISO(iso)`; `wrapFirestore(db, FieldValue, Timestamp)` — pass `firebase.firestore.Timestamp` (rules tests do for restore).
- `src/domain/openingBalance.js` (`validateOpeningBalanceForm`, `splitEvenly`), `src/data/openingBalanceService.js` (`createOpeningBalance`). `cancelSale` skips the total-purchases reversal for OB.
- Screens: `src/features/system/ActivityLogPage.jsx`, `src/features/system/BackupPage.jsx` (+ `BackupReminder`, `downloadJson` without BOM), `src/features/sales/OpeningBalancesPage.jsx` (+ `OpeningBalanceDialog`, reused on the customer page). SaleDetailPage/SaleTables/SalesPage handle `kind === 'OPENING_BALANCE'`.
- Routes: `/activity`, `/backup`, `/opening-balances`. Nav items are now 30 px high so all 20 fit a 1366×768 screen.
- User guide: `src/guide.html` copied by `tools/build.cjs` (minified in release); link in the user menu (`href="guide.html"`, new tab).
- E2E `tests/e2e/system.e2e.js` (uses Playwright downloads and `setInputFiles('#backup-file')`). Sales E2E: Carmen's outstanding/statement include the sample OB (₱5,200).
- Header "Online" indicator uses `--success` (green) — user request 2026-11-25.
- Sidebar brand: `Shell` takes `businessName` (from `general` in App.jsx, refreshed on Settings save); shell E2E asserts it (2026-11-26).

## Phase 13 notes (2026-11-27)
- `src/domain/batches.js` — all batch logic (pure): ids, `takeFromBatches`, `addBatch` (merge / `/2` suffix), `returnToBatches`, `removeStock`/`addFoundStock`, `allocateLines` (picked lines first), `blendedPriceC` (**the D-052 rule — change only here**), `coverUncovered`/`needsNewBatch` (D-055), `displayPrice`, `batchStockValueC`.
- `planSale` allocates batches and returns `batchesByItem`; `suggestedPrices()` gives the auto price per line (the New sale form shows it for lines whose price was not typed).
- Services: `coverItemsIn(tx, itemsById, date)` must run in the READ phase of any stock transaction; it returns normalized items and a `commit()` for the counter write. `writeItemMovement(..., { batches, batchParts, itemPatch })` writes the item's new batch list in the same update.
- `ensureBatches` (Items list hook) and `ensureSupplierCodes` (Suppliers page) are one-off fixes for old data, like `ensureWalkIn`.
- E2E: `tests/e2e/batches.e2e.js`; the shared sample data now adds a newer NFA batch (`RJ-RS-SUP002-…`) and a walk-in sale with a Delivery fee, so sales lists show 7 active sample sales and restocks 6.
- D-057: `SampleDataButton` is private to `src/features/system/SampleData.jsx` (only `SampleDataPanel` is exported, used by Settings → System). It verifies the password with `auth.service.unlock(password)` before calling `loadSampleData`. E2E files use a `loadSample()` helper (Settings → System, password `demo1234`).

## Phase 15 (2026-11-28)
- `domain/promises.js` holds all promise rules; `paidOnTime` (allocation.js) is promise-aware and `reliabilityDelta` uses it, so record/void payment keep the customer's counters right without extra code.
- `recordPayment` judges "due" on the payment date (`rowsNeedingPromise(rows, input.date)`), not today — found when back-dated sample payments failed. Callers that pay part of a due row must pass `promiseDate` (sample data, tests).
- The calendar now feeds `buildEvents` every open row (month rows + the `collections-open` query, merged by id) because a promised date can fall in another month than the due date.
- `useSkus(adapter)` (ItemsPage.jsx) gives `{ itemId: sku }` for screens that show stored records (sale detail, receipts, movements, stock count). Reports look up `d.items` (items are loaded for the profit and movements reports too).
- Item expenses live on the receipt line (`expenseC`, `expenseId`), not in `receipt.expenses`, so the shared lines keep their own editor and split; `receiptExpensesC` adds both.
- E2E: `tests/e2e/phase15.e2e.js` (registered in `test:e2e`, `verify:release` and CLAUDE.md).

## Phase 16 (2026-11-30)
- Receipt size lives in `settings/sales.receiptSize` (`A5` default, `A4`, `HALF_A5`); read with `receiptSizeOf(settings)` so older settings fall back to A5.
- `SaleReceipt` / `PaymentReceipt` render `<PaperSize>` (a `<style>@page { size … }</style>` inside the print portal, so it exists only while printing) and `data-paper` on `.doc-receipt`; the CSS moves the page padding from `.print-root` onto the receipt. Statements and reports have no `data-paper` and keep the old A4 behaviour.
- APK: `android-bridge.js` reads `.print-root [data-paper]` and calls `RJAndroid.printOn(title, paper)`; `MainActivity.mediaFor` maps it to ISO_A5 / ISO_A4 / custom 148 × 105 mm.
- E2E `tests/e2e/phase16.e2e.js` keeps the print portal open (no `afterprint`) and renders it with `page.pdf({ preferCSSPageSize: true })` to check the real page size.

## Phase 17 (2026-11-30)
- Photos: `customerPhotos/{customerId}_{slot}` holds `dataUrl` (JPEG ≤ 700 KB, base64), size and stamp; the customer keeps `photos.<SLOT> = { thumb (96 px JPEG), width, height, bytes, at }` and `mainPhoto`, so lists show avatars without reading photo documents. All writes go through `savePhoto` / `deletePhoto` / `setMainPhoto` (one transaction with the customer update and the log).
- Shrinking (`features/customers/photoShrink.js`) draws the image on a canvas through `SHRINK_STEPS` (1280 px q0.82 … 640 px q0.6) until ≤ 400 KB; rejects > 700 KB. Browsers apply EXIF rotation when drawing. HEIC opens only where the browser can decode it.
- Map: `LeafletMap.jsx` injects `vendor/leaflet/leaflet.{css,js}` on first use (build copies them from `node_modules/leaflet/dist`, plus marker/layers images and the licence). Tiles: OpenStreetMap (street), Esri World Imagery (satellite). Google is used only through Maps URLs (`googleMapsUrl`, `googleDirectionsUrl`), no key.
- `parseLocation` prefers the exact place pin (`!3d…!4d…`) over `q=`/`query=` and the view centre (`@lat,lng`); short `maps.app.goo.gl` links throw `LOCATION_SHORT_LINK` with instructions.
- Backup: `exportBackup(adapter, actor, now, { includePhotos })`; a backup without `customerPhotos` restores customers and keeps existing photo documents only for slots the restored customer lists (`planRestore`).
- Sample data: pins for 3 sample customers and one drawn store photo (`src/data/samplePhotos.js`, ~28 KB) on Aling Nena (House / Store), added only where missing.
- E2E `tests/e2e/phase17.e2e.js` answers tile requests locally with a generated PNG (`context.route`) and grants a fake geolocation.

## Phase 18 (2026-11-30) — members and permissions
- One source of truth for pages/actions: `src/domain/permissions.js` (`PAGES`). The rules use the same keys (`can('sales', 'add')`). Adding a page = add it to `PAGES`, `requirementOf`, and the rules.
- `usePerm()` from `auth/AuthContext.jsx` → `perm.can(page, action)`, `perm.seeCosts`, `perm.admin`. Buttons are hidden (not disabled) when not allowed.
- Firebase member creation: `createLogin()` in `authService.js` opens `firebase.initializeApp(app.options, 'member-…')` with `Persistence.NONE` (and the Auth emulator when the main app uses it), creates the account, signs it out and deletes the app. Needs Firebase "Enable create (sign-up)" on; `operation-not-allowed` → a clear message.
- Set password writes, in one batch: new `users/{newUid}` (copy), old `users/{oldUid}` `{ active:false, supersededBy }`, `usernames/{u}` → new email/uid, activity entry. Delete: `users` `{ active:false, deleted:true }`, `usernames/{u}` `{ uid, deleted:true }` (sign-in lookup ignores deleted names).
- Live profile: `watchProfile` listens to the signed-in user's own `users` doc; changes re-emit the user (permissions apply at once); inactive → sign out.
- Demo mode: members in localStorage `rj-ims-demo-members` (plain demo passwords); session key holds the uid ('1' = admin, older sessions). Activity entries via the Mock adapter.
- Reports: `hideCosts(tab, report)` drops cost columns (with their footer cells) and cost stats; reports flagged `costs: true` are hidden.
- `npm run test:rules` now starts the Firestore **and Auth** emulators (`firebase.json` has `emulators.auth` on port 9099).

## Phase 19 (2026-11-30) — Care of, work details, report search
- Form fields are flat (`careOfName/careOfContact/careOfNotes`, `workCompany/workPosition/…` via `workKey()`); `validateCustomerForm` turns them into `careOf` / `work` maps, or `null` when all are blank. `updateCustomer` compares the maps with `JSON.stringify` and logs `changes.careOf` / `changes.work`.
- `matchesCustomer` is the single customer search; it now includes `careOfName(c)` and `workCompany(c)`. Combobox pickers build their own `search` strings and add both.
- Reports: `filterReportData(tab, data, search, { customersById, matchCustomer, skuById })` runs **before** each report is built (totals follow); Profit by item filters its built rows (`filterItemRows`). `addCareOfColumn` inserts the column after the customer column and an empty footer cell at the same index (footers are positional, `hideCosts` still works). The Reports page now also loads `customers` for Sales / Cash / Aging and `items` for Sales (SKU search).
- Aging `dueDate` = min `dueDate` of the customer's unpaid rows (equals the oldest overdue when there is one).
- Sample data adds Care of / work to existing sample customers where missing (idempotent).

## Phase 20 (2026-11-30) — notification bell
- `buildNotifications(src, now, { can, isOwner })` in `src/domain/notifications.js`; Today reuses `buildEvents` (calendar) filtered to `date === now`, not done, categories PAYMENT_DUE / PROMISE / DELIVERY / RESTOCK / OTHER. Needs attention moved out of DashboardPage into `attentionItems` (one list for Dashboard and bell).
- `NotificationBell` (in `Shell`, which now receives `adapter`) subscribes to open installments, items, pending sales, open restocks, today's `calendarEvents` (`date == today`) and `settings/backup`, using the Dashboard's query keys. Members' reads are allowed by the rules (reads are `isActive()`).
- Closes on outside click, Escape, route change, or choosing an entry. Phone (≤ 767px): `.notif` is static and the panel `position: fixed` under the top bar.
- `.inline-search .inline-search-input` needs the two-class selector: `.input { width: 100% }` comes later in components.css.

## 2026-12-05 — D-094 manual SKU, D-095 Sales report by batch
- SKU: `validateItemForm(form, { existingSkus })` requires the SKU and flags duplicates (Set of upper-case SKUs of the other items, archived included; built in `ItemFormDialog`). `createItem` / `updateItem` check again via `skusInUse` + `assertSkuFree` (`SKU_REQUIRED`, `DUPLICATE_SKU`, field `sku`); blank on edit keeps the current SKU. `reserveSku`, `ensureSkus`, `skuCode`, `formatSku`, `skuCounterId` were removed. Tests build SKUs from the item name (`skuFor(o)` in each service/rules test file).
- Sales report: `salesByBatch(sales, from, to)` and `splitByWeight(amount, weights)` (BigInt largest remainder) in `src/domain/reports.js`; `filterBatchRows(rows, query, skuById)` narrows to item/SKU/batch/supplier hits after the sale-level `filterReportData`. Column `csvOnly: true` is dropped by `onScreen(section)` for the DataTable and the printout; CSV keeps it. `hideCosts` drops `cogs`, `profit`, `m` on Sales.

## 2026-12-05 — D-096 typed batch codes
- Domain (`src/domain/batches.js`): `normalizeBatchCode`, `baseBatchCode` (drops a `/n` suffix), `isBatchOf`, `renameBatchId` (keeps the suffix), `batchCodeError(code, { used, self })` (required, ≤ 30, `[A-Z0-9][A-Z0-9._-]*`, `RJ-RS-OLD-<n>` reserved unless it is `self`, duplicate), `collectBatchCodes({ items, restocks, sales, movements })`. `validateItemForm(form, { existingBatchCodes })` checks `openingBatchCode` when opening stock > 0.
- Services: `batchCodesInUse(adapter)` (items + restocks only, KI-049) and `assertBatchCodeFree` in `inventoryService.js`. `receiveRestock` requires `input.batchCode` (checked before the transaction, re-checked against the delivery's items inside it); the supplier batch counter is no longer read or written (`supplierCodeIn`, `reserveBatchId` removed). `createItem` uses `data.openingBatchCode`.
- `renameBatch(adapter, actor, from, to)`: queries items, restocks, sales (from the batch's earliest date) and expenses (`batchId == from`) first, then one transaction re-reads and rewrites items' `batches`, restocks' `receipts`, ACTIVE sales' `lines` (batches + `batchPicked`) and expenses' `batchId`; activity `BATCH_RENAME`. `updateBatch(…, form.code)` and `editReceipt(…, input.batchCode)` call it first (own transaction), then save the other changes under the new id; `editReceipt` returns `{ batchId, renamed }` when renamed.
- UI: `src/features/inventory/useBatchCodes.js` loads the codes in use when a dialog opens (`useBatchCodes`) and gives the live error (`liveBatchCodeError`). Batch code fields: Receive goods, Edit delivery, Add item (when opening stock > 0), Batch edit.
- Rules: new update branches — restocks `receipts` only (Items → Edit), sales `lines` only (Restocks → Edit or Items → Edit, ACTIVE), Restock expenses `batchId` only (either). Sample data: opening codes `OPEN-<SKU>`, deliveries `GGT-DR-1041`, `NERM-2208` (renamed to `NERM-2208A` by its Edit delivery), `GGT-DR-1077`, `NERM-2290`; `-S<n>` added when already used.
- Tests: every service/rules test types codes (`nextBatchCode()` → `B-0001` …; opening codes `OB-<SKU>`); new `tests/services/batchCodes.test.js` (4 tests); rules: owner rename in batches.rules, member rename (Items → Edit only / Restocks → Edit only / neither) in members.rules; E2E: receive steps type a code; batches E2E checks the duplicate warning and a rename.

## 2026-12-07 — D-097 batch cost = cost incl. expenses
- Domain (`src/domain/purchasing.js`): `withLandedCosts(lines, sharedTotalC)` (uses `expenseBreakdown`), `receiptLineCostC(l)` (landedC or unitCostC), `receiptNeedsLanded`, `restockNeedsLanded`. `planReceiptEdit` returns `costChanges` (batch-cost changes) and `landedMissing`; its receipt lines carry `landedC`.
- Service (`src/data/purchasingService.js`): `receiveRestock` writes `landedC` to the batch, the movement and the receipt line. `editReceiptFields` drives batch/sale cost updates from `costChanges` and price updates from `changes`; option `{ recost: true }` logs RESTOCK_RECOST and does not stamp `edited`. New `ensureLandedCosts(adapter, actor)`.
- UI: `useEnsureLandedCosts` (PurchasingParts.jsx, once per session, Restocks → Edit, online) in RestocksPage and ReportsPage. Edit delivery banner shows when the cost incl. expenses changes.
- Reports (`src/domain/reports.js`): `isInGoodsCost(e)` (= has `restockId`), `netProfitExpenses`; `profitAndLoss` returns `inCostC`; Dashboard net profit uses `netProfitExpenses`.
