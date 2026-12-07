/*
 * Phase 15 services on the Mock adapter: per-item expense and credit price at receiving (D-065, D-066),
 * SKUs (D-067, typed by hand since D-094).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockAdapter } from '../../src/data/mockAdapter.js';
import { validateItemForm } from '../../src/domain/inventory.js';
import { validateSupplierForm, validateRestockForm, expenseBreakdown, receiptExpensesC, restockExpensesC, restockItemExpensesC, expenseNameSuggestions, isRestockExpense, isOldItemRestockExpense } from '../../src/domain/purchasing.js';
import { createItem, updateItem } from '../../src/data/inventoryService.js';
import { createSupplier, createRestock, receiveRestock, editReceipt, voidExpense } from '../../src/data/purchasingService.js';
let batchCodeSeq = 0;
const nextBatchCode = () => `B-${String(++batchCodeSeq).padStart(4, '0')}`; // D-096: batch codes are typed
/** D-094: SKUs are typed by hand; tests derive a unique one from the item name. */
const skuFor = (o = {}) => String(o.name || 'Dinorado 50kg Sack').toUpperCase().replace(/[^A-Z0-9]+/g, '-');

const actor = { uid: 'u1', displayName: 'Owner' };
const D = '2026-11-10';
const item = (o) => validateItemForm({ openingBatchCode: 'OB-' + (skuFor(o)), sku: skuFor(o), unit: 'SACK', sackWeightKg: '50', priceC: '2800', costC: '2500', minStock: '', openingDate: D, openingQty: '', ...o }).data;

async function setup() {
  const db = createMockAdapter();
  const sackId = await createItem(db, actor, item({ name: 'Dinorado 50kg Sack', variety: 'Dinorado', installmentPriceC: '3000' }));
  const otherId = await createItem(db, actor, item({ name: 'Jasmine 25kg Sack', variety: 'Jasmine', sackWeightKg: '25', costC: '1000', priceC: '1200' }));
  const supId = await createSupplier(db, actor, validateSupplierForm({ name: 'Golden Grains' }).data);
  const items = Object.fromEntries((await db.query('items', {})).map((i) => [i.id, i]));
  const { data } = validateRestockForm({ supplierId: supId, orderDate: D, lines: [{ itemId: sackId, qty: '150', unitCost: '2500' }, { itemId: otherId, qty: '10', unitCost: '1000' }] }, items);
  const rid = await createRestock(db, actor, data);
  return { db, sackId, otherId, rid };
}
const restockExpenses = async (db) => (await db.query('expenses', {})).filter((e) => e.category === 'Restock');

test('D-065 breakdown: the line expense stays on its line; shared lines are split by value', () => {
  // 150 sacks × 2,500 with ₱1,500 own expense (₱10/sack) + ₱6,000 shared → ₱40 + ₱10 = ₱50/sack
  const [a, b] = expenseBreakdown([{ qtyH: 15000, unitCostC: 250000, priceC: 280000, expenseC: 150000 }, { qtyH: 0, unitCostC: 100000, priceC: null, expenseC: 50000 }], 600000);
  assert.equal(a.shareC, 600000); assert.equal(a.itemExpenseC, 150000);
  assert.equal(a.perUnitC, 5000); assert.equal(a.landedC, 255000); assert.equal(a.profitC, 25000);
  assert.equal(b.landedC, null);
  assert.equal(receiptExpensesC({ expenses: [{ amountC: 100 }], lines: [{ expenseC: 50 }, {}] }), 150);
});

