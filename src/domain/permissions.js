/*
 * Members and permissions (Phase 18, D-075 … D-081).
 * One admin (role 'owner', the bootstrap owner) can do everything. Members (role 'staff') carry
 *   permissions = { <page>: { view, add, edit, delete }, seeCosts }
 * Pages without `view` are hidden from the menu and blocked by URL; missing add/edit/delete hide those buttons.
 * The same page keys and actions are checked by firebase/firestore.rules (`can(page, action)`).
 */

export const ACTIONS = ['view', 'add', 'edit', 'delete'];
export const ACTION_LABELS = { view: 'View', add: 'Add', edit: 'Edit', delete: 'Delete' };

/** Grantable pages, in menu order. `actions` lists the checkboxes that mean something for the page; `help` says what each covers. */
export const PAGES = [
  { key: 'dashboard', label: 'Dashboard', actions: ['view'], help: {} },
  { key: 'calendar', label: 'Calendar', actions: ['view', 'add', 'edit', 'delete'], help: { add: 'add reminders', edit: 'change reminders', delete: 'delete reminders' } },
  { key: 'sales', label: 'Sales', actions: ['view', 'add', 'edit', 'delete'], help: { add: 'New sale', edit: 'delivery status, reschedule', delete: 'cancel a sale' } },
  { key: 'payments', label: 'Collections & payments', actions: ['view', 'add', 'edit', 'delete'], help: { add: 'record payments and promises', edit: 'change a promised date', delete: 'void a payment' } },
  { key: 'customers', label: 'Customers', actions: ['view', 'add', 'edit', 'delete'], help: { add: 'new customer', edit: 'details, contacts, photos, map pin', delete: 'archive, delete photos' } },
  { key: 'items', label: 'Items & stock', actions: ['view', 'add', 'edit', 'delete'], help: { add: 'new item', edit: 'edit item, adjust, open sack, stock count, prices', delete: 'archive an item' } },
  { key: 'restocks', label: 'Restocks', actions: ['view', 'add', 'edit', 'delete'], help: { add: 'new order', edit: 'edit, receive, edit delivery, close', delete: 'cancel an order' } },
  { key: 'suppliers', label: 'Suppliers', actions: ['view', 'add', 'edit', 'delete'], help: { add: 'new supplier', edit: 'edit supplier', delete: 'archive a supplier' } },
  { key: 'expenses', label: 'Expenses', actions: ['view', 'add', 'delete'], help: { add: 'record an expense', delete: 'void an expense' } },
  { key: 'reports', label: 'Reports', actions: ['view'], help: { view: 'incl. print and CSV' } },
  { key: 'openingBalances', label: 'Opening balances', actions: ['view', 'add', 'delete'], help: { add: 'enter an opening balance', delete: 'cancel one' } },
  { key: 'activity', label: 'Activity log', actions: ['view'], help: {} },
  { key: 'settings', label: 'Business settings', actions: ['view', 'edit'], help: { view: 'Settings → General and Sales', edit: 'save changes' } },
];
export const PAGE_KEYS = PAGES.map((p) => p.key);
const PAGE_BY_KEY = Object.fromEntries(PAGES.map((p) => [p.key, p]));

export const isAdmin = (user) => !!user && user.role === 'owner';

/** Clean a permissions map: known pages/actions only, booleans, and View switched on whenever another action is. */
export function normalizePermissions(input) {
  const src = input && typeof input === 'object' ? input : {};
  const out = {};
  for (const page of PAGES) {
    const p = src[page.key] && typeof src[page.key] === 'object' ? src[page.key] : {};
    const row = {};
    for (const a of page.actions) row[a] = p[a] === true;
    if (page.actions.some((a) => a !== 'view' && row[a])) row.view = true;
    out[page.key] = row;
  }
  out.seeCosts = src.seeCosts === true;
  return out;
}

