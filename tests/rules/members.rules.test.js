/*
 * Phase 18 rules tests (Firestore emulator): members and per-page permissions (D-075 … D-081).
 * The real services run as a member through the Firestore adapter, so the rules see the app's own writes.
 * `npm run test:rules`.
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { wrapFirestore } from '../../src/data/firestoreAdapter.js';
import { normalizePermissions, fullPermissions } from '../../src/domain/permissions.js';
import { validateItemForm } from '../../src/domain/inventory.js';
import { validateCustomerForm } from '../../src/domain/customers.js';
import { validateSupplierForm, validateRestockForm, validateExpenseForm } from '../../src/domain/purchasing.js';
import { validateEventForm } from '../../src/domain/calendar.js';
import { createItem, updateItem, adjustStock, ensureBatches, updateBatch } from '../../src/data/inventoryService.js';
import { createCustomer, updateCustomer, setCustomerStatus, ensureWalkIn } from '../../src/data/customerService.js';
import { createSale, cancelSale, updateFulfillment } from '../../src/data/salesService.js';
import { recordPayment, voidPayment } from '../../src/data/paymentService.js';
import { createSupplier, createRestock, receiveRestock, cancelRestock, createExpense, voidExpense, editReceipt } from '../../src/data/purchasingService.js';
import { createEvent, updateEvent, deleteEvent } from '../../src/data/calendarService.js';
import { saveSalesSettings } from '../../src/data/settingsRepo.js';
import { DEFAULT_SALES_SETTINGS } from '../../src/domain/sales.js';
let batchCodeSeq = 0;
const nextBatchCode = () => `B-${String(++batchCodeSeq).padStart(4, '0')}`; // D-096: batch codes are typed
/** D-094: SKUs are typed by hand; tests derive a unique one from the item name. */
const skuFor = (o = {}) => String(o.name || 'Dinorado 50kg Sack').toUpperCase().replace(/[^A-Z0-9]+/g, '-');

let env;
const OWNER = { uid: 'owner1', email: 'owner@example.com' };
const M = { uid: 'member1', email: 'cashier.x@members.rj-ims.example.com' };
const STRANGER = { uid: 'stranger', email: 'stranger@example.com' };
const ownerActor = { uid: OWNER.uid, displayName: 'Owner' };
const mActor = { uid: M.uid, displayName: 'Cashier' };
const dbAs = (u) => env.authenticatedContext(u.uid, { email: u.email }).firestore();
const adapterAs = (u) => wrapFirestore(dbAs(u), firebase.firestore.FieldValue);
const D = '2026-11-12';
const TODAY = '2026-11-25';
/** The write must fail because the rules refused it (not for another reason). */
const denied = (p) => assert.rejects(p, (e) => /permission/i.test(`${e.code || ''} ${e.message || ''} ${e.cause ? e.cause.code : ''}`));
const staff = (perms, o = {}) => ({ username: 'cashier', displayName: 'Cashier', role: 'staff', active: true, permissions: normalizePermissions(perms), preferences: null, ...o });

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-rj-ims', firestore: { rules: fs.readFileSync('firebase/firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 } });
});
after(async () => { await env.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('settings/bootstrap').set({ ownerUid: OWNER.uid });
    await db.doc(`users/${OWNER.uid}`).set({ username: 'rjbugasan', displayName: 'Owner', role: 'owner', active: true, preferences: null });
    await db.doc('usernames/rjbugasan').set({ email: OWNER.email, uid: OWNER.uid });
  });
});
async function seedMember(perms, o = {}) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`users/${M.uid}`).set(staff(perms, o));
    await ctx.firestore().doc('usernames/cashier').set({ email: M.email, uid: M.uid });
  });
}
async function ownerData() {
  const a = adapterAs(OWNER);
  const itemId = await createItem(a, ownerActor, validateItemForm({ openingBatchCode: 'OB-' + ('DINORADO-50KG-SACK'), sku: 'DINORADO-50KG-SACK', name: 'Dinorado 50kg Sack', unit: 'SACK', sackWeightKg: '50', priceC: '2500', costC: '2200', minStock: '', openingQty: '10', openingDate: D }).data);
  const custId = await createCustomer(a, ownerActor, validateCustomerForm({ name: 'Aling Nena', type: 'Store', contactNumber: '0917 123 4567' }).data);
  await ensureWalkIn(a, ownerActor);
  return { itemId, custId };
}
const sale = (o) => ({ saleDate: D, customerId: 'WALK_IN', discount: { type: 'NONE' }, terms: 'FULL', method: 'CASH', ...o });