test('D-065/D-093 receiving: line expense stays on the receipt (not the Expenses page); credit price updates the item', async () => {
  const { db, sackId, otherId, rid } = await setup();
  const r = await receiveRestock(db, actor, rid, { batchCode: nextBatchCode(), date: D, lines: [
    { itemId: sackId, qtyH: 15000, unitCostC: 250000, priceC: 280000, expenseC: 150000, creditC: 310000 },
    { itemId: otherId, qtyH: 1000, unitCostC: 100000, priceC: 120000, expenseC: 0, creditC: null },
  ], expenses: [{ name: 'Trucking', amountC: 600000 }] });
  assert.equal(r.expensesC, 600000);
  assert.equal(r.itemExpensesC, 150000);
  const ex = await restockExpenses(db);
  assert.equal(ex.length, 1, 'only the other-expense line goes to the Expenses page');
  assert.equal(ex[0].note, 'Trucking'); assert.equal(ex[0].itemId, undefined);
  const rs = await db.get('restocks', rid);
  const rc = rs.receipts[0];
  const line = rc.lines.find((l) => l.itemId === sackId);
  assert.equal(line.expenseC, 150000); assert.equal(line.expenseId, undefined);
  assert.equal(rc.lines.find((l) => l.itemId === otherId).expenseC, undefined);
  // cost per unit still counts both; the restock's Expenses figure is only what is on the Expenses page
  assert.equal(receiptExpensesC(rc), 750000);
  assert.equal(restockExpensesC(rs), 600000);
  assert.equal(restockItemExpensesC(rs), 150000);
  // D-097: batch cost = cost incl. expenses: ₱2,500 + (₱1,500 own + ₱5,844.16 share) ÷ 150 = ₱2,548.96
  assert.equal((await db.get('items', sackId)).batches[0].unitCostC, 254896);
  // credit price: changed on the sack item, untouched on the other
  assert.equal((await db.get('items', sackId)).installmentPriceC, 310000);
  assert.equal((await db.get('items', otherId)).installmentPriceC, null);
  const log = (await db.query('activityLogs', {})).find((l) => l.action === 'RESTOCK_RECEIVE');
  assert.match(log.summary, /credit price ₱3,000\.00 → ₱3,100\.00/);
  assert.match(log.summary, /item expenses Dinorado 50kg Sack ₱1,500\.00/);
  assert.deepEqual(expenseNameSuggestions(await db.query('expenses', {})).map((s) => s.name), ['Trucking']);
});

test('D-065/D-093 edit delivery: line expense added, changed and removed on the receipt only; credit price updates the item', async () => {
  const { db, sackId, otherId, rid } = await setup();
  const r = await receiveRestock(db, actor, rid, { batchCode: nextBatchCode(), date: D, lines: [{ itemId: sackId, qtyH: 1000, unitCostC: 250000, priceC: 280000, expenseC: 10000 }, { itemId: otherId, qtyH: 500, unitCostC: 100000, priceC: 120000 }] });
  const lines = (o = {}) => [{ itemId: sackId, unitCostC: 250000, priceC: 280000, ...o.sack }, { itemId: otherId, unitCostC: 100000, priceC: 120000, ...o.other }];
  const e1 = await editReceipt(db, actor, rid, r.batchId, { lines: lines({ sack: { expenseC: 20000 }, other: { expenseC: 5000, creditC: 130000 } }), expenses: [] });
  assert.equal(e1.changed, true);
  assert.equal((await restockExpenses(db)).length, 0);
  assert.equal((await db.get('items', otherId)).installmentPriceC, 130000);
  let rc = (await db.get('restocks', rid)).receipts[0];
  assert.equal(rc.lines.find((l) => l.itemId === sackId).expenseC, 20000);
  assert.equal(rc.lines.find((l) => l.itemId === otherId).expenseC, 5000);
  await editReceipt(db, actor, rid, r.batchId, { lines: lines({ sack: { expenseC: 0 }, other: { expenseC: 5000, creditC: 130000 } }), expenses: [] });
  rc = (await db.get('restocks', rid)).receipts[0];
  assert.equal(rc.lines.find((l) => l.itemId === sackId).expenseC, undefined);
  assert.equal((await restockExpenses(db)).length, 0);
  assert.equal((await editReceipt(db, actor, rid, r.batchId, { lines: lines({ sack: { expenseC: 0 }, other: { expenseC: 5000, creditC: 130000 } }), expenses: [] })).changed, false);
  const logs = (await db.query('activityLogs', {})).filter((l) => l.action === 'RESTOCK_RECEIPT_EDIT');
  assert.ok(logs.some((l) => /added Jasmine 25kg Sack expense ₱50\.00/.test(l.summary)));
  assert.ok(logs.some((l) => /removed Dinorado 50kg Sack expense ₱200\.00/.test(l.summary)));
  assert.ok(logs.some((l) => /credit price — → ₱1,300\.00/.test(l.summary)));
});

