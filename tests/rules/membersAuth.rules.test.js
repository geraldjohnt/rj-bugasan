/*
 * Phase 18: the real Firebase auth service (createFirebaseAuthService) against the Auth + Firestore emulators.
 * Proves the free-plan design (D-076, D-077, D-080): the admin creates member logins through a second app instance
 * without being signed out; Set password = a new login; deleted members cannot sign in; the rules accept every write.
 * `npm run test:rules` (starts both emulators).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import firebase from 'firebase/compat/app';
import 'firebase/compat/auth';
import 'firebase/compat/firestore';
import { createFirebaseAuthService } from '../../src/auth/authService.js';
import { normalizePermissions } from '../../src/domain/permissions.js';

const PROJECT = 'demo-rj-ims';
const config = { apiKey: 'demo-key', authDomain: `${PROJECT}.firebaseapp.com`, projectId: PROJECT };
let n = 0;
function newApp() {
  const app = firebase.initializeApp(config, 'test-' + (n++));
  app.auth().useEmulator('http://127.0.0.1:9099');
  app.firestore().useEmulator('127.0.0.1', 8085);
  return app;
}
async function clearAll() {
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  await fetch(`http://127.0.0.1:8085/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
}
const signedInAs = (svc, username) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('no sign-in')), 8000);
  const off = svc.onChange((u) => { if (u && u.username === username) { clearTimeout(t); off(); resolve(u); } });
});

let adminApp; let admin; let adminUser;
const apps = [];
before(async () => {
  await clearAll();
  adminApp = newApp(); apps.push(adminApp);
  admin = createFirebaseAuthService(firebase, adminApp);
  const ready = signedInAs(admin, 'rjbugasan');
  await admin.setupOwner({ displayName: 'RJ Bugasan', username: 'rjbugasan', email: 'owner@example.com', password: 'ownerpass1' });
  adminUser = await ready;
});
after(async () => { for (const a of apps) await a.delete().catch(() => {}); });

test('admin adds a member without being signed out; the member signs in with the permissions given', async () => {
  const actor = { uid: adminUser.uid, displayName: adminUser.displayName };
  const uid = await admin.addMember({ displayName: 'Cashier Ana', username: 'cashier', password: 'cashier123', permissions: { sales: { add: true } } }, actor);
  assert.equal(adminApp.auth().currentUser.uid, adminUser.uid, 'admin still signed in');
  const list = await admin.listMembers();
  assert.deepEqual(list.map((m) => [m.username, m.role]), [['rjbugasan', 'owner'], ['cashier', 'staff']]);
  assert.equal(list[1].uid, uid);
  await assert.rejects(admin.addMember({ displayName: 'Again', username: 'cashier', password: 'cashier123' }, actor), (e) => e.code === 'USERNAME_TAKEN');
  await assert.rejects(admin.addMember({ displayName: 'Admin 2', username: 'rjbugasan', password: 'cashier123' }, actor), (e) => e.code === 'USERNAME_TAKEN');

  const mApp = newApp(); apps.push(mApp);
  const member = createFirebaseAuthService(firebase, mApp);
  const signed = signedInAs(member, 'cashier');
  await member.signIn('cashier', 'cashier123');
  const u = await signed;
  assert.equal(u.role, 'staff');
  assert.deepEqual(u.permissions, normalizePermissions({ sales: { add: true } }));
  await assert.rejects(member.listMembers());                         // rules: members cannot list users
  await assert.rejects(member.addMember({ displayName: 'X', username: 'xx1', password: 'xxxxxxxx' }, { uid: u.uid }));
  await member.signOut();
});

test('admin sets a new password: the old one stops working, the new one works, permissions kept', async () => {
  const actor = { uid: adminUser.uid, displayName: adminUser.displayName };
  const [, m] = await admin.listMembers();
  await admin.updateMember(m.uid, { displayName: 'Cashier Ana', permissions: { sales: { add: true }, customers: { view: true } }, active: true }, actor);
  const newUid = await admin.setMemberPassword(m.uid, 'newpass123', actor);
  assert.notEqual(newUid, m.uid);
  assert.equal(adminApp.auth().currentUser.uid, adminUser.uid, 'admin still signed in');
  const list = await admin.listMembers();
  assert.equal(list.length, 2);
  assert.equal(list[1].uid, newUid);
  assert.equal(list[1].permissions.customers.view, true);

  const mApp = newApp(); apps.push(mApp);
  const member = createFirebaseAuthService(firebase, mApp);
  await assert.rejects(member.signIn('cashier', 'cashier123'), (e) => e.code === 'BAD_LOGIN');
  const signed = signedInAs(member, 'cashier');
  await member.signIn('cashier', 'newpass123');
  assert.equal((await signed).uid, newUid);
  await member.signOut();
});

test('deleted member cannot sign in and the username stays reserved; activity is logged', async () => {
  const actor = { uid: adminUser.uid, displayName: adminUser.displayName };
  const [, m] = await admin.listMembers();
  await admin.deleteMember(m.uid, actor);
  assert.deepEqual((await admin.listMembers()).map((x) => x.username), ['rjbugasan']);
  const mApp = newApp(); apps.push(mApp);
  const member = createFirebaseAuthService(firebase, mApp);
  await assert.rejects(member.signIn('cashier', 'newpass123'), (e) => e.code === 'BAD_LOGIN');
  await assert.rejects(admin.addMember({ displayName: 'New', username: 'cashier', password: 'cashier123' }, actor), (e) => e.code === 'USERNAME_TAKEN');
  const logs = (await adminApp.firestore().collection('activityLogs').where('entityType', '==', 'member').get()).docs.map((d) => d.data().action).sort();
  assert.deepEqual(logs, ['MEMBER_ADD', 'MEMBER_DELETE', 'MEMBER_EDIT', 'MEMBER_PASSWORD_SET']);
});

test('a member signed in elsewhere is signed out when switched off', async () => {
  const actor = { uid: adminUser.uid, displayName: adminUser.displayName };
  await admin.addMember({ displayName: 'Stock Man', username: 'stockman', password: 'stock1234', permissions: { items: { view: true } } }, actor);
  const mApp = newApp(); apps.push(mApp);
  const member = createFirebaseAuthService(firebase, mApp);
  const signed = signedInAs(member, 'stockman');
  await member.signIn('stockman', 'stock1234');
  const u = await signed;
  const out = new Promise((resolve) => { const off = member.onChange((x, msg) => { if (!x && msg) { off(); resolve(msg); } }); });
  await admin.updateMember(u.uid, { displayName: 'Stock Man', permissions: { items: { view: true } }, active: false }, actor);
  assert.equal(await out, 'This account is not active.');
});