// ---- Managing members
test('admin adds a member (user + username in one batch); nobody can create another owner', async () => {
  const db = dbAs(OWNER);
  const b = db.batch();
  b.set(db.doc('users/new1'), staff({ sales: { view: true } }, { username: 'helper' }));
  b.set(db.doc('usernames/helper'), { email: 'helper.y@members.rj-ims.example.com', uid: 'new1' });
  await assertSucceeds(b.commit());
  await assertFails(db.doc('users/new2').set({ ...staff({}), role: 'owner' }));
  await assertFails(db.doc('users/new3').set({ ...staff({}), extra: 1 }));
  // a username must point to a staff login with the same name
  await assertFails(db.doc('usernames/other').set({ email: 'o@x.com', uid: 'new1' }));
  // the admin's own username can never be moved to a member
  await assertFails(db.doc('usernames/rjbugasan').set({ email: 'helper.y@members.rj-ims.example.com', uid: 'new1' }));
});

test('members cannot manage members or change their own permissions or role', async () => {
  await seedMember({ sales: { view: true } });
  const db = dbAs(M);
  await assertFails(db.doc('users/x').set(staff({}, { username: 'xx' })));
  await assertFails(db.doc(`users/${M.uid}`).update({ permissions: fullPermissions() }));
  await assertFails(db.doc(`users/${M.uid}`).update({ role: 'owner' }));
  await assertFails(db.doc(`users/${OWNER.uid}`).get());
  await assertFails(db.collection('users').where('role', '==', 'staff').get());
  await assertSucceeds(db.doc(`users/${M.uid}`).get());
  await assertSucceeds(db.doc(`users/${M.uid}`).update({ preferences: { theme: 'dark' } }));
  // strangers (an Auth account with no profile, e.g. from open sign-up, KI-010) get nothing
  await assertFails(dbAs(STRANGER).doc('settings/general').get());
  await assertFails(dbAs(STRANGER).doc(`users/${STRANGER.uid}`).set(staff({}, { username: 'stranger' })));
});

test('admin edits a member, sets a new password (new login) and deletes; deleted stays deleted', async () => {
  await seedMember({ sales: { view: true } });
  const db = dbAs(OWNER);
  await assertSucceeds(db.doc(`users/${M.uid}`).update({ displayName: 'Cashier Ana', permissions: normalizePermissions({ sales: { add: true } }), active: true }));
  await assertFails(db.doc(`users/${M.uid}`).update({ username: 'renamed' }));
  await assertSucceeds(db.collection('users').where('role', '==', 'staff').get());
  // Set password: copy to the new login, switch off the old one, repoint the username
  const b = db.batch();
  b.set(db.doc('users/member2'), staff({ sales: { add: true } }));
  b.update(db.doc(`users/${M.uid}`), { active: false, supersededBy: 'member2' });
  b.set(db.doc('usernames/cashier'), { email: 'cashier.z@members.rj-ims.example.com', uid: 'member2' });
  await assertSucceeds(b.commit());
  // the old login is now locked out
  await assertFails(dbAs(M).doc('settings/general').get());
  // Delete
  const d = db.batch();
  d.update(db.doc('users/member2'), { active: false, deleted: true });
  d.set(db.doc('usernames/cashier'), { uid: 'member2', deleted: true });
  await assertSucceeds(d.commit());
  await assertFails(db.doc('users/member2').update({ active: true, deleted: false }));
  await assertFails(db.doc('usernames/cashier').set({ email: 'again@x.com', uid: 'member2' }));
  await assertFails(db.doc('usernames/cashier').delete());
});

