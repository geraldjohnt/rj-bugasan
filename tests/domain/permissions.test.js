import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PAGES, can, canSeeCosts, isAdmin, normalizePermissions, emptyPermissions, fullPermissions, requirementOf, canOpenPath,
  canOpenSettingsTab, firstAllowedPath, permissionSummary, memberEmail, isMemberEmail, MEMBER_EMAIL_DOMAIN,
} from '../../src/domain/permissions.js';

const admin = { role: 'owner' };
const member = (permissions) => ({ role: 'staff', permissions: normalizePermissions(permissions) });

test('admin can do everything, sees costs and every settings tab', () => {
  assert.equal(isAdmin(admin), true);
  for (const p of PAGES) for (const a of p.actions) assert.equal(can(admin, p.key, a), true);
  assert.equal(canSeeCosts(admin), true);
  for (const t of ['general', 'sales', 'appearance', 'account', 'members', 'system']) assert.equal(canOpenSettingsTab(admin, t), true);
  assert.equal(canOpenPath(admin, '/backup'), true);
});

test('new member has nothing; signed-out and unknown roles have nothing', () => {
  const m = member({});
  for (const p of PAGES) for (const a of p.actions) assert.equal(can(m, p.key, a), false);
  assert.equal(canSeeCosts(m), false);
  assert.equal(can(null, 'sales'), false);
  assert.equal(can({ role: 'other', permissions: fullPermissions() }, 'sales'), false);
  assert.deepEqual(emptyPermissions().sales, { view: false, add: false, edit: false, delete: false });
});

test('normalize: unknown keys dropped, non-true values false, other actions imply view', () => {
  const p = normalizePermissions({ sales: { add: true, view: 'yes', bogus: true }, hacker: { view: true }, expenses: { edit: true }, seeCosts: 1 });
  assert.deepEqual(p.sales, { view: true, add: true, edit: false, delete: false });
  assert.equal('hacker' in p, false);
  assert.deepEqual(p.expenses, { view: false, add: false, delete: false });   // expenses has no edit action
  assert.equal(p.seeCosts, false);
  assert.equal(fullPermissions().seeCosts, true);
});

test('member permissions per page and action', () => {
  const m = member({ sales: { view: true, add: true }, customers: { view: true }, seeCosts: true });
  assert.equal(can(m, 'sales', 'add'), true);
  assert.equal(can(m, 'sales', 'delete'), false);
  assert.equal(can(m, 'customers', 'view'), true);
  assert.equal(can(m, 'customers', 'edit'), false);
  assert.equal(can(m, 'items', 'view'), false);
  assert.equal(can(m, 'reports', 'add'), false);              // not an action of that page
  assert.equal(canSeeCosts(m), true);
});

test('paths map to pages; admin-only pages blocked for members', () => {
  assert.deepEqual(requirementOf('/'), { page: 'dashboard', action: 'view' });
  assert.deepEqual(requirementOf('/sales/new'), { page: 'sales', action: 'add' });
  assert.deepEqual(requirementOf('/sales/RJ-2026-00001'), { page: 'sales', action: 'view' });
  assert.deepEqual(requirementOf('/collections/overdue'), { page: 'payments', action: 'view' });
  assert.deepEqual(requirementOf('/movements'), { page: 'items', action: 'view' });
  assert.deepEqual(requirementOf('/restocks/RS-2026-00001/edit'), { page: 'restocks', action: 'edit' });
  assert.deepEqual(requirementOf('/opening-balances'), { page: 'openingBalances', action: 'view' });
  assert.deepEqual(requirementOf('/backup'), { admin: true });
  assert.equal(requirementOf('/settings/account'), null);
  const m = member({ sales: { view: true } });
  assert.equal(canOpenPath(m, '/sales'), true);
  assert.equal(canOpenPath(m, '/sales/new'), false);
  assert.equal(canOpenPath(m, '/backup'), false);
  assert.equal(canOpenPath(m, '/'), false);
  assert.equal(firstAllowedPath(m, ['/', '/calendar', '/sales/new', '/sales']), '/sales');
  assert.equal(firstAllowedPath(member({}), ['/', '/sales']), '/settings/account');
});

test('settings tabs for members', () => {
  const m = member({ settings: { view: true } });
  assert.equal(canOpenSettingsTab(m, 'general'), true);
  assert.equal(canOpenSettingsTab(m, 'members'), false);
  assert.equal(canOpenSettingsTab(m, 'system'), false);
  assert.equal(canOpenSettingsTab(member({}), 'general'), false);
  assert.equal(canOpenSettingsTab(member({}), 'account'), true);
  assert.equal(canOpenSettingsTab(member({}), 'appearance'), true);
});

test('summary and member emails', () => {
  assert.equal(permissionSummary({}), 'No pages');
  assert.equal(permissionSummary({ sales: { add: true }, customers: { view: true } }), 'Sales, Customers (view only) · costs hidden');
  assert.equal(permissionSummary({ reports: { view: true }, seeCosts: true }), 'Reports · sees costs');
  const e = memberEmail('cashier');
  assert.match(e, new RegExp(`^cashier\\.[a-z0-9]{10}@${MEMBER_EMAIL_DOMAIN.replace(/\./g, '\\.')}$`));
  assert.notEqual(memberEmail('cashier'), e);
  assert.equal(isMemberEmail(e), true);
  assert.equal(isMemberEmail('owner@gmail.com'), false);
});
