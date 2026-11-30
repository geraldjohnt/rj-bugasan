# Database Design (Firestore)

**Status:** Draft for approval (2026-11-25). Field-level detail in DATA_DICTIONARY.md.

## 1. Logical model
```
User 1─* ActivityLog
Customer 1─* AlternateContact (embedded)
Customer 1─* Sale 1─* SaleLine (embedded)
Sale 1─* Installment (receivable rows)      Sale 1─* Payment *─* Installment (via allocations)
Item 1─* InventoryMovement *─1 (Sale | Restock | Adjustment | StockCount | SackOpen)
Item(KG) *─1 Item(Sack) (link)
Supplier 1─* Restock 1─* RestockLine (embedded) ; Restock 1─* Receipt (embedded)
Expense ; CalendarEvent (custom only) ; Settings ; Counter
```

## 2. Collections
| Collection | Doc ID | Embedded | Why separate / embedded |
|---|---|---|---|
| `users` | Auth uid | preferences | Role & active flag read by rules |
| `usernames` | lower-case username | — | Pre-login lookup → email (get only, no list) |
| `settings` | `general`, `sales`, `appearance`, `backup` | — | Small singletons |
| `counters` | e.g. `sale-2026`, `payment-2026`, `restock-2026`, `ob-2026` | — | Atomic sequence inside transactions |
| `items` | auto | — | Updated by many transactions |
| `inventoryMovements` | auto | — | Unbounded history; queried per item and per date |
| `stockCounts` | auto | lines[] | Bounded (number of items); read as a whole |
| `customers` | auto; `WALK_IN` reserved | alternateContacts[] | Contacts are few, always shown with customer |
| `sales` | Sale ID (e.g. `RJ-2026-00001`) | lines[], plan{}, cancel{} | Lines are immutable and bounded; ID as key prevents duplicates |
| `installments` | `{saleId}-{n}` | revisions[] | Must be queried across sales by due date/status (Collections, Calendar, Aging) |
| `payments` | Payment no (e.g. `PAY-2026-00001`) | allocations[] | Cash-collected queries by date; immutable except void |
| `suppliers` | auto | — | |
| `restocks` | Restock no (`RS-2026-00001`) | lines[], receipts[] | Bounded per order |
| `expenses` | auto | — | Queried by date |
| `calendarEvents` | auto | — | Custom events only; others derived from sales/installments/restocks |
| `activityLogs` | auto | — | Append-only |

Document size: the largest docs (sales with many lines, restocks) stay far below the 1 MiB limit.

## 3. Key transactions (all-or-nothing)
| Operation | Reads | Writes |
|---|---|---|
| Create sale | counter, items in sale, customer | counter, sale, items (qty), movements, installments, payment(s), customer summary, activity log |
| Record payment | sale, its open installments, customer, counter | payment, installments, sale (paid/balance), customer summary, activity log |
| Void payment | payment, its installments, sale, customer | payment (void), installments, sale, customer, activity log |
| Cancel sale | sale, items, installments, active payments, customer | sale, items, movements, installments, payments (void), customer, activity log |
| Reschedule | sale, installments | installments (+revision), activity log |
| Open sack | sack item, kg item | both items, 2 movements, activity log |
| Adjust / finalize count | items | items, movements, stockCount, activity log |
| Receive restock | restock, items | restock, items, movements, activity log |

Firestore limits respected: all reads before writes; < 500 writes per transaction; transactions retry on contention
(this is what prevents two devices from overselling the same stock).

## 4. Composite indexes (`firebase/firestore.indexes.json`)
*Implementation note (Phases 6–7, 2026-11-25):* the screens built so far filter on a single field and sort in memory
(sales list: `orderBy saleDate`; customer tabs: `customerId ==`; sale detail: `saleId ==`; Collections: `status in [PENDING, PARTIAL]`),
so no composite index is needed yet. The indexes below are added when a screen needs them.
*Phases 8–10 (2026-11-25):* restocks, expenses, calendar, dashboard and reports also use single-field range/equality queries and
aggregate in the browser (D-041), so still no composite index beyond the two inventoryMovements ones is required.
| Collection | Fields | Used by |
|---|---|---|
| installments | status ASC, dueDate ASC | Collections, Calendar, Dashboard, Aging |
| installments | customerId ASC, dueDate ASC | Customer account |
| sales | customerId ASC, saleDate DESC | Customer sales history |
| sales | status ASC, saleDate DESC | Sales list, reports |
| payments | customerId ASC, date DESC | Customer payments |
| payments | saleId ASC, date ASC | Sale detail |
| payments | status ASC, date ASC | Cash collected report |
| inventoryMovements | itemId ASC, createdAt DESC | Item history |
| inventoryMovements | type ASC, createdAt DESC | Losses / restock reports |
| restocks | status ASC, expectedDate ASC | Calendar, restock list |
| expenses | status ASC, date ASC | Net profit |
| activityLogs | entityType ASC, at DESC | Activity log filter |

