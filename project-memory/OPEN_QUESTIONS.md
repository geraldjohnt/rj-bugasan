# Open Questions

Status values: Open · Answered (see INTERVIEW_LOG) · Deferred

| ID | Subject | Why it matters | Recommended option | Status |
|---|---|---|---|---|
| R1-Q1 | Products & customer types | Shapes catalog, pricing tiers, units | — | Answered (see INTERVIEW_LOG) |
| R1-Q2 | Users & roles | Drives auth model and permissions | Owner (admin) + Staff roles | Answered (see INTERVIEW_LOG) |
| R1-Q3 | Devices, concurrency, internet | Decides whether cloud sync is essential or local-first storage suffices; core architecture driver | Depends on answer | Answered (see INTERVIEW_LOG) |
| R1-Q4 | Locations / warehouses | Multi-location stock changes the data model substantially | Single location in v1 | Answered (see INTERVIEW_LOG) |
| R1-Q5 | Volume | Sizing, Firestore free-tier cost, pagination | — | Answered (see INTERVIEW_LOG) |
| R1-Q6 | Sale workflow, walk-ins, deliveries | Whether customer is mandatory; delivery tracking scope | "Walk-in" default customer for cash sales | Answered (see INTERVIEW_LOG) |
| R1-Q7 | Existing records / migration | Need for import tools and opening balances | Opening-balance import for stock and receivables | Answered (see INTERVIEW_LOG) |
| R1-Q8 | Pain points & v1 priorities | Scoping of first release | — | Answered (see INTERVIEW_LOG) |
| TQ-1 | Firebase SDK + Auth under `file://` | Must be validated by a spike before committing to Firestore | Run spike in Phase 1 once the user creates the Firebase project (FIREBASE_SETUP.md) | Answered 2026-11-25: GO (D-019); Windows browsers pending (KI-009) |
| R5-pending | Should a restock (stock-in) automatically update the item cost price? | Affects profit accuracy under D-007 | Ask in Round 5 | Answered (R5-Q2) |

## Approval items (raised 2026-11-25, Phase 0 close)
| ID | Subject | Why it matters | Recommended option | Status |
|---|---|---|---|---|
| AQ-1 | Phone access (D-014) | Phones cannot open a local HTML folder | Also publish the same build to Firebase Hosting (free) | Answered 2026-11-25: PC only for now (D-014) |
| AQ-2 | Username lookup exposes recovery email to anyone knowing the username (KI-004) | Privacy | Accept, with a non-obvious username | Answered 2026-11-25: accepted (D-015) |
| AQ-3 | Business rules enforced client-side in v1 (KI-003) | Security depth | Accept for owner-only v1; revisit before staff accounts | Answered 2026-11-25: accepted as part of approval (D-016) |
| AQ-4 | Confirm assumptions A-005 to A-009 | Business behavior | Accept as written | Answered 2026-11-25: all accepted |
| AQ-5 | Approve overall design (Phase 0 acceptance) | Gate for coding | — | Answered 2026-11-25: APPROVED, start Phase 1 (D-017) |

## Restock batches (raised 2026-11-27)
| ID | Subject | Why it matters | Recommended option | Status |
|---|---|---|---|---|
| BQ-1 | Approve batch/FIFO design (D-050 … D-053) | Major change to stock, sales and reports; supersedes D-007 | Approve, implement as Phase 13 | Answered 2026-11-27: approved; D-053 then superseded by D-055 |
| BQ-2 | Approve other-charges design (D-054) | New sale total formula | Approve, implement with Phase 13 | Answered 2026-11-27: approved |

## Restock expenses (raised 2026-11-28)
| ID | Subject | Why it matters | Recommended option | Status |
|---|---|---|---|---|
| EQ-1 | Approve restock expenses + quick item add design (D-060 … D-064) | Changes receiving, expenses, sale-line costs on edit | Approve, implement as Phase 14 | Answered 2026-11-28: approved, build Phase 14 |

## Item expense, credit price, SKU, promised dates (raised 2026-11-28)
| ID | Subject | Why it matters | Recommended option | Status |
|---|---|---|---|---|
| FQ-1 | Approve design D-065 … D-069 | Changes receiving, item labels, SKUs on every item, payment dialog, calendar, reliability | Approve, implement as Phase 15 | Answered 2026-11-28: "Approve, build Phase 15" |

## Receipt size, customer photos, customer location (raised 2026-11-30)
| ID | Subject | Why it matters | Recommended option | Status |
|---|---|---|---|---|
| GQ-1 | Approve design D-070 … D-074 (Phase 16 receipt paper size; Phase 17 customer photos + location/maps) | New setting and print layouts; new `customerPhotos` collection, rules, backup; vendored map library | Approve, build Phase 16 then Phase 17 | Answered 2026-11-30: "Approve, build Phase 16 then Phase 17" |

## Members and permissions (raised 2026-11-30)
| ID | Subject | Why it matters | Recommended option | Status |
|---|---|---|---|---|
| HQ-1 | Approve design D-075 … D-081 (Phase 18 Members and permissions), including the page/action list in D-078 | Changes login, every rule write branch, menus and buttons on every page; re-opens public sign-up | Approve, build Phase 18 | Answered 2026-11-30: "I approve this design" |
| HQ-2 | Is the live admin account's username already `rjbugasan`? | D-075 makes the bootstrap owner the admin; if its username differs, Phase 18 needs a one-time admin username change | Confirm it is `rjbugasan` (A-010) | Answered 2026-11-30: yes, already `rjbugasan` |

## Care of, work details, report search (raised 2026-11-30)
All questions answered in Round 16 (INTERVIEW_LOG R16-Q1 … R16-Q24); no open questions.

## Notification bell (raised 2026-11-30)
All questions answered in Round 17 (INTERVIEW_LOG R17-Q1 … R17-Q6); no open questions.