export const emptyPermissions = () => normalizePermissions({});
export function fullPermissions() {
  const p = {};
  for (const page of PAGES) p[page.key] = Object.fromEntries(page.actions.map((a) => [a, true]));
  return normalizePermissions({ ...p, seeCosts: true });
}

/** May this signed-in user do `action` on `page`? The admin may do everything. */
export function can(user, page, action = 'view') {
  if (!user) return false;
  if (isAdmin(user)) return true;
  if (user.role !== 'staff') return false;
  const def = PAGE_BY_KEY[page];
  if (!def || !def.actions.includes(action)) return false;
  const perms = user.permissions || {};
  return !!(perms[page] && perms[page][action] === true);
}

export const canSeeCosts = (user) => isAdmin(user) || !!(user && user.role === 'staff' && user.permissions && user.permissions.seeCosts === true);

/** Settings tabs: 'all' = everyone, 'admin' = admin only, otherwise a page key needing View. */
export const SETTINGS_TAB_ACCESS = { general: 'settings', sales: 'settings', appearance: 'all', account: 'all', members: 'admin', system: 'admin' };
export function canOpenSettingsTab(user, tab) {
  const rule = SETTINGS_TAB_ACCESS[tab];
  if (!rule) return false;
  if (rule === 'all') return true;
  if (rule === 'admin') return isAdmin(user);
  return can(user, rule, 'view');
}

/**
 * What a path needs: { page, action } | { admin: true } | null (no restriction, e.g. Settings itself).
 * More specific paths come first.
 */
export function requirementOf(path) {
  const p = String(path || '/');
  if (p === '/') return { page: 'dashboard', action: 'view' };
  if (p === '/sales/new') return { page: 'sales', action: 'add' };
  if (p === '/restocks/new') return { page: 'restocks', action: 'add' };
  if (/^\/restocks\/[^/]+\/edit$/.test(p)) return { page: 'restocks', action: 'edit' };
  const first = p.split('/')[1];
  const map = {
    calendar: 'calendar', sales: 'sales', collections: 'payments', customers: 'customers',
    items: 'items', movements: 'items', 'stock-count': 'items', restocks: 'restocks', suppliers: 'suppliers',
    expenses: 'expenses', reports: 'reports', 'opening-balances': 'openingBalances', activity: 'activity',
  };
  if (map[first]) return { page: map[first], action: 'view' };
  if (first === 'backup') return { admin: true };
  return null;
}

export function canOpenPath(user, path) {
  const req = requirementOf(path);
  if (!req) return true;
  if (req.admin) return isAdmin(user);
  return can(user, req.page, req.action);
}

/** Where to send a user whose start page is hidden: the first menu path they may open, else Settings. */
export function firstAllowedPath(user, paths) {
  return (paths || []).find((p) => canOpenPath(user, p)) || '/settings/account';
}

/** Short summary for the Members list, e.g. "Sales, Customers (view only) · costs hidden". */
export function permissionSummary(perms) {
  const p = normalizePermissions(perms);
  const parts = [];
  for (const page of PAGES) {
    const row = p[page.key];
    if (!row.view) continue;
    const extra = page.actions.filter((a) => a !== 'view');
    const onlyView = extra.length > 0 && extra.every((a) => !row[a]);
    parts.push(page.label + (onlyView ? ' (view only)' : ''));
  }
  if (!parts.length) return 'No pages';
  return parts.join(', ') + (p.seeCosts ? ' · sees costs' : ' · costs hidden');
}

/** Members' app-made sign-in email (D-076): never shown, never mailed. */
export const MEMBER_EMAIL_DOMAIN = 'members.rj-ims.example.com';
export function memberEmail(username, rand = Math.random) {
  const tag = Array.from({ length: 10 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(rand() * 36)]).join('');
  return `${username}.${tag}@${MEMBER_EMAIL_DOMAIN}`;
}
export const isMemberEmail = (email) => String(email || '').toLowerCase().endsWith('@' + MEMBER_EMAIL_DOMAIN);
