/*
 * D-096 on the Mock adapter: batch codes are typed (Receive, opening stock), unique everywhere (case-insensitive),
 * and a code can be edited later — the new code replaces the old one on the items' batches (incl. "/n" and opened
 * sacks), the delivery, its linked expenses and ACTIVE sale lines; stock movements and cancelled sales keep the old code.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockAdapter } from '../../src/data/mockAdapter.js';
import { validateItemForm } from '../../src/domain/inventory.js';
import { validateSupplierForm, validateRestockForm } from '../../src/domain/purchasing.js';
import { createItem, updateBatch, renameBatch, openSack, batchCodesInUse } from '../../src/data/inventoryService.js';
import { createSupplier, createRestock, receiveRestock, editReceipt } from '../../src/data/purchasingService.js';
import { createSale, cancelSale } from '../../src/data/salesService.js';
import { batchCodeError, renameBatchId, baseBatchCode, collectBatchCodes } from '../../src/domain/batches.js';

const actor = { uid: 'u1', displayName: 'Owner' };
const D = '2026-11-10';
const TODAY = '2026-11-28';
const skuFor = (o = {}) => String(o.name || 'Dinorado 50kg Sack').toUpperCase().replace(/[^A-Z0-9]+/g, '-');

async function setup() {
  const db = createMockAdapter();
  const item = (o) => validateItemForm({ sku: skuFor(o), unit: 'SACK', sackWeightKg: '50', priceC: '2800', costC: '2500', minStock: '', openingDate: D, openingQty: '', ...o }).data;
  const sackId = await createItem(db, actor, item({ name: 'Dinorado 50kg Sack' }));
  const kgId = await createItem(db, actor, item({ name: 'Dinorado per KG', unit: 'KG', priceC: '60', costC: '50', linkedSackItemId: sackId }));
  const otherId = await createItem(db, actor, item({ name: 'Jasmine 25kg Sack', sackWeightKg: '25', costC: '1000', priceC: '1200' }));
  const supId = await createSupplier(db, actor, validateSupplierForm({ name: 'Golden Grains' }).data);
  const order = async (lines) => {
    const items = Object.fromEntries((await db.query('items', {})).map((i) => [i.id, i]));
    const { data } = validateRestockForm({ supplierId: supId, orderDate: D, lines: lines.map(([itemId, qty, cost]) => ({ itemId, qty: String(qty), unitCost: String(cost) })) }, items);
    return createRestock(db, actor, data);
  };
  return { db, item, sackId, kgId, otherId, order };
}

test('D-096 domain: code rules, reserved old-stock codes, suffix-keeping rename, codes in use', () => {
  assert.equal(batchCodeError(''), 'Type a batch code.');
  assert.equal(batchCodeError('gg dr 1'), 'Use letters, digits, dashes, dots and underscores only.');
  assert.equal(batchCodeError('X'.repeat(31)), 'Use 30 characters or fewer.');
  assert.equal(batchCodeError('rj-rs-old-0007'), 'RJ-RS-OLD-… codes are kept for old stock; use another code.');
  assert.equal(batchCodeError('RJ-RS-OLD-0007', { self: 'RJ-RS-OLD-0007' }), null);
  assert.equal(batchCodeError('ggt-1041', { used: new Set(['GGT-1041']) }), 'This batch code is already used.');
  assert.equal(batchCodeError('ggt-1041', { used: new Set(['GGT-1041']), self: 'GGT-1041' }), null);
  assert.equal(batchCodeError('GGT-1041.A_2'), null);
  assert.equal(baseBatchCode('abc-1/2'), 'ABC-1');
  assert.equal(renameBatchId('ABC-1/2', 'abc-1', 'new-9'), 'NEW-9/2');
  assert.equal(renameBatchId('ABC-1', 'ABC-1', 'NEW-9'), 'NEW-9');
  assert.equal(renameBatchId('ABC-10', 'ABC-1', 'NEW-9'), 'ABC-10');
  const used = collectBatchCodes({ items: [{ batches: [{ id: 'A/2' }] }], restocks: [{ receipts: [{ batchId: 'B', lines: [{ batchId: 'B' }] }] }], sales: [{ lines: [{ batches: [{ batchId: 'C' }] }] }] });
  assert.deepEqual([...used].sort(), ['A', 'B', 'C']);
});

test('D-096 receive: code is required, stored upper-case, and unique everywhere (other deliveries, sold out, opening stock)', async () => {
  const { db, item, sackId, otherId, order } = await setup();
  const rid = await order([[sackId, 5, 2500], [otherId, 2, 1000]]);
  const line = (itemId, qtyH, unitCostC) => ({ itemId, qtyH, unitCostC, priceC: unitCostC + 30000 });
  await assert.rejects(receiveRestock(db, actor, rid, { date: D, lines: [line(sackId, 100, 250000)] }), { code: 'BATCH_CODE_INVALID' });
  await assert.rejects(receiveRestock(db, actor, rid, { batchCode: 'RJ-RS-OLD-0001', date: D, lines: [line(sackId, 100, 250000)] }), { code: 'BATCH_CODE_INVALID' });
  const r = await receiveRestock(db, actor, rid, { batchCode: ' ggt-dr-1041 ', date: D, lines: [line(sackId, 100, 250000), line(otherId, 200, 100000)] });
  assert.equal(r.batchId, 'GGT-DR-1041');
  // one code shared by the delivery's items
  assert.equal((await db.get('items', sackId)).batches[0].id, 'GGT-DR-1041');
  assert.equal((await db.get('items', otherId)).batches[0].id, 'GGT-DR-1041');
  assert.equal((await db.get('restocks', rid)).receipts[0].batchId, 'GGT-DR-1041');
  // the same code (any case) cannot be used again, even once that batch is sold out
  await createSale(db, actor, { saleDate: D, customerId: 'WALK_IN', lines: [{ itemId: otherId, qtyH: 200 }], terms: 'FULL', method: 'CASH' }, undefined, TODAY);
  assert.equal((await db.get('items', otherId)).batches.length, 0);
  await assert.rejects(receiveRestock(db, actor, rid, { batchCode: 'Ggt-Dr-1041', date: D, lines: [line(sackId, 100, 250000)] }), { code: 'DUPLICATE_BATCH_CODE' });
  // a new item's opening stock needs a code that is free too
  const bad = validateItemForm({ sku: 'NEW-1', name: 'New rice', unit: 'KG', priceC: '50', costC: '40', minStock: '', openingQty: '5', openingDate: D }, { isNew: true });
  assert.equal(bad.errors.openingBatchCode, 'Type a batch code.');
  await assert.rejects(createItem(db, actor, item({ name: 'New rice', unit: 'KG', openingQty: '5', openingBatchCode: 'ggt-dr-1041' })), { code: 'DUPLICATE_BATCH_CODE' });
  const nid = await createItem(db, actor, item({ name: 'New rice', unit: 'KG', openingQty: '5', openingBatchCode: 'open-new-1' }));
  assert.deepEqual((await db.get('items', nid)).batches.map((b) => [b.id, b.source]), [['OPEN-NEW-1', 'OPENING']]);
  assert.ok((await batchCodesInUse(db)).has('OPEN-NEW-1'));
  await assert.rejects(receiveRestock(db, actor, rid, { batchCode: 'OPEN-NEW-1', date: D, lines: [line(sackId, 100, 250000)] }), { code: 'DUPLICATE_BATCH_CODE' });
});

test('D-096 rename from Items → Batches: items (opened sack and /n too), delivery, expenses, active sales; movements and cancelled sales keep the old code', async () => {
  const { db, sackId, kgId, otherId, order } = await setup();
  const rid = await order([[sackId, 5, 2500], [otherId, 2, 1000]]);
  await receiveRestock(db, actor, rid, { batchCode: 'GGT-1', date: D, expenses: [{ name: 'Trucking', amountC: 50000 }],
    lines: [{ itemId: sackId, qtyH: 300, unitCostC: 250000, priceC: 280000 }, { itemId: otherId, qtyH: 200, unitCostC: 100000, priceC: 120000 }] });
  const rid2 = await order([[sackId, 1, 2500]]);
  await receiveRestock(db, actor, rid2, { batchCode: 'OTHER-1', date: D, lines: [{ itemId: sackId, qtyH: 100, unitCostC: 250000, priceC: 280000 }] });
  await openSack(db, actor, { sackItemId: sackId, sacks: 1, date: D });
  assert.equal((await db.get('items', kgId)).batches[0].id, 'GGT-1');
  const keep = await createSale(db, actor, { saleDate: D, customerId: 'WALK_IN', lines: [{ itemId: sackId, qtyH: 100, batchId: 'GGT-1' }], terms: 'FULL', method: 'CASH' }, undefined, TODAY);
  const gone = await createSale(db, actor, { saleDate: D, customerId: 'WALK_IN', lines: [{ itemId: otherId, qtyH: 100 }], terms: 'FULL', method: 'CASH' }, undefined, TODAY);
  await cancelSale(db, actor, gone.saleId, 'Wrong item');

  await assert.rejects(updateBatch(db, actor, sackId, 'GGT-1', { unitCost: '2500', price: '2800', code: 'other-1' }), { code: 'DUPLICATE_BATCH_CODE' });
  const r = await updateBatch(db, actor, sackId, 'GGT-1', { unitCost: '2500', price: '2900', code: 'ggt-dr-1041' });
  assert.deepEqual([r.changed, r.id, r.salesUpdated], [true, 'GGT-DR-1041', 1]);
  const sack = await db.get('items', sackId);
  assert.deepEqual(sack.batches.map((b) => [b.id, b.priceC]), [['GGT-DR-1041', 290000], ['OTHER-1', 280000]]);
  assert.equal((await db.get('items', otherId)).batches[0].id, 'GGT-DR-1041');
  assert.equal((await db.get('items', kgId)).batches[0].id, 'GGT-DR-1041');
  const rc = (await db.get('restocks', rid)).receipts[0];
  assert.deepEqual([rc.batchId, ...rc.lines.map((l) => l.batchId)], ['GGT-DR-1041', 'GGT-DR-1041', 'GGT-DR-1041']);
  assert.equal((await db.get('restocks', rid2)).receipts[0].batchId, 'OTHER-1');
  const exp = (await db.query('expenses', {})).find((e) => e.category === 'Restock');
  assert.equal(exp.batchId, 'GGT-DR-1041');
  const ks = await db.get('sales', keep.saleId);
  assert.deepEqual([ks.lines[0].batches[0].batchId, ks.lines[0].batchPicked], ['GGT-DR-1041', 'GGT-DR-1041']);
  assert.equal((await db.get('sales', gone.saleId)).lines[0].batches[0].batchId, 'GGT-1');
  const mv = (await db.query('inventoryMovements', {})).filter((m) => (m.batches || []).some((b) => b.batchId === 'GGT-1'));
  assert.ok(mv.length >= 3, 'movements keep the old code');
  const log = (await db.query('activityLogs', {})).find((l) => l.action === 'BATCH_RENAME');
  assert.match(log.summary, /GGT-1 → GGT-DR-1041/);
  // the old code is free again; the new one is taken
  const used = await batchCodesInUse(db);
  assert.ok(used.has('GGT-DR-1041') && !used.has('GGT-1'));
  assert.deepEqual(await renameBatch(db, actor, 'GGT-DR-1041', 'ggt-dr-1041'), { changed: false, from: 'GGT-DR-1041', to: 'GGT-DR-1041', salesUpdated: 0 });
});

test('D-096 rename from Edit delivery: works when the batch is sold out, together with other changes', async () => {
  const { db, sackId, order } = await setup();
  const rid = await order([[sackId, 2, 2500]]);
  await receiveRestock(db, actor, rid, { batchCode: 'TYPO-1', date: D, lines: [{ itemId: sackId, qtyH: 200, unitCostC: 250000, priceC: 280000 }] });
  const s = await createSale(db, actor, { saleDate: D, customerId: 'WALK_IN', lines: [{ itemId: sackId, qtyH: 200 }], terms: 'FULL', method: 'CASH' }, undefined, TODAY);
  const r = await editReceipt(db, actor, rid, 'TYPO-1', { batchCode: 'right-1', lines: [{ itemId: sackId, unitCostC: 240000, priceC: 280000 }], expenses: [] });
  assert.deepEqual([r.changed, r.batchId, r.renamed, r.salesUpdated], [true, 'RIGHT-1', true, 1]);
  const sale = await db.get('sales', s.saleId);
  assert.deepEqual([sale.lines[0].batches[0].batchId, sale.lines[0].batches[0].unitCostC, sale.costC], ['RIGHT-1', 240000, 480000]);
  assert.equal((await db.get('restocks', rid)).receipts[0].batchId, 'RIGHT-1');
  await assert.rejects(editReceipt(db, actor, rid, 'RIGHT-1', { batchCode: 'RJ-RS-OLD-0003', lines: [], expenses: [] }), { code: 'BATCH_CODE_INVALID' });
});