// ---- Permissions on business data
test('Sales add: a member can sell (stock, counters, payment, customer summary) but not cancel or change items', async () => {
  const { itemId, custId } = await ownerData();
  await seedMember({ sales: { add: true } });
  const a = adapterAs(M);
  const r = await createSale(a, mActor, sale({ customerId: custId, lines: [{ itemId, qtyH: 100, unitPriceC: 250000 }], terms: 'OPEN_BALANCE' }), undefined, TODAY);
  await createSale(a, mActor, sale({ lines: [{ itemId, qtyH: 100, unitPriceC: 250000 }] }), undefined, TODAY);
  assert.equal((await a.get('items', itemId)).qtyH, 800);
  await denied(cancelSale(a, mActor, r.saleId, 'x'));
  await denied(updateFulfillment(a, mActor, r.saleId, { fulfillment: 'DELIVERED', deliveryDate: D, notes: '' }));
  await denied(recordPayment(a, mActor, { saleId: r.saleId, date: TODAY, amountC: 1000, method: 'CASH' }, TODAY));
  await denied(updateItem(a, mActor, itemId, validateItemForm({ openingBatchCode: 'OB-' + ('RENAMED'), sku: 'RENAMED', name: 'Renamed', unit: 'SACK', sackWeightKg: '50', priceC: '2500', costC: '2200', minStock: '', openingQty: '' }).data));
  await denied(adjustStock(a, mActor, { itemId, direction: 'OUT', qtyH: 100, reason: 'Spillage', note: '', date: D }));
  await assertFails(dbAs(M).doc(`items/${itemId}`).update({ name: 'x', nameLower: 'x' }));
});

test('Sales edit/delete and payments add/delete each unlock their own action', async () => {
  const { itemId, custId } = await ownerData();
  const r = await createSale(adapterAs(OWNER), ownerActor, sale({ customerId: custId, lines: [{ itemId, qtyH: 100, unitPriceC: 250000 }], terms: 'OPEN_BALANCE' }), undefined, TODAY);
  await seedMember({ sales: { edit: true }, payments: { add: true } });
  const a = adapterAs(M);
  await updateFulfillment(a, mActor, r.saleId, { fulfillment: 'DELIVERED', deliveryDate: D, notes: 'ok' });
  const p = await recordPayment(a, mActor, { saleId: r.saleId, date: TODAY, amountC: 100000, method: 'CASH' }, TODAY);
  await denied(voidPayment(a, mActor, p.paymentId, 'Wrong'));
  await denied(cancelSale(a, mActor, r.saleId, 'Wrong'));
  await seedMember({ sales: { delete: true }, payments: { delete: true } });
  await voidPayment(a, mActor, p.paymentId, 'Wrong');
  await cancelSale(a, mActor, r.saleId, 'Wrong');
  assert.equal((await a.get('items', itemId)).qtyH, 1000);
});

test('Items: view only cannot write; add / edit / delete map to create / edit / archive', async () => {
  const { itemId } = await ownerData();
  await seedMember({ items: { view: true } });
  const a = adapterAs(M);
  const form = (o) => validateItemForm({ openingBatchCode: 'OB-' + (skuFor({ name: 'Jasmine 25kg', ...o })), sku: skuFor({ name: 'Jasmine 25kg', ...o }), name: 'Jasmine 25kg', unit: 'SACK', sackWeightKg: '25', priceC: '1500', costC: '1300', minStock: '', openingQty: '2', openingDate: D, ...o }).data;
  await denied(createItem(a, mActor, form()));
  await assertSucceeds(dbAs(M).doc(`items/${itemId}`).get());
  // first batches are filled in by whoever opens the list (allowed for any active user); SKUs are not (D-094)
  await ensureBatches(a, mActor, D);
  await assertFails(dbAs(M).doc(`items/${itemId}`).update({ sku: 'HACK-1' }));
  await seedMember({ items: { add: true } });
  await createItem(a, mActor, form());
  await assertFails(dbAs(M).doc(`items/${itemId}`).update({ status: 'ARCHIVED' }));
  await seedMember({ items: { edit: true } });
  await adjustStock(a, mActor, { itemId, direction: 'OUT', qtyH: 100, reason: 'Spillage', note: '', date: D });
  await assertFails(dbAs(M).doc(`items/${itemId}`).update({ status: 'ARCHIVED' }));
  await seedMember({ items: { delete: true } });
  await assertSucceeds(dbAs(M).doc(`items/${itemId}`).update({ status: 'ARCHIVED' }));
});

