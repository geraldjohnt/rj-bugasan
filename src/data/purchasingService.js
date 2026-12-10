/*
 * Suppliers, restocks and expenses (Phase 8). Every write runs in one transaction with its activity-log entry (BR-093).
 * Stock increases only when goods are received (BR-060): each received line writes a RESTOCK_RECEIPT movement and the
 * item quantity in the same transaction, and optionally sets the item's cost to the received cost (BR-062, RQ-033).
 * actor: { uid, displayName }
 */
import { DomainError } from '../domain/errors.js';
import { formatMoney } from '../domain/money.js';
import { formatQty } from '../domain/quantity.js';
import { parseDate } from '../domain/dates.js';
import { formatDocNo } from '../domain/saleTotals.js';
import { nextSeq } from '../domain/sales.js';
import { MOVEMENT_TYPES as MT } from '../domain/inventory.js';
import {
  RESTOCK_STATUS as RS, RESTOCK_PREFIX, RESTOCK_STATUS_LABELS, isOpenRestock, planReceipt, statusFromLines, restockTotalC, remainingH,
  RESTOCK_EXPENSE_CATEGORY, isRestockExpense, checkExpenseLines, planReceiptEdit, checkCreditPrice, withLandedCosts, restockNeedsLanded, receiptNeedsLanded,
} from '../domain/purchasing.js';
import { takenCostC, avgUnitCostC, batchesOf, redateBatch } from '../domain/batches.js';
import { lineCostOf } from '../domain/reports.js';
import { logWrite } from './activityLog.js';
import { assertOnline, coverItemsIn, batchCodesInUse, assertBatchCodeFree, renameBatch } from './inventoryService.js';
import { BATCH_SOURCE, addBatch, supplierCode, normalizeBatchCode, baseBatchCode } from '../domain/batches.js';
import { writeItemMovement } from './salesService.js';

const stamp = (adapter, actor) => ({ updatedAt: adapter.serverTime(), updatedBy: actor.uid });
const created = (adapter, actor) => ({ createdAt: adapter.serverTime(), createdBy: actor.uid, ...stamp(adapter, actor) });

async function readDoc(tx, col, id, missing) {
  const s = await tx.get(col, id);
  if (!s.exists) throw new DomainError('MISSING', missing);
  return { id, ...s.data };
}

/* ------------------------------------------------------------------ suppliers */

const SUPPLIER_FIELDS = ['name', 'nameLower', 'contactPerson', 'contactNumber', 'email', 'address', 'notes'];

/** data: output of validateSupplierForm. Returns the new id. */
export async function createSupplier(adapter, actor, data) {
  assertOnline();
  const id = adapter.newId();
  return adapter.runTransaction(async (tx) => {
    // D-051: every supplier gets a code SUP001, SUP002 … used in its batch ids.
    const c = await tx.get('counters', 'supplier');
    const seq = c.exists && Number.isInteger(c.data.next) ? c.data.next : 1;
    tx.set('counters', 'supplier', { next: seq + 1 });
    const doc = { status: 'ACTIVE', code: supplierCode(seq), ...created(adapter, actor) };
    for (const k of SUPPLIER_FIELDS) doc[k] = data[k] || '';
    tx.set('suppliers', id, doc);
    logWrite(tx, adapter, actor, { action: 'SUPPLIER_CREATE', entityType: 'supplier', entityId: id, summary: `Added supplier ${doc.name} (${doc.code})` });
    return id;
  });
}

export async function updateSupplier(adapter, actor, id, data) {
  assertOnline();
  return adapter.runTransaction(async (tx) => {
    const s = await readDoc(tx, 'suppliers', id, 'This supplier no longer exists.');
    const patch = {}, changes = {};
    for (const k of SUPPLIER_FIELDS) {
      const v = data[k] ?? '';
      if (v !== (s[k] ?? '')) { patch[k] = v; if (k !== 'nameLower') changes[k] = { from: s[k] ?? '', to: v }; }
    }
    if (!Object.keys(patch).length) return { changed: false };
    tx.update('suppliers', id, { ...patch, ...stamp(adapter, actor) });
    logWrite(tx, adapter, actor, { action: 'SUPPLIER_UPDATE', entityType: 'supplier', entityId: id, summary: `Edited supplier ${data.name || s.name}`, changes });
    return { changed: true };
  });
}

/** Archive or restore. Archived suppliers keep their history but cannot get new orders. */
export async function setSupplierStatus(adapter, actor, id, status) {
  assertOnline();
  if (status !== 'ACTIVE' && status !== 'ARCHIVED') throw new DomainError('INVALID_STATUS', 'Invalid status.');
  return adapter.runTransaction(async (tx) => {
    const s = await readDoc(tx, 'suppliers', id, 'This supplier no longer exists.');
    if (s.status === status) return;
    tx.update('suppliers', id, { status, ...stamp(adapter, actor) });
    logWrite(tx, adapter, actor, {
      action: status === 'ARCHIVED' ? 'SUPPLIER_ARCHIVE' : 'SUPPLIER_RESTORE', entityType: 'supplier', entityId: id,
      summary: `${status === 'ARCHIVED' ? 'Archived' : 'Restored'} supplier ${s.name}`,
    });
  });
}

