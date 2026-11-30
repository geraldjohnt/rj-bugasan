/*
 * Notifications (Phase 20, D-087 … D-089). Pure functions: worked out live from the loaded records, nothing is stored.
 *  - attentionItems: the Dashboard "Needs attention" list (overdue, due today, out/low stock, deliveries, restocks).
 *  - todayItems: what happens today (payments due, promised payments, pending deliveries, expected restocks, calendar events).
 *  - buildNotifications: pinned backup notice + attention + today, filtered by the user's page permissions.
 */
import { formatMoney } from './money.js';
import { groupCollections } from './collections.js';
import { inventorySummary } from './inventory.js';
import { isOpenRestock } from './purchasing.js';
import { buildEvents, CAL } from './calendar.js';
import { backupAge, backupIsDue, BACKUP_REMINDER_DAYS } from './backup.js';

/**
 * The "Needs attention" entries. src: { rows (open installments), items, pending (sales with fulfillment PENDING),
 * restocks (open restocks) }. Each entry: { id, icon, tone, to, text, page } — page = permission page key.
 */
export function attentionItems({ rows = [], items = [], pending = [], restocks = [] }, now) {
  const groups = groupCollections(rows, now);
  const inv = inventorySummary(items);
  const deliveries = pending.filter((s) => s.status === 'ACTIVE');
  const lateDeliveries = deliveries.filter((s) => s.deliveryDate && s.deliveryDate < now);
  const lateRestocks = restocks.filter((r) => isOpenRestock(r) && r.expectedDate && r.expectedDate <= now);
  const out = [];
  if (groups.OVERDUE.rows.length) out.push({ id: 'overdue', icon: 'collections', tone: 'danger', to: '/collections/overdue', page: 'payments', text: `${groups.OVERDUE.rows.length} overdue installment(s) · ${formatMoney(groups.OVERDUE.totalC)}` });
  if (groups.TODAY.rows.length) out.push({ id: 'due-today', icon: 'collections', tone: 'warning', to: '/collections/today', page: 'payments', text: `${groups.TODAY.rows.length} due today · ${formatMoney(groups.TODAY.totalC)}` });
  if (inv.outCount) out.push({ id: 'out', icon: 'items', tone: 'danger', to: '/items', page: 'items', text: `${inv.outCount} item(s) out of stock` });
  if (inv.lowCount) out.push({ id: 'low', icon: 'items', tone: 'warning', to: '/items', page: 'items', text: `${inv.lowCount} item(s) low on stock` });
  if (lateDeliveries.length) out.push({ id: 'late-deliveries', icon: 'restocks', tone: 'warning', to: '/sales', page: 'sales', text: `${lateDeliveries.length} delivery(ies) past their date` });
  if (deliveries.length > lateDeliveries.length) out.push({ id: 'pending-deliveries', icon: 'restocks', tone: 'info', to: '/sales', page: 'sales', text: `${deliveries.length - lateDeliveries.length} delivery(ies) pending` });
  if (lateRestocks.length) out.push({ id: 'restocks', icon: 'receive', tone: 'info', to: '/restocks', page: 'restocks', text: `${lateRestocks.length} restock(s) expected by today` });
  return out;
}

const TODAY_KINDS = {
  [CAL.PAYMENT_DUE]: { icon: 'collections', page: 'payments', label: 'Payment due' },
  [CAL.PROMISE]: { icon: 'reschedule', page: 'payments', label: 'Promised payment' },
  [CAL.DELIVERY]: { icon: 'restocks', page: 'sales', label: 'Delivery' },
  [CAL.RESTOCK]: { icon: 'receive', page: 'restocks', label: 'Restock' },
  [CAL.OTHER]: { icon: 'calendar', page: 'calendar', label: 'Event' },
};

/**
 * Today's entries from the calendar sources. src: { rows, pending, restocks, custom } (custom = today's calendar
 * events). Only things still to do: payments due today, promises for today, pending deliveries and expected restocks
 * dated today, and the owner's own events. Each: { id, icon, page, kind, title, detail, to, time }.
 */
export function todayItems({ rows = [], pending = [], restocks = [], custom = [] }, now) {
  return buildEvents({ sales: pending, rows, restocks, custom }, now)
    .filter((e) => e.date === now && TODAY_KINDS[e.category] && !e.done && e.category !== CAL.SALE)
    .map((e) => ({
      id: e.id, kind: TODAY_KINDS[e.category].label, icon: TODAY_KINDS[e.category].icon, page: TODAY_KINDS[e.category].page,
      title: e.title, detail: e.custom ? (e.custom.note || '') : e.detail, to: e.to || '/calendar', time: e.time || '',
    }));
}

/** The pinned backup notice for the owner, or null (D-044 reminder; D-087 moves it into the bell). */
export function backupNotice(backupDoc, isOwner) {
  if (!isOwner || backupDoc === undefined) return null;
  const age = backupAge(backupDoc && backupDoc.lastBackupAt);
  if (!backupIsDue(age)) return null;
  return {
    id: 'backup', icon: 'backup', tone: 'warning', to: '/backup',
    text: age === null ? 'No backup has been downloaded yet.' : `The last backup is ${age} days old.`,
    detail: `Download a backup at least every ${BACKUP_REMINDER_DAYS} days and keep it somewhere safe.`,
  };
}

/**
 * Everything the bell shows. can(page) = may the user view that page. Returns { pinned, attention, today, count }.
 */
export function buildNotifications(src, now, { can = () => true, isOwner = false } = {}) {
  const pinned = backupNotice(src.backup, isOwner);
  const attention = attentionItems(src, now).filter((a) => can(a.page));
  const today = todayItems(src, now).filter((t) => can(t.page));
  return { pinned, attention, today, count: (pinned ? 1 : 0) + attention.length + today.length };
}
