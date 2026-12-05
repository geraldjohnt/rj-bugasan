/*
 * D-092: the received date of a delivery can be any past date (old deliveries entered late) and can be corrected
 * after receiving. The batch moves to its oldest-first place, linked expenses follow, the order date moves back.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockAdapter } from '../../src/data/mockAdapter.js';
import { validateItemForm } from '../../src/domain/inventory.js';
import { validateSupplierForm, validateRestockForm, planReceiptEdit } from '../../src/domain/purchasing.js';
import { redateBatch } from '../../src/domain/batches.js';
import { createItem } from '../../src/data/inventoryService.js';
import { createSupplier, createRestock, receiveRestock, editReceipt } from '../../src/data/purchasingService.js';
let batchCodeSeq = 0;
const nextBatchCode = () => `B-${String(++batchCodeSeq).padStart(4, '0')}`; // D-096: batch codes are typed
/** D-094: SKUs are typed by hand; tests derive a unique one from the item name. */
const skuFor = (o = {}) => String(o.name || 'Dinorado 50kg Sack').toUpperCase().replace(/[^A-Z0-9]+/g, '-');

const actor = { uid: 'u1', displayName: 'Owner' };
const TODAY = '2026-12-03';

test('redateBatch moves a batch to its oldest-first place; old stock stays ahead', () => {
  const item = { name: 'X', batches: [
    { id: 'OLD-1', date: '2026-12-03', qtyH: 100, source: 'OLD' },
    { id: 'A', date: '2026-11-01', qtyH: 100, source: 'RESTOCK' },
    { id: 'B', date: '2026-12-03', qtyH: 100, source: 'RESTOCK' },
  ] };
  assert.deepEqual(redateBatch(item, 'B', '2026-10-15').map((b) => [b.id, b.date]),
    [['OLD-1', '2026-10-15'], ['B', '2026-10-15'], ['A', '2026-11-01']]);
  assert.deepEqual(redateBatch(item, 'A', '2026-12-03').map((b) => b.id), ['OLD-1', 'B', 'A']);
  assert.deepEqual(redateBatch(item, 'GONE', '2026-10-15').map((b) => b.id), ['OLD-1', 'A', 'B']);
  assert.equal(item.batches[2].date, '2026-12-03'); // input not mutated
  assert.throws(() => redateBatch(item, 'A', 'bad'), { code: 'INVALID_DATE' });
});

test('planReceiptEdit: date change, order date moves back, no future dates', () => {
  const restock = { id: 'RS-2026-00001', orderDate: '2026-12-03', receipts: [{ date: '2026-12-03', batchId: 'B1', lines: [], expenses: [] }] };
  const p = planReceiptEdit(restock, 'B1', { date: '2026-11-05', lines: [], expenses: [] });
  assert.deepEqual(p.dateChange, { from: '2026-12-03', to: '2026-11-05' });
  assert.equal(p.receipt.date, '2026-11-05');
  assert.equal(p.orderDate, '2026-11-05');
  const same = planReceiptEdit(restock, 'B1', { date: '2026-12-03', lines: [], expenses: [] });
  assert.equal(same.dateChange, null); assert.equal(same.orderDate, '2026-12-03');
  assert.equal(planReceiptEdit(restock, 'B1', { lines: [], expenses: [] }).dateChange, null);
  assert.throws(() => planReceiptEdit(restock, 'B1', { date: '2026-12-04', today: TODAY, lines: [], expenses: [] }), { code: 'INVALID_DATE' });
});

async function setup() {
  const db = createMockAdapter();
  const item = (o) => validateItemForm({ openingBatchCode: 'OB-' + (skuFor(o)), sku: skuFor(o), unit: 'SACK', sackWeightKg: '50', priceC: '2800', costC: '2500', minStock: '', openingDate: '2026-10-01', openingQty: '', ...o }).data;
  const sackId = await createItem(db, actor, item({ name: 'Dinorado 50kg Sack' }));
  const supId = await createSupplier(db, actor, validateSupplierForm({ name: 'Golden Grains' }).data);
  const items = Object.fromEntries((await db.query('items', {})).map((i) => [i.id, i]));
  const order = (qty) => validateRestockForm({ supplierId: supId, orderDate: TODAY, lines: [{ itemId: sackId, qty, unitCost: '2500' }] }, items).data;
  return { db, sackId, order };
}

