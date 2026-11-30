/*
 * Authentication services (RQ-040, RQ-041, D-011). Two implementations with the same interface:
 *   onChange(cb) → unsubscribe   cb(user|null), user = { uid, username, displayName, role, email, preferences }
 *   signIn(username, password)   signOut()   unlock(password)   changePassword(current, next)
 *   requestReset(username)       setupStatus() → 'needed' | 'done' | 'rules-missing'
 *   setupOwner({ displayName, username, email, password })   savePreferences(prefs)
 * Members (Phase 18, D-075 … D-081; admin only — the rules refuse anyone else):
 *   listMembers() → [{ uid, username, displayName, role, active, permissions }]   (admin first, deleted/replaced logins left out)
 *   addMember({ displayName, username, password, permissions }, actor)   updateMember(uid, { displayName, permissions, active }, actor)
 *   setMemberPassword(uid, password, actor)   deleteMember(uid, actor)
 * Passwords are never stored by the app. A localStorage flag is never treated as being signed in.
 */
import { DomainError } from '../domain/errors.js';
import { normalizePermissions, memberEmail, isMemberEmail } from '../domain/permissions.js';

export const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
export const MIN_PASSWORD = 8;
export const normalizeUsername = (u) => String(u || '').trim().toLowerCase();

const fail = (code, message) => { throw new DomainError(code, message); };
const BAD_LOGIN = 'Incorrect username or password.';

export function friendlyAuthError(err) {
  const code = (err && err.code) || '';
  if (err instanceof DomainError) return err.message;
  if (/invalid-credential|wrong-password|user-not-found|invalid-email|invalid-login/.test(code)) return BAD_LOGIN;
  if (/too-many-requests/.test(code)) return 'Too many attempts. Wait a few minutes, then try again.';
  if (/network-request-failed|unavailable/.test(code)) return 'No internet connection. Connect and try again.';
  if (/weak-password/.test(code)) return `Use at least ${MIN_PASSWORD} characters for the password.`;
  if (/email-already-in-use/.test(code)) return 'That recovery email is already used by another account.';
  if (/requires-recent-login/.test(code)) return 'For security, sign out and sign in again, then retry.';
  if (/permission-denied/.test(code)) return 'The database refused this action. Check that the Firestore rules are published (FIREBASE_SETUP.md).';
  return 'Something went wrong. Try again.';
}

function validatePassword(p) {
  if (!p || p.length < MIN_PASSWORD) fail('WEAK_PASSWORD', `Use at least ${MIN_PASSWORD} characters for the password.`);
}

function validateUsername(u) {
  if (!USERNAME_RE.test(u)) fail('BAD_USERNAME', 'Username: 3–32 characters — lowercase letters, numbers, dot, dash or underscore.');
}
function validateMember({ displayName, username, password }, { needPassword }) {
  const u = normalizeUsername(username);
  validateUsername(u);
  const name = String(displayName || '').trim();
  if (!name) fail('BAD_NAME', 'Enter the member\'s name.');
  if (name.length > 60) fail('BAD_NAME', 'Name: up to 60 characters.');
  if (needPassword) validatePassword(password);
  return { u, name };
}
const memberRow = (uid, d) => ({ uid, username: d.username, displayName: d.displayName || d.username, role: d.role, active: d.active !== false, permissions: d.role === 'owner' ? null : normalizePermissions(d.permissions) });
const sortMembers = (rows) => rows.sort((a, b) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : a.username.localeCompare(b.username)));

/** Last loaded profile per uid, for offline sessions (D-081, KI-042). Never grants more than the cached profile had. */
const PROFILE_CACHE_KEY = 'rj-ims-profile-';
function cacheProfile(p) { try { localStorage.setItem(PROFILE_CACHE_KEY + p.uid, JSON.stringify({ username: p.username, displayName: p.displayName, role: p.role, permissions: p.permissions || null })); } catch (e) { /* ignore */ } }
function cachedProfile(uid) { try { return JSON.parse(localStorage.getItem(PROFILE_CACHE_KEY + uid) || 'null'); } catch (e) { return null; } }