/* ------------------------------------------------------------------ restocks (BR-060 … BR-062) */

const linesSummary = (lines, key = 'qtyOrderedH') => lines.map((l) => `${formatQty(l[key], l.unit)} ${l.itemName}`).join(', ');

/** data: output of validateRestockForm. Returns the restock number (RS-YYYY-NNNNN, year of the order date). */
export async function createRestock(adapter, actor, data) {
  assertOnline();
  const year = parseDate(data.orderDate).y;
  return adapter.runTransaction(async (tx) => {
    const counter = await tx.get('counters', `restock-${year}`);
    const supplier = await readDoc(tx, 'suppliers', data.supplierId, 'This supplier no longer exists.');
    if (supplier.status !== 'ACTIVE') throw new DomainError('ARCHIVED', 'Restore this supplier before ordering from it.');
    for (const l of data.lines) {
      const it = await tx.get('items', l.itemId);
      if (!it.exists || it.data.status !== 'ACTIVE') throw new DomainError('ARCHIVED', `${l.itemName} is archived or no longer exists.`);
    }
    const seq = nextSeq(counter.data);
    const id = formatDocNo(RESTOCK_PREFIX, year, seq);
    if ((await tx.get('restocks', id)).exists) throw new DomainError('DUPLICATE_ID', `Restock number ${id} is already used.`);
    tx.set('counters', `restock-${year}`, { next: seq + 1 });
    tx.set('restocks', id, {
      restockNo: id, supplierId: supplier.id, supplierName: supplier.name, orderDate: data.orderDate, expectedDate: data.expectedDate || null,
      status: RS.ORDERED, lines: data.lines.map((l) => ({ ...l, qtyReceivedH: 0 })), receipts: [], totalCostC: restockTotalC(data.lines),
      notes: data.notes || '', cancel: null, closed: null, ...created(adapter, actor),
    });
    logWrite(tx, adapter, actor, {
      action: 'RESTOCK_CREATE', entityType: 'restock', entityId: id,
      summary: `Ordered from ${supplier.name}: ${linesSummary(data.lines)} (${formatMoney(restockTotalC(data.lines))})`,
    });
    return id;
  });
}

/** Edit an open order (BR-061: "owner may edit the order line first"). Received quantities cannot be undercut. */
export async function updateRestock(adapter, actor, id, data) {
  assertOnline();
  return adapter.runTransaction(async (tx) => {
    const r = await readDoc(tx, 'restocks', id, 'This restock no longer exists.');
    if (!isOpenRestock(r)) throw new DomainError('RESTOCK_CLOSED', `This order is ${RESTOCK_STATUS_LABELS[r.status].toLowerCase()} and can no longer be edited.`);
    const supplier = data.supplierId !== r.supplierId ? await readDoc(tx, 'suppliers', data.supplierId, 'This supplier no longer exists.') : null;
    if (supplier && supplier.status !== 'ACTIVE') throw new DomainError('ARCHIVED', 'Restore this supplier before ordering from it.');
    if (supplier && (r.receipts || []).length) throw new DomainError('HAS_RECEIPTS', 'The supplier cannot change after goods were received.');
    const old = new Map(r.lines.map((l) => [l.itemId, l]));
    for (const l of data.lines) {
      const o = old.get(l.itemId);
      if (o && l.qtyOrderedH < (o.qtyReceivedH || 0)) throw new DomainError('BELOW_RECEIVED', `${l.itemName}: already received ${formatQty(o.qtyReceivedH, o.unit)}.`);
      if (!o) { const it = await tx.get('items', l.itemId); if (!it.exists || it.data.status !== 'ACTIVE') throw new DomainError('ARCHIVED', `${l.itemName} is archived or no longer exists.`); }
    }
    for (const o of r.lines) if ((o.qtyReceivedH || 0) > 0 && !data.lines.some((l) => l.itemId === o.itemId)) throw new DomainError('HAS_RECEIPTS', `${o.itemName} was already received and cannot be removed.`);
    const lines = data.lines.map((l) => ({ ...l, qtyReceivedH: old.has(l.itemId) ? (old.get(l.itemId).qtyReceivedH || 0) : 0 }));
    const totalCostC = restockTotalC(lines);
    tx.update('restocks', id, {
      supplierId: supplier ? supplier.id : r.supplierId, supplierName: supplier ? supplier.name : r.supplierName,
      orderDate: data.orderDate, expectedDate: data.expectedDate || null, notes: data.notes || '',
      lines, totalCostC, status: statusFromLines(lines), ...stamp(adapter, actor),
    });
    logWrite(tx, adapter, actor, {
      action: 'RESTOCK_UPDATE', entityType: 'restock', entityId: id,
      summary: `Edited order ${id}: ${linesSummary(lines)} (${formatMoney(totalCostC)})`,
      changes: { totalCostC: { from: r.totalCostC, to: totalCostC } },
    });
  });
}

