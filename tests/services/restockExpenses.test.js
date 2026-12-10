/*
 * Phase 14 services on the Mock adapter: expenses entered at receiving become linked "Restock" expenses (D-060, D-062);
 * editing a received delivery changes batch cost/price, past sale-line costs and the linked expenses (D-063).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockAdapter } from '../../src/data/mockAdapter.js';
import { validateItemForm } from '../../src/domain/inventory.js';
import { validateSupplierForm, validateRestockForm } from '../../src/domain/purchasing.js';
import { createItem } from '../../src/data/inventoryService.js';
import { createSupplier, createRestock, receiveRestock, editReceipt, voidExpense, ensureLandedCosts, syncEarlySaleCosts } from '../../src/data/purchasingService.js';
import { createSale, cancelSale } from '../../src/data/salesService.js';
import { profitAndLoss } from '../../src/domain/reports.js';
let batchCodeSeq = 0;
const nextBatchCode = () => `B-${String(++batchCodeSeq).padStart(4, '0')}`; // D-096: batch codes are typed
/** D-094: SKUs are typed by hand; tests derive a unique one from the item name. */
const skuFor = (o = {}) => String(o.name || 'Dinorado 50kg Sack').toUpperCase().replace(/[^A-Z0-9]+/g, '-');

const actor = { uid: 'u1', displayName: 'Owner' };
const D = '2026-11-10';
const TODAY = '2026-11-28';

async function setup() {
  const db = createMockAdapter();
  const item = (o) => validateItemForm({ openingBatchCode: 'OB-' + (skuFor(o)), sku: skuFor(o), unit: 'SACK', sackWeightKg: '50', priceC: '2800', costC: '2500', minStock: '', openingDate: D, openingQty: '', ...o }).data;
  const sackId = await createItem(db, actor, item({ name: 'Dinorado 50kg Sack' }));
  const otherId = await createItem(db, actor, item({ name: 'Jasmine 25kg Sack', sackWeightKg: '25', costC: '1000', priceC: '1200' }));
  const supId = await createSupplier(db, actor, validateSupplierForm({ name: 'Golden Grains' }).data);
  const items = Object.fromEntries((await db.query('items', {})).map((i) => [i.id, i]));
  const { data } = validateRestockForm({ supplierId: supId, orderDate: D, lines: [{ itemId: sackId, qty: '150', unitCost: '2500' }, { itemId: otherId, qty: '10', unitCost: '1000' }] }, items);
  const rid = await createRestock(db, actor, data);
  return { db, sackId, otherId, rid };
}

const restockExpenses = async (db) => (await db.query('expenses', {})).filter((e) => e.category === 'Restock');

test('receiving with expenses: one Restock expense per line, linked to the restock and delivery', async () => {
  const { db, sackId, otherId, rid } = await setup();
  const r = await receiveRestock(db, actor, rid, { batchCode: nextBatchCode(), date: D, lines: [{ itemId: sackId, qtyH: 15000, unitCostC: 250000, priceC: 280000 }, { itemId: otherId, qtyH: 1000, unitCostC: 100000, priceC: 120000 }],
    expenses: [{ name: 'Trucking', amountC: 400000 }, { name: 'Labor', amountC: 200000 }] });
  assert.equal(r.expensesC, 600000);
  const ex = await restockExpenses(db);
  assert.equal(ex.length, 2);
  for (const e of ex) { assert.equal(e.restockId, rid); assert.equal(e.batchId, r.batchId); assert.equal(e.date, D); assert.equal(e.status, 'ACTIVE'); }
  const restock = await db.get('restocks', rid);
  assert.deepEqual(restock.receipts[0].expenses.map((e) => [e.name, e.amountC, !!e.expenseId]), [['Trucking', 400000, true], ['Labor', 200000, true]]);
  // D-097: batch cost = cost incl. expenses: ₱2,500 + ₱5,844.16 share ÷ 150 = ₱2,538.96; the receipt keeps the supplier price
  assert.equal((await db.get('items', sackId)).batches[0].unitCostC, 253896);
  assert.equal(restock.receipts[0].lines[0].unitCostC, 250000); assert.equal(restock.receipts[0].lines[0].landedC, 253896);
  // net profit counts the expenses once: in the cost of goods sold, not again as expenses
  const pl = profitAndLoss([], await db.query('expenses', {}), D, D);
  assert.equal(pl.expensesC, 0); assert.equal(pl.inCostC, 600000); assert.equal(pl.byCategory.Restock, undefined);
  // cannot be voided from the Expenses page
  await assert.rejects(voidExpense(db, actor, ex[0].id, 'x'), { code: 'RESTOCK_EXPENSE' });
  assert.ok((await db.query('activityLogs', {})).find((l) => l.action === 'RESTOCK_RECEIVE').summary.includes('Trucking'));
});

