/*
 * E2E: Phase 19 — customer Care of (D-083), work details (D-084), report search with Care of column (D-085) and the
 * Receivables aging due date (D-086), in demo mode (Firebase config forced to null), opened via file://.
 * Usage: node tests/e2e/phase19.e2e.js [build|dist] [screenshotDir]
 */
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const folder = path.resolve(process.argv[2] || 'build');
const shots = process.argv[3];
const url = 'file://' + path.join(folder, 'index.html');
const results = [];
let failed = 0;
async function step(name, fn) {
  try { await fn(); results.push(`PASS ${name}`); }
  catch (e) { failed++; results.push(`FAIL ${name}\n     ${String(e.message).split('\n').slice(0, 4).join(' | ')}`); }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1366, height: 860 }, acceptDownloads: true });
await context.addInitScript(() => {
  Object.defineProperty(window, 'RJ_FIREBASE_CONFIG', { configurable: false, get: () => null, set: () => {} });
  window.__printed = [];
  window.print = () => { const r = document.querySelector('.print-root'); window.__printed.push(r ? r.innerText : ''); window.dispatchEvent(new Event('afterprint')); };
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const shot = async (name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, name + '.png'), fullPage: true }); } };
const toast = (text) => page.waitForSelector(`.toast:has-text("${text}")`);
const search = (text) => page.fill('.toolbar input[type="search"]', text);
const rowNames = () => page.locator('tbody tr').allInnerTexts();
const dlg = (label) => page.locator('.dialog .field').filter({ has: page.locator('.field-label', { hasText: new RegExp('^' + label.replace(/[()]/g, '\\$&') + '( \\*)?$') }) }).locator('input, select, textarea').first();
const wide = '?from=2000-01-01&to=2099-12-31';

await step('Sign in and load sample data (Care of and work details)', async () => {
  await page.goto(url + '#/settings/system');
  await page.fill('input[autocomplete="username"]', 'owner');
  await page.fill('input[autocomplete="current-password"]', 'demo1234');
  await page.click('button[type="submit"]');
  await page.click('.panel button:has-text("Load sample data")');
  await page.fill('.dialog input[autocomplete="current-password"]', 'demo1234');
  await page.click('.dialog-footer button:has-text("Load sample data")');
  await toast('Sample data loaded');
});

await step('Customers list: Care of and company sub-text; search by Care of and company, not position', async () => {
  await page.goto(url + '#/customers');
  await page.waitForSelector('tr:has-text("Aling Nena") .cell-sub:has-text("Care of Rodel Bautista")');
  await page.waitForSelector('tr:has-text("Josie Reyes") .cell-sub:has-text("Works at ABC Manufacturing")');
  await search('rodel');
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 2);
  const r = (await rowNames()).join('|');
  expect(r.includes('Aling Nena') && r.includes('Mang Tonyo'), r);
  await search('abc manu');
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 2);
  expect((await rowNames()).join('|').includes('Carmen Dela Cruz'), 'Carmen missing');
  await search('machine operator');
  await page.waitForSelector('text=No matching customers');
  await shot('01-customers');
});

let josieUrl = '';
await step('Customer details show work details (position, payday) and Care of', async () => {
  await search('josie');
  await page.click('tbody a:has-text("Josie Reyes")');
  await page.waitForSelector('dt:has-text("Work details")');
  josieUrl = page.url().slice(page.url().indexOf('#'));
  const dd = await page.locator('div:has(> dt:has-text("Work details")) dd').innerText();
  expect(dd.includes('ABC Manufacturing') && dd.includes('Machine operator') && dd.includes('Payday: 15th and 30th') && dd.includes('Plant 2'), dd);
  expect((await page.locator('div:has(> dt:has-text("Care of")) dd').innerText()).trim() === '—', 'care of should be empty');
  await shot('02-details');
});

await step('Add customer: Care of name required with its number; company and position suggested', async () => {
  await page.goto(url + '#/customers');
  await page.click('button:has-text("Add customer")');
  const opts = await page.$$eval('#work-company-names option', (o) => o.map((x) => x.value));
  expect(opts.includes('ABC Manufacturing'), 'company suggestions ' + opts);
  const pos = await page.$$eval('#work-position-names option', (o) => o.map((x) => x.value));
  expect(pos.includes('Machine operator') && pos.includes('Quality inspector'), 'position suggestions ' + pos);
  await dlg('Name').fill('Nora Villanueva');
  await dlg('Contact number').fill('0917 555 0909');
  await dlg('Care of contact number').fill('0918 555 0808');
  await page.click('.dialog-footer button:has-text("Add customer")');
  await page.waitForSelector('.dialog .field-error:has-text("Care of name")');
  await dlg('Care of').fill('Rodel Bautista');
  await dlg('Care of notes').fill('Orders for her store');
  await dlg('Work (company)').fill('ABC Manufacturing');
  await dlg('Position').fill('Cashier');
  await shot('03-form');
  await page.click('.dialog-footer button:has-text("Add customer")');
  await toast('Nora Villanueva added');
  await page.waitForSelector('dt:has-text("Care of")');
  const co = await page.locator('div:has(> dt:has-text("Care of")) dd').innerText();
  expect(co.includes('Rodel Bautista') && co.includes('0918 555 0808') && co.includes('Orders for her store'), co);
});