/**
 * Receive goods (BR-061, BR-062, D-050, D-096). input: { date, batchCode, lines: [{ itemId, qtyH, unitCostC, priceC, updateCost }] }.
 * The delivery becomes ONE batch with the typed code (D-096: required, unique everywhere) shared by its item lines;
 * each line keeps its own cost and cash price. updateCost: also make this cost and price the item's defaults for new stock.
 * input.expenses (D-060, D-062): [{ name, amountC }] — each becomes an expense (category Restock) linked to this delivery.
 * lines[].expenseC (D-065, D-093): the line's own expense (total) — kept on the receipt line only, for the cost per unit;
 * it is not put on the Expenses page.
 * lines[].creditC (D-066): credit price; when it differs from the item's, the item's credit price changes.
 * Returns { status, valueC, batchId, expensesC } (expensesC: what went to the Expenses page; itemExpensesC: the lines' own).
 */
export async function receiveRestock(adapter, actor, id, input) {
  assertOnline();
  const batchId = assertBatchCodeFree(await batchCodesInUse(adapter), input.batchCode);
  const expenseLines = checkExpenseLines(input.expenses || []).map((e) => ({ name: e.name, amountC: e.amountC, expenseId: adapter.newId() }));
  return adapter.runTransaction(async (tx) => {
    const r = await readDoc(tx, 'restocks', id, 'This restock no longer exists.');
    const plan = planReceipt(r, input);
    const raw = {};
    for (const l of plan.receiptLines) {
      const it = await readDoc(tx, 'items', l.itemId, `${l.itemName} no longer exists.`);
      if (it.status !== 'ACTIVE') throw new DomainError('ARCHIVED', `Restore ${it.name} before receiving it.`);
      raw[l.itemId] = it;
    }
    // D-096: re-check the typed code against the items of this delivery inside the transaction.
    for (const it of Object.values(raw)) {
      if ((it.batches || []).some((b) => baseBatchCode(b.id) === batchId)) throw new DomainError('DUPLICATE_BATCH_CODE', `Batch code ${batchId} is already used.`, { field: 'batchCode' });
    }
    // D-055: older stock not in a batch becomes the first batch before this delivery is added.
    const cover = await coverItemsIn(tx, raw, input.date);
    const items = cover.items;

    // ---- writes
    cover.commit();
    const wanted = new Map((input.lines || []).map((l) => [l.itemId, l]));
    const costChanges = {};
    const creditChanges = {};
    const receiptLines = [];
    // D-097: the batch cost is the cost incl. expenses (own expense + share of the other expenses, per unit).
    for (const l of withLandedCosts(plan.receiptLines, expenseLines.reduce((a, e) => a + e.amountC, 0))) {
      const item = items[l.itemId];
      const priceC = Number.isInteger(l.priceC) ? l.priceC : item.priceC;
      const added = addBatch(item, { id: batchId, date: input.date, qtyH: l.qtyH, unitCostC: l.landedC, priceC, source: BATCH_SOURCE.RESTOCK, supplierId: r.supplierId, supplierName: r.supplierName, restockId: id });
      const patch = {};
      if (wanted.get(l.itemId).updateCost && (item.costC !== l.unitCostC || item.priceC !== priceC)) {
        patch.costC = l.unitCostC; patch.priceC = priceC;
        costChanges[item.id] = { name: item.name, from: item.costC, to: l.unitCostC, priceFrom: item.priceC, priceTo: priceC };
      }
      const creditC = checkCreditPrice(wanted.get(l.itemId).creditC, item.name);
      const oldCredit = Number.isInteger(item.installmentPriceC) ? item.installmentPriceC : null;
      if (creditC !== null && creditC !== oldCredit) {
        patch.installmentPriceC = creditC;
        creditChanges[item.id] = { name: item.name, from: oldCredit, to: creditC };
      }
      writeItemMovement(tx, adapter, actor, item, {
        type: MT.RESTOCK_RECEIPT, deltaH: l.qtyH, unitCostC: l.landedC, refType: 'RESTOCK', refId: id, businessDate: input.date, note: `From ${r.supplierName} (batch ${added.id})`,
        batches: added.batches, batchParts: [{ batchId: added.id, qtyH: l.qtyH, unitCostC: l.landedC }], itemPatch: patch,
      });
      receiptLines.push({ ...l, priceC, batchId: added.id });
    }
    for (const e of expenseLines) tx.set('expenses', e.expenseId, restockExpenseDoc(adapter, actor, { restockId: id, batchId, date: input.date, name: e.name, amountC: e.amountC }));
    const receipts = [...(r.receipts || []), { date: input.date, batchId, lines: receiptLines, expenses: expenseLines, by: actor.uid, byName: actor.displayName || '', at: new Date().toISOString() }];
    tx.update('restocks', id, { lines: plan.lines, receipts, status: plan.status, ...(plan.orderDate !== r.orderDate ? { orderDate: plan.orderDate } : {}), ...stamp(adapter, actor) });
    const itemExpenses = receiptLines.filter((l) => l.expenseC);
    const expensesC = expenseLines.reduce((a, e) => a + e.amountC, 0);
    const itemExpensesC = itemExpenses.reduce((a, l) => a + l.expenseC, 0);
    const costText = [
      ...Object.values(costChanges).map((c) => `${c.name} cost ${formatMoney(c.from)} → ${formatMoney(c.to)}` + (c.priceFrom !== c.priceTo ? `, price ${formatMoney(c.priceFrom)} → ${formatMoney(c.priceTo)}` : '')),
      ...Object.values(creditChanges).map((c) => `${c.name} credit price ${c.from === null ? '—' : formatMoney(c.from)} → ${formatMoney(c.to)}`),
    ];
    logWrite(tx, adapter, actor, {
      action: 'RESTOCK_RECEIVE', entityType: 'restock', entityId: id,
      summary: `Received batch ${batchId} on ${id} from ${r.supplierName}: ${linesSummary(receiptLines, 'qtyH')}` + (costText.length ? `; ${costText.join(', ')}` : '')
        + (itemExpenses.length ? `; item expenses ${itemExpenses.map((l) => `${l.itemName} ${formatMoney(l.expenseC)}`).join(', ')}` : '')
        + (expenseLines.length ? `; expenses ${expenseLines.map((e) => `${e.name} ${formatMoney(e.amountC)}`).join(', ')}` : ''),
      changes: { status: { from: r.status, to: plan.status }, batchId, costChanges, creditChanges, expensesC, itemExpensesC },
    });
    return { status: plan.status, valueC: plan.valueC, batchId, expensesC, itemExpensesC };
  });
}