test('Customers: add, edit and archive are separate', async () => {
  const { custId } = await ownerData();
  const form = validateCustomerForm({ name: 'Mang Jose', type: 'Household', contactNumber: '0917 000 0000' }).data;
  await seedMember({ customers: { view: true } });
  const a = adapterAs(M);
  await denied(createCustomer(a, mActor, form));
  await seedMember({ customers: { add: true } });
  await createCustomer(a, mActor, form);
  await denied(updateCustomer(a, mActor, custId, { ...form, name: 'Aling Nena Cruz' }));
  await denied(setCustomerStatus(a, mActor, custId, 'ARCHIVED'));
  await seedMember({ customers: { edit: true } });
  await updateCustomer(a, mActor, custId, validateCustomerForm({ name: 'Aling Nena Cruz', type: 'Store', contactNumber: '0917 123 4567' }).data);
  await denied(setCustomerStatus(a, mActor, custId, 'ARCHIVED'));
  await seedMember({ customers: { delete: true } });
  await setCustomerStatus(a, mActor, custId, 'ARCHIVED');
});

test('Restocks, suppliers and expenses follow their own permissions', async () => {
  const { itemId } = await ownerData();
  const supId = await createSupplier(adapterAs(OWNER), ownerActor, validateSupplierForm({ name: 'Golden Grains' }).data);
  const items = { [itemId]: { id: itemId, ...(await adapterAs(OWNER).get('items', itemId)) } };
  const order = validateRestockForm({ supplierId: supId, orderDate: D, expectedDate: '', notes: '', lines: [{ itemId, qty: '5', unitCost: '2200' }] }, items).data;
  await seedMember({ restocks: { add: true }, suppliers: { view: true }, expenses: { add: true } });
  const a = adapterAs(M);
  await denied(createSupplier(a, mActor, validateSupplierForm({ name: 'Other' }).data));
  const id = await createRestock(a, mActor, order);
  await denied(receiveRestock(a, mActor, id, { batchCode: nextBatchCode(), date: D, lines: [{ itemId, qtyH: 200, unitCostC: 220000 }] }));
  await denied(cancelRestock(a, mActor, id, 'x'));
  const ex = await createExpense(a, mActor, validateExpenseForm({ date: D, category: 'Rent', amount: '5000' }).data);
  await denied(voidExpense(a, mActor, ex, 'Twice'));
  await seedMember({ restocks: { edit: true, delete: true }, expenses: { delete: true } });
  await receiveRestock(a, mActor, id, { batchCode: nextBatchCode(), date: D, lines: [{ itemId, qtyH: 200, unitCostC: 220000 }], expenses: [{ name: 'Trucking', amountC: 50000 }] });
  assert.equal((await a.get('items', itemId)).qtyH, 1200);
  await voidExpense(a, mActor, ex, 'Twice');
  const id2 = await createRestock(adapterAs(OWNER), ownerActor, order);
  await cancelRestock(a, mActor, id2, 'Mistake');
});