test('receiving without expenses still works', async () => {
  const { db, sackId, rid } = await setup();
  await receiveRestock(db, actor, rid, { batchCode: nextBatchCode(), date: D, lines: [{ itemId: sackId, qtyH: 100, unitCostC: 250000, priceC: 280000 }] });
  assert.equal((await restockExpenses(db)).length, 0);
  assert.deepEqual((await db.get('restocks', rid)).receipts[0].expenses, []);
});

test('edit after receiving: cost changes batch and past sale costs; price changes batch; expenses updated, voided, added', async () => {
  const { db, sackId, otherId, rid } = await setup();
  const { batchId } = await receiveRestock(db, actor, rid, { batchCode: nextBatchCode(), date: D, lines: [{ itemId: sackId, qtyH: 15000, unitCostC: 250000, priceC: 280000 }, { itemId: otherId, qtyH: 1000, unitCostC: 100000, priceC: 120000 }],
    expenses: [{ name: 'Trucking', amountC: 400000 }, { name: 'Labor', amountC: 200000 }] });
  const s1 = await createSale(db, actor, { saleDate: '2026-11-12', customerId: 'WALK_IN', lines: [{ itemId: sackId, qtyH: 200 }], terms: 'FULL', method: 'CASH' }, undefined, TODAY);
  const s2 = await createSale(db, actor, { saleDate: '2026-11-13', customerId: 'WALK_IN', lines: [{ itemId: sackId, qtyH: 100 }], terms: 'FULL', method: 'CASH' }, undefined, TODAY);
  await cancelSale(db, actor, s2.saleId, 'Mistake');
  assert.equal((await db.get('sales', s1.saleId)).costC, 507792); // D-097: 2 × ₱2,538.96
  const restock = await db.get('restocks', rid);
  const [trucking] = restock.receipts[0].expenses;
  const r = await editReceipt(db, actor, rid, batchId, {
    lines: [{ itemId: sackId, unitCostC: 255000, priceC: 290000 }, { itemId: otherId, unitCostC: 100000, priceC: 120000 }],
    expenses: [{ name: 'Trucking', amountC: 450000, expenseId: trucking.expenseId }, { name: 'Fuel', amountC: 50000 }],
  });
  assert.deepEqual(r, { changed: true, salesUpdated: 1 });
  const b = (await db.get('items', sackId)).batches.find((x) => x.id === batchId);
  // D-097: ₱2,550 + ₱4,872.61 share of ₱5,000 ÷ 150 = ₱2,582.48
  assert.equal(b.unitCostC, 258248); assert.equal(b.priceC, 290000); assert.equal(b.qtyH, 14800);
  const sale = await db.get('sales', s1.saleId);
  assert.equal(sale.costC, 516496); assert.equal(sale.lines[0].unitCostC, 258248); assert.equal(sale.lines[0].batches[0].unitCostC, 258248);
  assert.equal(sale.totalC, 560000); // price on a saved sale never changes
  assert.equal((await db.get('sales', s2.saleId)).costC, 253896); // cancelled sale untouched
  const ex = await restockExpenses(db);
  const byNote = Object.fromEntries(ex.map((e) => [e.note, e]));
  assert.equal(byNote.Trucking.amountC, 450000); assert.equal(byNote.Trucking.status, 'ACTIVE');
  assert.equal(byNote.Labor.status, 'VOIDED'); assert.match(byNote.Labor.void.reason, /Removed from restock/);
  assert.equal(byNote.Fuel.status, 'ACTIVE'); assert.equal(byNote.Fuel.batchId, batchId);
  const rc = (await db.get('restocks', rid)).receipts[0];
  assert.equal(rc.lines[0].unitCostC, 255000); assert.equal(rc.lines[0].landedC, 258248); assert.equal(rc.lines[0].qtyH, 15000);
  assert.deepEqual(rc.expenses.map((e) => [e.name, e.amountC]), [['Trucking', 450000], ['Fuel', 50000]]);
  assert.ok(rc.edited);
  const log = (await db.query('activityLogs', {})).find((l) => l.action === 'RESTOCK_RECEIPT_EDIT');
  assert.match(log.summary, /Trucking ₱4,000\.00 → ₱4,500\.00/);
  assert.match(log.summary, /removed Labor/);
  // nothing changed → no write
  const again = await db.get('restocks', rid);
  assert.deepEqual(await editReceipt(db, actor, rid, batchId, {
    lines: again.receipts[0].lines.map((l) => ({ itemId: l.itemId, unitCostC: l.unitCostC, priceC: l.priceC })), expenses: again.receipts[0].expenses,
  }), { changed: false, salesUpdated: 0 });
});