const restockExpenseDoc = (adapter, actor, { restockId, batchId, date, name, amountC }) => ({
  date, category: RESTOCK_EXPENSE_CATEGORY, amountC, note: name, restockId, batchId, status: 'ACTIVE', void: null, ...created(adapter, actor),
});

/**
 * D-063: edit a received delivery — unit cost and cash price per line, and its expense lines. Quantities never change.
 * input: { lines: [{ itemId, unitCostC, priceC, expenseC?, creditC? }], expenses: [{ name, amountC, expenseId? }] }.
 * expenseC (D-065, D-093) changes the line's own expense on the receipt only; creditC (D-066) changes the item's credit price.
 * A new unit cost changes the batch still in stock and the cost recorded on ACTIVE sale lines that took stock from that
 * batch (their profit changes). A new price changes the batch still in stock. Linked expenses are updated in place;
 * removed lines are voided; new lines are created (D-062). Returns { changed, salesUpdated }.
 * D-092: input.date corrects the received date: the batch moves to its place (oldest first) in each item, the linked
 * expenses (the delivery's "other expenses" lines) get the new date, and the order date moves back when the new date is before it. Stock movements are
 * immutable (BR-011) and keep the date they were written with; the activity log records the correction.
 */
export async function editReceipt(adapter, actor, id, batchId, input) {
  assertOnline();
  // D-096: a new batch code renames the delivery's batch everywhere first (own transaction), then the rest is edited.
  let renamed = null;
  if (input.batchCode !== undefined && normalizeBatchCode(input.batchCode) !== baseBatchCode(batchId)) {
    renamed = await renameBatch(adapter, actor, batchId, input.batchCode);
    batchId = renamed.to;
  }
  const r = await editReceiptFields(adapter, actor, id, batchId, input);
  return renamed ? { ...r, changed: true, batchId, renamed: true, salesRenamed: renamed.salesUpdated } : r;
}