/* ---------------------------------------------------------------- Firebase */
export function createFirebaseAuthService(firebase, app) {
  const auth = app.auth();
  const db = app.firestore();
  const persistenceReady = auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(() => {});
  // During first-time setup the Auth account exists before its profile documents do: ignore auth events until saved.
  let settingUp = false;
  const subscribers = new Set();

  async function loadProfile(fbUser) {
    const snap = await db.collection('users').doc(fbUser.uid).get();
    if (!snap.exists) return null;
    const d = snap.data();
    return profileOf(fbUser, d);
  }
  const profileOf = (fbUser, d) => ({ uid: fbUser.uid, email: fbUser.email, username: d.username, displayName: d.displayName || d.username, role: d.role, active: d.active, permissions: d.role === 'staff' ? normalizePermissions(d.permissions) : null, preferences: d.preferences || null });
  // Live profile: permission changes apply at once; a deactivated, deleted or replaced login is signed out (D-077, D-080).
  let profileUnsub = null;
  function watchProfile(fbUser, cb) {
    if (profileUnsub) profileUnsub();
    let first = true;
    profileUnsub = db.collection('users').doc(fbUser.uid).onSnapshot((snap) => {
      if (first) { first = false; return; }
      const d = snap.exists ? snap.data() : null;
      if (!d || d.active !== true) { stopWatch(); auth.signOut(); cb(null, 'This account is not active.'); return; }
      const p = profileOf(fbUser, d); cacheProfile(p); cb(p);
    }, () => {});
  }
  function stopWatch() { if (profileUnsub) { profileUnsub(); profileUnsub = null; } }

  async function handle(fbUser, cb) {
    if (!fbUser) { stopWatch(); return cb(null); }
    try {
      const profile = await loadProfile(fbUser);
      if (!profile || !profile.active) { await auth.signOut(); return cb(null, 'This account is not active.'); }
      cacheProfile(profile);
      cb(profile);
      watchProfile(fbUser, cb);
    } catch (e) {
      // Offline with a cached session: stay signed in, read-only (D-012), with the last loaded profile (D-081).
      if (/unavailable/.test(e.code || '')) {
        const c = cachedProfile(fbUser.uid);
        if (!c) { cb(null, 'No internet connection. Connect and sign in again.'); return; }
        cb({ uid: fbUser.uid, email: fbUser.email, username: c.username, displayName: c.displayName || c.username, role: c.role, permissions: c.role === 'staff' ? normalizePermissions(c.permissions) : null, offlineProfile: true });
      } else cb(null, friendlyAuthError(e));
    }
  }

  async function lookupEmail(u) {
    const snap = await db.collection('usernames').doc(u).get({ source: 'server' });
    return snap.exists && !snap.data().deleted ? snap.data().email : null;
  }

  /** Creates a sign-in account without signing the admin out: a second app instance that keeps nothing (D-076). */
  async function createLogin(username, password) {
    const email = memberEmail(username);
    const second = firebase.initializeApp(app.options, 'member-' + Date.now() + '-' + Math.floor(Math.random() * 1e6));
    try {
      const a2 = second.auth();
      if (auth.emulatorConfig) a2.useEmulator(`http://${auth.emulatorConfig.host}:${auth.emulatorConfig.port}`);
      await a2.setPersistence(firebase.auth.Auth.Persistence.NONE);
      let cred;
      try { cred = await a2.createUserWithEmailAndPassword(email, password); }
      catch (e) {
        if (/operation-not-allowed|admin-restricted/.test(e.code || '')) fail('SIGNUP_CLOSED', 'Firebase refused to create the login. Turn on "Enable create (sign-up)" in Firebase Authentication (FIREBASE_SETUP "Phase 18").');
        throw new DomainError('CREATE_FAILED', friendlyAuthError(e));
      }
      await a2.signOut().catch(() => {});
      return { uid: cred.user.uid, email };
    } finally { second.delete().catch(() => {}); }
  }
  const ts = () => firebase.firestore.FieldValue.serverTimestamp();
  const logIn = (batch, actor, action, entityId, summary) => batch.set(db.collection('activityLogs').doc(), { at: ts(), by: actor.uid, byName: actor.displayName || actor.username || '', action, entityType: 'member', entityId, summary, changes: null });
  async function staffDoc(uid) {
    const snap = await db.collection('users').doc(uid).get();
    if (!snap.exists || snap.data().role !== 'staff' || snap.data().deleted) fail('NOT_MEMBER', 'That member no longer exists.');
    return snap.data();
  }

  return {
    kind: 'firebase',
    onChange(cb) {
      subscribers.add(cb);
      const unsub = auth.onAuthStateChanged((fbUser) => { if (!settingUp) handle(fbUser, cb); });
      return () => { subscribers.delete(cb); unsub(); };
    },
    async signIn(username, password) {
      await persistenceReady;
      const u = normalizeUsername(username);
      if (!USERNAME_RE.test(u) || !password) fail('BAD_LOGIN', BAD_LOGIN);
      let email;
      try { email = await lookupEmail(u); } catch (e) { throw new DomainError('LOOKUP', friendlyAuthError(e)); }
      if (!email) fail('BAD_LOGIN', BAD_LOGIN);
      try { await auth.signInWithEmailAndPassword(email, password); } catch (e) { throw new DomainError('BAD_LOGIN', friendlyAuthError(e)); }
    },
    signOut() { return auth.signOut(); },
    async unlock(password) {
      const user = auth.currentUser; if (!user) fail('NO_USER', 'You are signed out.');
      try { await user.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(user.email, password)); }
      catch (e) { throw new DomainError('BAD_LOGIN', /invalid-credential|wrong-password/.test(e.code || '') ? 'Incorrect password.' : friendlyAuthError(e)); }
    },
    async changePassword(current, next) {
      validatePassword(next);
      await this.unlock(current);
      try { await auth.currentUser.updatePassword(next); } catch (e) { throw new DomainError('CHANGE_FAILED', friendlyAuthError(e)); }
    },
    async requestReset(username) {
      const u = normalizeUsername(username);
      if (!USERNAME_RE.test(u)) return; // same response whether or not the username exists
      try { const email = await lookupEmail(u); if (email && !isMemberEmail(email)) await auth.sendPasswordResetEmail(email); }
      catch (e) { if (/network|unavailable/.test(e.code || '')) throw new DomainError('OFFLINE', friendlyAuthError(e)); }
    },
    async setupStatus() {
      try {
        const snap = await db.collection('settings').doc('bootstrap').get({ source: 'server' });
        return snap.exists ? 'done' : 'needed';
      } catch (e) {
        if (/permission-denied/.test(e.code || '')) return 'rules-missing';
        throw new DomainError('OFFLINE', friendlyAuthError(e));
      }
    },
    /** One-time owner creation. Security rules allow this only while settings/bootstrap does not exist. */
    async setupOwner({ displayName, username, email, password }) {
      const u = normalizeUsername(username);
      if (!USERNAME_RE.test(u)) fail('BAD_USERNAME', 'Username: 3–32 characters — lowercase letters, numbers, dot, dash or underscore.');
      if (!/^\S+@\S+\.\S+$/.test(email || '')) fail('BAD_EMAIL', 'Enter a valid recovery email.');
      validatePassword(password);
      await persistenceReady;
      settingUp = true;
      try {
        let cred;
        try { cred = await auth.createUserWithEmailAndPassword(email.trim(), password); }
        catch (e) {
          if (!/email-already-in-use/.test(e.code || '')) throw new DomainError('SETUP_FAILED', friendlyAuthError(e));
          // A previous attempt may have created the account but not the profile: sign in and continue.
          try { cred = await auth.signInWithEmailAndPassword(email.trim(), password); }
          catch (e2) { throw new DomainError('SETUP_FAILED', friendlyAuthError(e)); }
        }
        const uid = cred.user.uid;
        const ts = firebase.firestore.FieldValue.serverTimestamp();
        const batch = db.batch();
        batch.set(db.collection('settings').doc('bootstrap'), { ownerUid: uid, createdAt: ts });
        batch.set(db.collection('users').doc(uid), { username: u, displayName: (displayName || '').trim() || u, role: 'owner', active: true, preferences: null, createdAt: ts });
        batch.set(db.collection('usernames').doc(u), { email: email.trim(), uid });
        try { await batch.commit(); }
        catch (e) { settingUp = false; await auth.signOut(); throw new DomainError('SETUP_FAILED', friendlyAuthError(e)); }
        settingUp = false;
        const profile = await loadProfile(cred.user);
        subscribers.forEach((cb) => cb(profile));
        return uid;
      } finally { settingUp = false; }
    },
    async savePreferences(prefs) {
      const user = auth.currentUser; if (!user) return;
      try { await db.collection('users').doc(user.uid).update({ preferences: prefs }); } catch (e) { /* offline: kept locally */ }
    },

    async listMembers() {
      const me = auth.currentUser;
      const [staff, mine] = await Promise.all([
        db.collection('users').where('role', '==', 'staff').get(),
        me ? db.collection('users').doc(me.uid).get() : null,
      ]);
      const rows = staff.docs.filter((d) => !d.data().deleted && !d.data().supersededBy).map((d) => memberRow(d.id, d.data()));
      if (mine && mine.exists && mine.data().role === 'owner') rows.push(memberRow(mine.id, mine.data()));
      return sortMembers(rows);
    },
    async addMember(input, actor) {
      const { u, name } = validateMember(input, { needPassword: true });
      const taken = await db.collection('usernames').doc(u).get({ source: 'server' });
      if (taken.exists) fail('USERNAME_TAKEN', 'That username is already used (deleted members keep theirs). Choose another.');
      const login = await createLogin(u, input.password);
      const batch = db.batch();
      batch.set(db.collection('users').doc(login.uid), { username: u, displayName: name, role: 'staff', active: true, permissions: normalizePermissions(input.permissions), preferences: null, createdAt: ts() });
      batch.set(db.collection('usernames').doc(u), { email: login.email, uid: login.uid });
      logIn(batch, actor, 'MEMBER_ADD', login.uid, `Added member ${name} (@${u})`);
      try { await batch.commit(); } catch (e) { throw new DomainError('SAVE_FAILED', friendlyAuthError(e)); }
      return login.uid;
    },
    async updateMember(uid, { displayName, permissions, active }, actor) {
      const d = await staffDoc(uid);
      const name = String(displayName || '').trim();
      if (!name) fail('BAD_NAME', 'Enter the member\'s name.');
      const batch = db.batch();
      batch.update(db.collection('users').doc(uid), { displayName: name, permissions: normalizePermissions(permissions), active: active !== false });
      logIn(batch, actor, 'MEMBER_EDIT', uid, `Changed member ${name} (@${d.username})${active === false ? ' — switched off' : ''}`);
      try { await batch.commit(); } catch (e) { throw new DomainError('SAVE_FAILED', friendlyAuthError(e)); }
    },
    /** D-077: a new login behind the same username; the old one is switched off (its sessions end). */
    async setMemberPassword(uid, password, actor) {
      validatePassword(password);
      const d = await staffDoc(uid);
      const login = await createLogin(d.username, password);
      const batch = db.batch();
      batch.set(db.collection('users').doc(login.uid), { username: d.username, displayName: d.displayName, role: 'staff', active: d.active !== false, permissions: normalizePermissions(d.permissions), preferences: d.preferences || null, createdAt: ts() });
      batch.update(db.collection('users').doc(uid), { active: false, supersededBy: login.uid });
      batch.set(db.collection('usernames').doc(d.username), { email: login.email, uid: login.uid });
      logIn(batch, actor, 'MEMBER_PASSWORD_SET', login.uid, `Set a new password for ${d.displayName} (@${d.username})`);
      try { await batch.commit(); } catch (e) { throw new DomainError('SAVE_FAILED', friendlyAuthError(e)); }
      return login.uid;
    },
    /** D-080: sign-in stops, history keeps the name, the username stays reserved. */
    async deleteMember(uid, actor) {
      const d = await staffDoc(uid);
      const batch = db.batch();
      batch.update(db.collection('users').doc(uid), { active: false, deleted: true });
      batch.set(db.collection('usernames').doc(d.username), { uid, deleted: true });
      logIn(batch, actor, 'MEMBER_DELETE', uid, `Deleted member ${d.displayName} (@${d.username})`);
      try { await batch.commit(); } catch (e) { throw new DomainError('SAVE_FAILED', friendlyAuthError(e)); }
    },
    isMemberAccount() { const u = auth.currentUser; return !!u && isMemberEmail(u.email); },
  };
}

