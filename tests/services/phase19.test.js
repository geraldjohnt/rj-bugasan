/* Phase 19 — customer "Care of" (D-083), work company (D-084), report search (D-085), aging due date (D-086). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockAdapter } from '../../src/data/mockAdapter.js';
import { validateCustomerForm, matchesCustomer, careOfName, workSuggestions, workCompany } from '../../src/domain/customers.js';
import { createCustomer, updateCustomer } from '../../src/data/customerService.js';
import { filterReportData, filterItemRows, receivablesAging, csvLine } from '../../src/domain/reports.js';
import { loadSampleData } from '../../src/data/sampleData.js';

const actor = { uid: 'u1', displayName: 'Owner' };
const form = (o = {}) => validateCustomerForm({ name: 'Aling Nena', type: 'Store', contactNumber: '0917 123 4567', ...o });

test('Care of: optional; name needed when number or notes are given; number must be valid', () => {
  assert.equal(form().data.careOf, null);
  assert.equal(form({ careOfName: '  ', careOfContact: '', careOfNotes: ' ' }).data.careOf, null);
  const ok = form({ careOfName: ' Rodel ', careOfContact: '0921 555 0701', careOfNotes: 'Collects' });
  assert.deepEqual(ok.errors, {});
  assert.deepEqual(ok.data.careOf, { name: 'Rodel', contactNumber: '0921 555 0701', notes: 'Collects' });
  assert.deepEqual(form({ careOfName: 'Rodel' }).data.careOf, { name: 'Rodel', contactNumber: '', notes: '' });
  assert.ok(form({ careOfContact: '0921 555 0701' }).errors.careOfName);
  assert.ok(form({ careOfNotes: 'x' }).errors.careOfName);
  assert.ok(form({ careOfName: 'Rodel', careOfContact: 'abc' }).errors.careOfContact);
  assert.ok(form({ careOfName: 'x'.repeat(121) }).errors.careOfName);
  assert.ok(form({ careOfName: 'R', careOfNotes: 'x'.repeat(501) }).errors.careOfNotes);
});

test('work details: all optional, trimmed, length limits; suggestions for company and position', () => {
  assert.equal(form().data.work, null);
  const w = form({ workCompany: '  ABC   Manufacturing ', workPosition: 'Operator', workPayday: '15th and 30th' }).data.work;
  assert.deepEqual(w, { company: 'ABC Manufacturing', position: 'Operator', department: '', address: '', payday: '15th and 30th', notes: '' });
  assert.deepEqual(form({ workPosition: 'Operator' }).errors, {}); // position alone is fine
  assert.ok(form({ workCompany: 'x'.repeat(121) }).errors.workCompany);
  assert.ok(form({ workPosition: 'x'.repeat(81) }).errors.workPosition);
  assert.ok(form({ workAddress: 'x'.repeat(201) }).errors.workAddress);
  assert.ok(form({ workNotes: 'x'.repeat(501) }).errors.workNotes);
  const cs = [{ work: { company: 'Zeta Corp', position: 'Clerk' } }, { work: { company: 'ABC' } }, { work: { company: 'abc', position: 'Clerk' } }, {}, { work: null }];
  assert.deepEqual(workSuggestions(cs, 'company'), ['ABC', 'Zeta Corp']);
  assert.deepEqual(workSuggestions(cs, 'position'), ['Clerk']);
  assert.equal(workCompany(cs[0]), 'Zeta Corp');
  assert.equal(workCompany({}), '');
});

test('search matches the Care of name and work company (not the Care of phone, notes or the position)', () => {
  const c = { name: 'Aling Nena', contactNumber: '0917 123 4567', work: { company: 'ABC Manufacturing', position: 'Machine operator', department: 'Production', address: '', payday: '', notes: '' }, careOf: { name: 'Rodel Bautista', contactNumber: '0921 555 0701', notes: 'Handles collection' } };
  assert.ok(matchesCustomer(c, 'rodel'));
  assert.ok(matchesCustomer(c, 'abc manu'));
  assert.ok(!matchesCustomer(c, '0921 555'));
  assert.ok(!matchesCustomer(c, 'handles'));
  assert.ok(!matchesCustomer(c, 'machine'));
  assert.ok(!matchesCustomer(c, 'production'));
  assert.equal(careOfName(c), 'Rodel Bautista');
  assert.equal(careOfName({ careOf: null }), '');
  assert.ok(!matchesCustomer({ name: 'X', careOf: null }, 'rodel'));
});

test('services: Care of and work details saved on create, changed and cleared on edit (activity log records it)', async () => {
  const a = createMockAdapter();
  const id = await createCustomer(a, actor, form({ careOfName: 'Rodel', workCompany: 'ABC' }).data);
  let c = await a.get('customers', id);
  assert.deepEqual(c.careOf, { name: 'Rodel', contactNumber: '', notes: '' });
  assert.equal(c.work.company, 'ABC');
  assert.deepEqual(await updateCustomer(a, actor, id, form({ careOfName: 'Rodel', workCompany: 'ABC' }).data), { changed: false });
  await updateCustomer(a, actor, id, form({ careOfName: 'Pedro', careOfNotes: 'New handler', workPosition: 'Clerk' }).data);
  c = await a.get('customers', id);
  assert.deepEqual(c.careOf, { name: 'Pedro', contactNumber: '', notes: 'New handler' });
  assert.equal(c.work.company, '');
  assert.equal(c.work.position, 'Clerk');
  await updateCustomer(a, actor, id, form().data);
  c = await a.get('customers', id);
  assert.equal(c.careOf, null);
  assert.equal(c.work, null);
  const logs = await a.query('activityLogs', {});
  assert.ok(logs.some((l) => l.action === 'CUSTOMER_UPDATE' && l.changes && l.changes.careOf && l.changes.careOf.to.name === 'Pedro'));
});

test('report search: customer reports match customer, Care of and company; item/supplier reports match names', () => {
  const customersById = new Map([
    ['c1', { id: 'c1', name: 'Aling Nena', careOf: { name: 'Rodel', contactNumber: '', notes: '' } }],
    ['c2', { id: 'c2', name: 'Mang Tonyo', careOf: { name: 'Rodel', contactNumber: '', notes: '' } }],
    ['c3', { id: 'c3', name: 'Josie', work: { company: 'ABC Manufacturing' } }],
  ]);
  const ctx = { customersById, matchCustomer: matchesCustomer, skuById: new Map([['i1', 'RJ-DIN-001']]) };
  const d = {
    sales: [{ id: 'S-1', customerId: 'c1', customerName: 'Aling Nena', lines: [{ itemId: 'i1', itemName: 'Dinorado' }] },
      { id: 'S-2', customerId: 'c2', customerName: 'Mang Tonyo', lines: [] }, { id: 'S-3', customerId: 'c3', customerName: 'Josie', lines: [] }],
    payments: [{ id: 'P-1', saleId: 'S-1', customerId: 'c1', customerName: 'Aling Nena' }, { id: 'P-2', saleId: 'S-3', customerId: 'c3', customerName: 'Josie' }],
    rows: [{ saleId: 'S-1', customerId: 'c1', customerName: 'Aling Nena' }, { saleId: 'S-2', customerId: 'c2', customerName: 'Mang Tonyo' }],
    items: [{ id: 'i1', name: 'Dinorado' }, { id: 'i2', name: 'Malagkit' }],
    movements: [{ itemId: 'i1', itemName: 'Dinorado', reason: 'Spillage' }, { itemId: 'i2', itemName: 'Malagkit', reason: 'Spoilage' }],
    restocks: [{ id: 'R-1', supplierName: 'Golden Grains' }, { id: 'R-2', supplierName: 'Farm Coop' }],
  };
  assert.deepEqual(filterReportData('sales', d, 'rodel', ctx).sales.map((s) => s.id), ['S-1', 'S-2']);
  assert.deepEqual(filterReportData('sales', d, 'ABC', ctx).sales.map((s) => s.id), ['S-3']);
  assert.deepEqual(filterReportData('sales', d, 'rj-din', ctx).sales.map((s) => s.id), ['S-1']);
  assert.deepEqual(filterReportData('cash', d, 'Rodel', ctx).payments.map((p) => p.id), ['P-1']);
  assert.deepEqual(filterReportData('aging', d, 'rodel', ctx).rows.map((r) => r.saleId), ['S-1', 'S-2']);
  assert.deepEqual(filterReportData('aging', d, 'tonyo', ctx).rows.map((r) => r.saleId), ['S-2']);
  assert.deepEqual(filterReportData('inventory', d, 'malag', ctx).items.map((i) => i.id), ['i2']);
  assert.deepEqual(filterReportData('movements', d, 'spill', ctx).movements.map((m) => m.itemId), ['i1']);
  assert.deepEqual(filterReportData('restocks', d, 'golden', ctx).restocks.map((r) => r.id), ['R-1']);
  assert.equal(filterReportData('sales', d, '  ', ctx), d);
  assert.equal(filterReportData('pnl', d, 'rodel', ctx), d);
  assert.deepEqual(filterItemRows([{ itemId: 'i1', itemName: 'Dinorado' }, { itemId: 'i2', itemName: 'Malagkit' }], 'RJ-DIN', ctx.skuById).map((r) => r.itemId), ['i1']);
  assert.equal(csvLine('Search: "Rodel"'), '"Search: ""Rodel"""\r\n');
});

test('aging due date: earliest unpaid due date (oldest overdue, else next upcoming)', () => {
  const row = (o) => ({ status: 'PENDING', amountC: 1000, paidC: 0, customerId: 'c1', customerName: 'A', ...o });
  const a = receivablesAging([row({ dueDate: '2026-12-15' }), row({ dueDate: '2026-11-10' }), row({ dueDate: '2026-11-20' }),
    row({ customerId: 'c2', customerName: 'B', dueDate: '2026-12-31' }), row({ customerId: 'c2', customerName: 'B', dueDate: '2026-12-05' }),
    row({ customerId: 'c3', customerName: 'C', dueDate: null })], '2026-11-30');
  const by = Object.fromEntries(a.customers.map((c) => [c.customerId, c]));
  assert.equal(by.c1.dueDate, '2026-11-10'); // oldest overdue
  assert.equal(by.c2.dueDate, '2026-12-05'); // none overdue → next coming up
  assert.equal(by.c3.dueDate, null);
});

test('sample data: two customers share a Care of, two share a work company; a second load adds nothing', async () => {
  const a = createMockAdapter();
  await loadSampleData(a, actor, '2026-11-30');
  const all = await a.query('customers', {});
  assert.deepEqual(all.filter((c) => careOfName(c) === 'Rodel Bautista').map((c) => c.name).sort(), ["Aling Nena's Sari-sari Store", 'Mang Tonyo Carinderia']);
  assert.equal(all.filter((c) => workCompany(c) === 'ABC Manufacturing').length, 2);
  const before = (await a.query('activityLogs', {})).length;
  await loadSampleData(a, actor, '2026-11-30');
  assert.equal((await a.query('activityLogs', {})).length, before);
});