async function editReceiptFields(adapter, actor, id, batchId, input, opts = {}) {
  const newIds = (input.expenses || []).map(() => adapter.newId());
  // Firestore transactions cannot query: find candidate sales first, re-read them inside the transaction.
  const pre = await adapter.get('restocks', id);
  const pr = pre && (pre.receipts || []).find((x) => x.batchId === batchId);
  // Not filtered by date: a sale can be dated before the delivery's received date (back-dated sale, or the delivery's
  // date edited later, D-092) and still have taken stock from its batch.
  const candidates = pr ? (await adapter.query('sales', {}))
    .filter((s) => s.status === 'ACTIVE' && (s.lines || []).some((l) => (l.batches || []).some((b) => b.batchId === batchId))).map((s) => s.id) : [];
  return adapter.runTransaction(async (tx) => {
    const r = await readDoc(tx, 'restocks', id, 'This restock no longer exists.');
    if (r.status === RS.CANCELLED) throw new DomainError('RESTOCK_CLOSED', 'This order is cancelled.');
    const plan = planReceiptEdit(r, batchId, input);
    // D-097: the batch cost is the cost incl. expenses, so a new unit cost or expense changes it.
    const costChanged = new Map(plan.costChanges.map((c) => [c.itemId, c]));
    const priceChanged = new Map(plan.changes.filter((c) => c.priceFrom !== c.priceTo).map((c) => [c.itemId, c]));
    const items = {};
    for (const c of [...plan.costChanges, ...priceChanged.values()]) {
      if (!items[c.itemId]) items[c.itemId] = await readDoc(tx, 'items', c.itemId, `${c.itemName} no longer exists.`);
    }
    if (plan.dateChange) {
      for (const l of plan.receipt.lines) {
        if (items[l.itemId]) continue;
        const d = await tx.get('items', l.itemId);
        if (d.exists) items[l.itemId] = { id: l.itemId, ...d.data };
      }
    }
    const creditChanges = [];
    for (const l of input.lines || []) {
      const rl = plan.receipt.lines.find((x) => x.itemId === l.itemId);
      if (!rl) continue;
      const to = checkCreditPrice(l.creditC, rl.itemName);
      if (to === null) continue;
      const it = items[l.itemId] || await readDoc(tx, 'items', l.itemId, `${rl.itemName} no longer exists.`);
      items[l.itemId] = it;
      const from = Number.isInteger(it.installmentPriceC) ? it.installmentPriceC : null;
      if (from !== to) creditChanges.push({ itemId: l.itemId, itemName: rl.itemName, from, to });
    }
    const sales = [];
    if (costChanged.size) {
      for (const sid of candidates) { const d = await tx.get('sales', sid); if (d.exists && d.data.status === 'ACTIVE') sales.push({ id: sid, ...d.data }); }
    }
    const linked = {};
    const ie = plan.itemExpenseChanges;
    for (const e of [...plan.expenseOps.update.map((u) => u.from), ...plan.expenseOps.void]) {
      if (!e.expenseId) continue;
      const d = await tx.get('expenses', e.expenseId);
      if (d.exists) linked[e.expenseId] = { id: e.expenseId, ...d.data };
    }
    // D-092: every expense still linked to this delivery follows its date. D-093: the items' own expenses saved on the
    // Expenses page before D-093 are left as they are.
    const dated = plan.dateChange ? [...new Set((plan.receipt.expenses || []).map((e) => e.expenseId).filter(Boolean))] : [];
    for (const eid of dated) {
      if (linked[eid]) continue;
      const d = await tx.get('expenses', eid);
      if (d.exists) linked[eid] = { id: eid, ...d.data };
    }
    const nothing = !plan.dateChange && !plan.changes.length && !plan.expenseOps.create.length && !plan.expenseOps.update.length && !plan.expenseOps.void.length
      && !ie.length && !creditChanges.length && !plan.costChanges.length && !plan.landedMissing;
    if (nothing) return { changed: false, salesUpdated: 0 };

    // ---- writes
    const itemPatches = {};
    for (const iid of new Set([...costChanged.keys(), ...priceChanged.keys()])) {
      const item = items[iid];
      const c = costChanged.get(iid), p = priceChanged.get(iid);
      if (batchesOf(item).some((b) => b.id === batchId)) {
        itemPatches[item.id] = { batches: batchesOf(item).map((b) => (b.id === batchId ? { ...b, ...(c ? { unitCostC: c.costTo } : {}), ...(p ? { priceC: p.priceTo } : {}) } : b)) };
      }
    }
    if (plan.dateChange) {
      for (const l of plan.receipt.lines) {
        const item = items[l.itemId];
        if (!item) continue;
        const cur = itemPatches[item.id] ? itemPatches[item.id].batches : batchesOf(item);
        const bid = l.batchId || batchId;
        if (!cur.some((b) => b.id === bid)) continue;
        itemPatches[item.id] = { ...(itemPatches[item.id] || {}), batches: redateBatch({ ...item, batches: cur }, bid, plan.dateChange.to) };
      }
    }
    for (const c of creditChanges) itemPatches[c.itemId] = { ...(itemPatches[c.itemId] || {}), installmentPriceC: c.to };
    for (const [iid, patch] of Object.entries(itemPatches)) tx.update('items', iid, { ...patch, ...stamp(adapter, actor) });
    // D-065/D-093: the lines' own expenses live on the receipt lines only (plan.receipt.lines).
    const receiptLines = plan.receipt.lines.map((l) => ({ ...l }));
    const expPatch = {};
    const patchExp = (eid, patch) => { expPatch[eid] = { ...(expPatch[eid] || {}), ...patch }; };
    let salesUpdated = 0;
    for (const s of sales) {
      let touched = false;
      const lines = s.lines.map((l) => {
        const c = costChanged.get(l.itemId);
        if (!c || !(l.batches || []).some((b) => b.batchId === batchId)) return l;
        touched = true;
        const batches = l.batches.map((b) => (b.batchId === batchId ? { ...b, unitCostC: c.costTo } : b));
        return { ...l, batches, unitCostC: avgUnitCostC(batches), costC: takenCostC(batches) };
      });
      if (!touched) continue;
      salesUpdated++;
      tx.update('sales', s.id, { lines, costC: lines.reduce((a, l) => a + lineCostOf(l), 0), ...stamp(adapter, actor) });
    }
    const expenses = [];
    let k = 0;
    for (const e of plan.expenses) {
      if (e.expenseId) { expenses.push(e); continue; }
      const eid = newIds[k++] || adapter.newId();
      tx.set('expenses', eid, restockExpenseDoc(adapter, actor, { restockId: id, batchId, date: plan.receipt.date, name: e.name, amountC: e.amountC }));
      expenses.push({ ...e, expenseId: eid });
    }
    for (const u of plan.expenseOps.update) {
      const cur = linked[u.expenseId];
      if (cur && cur.status === 'ACTIVE') patchExp(u.expenseId, { amountC: u.to.amountC, note: u.to.name });
    }
    const voided = new Set();
    for (const v of plan.expenseOps.void) {
      const cur = v.expenseId && linked[v.expenseId];
      if (cur && cur.status === 'ACTIVE') { voided.add(v.expenseId); tx.update('expenses', v.expenseId, { status: 'VOIDED', void: { reason: `Removed from restock ${id} (${batchId})`, at: new Date().toISOString(), by: actor.uid }, ...stamp(adapter, actor) }); }
    }
    for (const eid of dated) {
      const cur = linked[eid];
      if (cur && cur.status === 'ACTIVE' && !voided.has(eid) && cur.date !== plan.dateChange.to) patchExp(eid, { date: plan.dateChange.to });
    }
    for (const [eid, patch] of Object.entries(expPatch)) tx.update('expenses', eid, { ...patch, ...stamp(adapter, actor) });
    const stampEdit = opts.recost ? {} : { edited: { at: new Date().toISOString(), by: actor.uid, byName: actor.displayName || '' } };
    const receipts = r.receipts.map((x, i) => (i === plan.index ? { ...plan.receipt, lines: receiptLines, expenses, ...stampEdit } : x));
    tx.update('restocks', id, { receipts, ...(plan.orderDate !== r.orderDate ? { orderDate: plan.orderDate } : {}), ...stamp(adapter, actor) });

    const parts = [
      ...(plan.dateChange ? [`received date ${plan.dateChange.from} → ${plan.dateChange.to}` + (plan.orderDate !== r.orderDate ? ` (order date ${r.orderDate} → ${plan.orderDate})` : '')] : []),
      ...plan.changes.map((c) => `${c.itemName}` + (c.costFrom !== c.costTo ? ` cost ${formatMoney(c.costFrom)} → ${formatMoney(c.costTo)}` : '') + (c.priceFrom !== c.priceTo ? ` price ${formatMoney(c.priceFrom)} → ${formatMoney(c.priceTo)}` : '')),
      ...plan.expenseOps.create.map((e) => `added ${e.name} ${formatMoney(e.amountC)}`),
      ...plan.expenseOps.update.map((u) => `${u.from.name} ${formatMoney(u.from.amountC)} → ${u.to.name !== u.from.name ? `${u.to.name} ` : ''}${formatMoney(u.to.amountC)}`),
      ...plan.expenseOps.void.map((e) => `removed ${e.name} ${formatMoney(e.amountC)}`),
      ...ie.map((c) => (!c.from ? `added ${c.itemName} expense ${formatMoney(c.to)}` : !c.to ? `removed ${c.itemName} expense ${formatMoney(c.from)}` : `${c.itemName} expense ${formatMoney(c.from)} → ${formatMoney(c.to)}`)),
      ...creditChanges.map((c) => `${c.itemName} credit price ${c.from === null ? '—' : formatMoney(c.from)} → ${formatMoney(c.to)}`),
    ];
    const costParts = plan.costChanges.map((c) => `${c.itemName} batch cost ${formatMoney(c.costFrom)} → ${formatMoney(c.costTo)}`);
    if (opts.recost) {
      logWrite(tx, adapter, actor, {
        action: 'RESTOCK_RECOST', entityType: 'restock', entityId: id,
        summary: `Batch cost of delivery ${batchId} of ${id} now includes its expenses` + (costParts.length ? `: ${costParts.join('; ')}` : ' (no change)') + (salesUpdated ? ` (cost updated on ${salesUpdated} sale${salesUpdated === 1 ? '' : 's'})` : ''),
        changes: { batchId, costChanges: plan.costChanges, salesUpdated },
      });
      return { changed: true, salesUpdated };
    }
    parts.push(...costParts);
    logWrite(tx, adapter, actor, {
      action: 'RESTOCK_RECEIPT_EDIT', entityType: 'restock', entityId: id,
      summary: `Edited delivery ${batchId} of ${id}: ${parts.join('; ')}` + (salesUpdated ? ` (cost updated on ${salesUpdated} sale${salesUpdated === 1 ? '' : 's'})` : ''),
      changes: { batchId, ...(plan.dateChange ? { date: plan.dateChange } : {}), ...(plan.orderDate !== r.orderDate ? { orderDate: { from: r.orderDate, to: plan.orderDate } } : {}), lines: plan.changes, costChanges: plan.costChanges, expenses: { created: plan.expenseOps.create, updated: plan.expenseOps.update, voided: plan.expenseOps.void }, itemExpenses: ie, creditChanges, salesUpdated },
    });
    return { changed: true, salesUpdated };
  });
}

