/* Phase 17 (D-071 … D-074): photos and map pin on the Mock adapter; backup with and without photos. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockAdapter } from '../../src/data/mockAdapter.js';
import { validateCustomerForm } from '../../src/domain/customers.js';
import { createCustomer, savePhoto, deletePhoto, setMainPhoto, getPhoto, setLocation, ensureWalkIn } from '../../src/data/customerService.js';
import { exportBackup, restoreBackup } from '../../src/data/backupService.js';
import { parseBackup } from '../../src/domain/backup.js';

const actor = { uid: 'u1', displayName: 'Owner', role: 'owner' };
const b64 = (n) => 'A'.repeat(Math.ceil(n / 3) * 4);
const shot = (kb, fill = 'A') => ({ dataUrl: `data:image/jpeg;base64,${fill.repeat(Math.ceil(kb * 1024 / 3) * 4)}`, thumb: `data:image/jpeg;base64,${b64(2000)}`, width: 1280, height: 960 });

async function setup() {
  const db = createMockAdapter();
  const id = await createCustomer(db, actor, validateCustomerForm({ name: 'Aling Nena', type: 'Store', contactNumber: '0917 123 4567' }).data);
  return { db, id };
}
const photoDocs = async (db) => (await db.query('customerPhotos', {})).map((d) => d.id).sort();

test('add, replace and delete a photo: one document per slot, old picture gone', async () => {
  const { db, id } = await setup();
  assert.deepEqual(await savePhoto(db, actor, id, 'CUSTOMER', shot(300)), { replaced: false });
  let c = await db.get('customers', id);
  assert.equal(c.mainPhoto, 'CUSTOMER');
  assert.ok(Math.abs(c.photos.CUSTOMER.bytes - 300 * 1024) < 4);
  assert.ok(!('dataUrl' in c.photos.CUSTOMER), 'the full photo is not on the customer');
  assert.deepEqual(await photoDocs(db), [`${id}_CUSTOMER`]);

  assert.deepEqual(await savePhoto(db, actor, id, 'CUSTOMER', shot(200, 'B')), { replaced: true });
  assert.deepEqual(await photoDocs(db), [`${id}_CUSTOMER`], 'replace keeps one document');
  const p = await getPhoto(db, id, 'CUSTOMER');
  assert.ok(p.dataUrl.includes('BBBB') && !p.dataUrl.includes('AAAA'), 'the old picture was replaced');
  assert.ok(Math.abs(p.bytes - 200 * 1024) < 4);

  await savePhoto(db, actor, id, 'PLACE', shot(100));
  await savePhoto(db, actor, id, 'ID', shot(100));
  assert.equal((await photoDocs(db)).length, 3);
  await setMainPhoto(db, actor, id, 'ID');
  assert.equal((await db.get('customers', id)).mainPhoto, 'ID');

  await deletePhoto(db, actor, id, 'ID');
  c = await db.get('customers', id);
  assert.deepEqual(Object.keys(c.photos).sort(), ['CUSTOMER', 'PLACE']);
  assert.equal(c.mainPhoto, 'CUSTOMER', 'main moves to the first remaining photo');
  assert.equal(await getPhoto(db, id, 'ID'), null);
  await deletePhoto(db, actor, id, 'CUSTOMER');
  await deletePhoto(db, actor, id, 'PLACE');
  c = await db.get('customers', id);
  assert.deepEqual(c.photos, {});
  assert.equal(c.mainPhoto, null);
  assert.deepEqual(await photoDocs(db), [], 'no photo documents left');

  const actions = (await db.query('activityLogs', {})).map((l) => l.action);
  for (const a of ['CUSTOMER_PHOTO_ADD', 'CUSTOMER_PHOTO_REPLACE', 'CUSTOMER_PHOTO_DELETE']) assert.ok(actions.includes(a), a);
});

test('photo errors: too big, unknown slot, Walk-in, missing photo as main', async () => {
  const { db, id } = await setup();
  await assert.rejects(savePhoto(db, actor, id, 'CUSTOMER', shot(800)), { code: 'PHOTO_TOO_BIG' });
  await assert.rejects(savePhoto(db, actor, id, 'SELFIE', shot(100)), { code: 'PHOTO_SLOT' });
  await assert.rejects(setMainPhoto(db, actor, id, 'PLACE'), { code: 'PHOTO_MISSING' });
  await ensureWalkIn(db, actor);
  await assert.rejects(savePhoto(db, actor, 'WALK_IN', 'CUSTOMER', shot(100)), { code: 'SYSTEM_CUSTOMER' });
  assert.deepEqual(await photoDocs(db), []);
});

test('map pin: set, move, remove; logged', async () => {
  const { db, id } = await setup();
  await setLocation(db, actor, id, { lat: 14.61234567, lng: 121.0234, note: 'Green gate' });
  assert.deepEqual((await db.get('customers', id)).location, { lat: 14.612346, lng: 121.0234, note: 'Green gate' });
  await setLocation(db, actor, id, { lat: 14.7, lng: 121.1 });
  assert.deepEqual((await db.get('customers', id)).location, { lat: 14.7, lng: 121.1, note: '' });
  await assert.rejects(setLocation(db, actor, id, { lat: 200, lng: 1 }), { code: 'LOCATION_INVALID' });
  await setLocation(db, actor, id, null);
  assert.equal((await db.get('customers', id)).location, null);
  const logs = (await db.query('activityLogs', {})).map((l) => l.summary).join('\n');
  assert.match(logs, /Set the map pin/); assert.match(logs, /Moved the map pin/); assert.match(logs, /Removed the map pin/);
});

test('backup includes photos by default; without photos a restore keeps the saved photos of listed slots', async () => {
  const { db, id } = await setup();
  await savePhoto(db, actor, id, 'CUSTOMER', shot(100));
  await savePhoto(db, actor, id, 'PLACE', shot(100));

  const full = parseBackup(JSON.stringify(await exportBackup(db, actor))).backup;
  assert.equal(full.collections.customerPhotos.length, 2);
  assert.equal(full.photosIncluded, true);
  const small = parseBackup(JSON.stringify(await exportBackup(db, actor, new Date(), { includePhotos: false }))).backup;
  assert.equal(small.collections.customerPhotos, undefined);
  assert.equal(small.photosIncluded, false);
  assert.ok(JSON.stringify(small).length < JSON.stringify(full).length / 2);

  // After the small backup: PLACE replaced, ID added. Restoring it keeps CUSTOMER and PLACE (listed), removes ID.
  await savePhoto(db, actor, id, 'PLACE', shot(50, 'B'));
  await savePhoto(db, actor, id, 'ID', shot(50));
  await restoreBackup(db, actor, small, 'RESTORE');
  assert.deepEqual(await photoDocs(db), [`${id}_CUSTOMER`, `${id}_PLACE`]);
  assert.deepEqual(Object.keys((await db.get('customers', id)).photos).sort(), ['CUSTOMER', 'PLACE']);

  // Restoring the full backup brings back exactly its photos.
  await restoreBackup(db, actor, full, 'RESTORE');
  assert.deepEqual(await photoDocs(db), [`${id}_CUSTOMER`, `${id}_PLACE`]);
  assert.ok((await getPhoto(db, id, 'PLACE')).dataUrl.includes('AAAA'));
});
