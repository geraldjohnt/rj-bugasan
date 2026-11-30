/*
 * Phase 17 rules tests (Firestore emulator): customer photos (D-071, D-072), photos in restore (D-073) and the
 * map pin (D-074). `npm run test:rules`.
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { wrapFirestore } from '../../src/data/firestoreAdapter.js';
import { validateCustomerForm } from '../../src/domain/customers.js';
import { createCustomer, savePhoto, deletePhoto, setMainPhoto, setLocation, ensureWalkIn } from '../../src/data/customerService.js';

let env;
const OWNER = { uid: 'owner1', email: 'owner@example.com' };
const actor = { uid: OWNER.uid, displayName: 'Owner' };
const dbAs = (u) => env.authenticatedContext(u.uid, { email: u.email }).firestore();
const adapterAs = (u) => wrapFirestore(dbAs(u), firebase.firestore.FieldValue);
const b64 = (n) => 'A'.repeat(Math.ceil(n / 3) * 4);
const shot = (kb) => ({ dataUrl: `data:image/jpeg;base64,${b64(kb * 1024)}`, thumb: `data:image/jpeg;base64,${b64(2000)}`, width: 1280, height: 960 });
const photoDoc = (customerId, slot, o = {}) => ({ customerId, slot, dataUrl: `data:image/jpeg;base64,${b64(1000)}`, width: 10, height: 10, bytes: 1000, updatedAt: new Date(), updatedBy: OWNER.uid, ...o });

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
const newCustomer = (a) => createCustomer(a, actor, validateCustomerForm({ name: 'Aling Nena', type: 'Store', contactNumber: '0917 123 4567' }).data);

test('owner adds, replaces, sets main and deletes photos through the rules', async () => {
  const a = adapterAs(OWNER);
  const id = await newCustomer(a);
  await assertSucceeds(savePhoto(a, actor, id, 'CUSTOMER', shot(400)));
  await assertSucceeds(savePhoto(a, actor, id, 'CUSTOMER', shot(650)));   // replace, near the 700 KB cap
  await assertSucceeds(savePhoto(a, actor, id, 'ID', shot(100)));
  await assertSucceeds(setMainPhoto(a, actor, id, 'ID'));
  await assertSucceeds(deletePhoto(a, actor, id, 'ID'));
  await assertSucceeds(deletePhoto(a, actor, id, 'CUSTOMER'));
  const c = await a.get('customers', id);
  assert.deepEqual(c.photos, {});
  assert.equal(c.mainPhoto, null);
  assert.equal((await a.query('customerPhotos', {})).length, 0);
});

test('photo documents: shape, size cap, id, customer must exist, not Walk-in; signed-in only', async () => {
  const a = adapterAs(OWNER);
  const id = await newCustomer(a);
  await ensureWalkIn(a, actor);
  const db = dbAs(OWNER);
  await assertSucceeds(db.doc(`customerPhotos/${id}_PLACE`).set(photoDoc(id, 'PLACE')));
  await assertFails(db.doc(`customerPhotos/${id}_PLACE`).set(photoDoc(id, 'PLACE', { dataUrl: `data:image/jpeg;base64,${b64(730 * 1024)}` })));
  await assertFails(db.doc(`customerPhotos/${id}_PLACE`).set(photoDoc(id, 'PLACE', { bytes: 800 * 1024 })));
  await assertFails(db.doc(`customerPhotos/${id}_PLACE`).set(photoDoc(id, 'PLACE', { dataUrl: 'https://example.com/a.jpg' })));
  await assertFails(db.doc(`customerPhotos/${id}_PLACE`).set(photoDoc(id, 'PLACE', { dataUrl: 'data:image/svg+xml;base64,AAAA' })));
  await assertFails(db.doc(`customerPhotos/${id}_ID`).set(photoDoc(id, 'PLACE')));          // id must match
  await assertFails(db.doc(`customerPhotos/${id}_HOME`).set(photoDoc(id, 'HOME')));         // unknown slot
  await assertFails(db.doc('customerPhotos/nope_ID').set(photoDoc('nope', 'ID')));            // customer missing
  await assertFails(db.doc('customerPhotos/WALK_IN_ID').set(photoDoc('WALK_IN', 'ID')));
  await assertFails(db.doc(`customerPhotos/${id}_PLACE`).set(photoDoc(id, 'PLACE', { extra: 1 })));
  // Not signed in: cannot read (ID photos are personal).
  await assertFails(env.unauthenticatedContext().firestore().doc(`customerPhotos/${id}_PLACE`).get());
  await assertFails(env.authenticatedContext('stranger').firestore().doc(`customerPhotos/${id}_PLACE`).get());
  await assertSucceeds(db.doc(`customerPhotos/${id}_PLACE`).get());
});

test('customer photo summaries and map pin are validated', async () => {
  const a = adapterAs(OWNER);
  const id = await newCustomer(a);
  const ref = dbAs(OWNER).doc(`customers/${id}`);
  await assertSucceeds(setLocation(a, actor, id, { lat: 14.6, lng: 121.0, note: 'Green gate' }));
  await assertFails(ref.update({ location: { lat: 95, lng: 121, note: '' } }));
  await assertFails(ref.update({ location: { lat: 14, lng: 121, note: '', zoom: 3 } }));
  await assertFails(ref.update({ location: { lat: '14', lng: 121, note: '' } }));
  await assertSucceeds(setLocation(a, actor, id, null));
  const thumb = { thumb: `data:image/jpeg;base64,${b64(2000)}`, width: 10, height: 10, bytes: 100, at: '2026-11-30T00:00:00Z' };
  await assertFails(ref.update({ photos: { SELFIE: thumb } }));
  await assertFails(ref.update({ photos: { ID: { ...thumb, thumb: `data:image/jpeg;base64,${b64(20000)}` } } }));
  await assertFails(ref.update({ photos: { ID: thumb }, mainPhoto: 'PLACE' }));               // main must be a saved photo
  await assertSucceeds(ref.update({ photos: { ID: thumb }, mainPhoto: 'ID' }));
});

test('restore may write and delete customer photos only while a restore is open', async () => {
  const a = adapterAs(OWNER);
  const id = await newCustomer(a);
  await savePhoto(a, actor, id, 'CUSTOMER', shot(10));
  const db = dbAs(OWNER);
  await assertSucceeds(db.doc('settings/restore').set({ active: true }));
  await assertSucceeds(db.doc(`customerPhotos/${id}_CUSTOMER`).delete());
  await assertSucceeds(db.doc('customerPhotos/old_ID').set({ anything: true }));
  await assertSucceeds(db.doc('settings/restore').set({ active: false }));
  await assertFails(db.doc('customerPhotos/old2_ID').set({ anything: true }));
});