/**
 * D-097: deliveries received before D-097 kept the supplier price as the batch cost. Recalculate each one once so its
 * batch (stock still on hand) and the ACTIVE sale lines taken from it carry the cost incl. expenses. Run when the
 * restock list loads online (users who may edit restocks). Returns the number of deliveries updated.
 */
export async function ensureLandedCosts(adapter, actor) {
  assertOnline();
  const restocks = (await adapter.query('restocks', {})).filter(restockNeedsLanded);
  let n = 0;
  for (const r of restocks) {
    for (const rc of (r.receipts || []).filter(receiptNeedsLanded)) {
      const input = { lines: rc.lines.map((l) => ({ itemId: l.itemId, unitCostC: l.unitCostC, priceC: l.priceC })), expenses: rc.expenses || [] };
      try {
        const res = await editReceiptFields(adapter, actor, r.id, rc.batchId, input, { recost: true });
        if (res.changed) n++;
      } catch (e) { /* a delivery that cannot be recalculated (e.g. very old data) is left as it is */ }
    }
  }
  await syncEarlySaleCosts(adapter, actor);
  return n;
}

/**
 * Repair (KI-052): before 0.18.1 a delivery edit (and the D-097 back-fill) only updated sales dated on or after the
 * delivery's received date, so ACTIVE sales dated earlier that took stock from the batch kept the old cost. Give each
 * such sale line the delivery's cost incl. expenses (`landedC`). Idempotent; returns the number of sales updated.
 */