test('D-093: an item expense saved on the Expenses page before D-093 is left as it is and can be voided there', async () => {
  const { db, sackId, rid } = await setup();
  const r = await receiveRestock(db, actor, rid, { batchCode: nextBatchCode(), date: D, lines: [{ itemId: sackId, qtyH: 1000, unitCostC: 250000, priceC: 280000, expenseC: 10000 }], expenses: [{ name: 'Trucking', amountC: 3000 }] });
  // simulate data written by D-065: a linked Restock expense with itemId, referenced by the receipt line
  const rs = await db.get('restocks', rid);
  const old = { date: D, category: 'Restock', amountC: 10000, note: 'Dinorado 50kg Sack', restockId: rid, batchId: r.batchId, itemId: sackId, status: 'ACTIVE', void: null };
  await db.runTransaction(async (tx) => {
    tx.set('expenses', 'old-item-exp', old);
    tx.update('restocks', rid, { receipts: rs.receipts.map((rc) => ({ ...rc, lines: rc.lines.map((l) => (l.itemId === sackId ? { ...l, expenseId: 'old-item-exp' } : l)) })) });
  });
  const e = await db.get('expenses', 'old-item-exp');
  assert.equal(isRestockExpense(e), false); assert.equal(isOldItemRestockExpense(e), true);
  // editing the delivery (amount and date) does not touch the old row
  await editReceipt(db, actor, rid, r.batchId, { date: '2026-11-20', lines: [{ itemId: sackId, unitCostC: 250000, priceC: 280000, expenseC: 15000 }], expenses: (await db.get('restocks', rid)).receipts[0].expenses });
  const after = await db.get('expenses', 'old-item-exp');
  assert.equal(after.amountC, 10000); assert.equal(after.date, D); assert.equal(after.status, 'ACTIVE');
  assert.equal((await restockExpenses(db)).find((x) => x.note === 'Trucking').date, '2026-11-20');
  // the owner can void it on the Expenses page; the delivery's own lines still cannot be voided there
  await voidExpense(db, actor, 'old-item-exp', 'Item expense no longer kept on Expenses');
  assert.equal((await db.get('expenses', 'old-item-exp')).status, 'VOIDED');
  const trucking = (await restockExpenses(db)).find((x) => x.note === 'Trucking');
  await assert.rejects(voidExpense(db, actor, trucking.id, 'x'), { code: 'RESTOCK_EXPENSE' });
});

test('sample data (D-025) covers Phase 15: SKUs, item expense, credit price from receiving, promises', async () => {
  const { loadSampleData } = await import('../../src/data/sampleData.js');
  const { currentPromises } = await import('../../src/domain/promises.js');
  const db = createMockAdapter();
  const asOf = '2026-11-28';
  await loadSampleData(db, actor, asOf);
  const items = await db.query('items', {});
  assert.ok(items.every((i) => /^RJ-[A-Z]{3}-\d{3}$/.test(i.sku)), 'every sample item has an SKU');
  assert.equal(items.find((i) => i.name === 'Dinorado 50kg Sack').sku, 'RJ-DIN-001');
  assert.equal(items.find((i) => i.name === 'Malagkit per KG').installmentPriceC, 8800);
  assert.ok((await db.query('restocks', {})).some((r) => (r.receipts || []).some((rc) => rc.lines.some((l) => l.expenseC === 25000))), 'a sample delivery has an item expense');
  assert.ok(!(await db.query('expenses', {})).some((e) => e.itemId), 'item expenses are not on the Expenses page (D-093)');
  const rows = await db.query('installments', {});
  const cur = currentPromises(rows, asOf);
  assert.ok(cur.some((c) => c.promise.status === 'OPEN' && c.promise.date === '2026-11-30'));
  assert.ok(rows.some((r) => (r.promises || []).length >= 2));
  await loadSampleData(db, actor, asOf); // idempotent
  assert.equal((await db.query('items', {})).length, items.length);
});
