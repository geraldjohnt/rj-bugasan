/* Phase 20 — notification bell contents (D-087 … D-089). Pure functions, no I/O. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attentionItems, todayItems, backupNotice, buildNotifications } from '../../src/domain/notifications.js';

const NOW = '2026-11-30';
const row = (o) => ({ id: 'S1-1', saleId: 'S1', customerName: 'Nena', kind: 'INSTALLMENT', no: 1, count: 2, amountC: 10000, paidC: 0, status: 'PENDING', ...o });
const src = {
  rows: [
    row({ id: 'S1-1', dueDate: '2026-11-20' }), // overdue
    row({ id: 'S1-2', no: 2, dueDate: NOW }), // due today
    row({ id: 'S2-1', saleId: 'S2', customerName: 'Tonyo', dueDate: '2026-12-10', promises: [{ date: NOW, amountC: 5000, madeOn: '2026-11-25', paymentId: null, at: 'x' }] }),
    row({ id: 'S3-1', saleId: 'S3', dueDate: '2026-12-31' }), // not today
  ],
  items: [{ id: 'i1', name: 'A', status: 'ACTIVE', qtyH: 0, minStockH: 100 }, { id: 'i2', name: 'B', status: 'ACTIVE', qtyH: 50, minStockH: 100 }, { id: 'i3', name: 'C', status: 'ACTIVE', qtyH: 999, minStockH: 100 }],
  pending: [
    { id: 'S4', status: 'ACTIVE', kind: 'SALE', saleDate: '2026-11-28', customerName: 'Josie', totalC: 1, fulfillment: 'PENDING', deliveryDate: NOW },
    { id: 'S5', status: 'ACTIVE', kind: 'SALE', saleDate: '2026-11-20', customerName: 'Late', totalC: 1, fulfillment: 'PENDING', deliveryDate: '2026-11-25' },
  ],
  restocks: [
    { id: 'R1', status: 'ORDERED', supplierName: 'Golden', expectedDate: NOW, receipts: [] },
    { id: 'R2', status: 'ORDERED', supplierName: 'Coop', expectedDate: '2026-12-05', receipts: [] },
  ],
  custom: [{ id: 'e1', title: 'Collection round', date: NOW, time: '14:00', note: '' }],
};

test('Needs attention: same entries as the Dashboard (overdue, due today, stock, deliveries, restocks)', () => {
  const a = attentionItems(src, NOW);
  assert.deepEqual(a.map((x) => x.id), ['overdue', 'due-today', 'out', 'low', 'late-deliveries', 'pending-deliveries', 'restocks']);
  assert.equal(a[0].text, '1 overdue installment(s) · ₱100.00');
  assert.equal(a[0].tone, 'danger');
  assert.deepEqual(attentionItems({}, NOW), []);
});

test('Today: payments due, promises, pending deliveries, expected restocks and calendar events dated today only', () => {
  const t = todayItems(src, NOW);
  const kinds = t.map((x) => x.kind).sort();
  assert.deepEqual(kinds, ['Delivery', 'Event', 'Payment due', 'Promised payment', 'Restock'].sort());
  assert.ok(t.find((x) => x.kind === 'Delivery').title.includes('Josie'));
  assert.ok(t.find((x) => x.kind === 'Restock').title.includes('Golden'));
  assert.equal(t.find((x) => x.kind === 'Event').to, '/calendar');
  assert.equal(t.find((x) => x.kind === 'Event').time, '14:00');
  // a delivery already done today is not a notification
  const done = todayItems({ pending: [{ ...src.pending[0], fulfillment: 'DELIVERED' }] }, NOW);
  assert.equal(done.length, 0);
});

test('backup notice: owner only, when no backup or older than the reminder days', () => {
  assert.equal(backupNotice(null, false), null);
  assert.equal(backupNotice(undefined, true), null); // still loading
  assert.match(backupNotice(null, true).text, /No backup/);
  assert.equal(backupNotice({ lastBackupAt: new Date().toISOString() }, true), null);
  const old = new Date(Date.now() - 20 * 86400000).toISOString();
  assert.match(backupNotice({ lastBackupAt: old }, true).text, /days old/);
});

test('buildNotifications: pinned backup, permission filter, count', () => {
  const all = buildNotifications({ ...src, backup: null }, NOW, { isOwner: true });
  assert.ok(all.pinned);
  assert.equal(all.count, 1 + all.attention.length + all.today.length);
  // a member who may only view Sales sees deliveries only, and no backup notice
  const m = buildNotifications({ ...src, backup: null }, NOW, { can: (p) => p === 'sales', isOwner: false });
  assert.equal(m.pinned, null);
  assert.deepEqual(m.attention.map((x) => x.page), ['sales', 'sales']);
  assert.deepEqual(m.today.map((x) => x.kind), ['Delivery']);
});