export async function syncEarlySaleCosts(adapter, actor) {
  assertOnline();
  const want = new Map(); // `${batchId}|${itemId}` → { cost, date, restockId }
  for (const r of await adapter.query('restocks', {})) {
    if (r.status === RS.CANCELLED) continue;
    for (const rc of r.receipts || []) {
      if (!rc.batchId) continue;
      for (const l of rc.lines || []) if (Number.isInteger(l.landedC)) want.set(`${rc.batchId}|${l.itemId}`, { cost: l.landedC, date: rc.date, restockId: r.id, batchId: rc.batchId });
    }
  }
  if (!want.size) return 0;
  const stale = (s) => s.status === 'ACTIVE' && (s.lines || []).some((l) => (l.batches || []).some((b) => {
    const w = want.get(`${b.batchId}|${l.itemId}`);
    return w && s.saleDate < w.date && b.unitCostC !== w.cost;
  }));
  const todo = (await adapter.query('sales', {})).filter(stale).map((s) => s.id);
  let n = 0;
  for (const sid of todo) {
    const done = await adapter.runTransaction(async (tx) => {
      const d = await tx.get('sales', sid);
      if (!d.exists) return false;
      const s = { id: sid, ...d.data };
      if (!stale(s)) return false;
      const fixed = [];
      const lines = s.lines.map((l) => {
        let touched = false;
        const batches = (l.batches || []).map((b) => {
          const w = want.get(`${b.batchId}|${l.itemId}`);
          if (!w || !(s.saleDate < w.date) || b.unitCostC === w.cost) return b;
          touched = true;
          fixed.push(`${l.itemName || l.itemId} batch ${b.batchId} cost ${formatMoney(b.unitCostC)} → ${formatMoney(w.cost)}`);
          return { ...b, unitCostC: w.cost };
        });
        return touched ? { ...l, batches, unitCostC: avgUnitCostC(batches), costC: takenCostC(batches) } : l;
      });
      tx.update('sales', sid, { lines, costC: lines.reduce((a, l) => a + lineCostOf(l), 0), ...stamp(adapter, actor) });
      logWrite(tx, adapter, actor, {
        action: 'RESTOCK_RECOST', entityType: 'sale', entityId: sid,
        summary: `Cost of sale ${s.saleNo || sid} updated to its batch's cost incl. expenses: ${fixed.join('; ')}`,
        changes: { fixed },
      });
      return true;
    });
    if (done) n++;
  }
  return n;
}