test('edit works when the order is fully received and when the batch is sold out', async () => {
  const { db, sackId, otherId, rid } = await setup();
  const { batchId } = await receiveRestock(db, actor, rid, { batchCode: nextBatchCode(), date: D, lines: [{ itemId: sackId, qtyH: 15000, unitCostC: 250000, priceC: 280000 }, { itemId: otherId, qtyH: 1000, unitCostC: 100000, priceC: 120000 }] });
  assert.equal((await db.get('restocks', rid)).status, 'RECEIVED');
  await createSale(db, actor, { saleDate: '2026-11-12', customerId: 'WALK_IN', lines: [{ itemId: otherId, qtyH: 1000 }], terms: 'FULL', method: 'CASH' }, undefined, TODAY);
  const r = await editReceipt(db, actor, rid, batchId, { lines: [{ itemId: otherId, unitCostC: 90000, priceC: 120000 }], expenses: [{ name: 'Trucking', amountC: 100000 }] });
  assert.equal(r.salesUpdated, 1);
  assert.equal((await db.query('sales', {}))[0].costC, 902340); // D-097: ₱900 + ₱23.44 share ÷ 10 = ₱902.34 × 10
  assert.equal((await restockExpenses(db)).length, 1);
});

test('D-097: changing only an expense changes the batch cost and the sales made from it', async () => {
  const { db, sackId, rid } = await setup();
  const { batchId } = await receiveRestock(db, actor, rid, { batchCode: nextBatchCode(), date: D, lines: [{ itemId: sackId, qtyH: 15000, unitCostC: 250000, priceC: 280000 }] });
  assert.equal((await db.get('items', sackId)).batches.find((b) => b.id === batchId).unitCostC, 250000);
  const s1 = await createSale(db, actor, { saleDate: '2026-11-12', customerId: 'WALK_IN', lines: [{ itemId: sackId, qtyH: 100 }], terms: 'FULL', method: 'CASH' }, undefined, TODAY);
  const r = await editReceipt(db, actor, rid, batchId, { lines: [{ itemId: sackId, unitCostC: 250000, priceC: 280000, expenseC: 675000 }], expenses: [] });
  assert.deepEqual(r, { changed: true, salesUpdated: 1 });
  // ₱6,750 own expense ÷ 150 = ₱45 → ₱2,545 (the owner's example: cost incl. expenses becomes the unit cost)
  assert.equal((await db.get('items', sackId)).batches.find((b) => b.id === batchId).unitCostC, 254500);
  assert.equal((await db.get('sales', s1.saleId)).costC, 254500);
  const log = (await db.query('activityLogs', {})).find((l) => l.action === 'RESTOCK_RECEIPT_EDIT');
  assert.match(log.summary, /batch cost ₱2,500\.00 → ₱2,545\.00/);
});