/* ---------------------------------------------------------------- Demo (Mock) */
export const DEMO_CREDENTIALS = { username: 'owner', password: 'demo1234' };
const DEMO_SESSION_KEY = 'rj-ims-demo-session';
const DEMO_MEMBERS_KEY = 'rj-ims-demo-members';

/**
 * Demo mode: the admin is `owner` / `demo1234`; members (D-081) live in localStorage next to the demo database,
 * so they can sign in too. The session key holds the signed-in uid ('1' = the admin, for older sessions).
 * `log` (optional) writes activity entries to the demo database.
 */
export function createDemoAuthService({ log } = {}) {
  let listeners = new Set();
  let password = DEMO_CREDENTIALS.password;
  const demoUser = { uid: 'demo-owner', username: DEMO_CREDENTIALS.username, displayName: 'Demo Owner', role: 'owner', email: 'owner@example.com', preferences: null };
  const read = () => { try { return JSON.parse(localStorage.getItem(DEMO_MEMBERS_KEY) || '[]'); } catch (e) { return []; } };
  const write = (rows) => { try { localStorage.setItem(DEMO_MEMBERS_KEY, JSON.stringify(rows)); } catch (e) { /* ignore */ } };
  const session = () => { try { return localStorage.getItem(DEMO_SESSION_KEY); } catch (e) { return null; } };
  const setSession = (v) => { try { if (v) localStorage.setItem(DEMO_SESSION_KEY, v); else localStorage.removeItem(DEMO_SESSION_KEY); } catch (e) { /* ignore */ } };
  const asUser = (m) => ({ uid: m.uid, username: m.username, displayName: m.displayName, role: 'staff', email: m.email, permissions: normalizePermissions(m.permissions), preferences: null });
  function current() {
    const v = session();
    if (!v) return null;
    if (v === '1' || v === demoUser.uid) return demoUser;
    const m = read().find((r) => r.uid === v && r.active && !r.deleted && !r.supersededBy);
    return m ? asUser(m) : null;
  }
  const emit = () => { const u = current(); if (!u && session()) setSession(null); listeners.forEach((cb) => cb(u)); };
  const live = (uid) => { const m = read().find((r) => r.uid === uid && !r.deleted && !r.supersededBy); if (!m) fail('NOT_MEMBER', 'That member no longer exists.'); return m; };
  const note = (actor, action, entityId, summary) => { if (log) Promise.resolve(log(actor, { action, entityType: 'member', entityId, summary })).catch(() => {}); };
  const newUid = () => 'demo-m-' + Math.random().toString(36).slice(2, 10);
  return {
    kind: 'demo',
    onChange(cb) { listeners.add(cb); setTimeout(() => cb(current()), 0); return () => listeners.delete(cb); },
    async signIn(u, p) {
      const name = normalizeUsername(u);
      if (name === DEMO_CREDENTIALS.username && p === password) { setSession(demoUser.uid); emit(); return; }
      const m = read().find((r) => r.username === name && !r.deleted && !r.supersededBy);
      if (!m || m.password !== p) fail('BAD_LOGIN', BAD_LOGIN);
      if (!m.active) fail('BAD_LOGIN', 'This account is not active.');
      setSession(m.uid); emit();
    },
    async signOut() { setSession(null); emit(); },
    async unlock(p) {
      const u = current();
      const ok = u && (u.role === 'owner' ? p === password : (read().find((r) => r.uid === u.uid) || {}).password === p);
      if (!ok) fail('BAD_LOGIN', 'Incorrect password.');
    },
    async changePassword(cur, next) {
      await this.unlock(cur);
      validatePassword(next);
      const u = current();
      if (u.role === 'owner') password = next;
      else write(read().map((r) => (r.uid === u.uid ? { ...r, password: next } : r)));
    },
    async requestReset() {},
    async setupStatus() { return 'done'; },
    async setupOwner() { fail('DEMO', 'Setup is not available in demo mode.'); },
    async savePreferences() {},

    async listMembers() {
      return sortMembers([memberRow(demoUser.uid, demoUser), ...read().filter((r) => !r.deleted && !r.supersededBy).map((r) => memberRow(r.uid, { ...r, role: 'staff' }))]);
    },
    async addMember(input, actor) {
      const { u, name } = validateMember(input, { needPassword: true });
      if (u === DEMO_CREDENTIALS.username || read().some((r) => r.username === u)) fail('USERNAME_TAKEN', 'That username is already used (deleted members keep theirs). Choose another.');
      const uid = newUid();
      write([...read(), { uid, username: u, displayName: name, email: memberEmail(u), password: input.password, active: true, permissions: normalizePermissions(input.permissions) }]);
      note(actor, 'MEMBER_ADD', uid, `Added member ${name} (@${u})`);
      return uid;
    },
    async updateMember(uid, { displayName, permissions, active }, actor) {
      const m = live(uid);
      const name = String(displayName || '').trim();
      if (!name) fail('BAD_NAME', 'Enter the member\'s name.');
      write(read().map((r) => (r.uid === uid ? { ...r, displayName: name, permissions: normalizePermissions(permissions), active: active !== false } : r)));
      note(actor, 'MEMBER_EDIT', uid, `Changed member ${name} (@${m.username})${active === false ? ' — switched off' : ''}`);
      emit();
    },
    async setMemberPassword(uid, next, actor) {
      validatePassword(next);
      const m = live(uid);
      const id = newUid();
      write([...read().map((r) => (r.uid === uid ? { ...r, active: false, supersededBy: id } : r)), { ...m, uid: id, email: memberEmail(m.username), password: next }]);
      note(actor, 'MEMBER_PASSWORD_SET', id, `Set a new password for ${m.displayName} (@${m.username})`);
      emit();
      return id;
    },
    async deleteMember(uid, actor) {
      const m = live(uid);
      write(read().map((r) => (r.uid === uid ? { ...r, active: false, deleted: true } : r)));
      note(actor, 'MEMBER_DELETE', uid, `Deleted member ${m.displayName} (@${m.username})`);
      emit();
    },
    isMemberAccount() { const u = current(); return !!u && u.role === 'staff'; },
  };
}