test('receiving an old delivery dated before the order moves the order date back', async () => {
  const { db, sackId, order } = await setup();
  const rid = await createRestock(db, actor, order('10'));
  await receiveRestock(db, actor, rid, { batchCode: nextBatchCode(), date: '2026-11-02', today: TODAY, lines: [{ itemId: sackId, qtyH: 1000, unitCostC: 250000, priceC: 280000 }] });
  const r = await db.get('restocks', rid);
  assert.equal(r.receipts[0].date, '2026-11-02');
  assert.equal(r.orderDate, '2026-11-02');
  assert.equal((await db.get('items', sackId)).batches[0].date, '2026-11-02');
  await assert.rejects(receiveRestock(db, actor, await createRestock(db, actor, order('1')), { batchCode: nextBatchCode(), date: '2026-12-09', today: TODAY, lines: [{ itemId: sackId, qtyH: 100, unitCostC: 250000 }] }), { code: 'INVALID_DATE' });
});

test('correcting the received date after receiving: batch order, expenses, order date, activity log', async () => {
  const { db, sackId, order } = await setup();
  const r1 = await createRestock(db, actor, order('10'));
  const a = await receiveRestock(db, actor, r1, { batchCode: nextBatchCode(), date: '2026-11-20', lines: [{ itemId: sackId, qtyH: 1000, unitCostC: 240000, priceC: 280000 }] });
  const r2 = await createRestock(db, actor, order('10'));
  const b = await receiveRestock(db, actor, r2, { batchCode: nextBatchCode(), date: TODAY, lines: [{ itemId: sackId, qtyH: 1000, unitCostC: 250000, priceC: 280000, expenseC: 5000 }], expenses: [{ name: 'Trucking', amountC: 20000 }] });
  assert.deepEqual((await db.get('items', sackId)).batches.map((x) => x.id), [a.batchId, b.batchId]);

  const res = await editReceipt(db, actor, r2, b.batchId, { date: '2026-11-01', today: TODAY, lines: [{ itemId: sackId, unitCostC: 250000, priceC: 280000, expenseC: 5000 }], expenses: (await db.get('restocks', r2)).receipts[0].expenses });
  assert.equal(res.changed, true);
  const item = await db.get('items', sackId);
  assert.deepEqual(item.batches.map((x) => [x.id, x.date]), [[b.batchId, '2026-11-01'], [a.batchId, '2026-11-20']]);
  const rs = await db.get('restocks', r2);
  assert.equal(rs.receipts[0].date, '2026-11-01');
  assert.equal(rs.orderDate, '2026-11-01');
  const ex = (await db.query('expenses', {})).filter((e) => e.batchId === b.batchId);
  assert.equal(ex.length, 1, 'only the other-expense line is on the Expenses page (D-093)');
  for (const e of ex) { assert.equal(e.date, '2026-11-01'); assert.equal(e.status, 'ACTIVE'); }
  const log = (await db.query('activityLogs', {})).find((l) => l.action === 'RESTOCK_RECEIPT_EDIT');
  assert.ok(log.summary.includes(`received date ${TODAY} → 2026-11-01`), log.summary);

  // a later date (still not after today) keeps the order date
  await editReceipt(db, actor, r2, b.batchId, { date: '2026-11-25', today: TODAY, lines: [{ itemId: sackId, unitCostC: 250000, priceC: 280000, expenseC: 5000 }], expenses: (await db.get('restocks', r2)).receipts[0].expenses });
  assert.equal((await db.get('restocks', r2)).orderDate, '2026-11-01');
  assert.deepEqual((await db.get('items', sackId)).batches.map((x) => x.id), [a.batchId, b.batchId]);
  // future date refused
  await assert.rejects(editReceipt(db, actor, r2, b.batchId, { date: '2026-12-31', today: TODAY, lines: [], expenses: (await db.get('restocks', r2)).receipts[0].expenses }), { code: 'INVALID_DATE' });
});