test('D-097: deliveries received before the change are recalculated once (batch, sales, receipt), cancelled sales untouched', async () => {
  const { db, sackId, otherId, rid } = await setup();
  const { batchId } = await receiveRestock(db, actor, rid, { batchCode: nextBatchCode(), date: D, lines: [
    { itemId: sackId, qtyH: 15000, unitCostC: 250000, priceC: 280000, expenseC: 150000 }, { itemId: otherId, qtyH: 1000, unitCostC: 100000, priceC: 120000 },
  ], expenses: [{ name: 'Trucking', amountC: 600000 }] });
  // make it look like a delivery received before D-097: batch cost = supplier price, no landedC
  const rs = await db.get('restocks', rid);
  await db.update('restocks', rid, { receipts: rs.receipts.map((rc) => ({ ...rc, lines: rc.lines.map(({ landedC, ...l }) => l) })) });
  for (const [iid, c] of [[sackId, 250000], [otherId, 100000]]) {
    const it = await db.get('items', iid);
    await db.update('items', iid, { batches: it.batches.map((b) => (b.id === batchId ? { ...b, unitCostC: c } : b)) });
  }
  const s1 = await createSale(db, actor, { saleDate: '2026-11-12', customerId: 'WALK_IN', lines: [{ itemId: sackId, qtyH: 200 }], terms: 'FULL', method: 'CASH' }, undefined, TODAY);
  const s2 = await createSale(db, actor, { saleDate: '2026-11-13', customerId: 'WALK_IN', lines: [{ itemId: sackId, qtyH: 100 }], terms: 'FULL', method: 'CASH' }, undefined, TODAY);
  await cancelSale(db, actor, s2.saleId, 'Mistake');
  assert.equal((await db.get('sales', s1.saleId)).costC, 500000);

  assert.equal(await ensureLandedCosts(db, actor), 1);
  assert.equal((await db.get('items', sackId)).batches.find((b) => b.id === batchId).unitCostC, 254896);
  assert.equal((await db.get('sales', s1.saleId)).costC, 509792);
  assert.equal((await db.get('sales', s2.saleId)).costC, 250000);
  const rc = (await db.get('restocks', rid)).receipts[0];
  assert.deepEqual(rc.lines.map((l) => [l.unitCostC, l.landedC]), [[250000, 254896], [100000, 101558]]);
  assert.equal(rc.edited, undefined, 'the recalculation is not shown as a manual edit');
  assert.equal((await db.query('expenses', {})).filter((e) => e.status === 'ACTIVE').length, 1, 'expenses untouched');
  const log = (await db.query('activityLogs', {})).find((l) => l.action === 'RESTOCK_RECOST');
  assert.match(log.summary, /now includes its expenses/);
  // runs once
  assert.equal(await ensureLandedCosts(db, actor), 0);
});

test('KI-052: a sale dated before the delivery date still follows a delivery cost edit, and missed sales are repaired', async () => {
  const { db, sackId, rid } = await setup();
  const { batchId } = await receiveRestock(db, actor, rid, { batchCode: nextBatchCode(), date: D, lines: [{ itemId: sackId, qtyH: 15000, unitCostC: 250000, priceC: 280000 }] });
  const s1 = await createSale(db, actor, { saleDate: '2026-10-23', customerId: 'WALK_IN', lines: [{ itemId: sackId, qtyH: 100 }], terms: 'FULL', method: 'CASH' }, undefined, TODAY);
  assert.equal((await db.get('sales', s1.saleId)).lines[0].batches[0].batchId, batchId);
  const r = await editReceipt(db, actor, rid, batchId, { lines: [{ itemId: sackId, unitCostC: 250000, priceC: 280000, expenseC: 675000 }], expenses: [] });
  assert.equal(r.salesUpdated, 1);
  assert.equal((await db.get('sales', s1.saleId)).costC, 254500);
  assert.equal((await db.get('sales', s1.saleId)).lines[0].unitCostC, 254500);

  // a sale missed by the old date filter (cost left at the supplier price) is repaired once
  const s = await db.get('sales', s1.saleId);
  await db.update('sales', s1.saleId, { costC: 250000, lines: s.lines.map((l) => ({ ...l, unitCostC: 250000, costC: 250000, batches: l.batches.map((b) => ({ ...b, unitCostC: 250000 })) })) });
  assert.equal(await syncEarlySaleCosts(db, actor), 1);
  const fixed = await db.get('sales', s1.saleId);
  assert.equal(fixed.costC, 254500);
  assert.equal(fixed.lines[0].unitCostC, 254500);
  assert.equal(await syncEarlySaleCosts(db, actor), 0);
});