await step('Edit customer: clearing Care of removes it', async () => {
  await page.click('button:has-text("Edit")');
  await dlg('Care of').fill('');
  await dlg('Care of contact number').fill('');
  await dlg('Care of notes').fill('');
  await page.click('.dialog-footer button:has-text("Save changes")');
  await page.waitForSelector('.dialog', { state: 'detached' });
  await page.waitForFunction(() => { const d = [...document.querySelectorAll('dt')].find((x) => x.textContent === 'Care of'); return d && d.nextElementSibling.textContent.trim() === '—'; });
});

await step('New sale customer picker finds customers by Care of and company', async () => {
  await page.goto(url + '#/sales/new');
  const box = page.locator('.panel').filter({ has: page.locator('.panel-title', { hasText: 'Customer' }) }).locator('input[role="combobox"]');
  await box.click(); await box.fill('rodel');
  await page.waitForSelector('.combobox-option:has-text("Aling Nena")');
  const o = (await page.locator('.combobox-option').allInnerTexts()).join('|');
  expect(o.includes('Mang Tonyo') && !o.includes('Josie'), o);
  await box.fill('abc manufacturing');
  await page.waitForSelector('.combobox-option:has-text("Josie Reyes")');
  await page.keyboard.press('Escape');
});

await step('Collections search matches Care of', async () => {
  await page.goto(url + '#/collections');
  await page.waitForSelector('.toolbar input[type="search"]');
  await search('rodel');
  await page.waitForTimeout(200);
  const t = await page.locator('main').innerText();
  expect(t.includes('Aling Nena') && !t.includes('Josie Reyes') && !t.includes('Carmen Dela Cruz'), 'collections filter');
});

await step('Reports: Sales search by Care of keeps only those customers\' batch rows; Cash shows a Care of column', async () => {
  await page.goto(url + '#/reports/sales' + wide);
  await page.waitForSelector('.toolbar input[type="search"]');
  const allSales = Number(await page.locator('.stat:has(.stat-label:text-is("Sales")) .stat-value').innerText());
  await search('Rodel');
  await page.waitForSelector('text=Showing only matches for “Rodel”');
  await page.waitForFunction((n) => { const v = document.querySelector('.stat-value'); return v && Number(v.textContent) < n && Number(v.textContent) >= 2; }, allSales);
  expect(await page.locator('tbody tr').count() >= 1, 'batch rows for the matching sales');
  await page.goto(url + '#/reports/cash' + wide);
  await search('Rodel');
  await page.waitForSelector('th:has-text("Care of")');
  const rows = await rowNames();
  expect(rows.length >= 1 && rows.every((r) => (r.includes('Aling Nena') || r.includes('Mang Tonyo')) && r.includes('Rodel Bautista')), rows.join('|'));
  await page.goto(url + '#/reports/sales' + wide);
  await search('zzz-nothing');
  await page.waitForSelector('text=No matches');
  await shot('04-report-sales');
});

await step('Reports: Care of column hidden when no shown row has one; P&L has no search', async () => {
  await page.goto(url + '#/reports/cash' + wide);
  await search('Josie');
  await page.waitForSelector('tbody tr:has-text("Josie Reyes")');
  expect(!(await page.locator('th:has-text("Care of")').count()), 'care of column shown');
  await page.goto(url + '#/reports/pnl' + wide);
  await page.waitForSelector('text=Net profit');
  expect(!(await page.locator('.toolbar input[type="search"]').count()), 'pnl has search');
  await page.goto(url + '#/reports/inventory');
  await search('malagkit');
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1);
});

await step('Receivables aging: due date column; search by Care of; print and CSV state the search', async () => {
  await page.goto(url + '#/reports/aging');
  await page.waitForSelector('th:has-text("Due date")');
  await search('rodel');
  await page.waitForSelector('th:has-text("Care of")');
  const rows = await rowNames();
  expect(rows.length === 2 && rows.every((r) => /\d{4}|—/.test(r)), rows.join('|'));
  await page.evaluate(() => { window.__printed = []; });
  await page.click('button:has-text("Print / PDF")');
  await page.waitForFunction(() => window.__printed.length > 0);
  const printed = await page.evaluate(() => window.__printed[0]);
  expect(printed.includes('Search: rodel') && printed.includes('Due date') && printed.includes('Care of') && printed.includes('Aling Nena') && printed.includes('Mang Tonyo'), printed.slice(0, 300));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Export CSV")')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8').replace(/^﻿/, '');
  const lines = csv.split('\r\n');
  expect(lines[0] === 'Search: rodel' && lines[2].startsWith('Customer,Care of,Due date'), lines.slice(0, 3).join(' / '));
  expect(csv.includes('Aling Nena') && csv.includes('Mang Tonyo') && csv.includes('Rodel Bautista') && !csv.includes('Carmen'), 'csv rows');
  await shot('05-aging');
});

await step('Phone width: customer form fits without sideways scrolling', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url + josieUrl);
  await page.click('button:has-text("Edit")');
  await page.waitForSelector('.dialog legend:has-text("Work details")');
  const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await shot('06-phone-form');
  expect(o <= 1, 'overflow ' + o + 'px');
  await page.setViewportSize({ width: 1366, height: 860 });
});

await step('No console errors', async () => { expect(!errors.length, errors.join('\n')); });

await browser.close();
console.log(results.join('\n'));
console.log(failed ? `\n${failed} step(s) FAILED` : `\nAll ${results.length} steps passed`);
process.exit(failed ? 1 : 0);