## 5. Security rules outline (`firebase/firestore.rules`)
```
isActive()  = signedIn && get(users/uid).active == true
isOwner()   = isActive() && get(users/uid).role == 'owner'
usernames/{u}:             get: true (lookup before login); list/write: false (owner via setup only)
settings, items, customers, suppliers, sales, installments, restocks, expenses, calendarEvents, counters:
                           read: isActive(); create/update: isOwner() + shape checks; delete: false
                           (calendarEvents delete: isOwner())
inventoryMovements:        read: isActive(); create: isOwner(); update/delete: false
payments:                  read: isActive(); create: isOwner(); update: isOwner() && only void fields change; delete: false
activityLogs:              read: isOwner(); create: isActive(); update/delete: false
items invariant:           request.resource.data.qtyH >= 0
```

## 6. Backup format
A single JSON file: `{ app: "rj-ims", schemaVersion: 1, exportedAt, exportedBy, counts: { name: n }, collections: { name: [ {id, data} ] } }`
(implemented in `src/domain/backup.js`, D-044). Database timestamps are written as `{ "$ts": "<ISO>" }` (not plain ISO strings as first
planned) so a restore can turn them back into timestamps without confusing them with date strings the app stores on purpose.
Collections: settings (except `bootstrap`, `restore`), counters, items, inventoryMovements, stockCounts, customers, sales, installments,
payments, suppliers, restocks, expenses, calendarEvents, activityLogs. `users`/`usernames` are never exported or restored.
Restore makes the database equal to the file (writes every document, deletes documents not in it) in batches of 400 while
`settings/restore.active` is true; the rules allow those writes only during that window (D-044). Not atomic — KI-005.

## Phase 11 additions (2026-11-25)
- Index `activityLogs`: entityType ASC, at DESC — now actually in `firebase/firestore.indexes.json` (Activity log area filter).
- Rules: counters accept `ob-YYYY`; `sales` create branch for `OB-YYYY-NNNNN` (kind OPENING_BALANCE, no lines, nothing paid, not Walk-in, description required);
  restore window `match /{col}/{id}` allowing owner create/update/delete on business collections while `settings/restore.active == true`, and deleting settings other than bootstrap/restore.

## Phase 13 additions (2026-11-27) — batches and charges
- Open batches are **embedded in the item document** (`items.batches`), not a collection: Firestore client transactions cannot query, and every stock write already reads and writes the item (D-050).
- Every stock transaction first runs `coverItemsIn` (D-055), which may read `counters/batch-OLD` and give stock not in a batch to the first batch.
- `receiveRestock` reads the supplier (code, or assigns one from `counters/supplier`) and `counters/batch-<code>`, writes one batch id for the delivery.
- Rules: items may carry `batches` (list ≤ 150); suppliers may carry `code` (`^SUP[0-9]{3,}$`); counters `supplier` and `batch-(SUPnnn|OLD)` may advance by more than one (never backwards); sales money rule is `totalC == subtotalC − discountC + chargesC` (chargesC defaults to 0), `charges` list ≤ 10. Tests: `tests/rules/batches.rules.test.js`.

## Phase 18 (2026-11-30, built) — members and permissions
- `can(page, action)` = `isOwner() || (isActive() && role == 'staff' && permissions[page][action] == true)`; reads stay `isActive()` for business data (D-082); activity log read needs `activity.view`. One `get(users/uid)` per request (cached), so the get-limit is not affected.
- Every current `isOwner()` write branch becomes `can(<page>, <action>)` per D-078; side writes of a transaction (item stock/batches, movements, counters, installments) are allowed to the pages whose actions cause them.
- `users/{uid}`: owner may create/update `role == 'staff'` docs (keys: username, displayName, role, active, permissions, supersededBy, deleted, preferences, createdAt); a member may still change only their own `preferences`; no write may set `role == 'owner'` after bootstrap.
- `usernames/{u}`: owner may create/update for staff (`{ email, uid, deleted? }`); `get` stays public for sign-in.
- Members are not in backups (unchanged: `users`/`usernames` are never exported or restored).


## Phase 19 (2026-11-30, built) — Care of, work details
- `customers/{id}` may carry `careOf` (map or null) and `work` (map or null); `validCustomer` allows the keys and checks `validCareOf` / `validWork` (only the listed keys, strings, length limits). No new collections or indexes.
- Search is done in the app on loaded customers (no Firestore query on these fields).