/** D-051: give a code to every supplier made before codes existed (oldest first). Run when the supplier list loads online. */
export async function ensureSupplierCodes(adapter, actor) {
  assertOnline();
  const all = await adapter.query('suppliers', {});
  const todo = all.filter((s) => !s.code).sort((a, b) => String(a.createdAt?.seconds ?? a.createdAt ?? '').localeCompare(String(b.createdAt?.seconds ?? b.createdAt ?? '')) || a.id.localeCompare(b.id));
  if (!todo.length) return { changed: 0 };
  return adapter.runTransaction(async (tx) => {
    const c = await tx.get('counters', 'supplier');
    const fresh = [];
    for (const s of todo) { const d = await tx.get('suppliers', s.id); if (d.exists && !d.data.code) fresh.push({ id: s.id, ...d.data }); }
    let seq = c.exists && Number.isInteger(c.data.next) ? c.data.next : 1;
    if (!fresh.length) return { changed: 0 };
    for (const s of fresh) tx.update('suppliers', s.id, { code: supplierCode(seq++) });
    tx.set('counters', 'supplier', { next: seq });
    logWrite(tx, adapter, actor, { action: 'SUPPLIER_CODES', entityType: 'supplier', entityId: fresh[0].id, summary: `Gave supplier codes to ${fresh.length} supplier(s)` });
    return { changed: fresh.length };
  });
}

/** BR-060: cancel only while nothing has been received. */
export async function cancelRestock(adapter, actor, id, reason) {
  assertOnline();
  const why = String(reason || '').trim();
  if (!why) throw new DomainError('REASON_REQUIRED', 'Enter the reason for cancelling.');
  return adapter.runTransaction(async (tx) => {
    const r = await readDoc(tx, 'restocks', id, 'This restock no longer exists.');
    if (r.status !== RS.ORDERED || (r.receipts || []).length) throw new DomainError('HAS_RECEIPTS', 'Only orders with nothing received can be cancelled. Close the order instead.');
    tx.update('restocks', id, { status: RS.CANCELLED, cancel: { reason: why, at: new Date().toISOString(), by: actor.uid }, ...stamp(adapter, actor) });
    logWrite(tx, adapter, actor, { action: 'RESTOCK_CANCEL', entityType: 'restock', entityId: id, summary: `Cancelled order ${id} from ${r.supplierName}: ${why}` });
  });
}

/** D-038: close a partially received order when the rest will not arrive. Status becomes RECEIVED; nothing else changes. */
export async function closeRestock(adapter, actor, id, reason) {
  assertOnline();
  const why = String(reason || '').trim();
  if (!why) throw new DomainError('REASON_REQUIRED', 'Enter the reason for closing.');
  return adapter.runTransaction(async (tx) => {
    const r = await readDoc(tx, 'restocks', id, 'This restock no longer exists.');
    if (r.status !== RS.PARTIALLY_RECEIVED) throw new DomainError('NOT_PARTIAL', 'Only partially received orders can be closed.');
    const short = r.lines.filter((l) => remainingH(l) > 0);
    tx.update('restocks', id, { status: RS.RECEIVED, closed: { reason: why, at: new Date().toISOString(), by: actor.uid, short: short.map((l) => ({ itemId: l.itemId, qtyH: remainingH(l) })) }, ...stamp(adapter, actor) });
    logWrite(tx, adapter, actor, {
      action: 'RESTOCK_CLOSE', entityType: 'restock', entityId: id,
      summary: `Closed order ${id} short (not delivered: ${short.map((l) => `${formatQty(remainingH(l), l.unit)} ${l.itemName}`).join(', ')}): ${why}`,
    });
  });
}

/* ------------------------------------------------------------------ expenses (BR-063) */

/** data: output of validateExpenseForm. Returns the new id. */
export async function createExpense(adapter, actor, data) {
  assertOnline();
  const id = adapter.newId();
  return adapter.runTransaction(async (tx) => {
    tx.set('expenses', id, { date: data.date, category: data.category, amountC: data.amountC, note: data.note || '', status: 'ACTIVE', void: null, ...created(adapter, actor) });
    logWrite(tx, adapter, actor, { action: 'EXPENSE_CREATE', entityType: 'expense', entityId: id, summary: `Expense ${data.category} ${formatMoney(data.amountC)} on ${data.date}${data.note ? ` (${data.note})` : ''}` });
    return id;
  });
}

/** Expenses are corrected by voiding, never deleted (BR-063). */
export async function voidExpense(adapter, actor, id, reason) {
  assertOnline();
  const why = String(reason || '').trim();
  if (!why) throw new DomainError('REASON_REQUIRED', 'Enter the reason for voiding.');
  return adapter.runTransaction(async (tx) => {
    const e = await readDoc(tx, 'expenses', id, 'This expense no longer exists.');
    if (isRestockExpense(e)) throw new DomainError('RESTOCK_EXPENSE', `This expense belongs to restock ${e.restockId}. Change it there.`);
    if (e.status !== 'ACTIVE') throw new DomainError('ALREADY_VOIDED', 'This expense is already voided.');
    tx.update('expenses', id, { status: 'VOIDED', void: { reason: why, at: new Date().toISOString(), by: actor.uid }, ...stamp(adapter, actor) });
    logWrite(tx, adapter, actor, { action: 'EXPENSE_VOID', entityType: 'expense', entityId: id, summary: `Voided expense ${e.category} ${formatMoney(e.amountC)} of ${e.date}: ${why}` });
  });
}
