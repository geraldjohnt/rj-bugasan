/*
 * Phase 19 rules tests (Firestore emulator): customer Care of (D-083) and work details (D-084). `npm run test:rules`.
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { wrapFirestore } from '../../src/data/firestoreAdapter.js';
import { validateCustomerForm } from '../../src/domain/customers.js';
import { createCustomer, updateCustomer } from '../../src/data/customerService.js';

let env;
const OWNER = { uid: 'owner1', email: 'owner@example.com' };
const actor = { uid: OWNER.uid, displayName: 'Owner' };
const dbAs = (u) => env.authenticatedContext(u.uid, { email: u.email }).firestore();
const adapterAs = (u) => wrapFirestore(dbAs(u), firebase.firestore.FieldValue);
const form = (o = {}) => validateCustomerForm({ name: 'Aling Nena', type: 'Store', contactNumber: '0917 123 4567', ...o }).data;
const base = { name: 'A', nameLower: 'a', type: 'Store', system: false, status: 'ACTIVE', outstandingC: 0, totalPurchasesC: 0, alternateContacts: [], creditLimitC: null };
const work = { company: 'ABC', position: 'Clerk', department: '', address: '', payday: '15th and 30th', notes: '' };

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-rj-ims', firestore: { rules: fs.readFileSync('firebase/firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 } });
});
after(async () => { await env.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('settings/bootstrap').set({ ownerUid: OWNER.uid });
    await db.doc(`users/${OWNER.uid}`).set({ username: 'rjowner', displayName: 'Owner', role: 'owner', active: true, preferences: null });
  });
});

test('owner: create, change and clear Care of and work details through the real services', async () => {
  const a = adapterAs(OWNER);
  const id = await createCustomer(a, actor, form({ careOfName: 'Rodel', careOfContact: '0921 555 0701', careOfNotes: 'Collects', workCompany: 'ABC', workPosition: 'Clerk' }));
  await updateCustomer(a, actor, id, form({ careOfName: 'Pedro', workCompany: 'ABC', workPayday: '15th and 30th', workNotes: 'Night shift' }));
  let c = await a.get('customers', id);
  assert.equal(c.careOf.name, 'Pedro');
  assert.equal(c.work.payday, '15th and 30th');
  await updateCustomer(a, actor, id, form());
  c = await a.get('customers', id);
  assert.equal(c.careOf, null);
  assert.equal(c.work, null);
});

test('rules reject malformed Care of and work details', async () => {
  const db = dbAs(OWNER);
  await assertSucceeds(db.doc('customers/ok').set({ ...base, careOf: { name: 'R', contactNumber: '', notes: '' }, work }));
  await assertSucceeds(db.doc('customers/ok2').set({ ...base, careOf: null, work: null }));
  await assertFails(db.doc('customers/b1').set({ ...base, careOf: { name: '', contactNumber: '', notes: '' } }));
  await assertFails(db.doc('customers/b2').set({ ...base, careOf: { name: 'R', contactNumber: '', notes: '', salary: 1 } }));
  await assertFails(db.doc('customers/b3').set({ ...base, careOf: { name: 'x'.repeat(121), contactNumber: '', notes: '' } }));
  await assertFails(db.doc('customers/b4').set({ ...base, careOf: 'Rodel' }));
  await assertFails(db.doc('customers/b5').set({ ...base, work: { ...work, salary: '20000' } }));
  await assertFails(db.doc('customers/b6').set({ ...base, work: { ...work, company: 'x'.repeat(121) } }));
  await assertFails(db.doc('customers/b7').set({ ...base, work: { ...work, notes: 'x'.repeat(501) } }));
  await assertFails(db.doc('customers/b8').set({ ...base, work: 'ABC' }));
  await assertFails(db.doc('customers/b9').set({ ...base, workCompany: 'ABC' }));
});