test('Calendar, business settings and the activity log', async () => {
  await seedMember({ calendar: { add: true }, settings: { view: true } });
  const a = adapterAs(M);
  const id = await createEvent(a, mActor, validateEventForm({ title: 'Pay rent', date: '2026-11-30', time: '' }).data);
  await denied(updateEvent(a, mActor, id, validateEventForm({ title: 'Pay rent', date: '2026-12-01', time: '' }).data));
  await denied(deleteEvent(a, mActor, id));
  await denied(saveSalesSettings(a, DEFAULT_SALES_SETTINGS, M.uid));
  await assertFails(dbAs(M).collection('activityLogs').get());
  await seedMember({ calendar: { edit: true, delete: true }, settings: { edit: true }, activity: { view: true } });
  await updateEvent(a, mActor, id, validateEventForm({ title: 'Pay rent', date: '2026-12-01', time: '' }).data);
  await deleteEvent(a, mActor, id);
  await saveSalesSettings(a, DEFAULT_SALES_SETTINGS, M.uid);
  await assertFails(dbAs(M).doc('settings/backup').set({ lastBackupAt: 1 }));   // backup is admin only
  await assertFails(dbAs(M).doc('settings/restore').set({ active: true }));
  await assertSucceeds(dbAs(M).collection('activityLogs').get());
});

test('switched-off members get nothing', async () => {
  await ownerData();
  await seedMember(fullPermissions(), { active: false });
  await assertFails(dbAs(M).collection('items').get());
  await assertFails(dbAs(M).doc('settings/general').get());
});

test('D-096: renaming a batch code needs Items → Edit (batch page) or Restocks → Edit (delivery); it rewrites delivery, expense and sale', async () => {
  const a = adapterAs(OWNER);
  const { itemId } = await ownerData();
  const supId = await createSupplier(a, ownerActor, validateSupplierForm({ name: 'Golden Grains' }).data);
  const items = { [itemId]: { id: itemId, ...(await a.get('items', itemId)) } };
  const rid = await createRestock(a, ownerActor, validateRestockForm({ supplierId: supId, orderDate: D, lines: [{ itemId, qty: '3', unitCost: '2200' }] }, items).data);
  await receiveRestock(a, ownerActor, rid, { batchCode: 'GGT-1', date: D, lines: [{ itemId, qtyH: 300, unitCostC: 220000, priceC: 250000 }], expenses: [{ name: 'Trucking', amountC: 50000 }] });
  const sale = await createSale(a, ownerActor, { saleDate: D, customerId: 'WALK_IN', lines: [{ itemId, qtyH: 100, batchId: 'GGT-1' }], terms: 'FULL', method: 'CASH' }, undefined, TODAY);
  const m = wrapFirestore(dbAs(M), firebase.firestore.FieldValue);
  // no edit permission on items or restocks: refused
  await seedMember({ items: { view: true }, restocks: { view: true } });
  await denied(updateBatch(m, mActor, itemId, 'GGT-1', { unitCost: '2200', price: '2500', code: 'GGT-2' }));
  // Items → Edit only (Batches → Edit)
  await seedMember({ items: { view: true, edit: true } });
  await updateBatch(m, mActor, itemId, 'GGT-1', { unitCost: '2200', price: '2500', code: 'GGT-2' });
  assert.equal((await a.get('restocks', rid)).receipts[0].batchId, 'GGT-2');
  assert.equal((await a.get('sales', sale.saleId)).lines[0].batches[0].batchId, 'GGT-2');
  assert.equal((await a.query('expenses', {})).find((e) => e.category === 'Restock').batchId, 'GGT-2');
  // Restocks → Edit only (Edit delivery)
  await seedMember({ restocks: { view: true, edit: true } });
  const r = await editReceipt(m, mActor, rid, 'GGT-2', { batchCode: 'GGT-3', lines: [{ itemId, unitCostC: 220000, priceC: 250000 }], expenses: (await a.get('restocks', rid)).receipts[0].expenses });
  assert.equal(r.batchId, 'GGT-3');
  assert.equal((await a.get('items', itemId)).batches.find((b) => b.id === 'GGT-3').qtyH, 200);
  assert.equal((await a.get('sales', sale.saleId)).lines[0].batchPicked, 'GGT-3');
  // a direct write may change only an expense's batchId, nothing else
  const exp = (await a.query('expenses', {})).find((e) => e.category === 'Restock');
  await assertFails(dbAs(M).doc(`expenses/${exp.id}`).update({ batchId: 'X', amountC: 1 }));
  await assertSucceeds(dbAs(M).doc(`expenses/${exp.id}`).update({ batchId: 'GGT-3' }));
});
