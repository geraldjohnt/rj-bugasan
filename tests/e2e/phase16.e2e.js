/*
 * E2E: Phase 16 (receipt paper size, D-070) in demo mode (Firebase config forced to null), opened via file://.
 * Each size is set in Settings → Sales, a sale and a payment receipt are printed, and the page is rendered to PDF
 * with the CSS page size so the real paper size and page count are checked.  Usage: node tests/e2e/phase16.e2e.js [build|dist] [screenshotDir]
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
  catch (e) { failed++; results.push(`FAIL ${name}\n     ${String(e.message).split('\n')[0]}`); }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1366, height: 860 } });
await context.addInitScript(() => {
  Object.defineProperty(window, 'RJ_FIREBASE_CONFIG', { configurable: false, get: () => null, set: () => {} });
  // The print portal is kept until the test calls __done(), so the PDF can be rendered from it.
  window.__printed = [];
  window.print = () => { const r = document.querySelector('.print-root'); window.__printed.push(r ? r.innerText : ''); };
  window.__done = () => window.dispatchEvent(new Event('afterprint'));
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const toast = (text) => page.waitForSelector(`.toast:has-text("${text}")`);

const MM = 72 / 25.4;
/** Renders the current print portal to PDF and returns { pages, w, h } in mm (first page). */
async function pdfOf(name) {
  const buf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  if (shots) { fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, name + '.pdf'), buf); }
  const s = buf.toString('latin1');
  const boxes = [...s.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)];
  const pages = (s.match(/\/Type\s*\/Page[^s]/g) || []).length;
  return { pages, w: Math.round(Number(boxes[0][1]) / MM), h: Math.round(Number(boxes[0][2]) / MM) };
}
async function setSize(label) {
  await page.goto(url + '#/settings/sales');
  await page.click(`.segmented button:text-is("${label}"), [role="radiogroup"] :text-is("${label}")`);
  await page.click('button:has-text("Save changes")');
  await toast('Sales settings saved');
}
let saleId = '';
async function printSale() {
  await page.goto(url + '#/sales/' + saleId);
  await page.evaluate(() => { window.__printed = []; });
  await page.click('.page-header button:has-text("Print receipt")');
  await page.waitForFunction(() => window.__printed.length > 0);
}
async function done() { await page.evaluate(() => window.__done()); await page.waitForFunction(() => !document.querySelector('.print-root')); }

await step('Sign in and load sample data', async () => {
  await page.goto(url + '#/settings/system');
  await page.fill('input[autocomplete="username"]', 'owner');
  await page.fill('input[autocomplete="current-password"]', 'demo1234');
  await page.click('button[type="submit"]');
  await page.click('.panel button:has-text("Load sample data")');
  await page.fill('.dialog input[autocomplete="current-password"]', 'demo1234');
  await page.click('.dialog-footer button:has-text("Load sample data")');
  await toast('Sample data loaded');
  await page.goto(url + '#/sales');
  await page.waitForSelector('.table tbody tr:has-text("Installment") .key-col a');
  saleId = (await page.locator('.table tbody tr:has-text("Installment") .key-col a').first().textContent()).trim();
  expect(saleId, 'no installment sale');
});

await step('Settings → Sales shows Receipt paper size with A5 selected by default', async () => {
  await page.goto(url + '#/settings/sales');
  await page.waitForSelector('.field-label:text-is("Receipt paper size")');
  const checked = await page.locator('.field:has(.field-label:text-is("Receipt paper size")) input[type="radio"]:checked').getAttribute('value');
  expect(checked === 'A5', 'selected: ' + checked);
  expect(await page.isVisible('text=148 × 210 mm'), 'A5 size help');
});

await step('Default A5: sale receipt prints on 148 × 210 mm', async () => {
  await printSale();
  expect(await page.locator('.print-root .doc-receipt[data-paper="A5"]').count() === 1, 'A5 layout');
  const p = await pdfOf('a5-sale');
  expect(p.w === 148 && p.h === 210, JSON.stringify(p));
  await done();
});

await step('A4: sale receipt prints on 210 × 297 mm', async () => {
  await setSize('A4');
  await printSale();
  const p = await pdfOf('a4-sale');
  expect(p.w === 210 && p.h === 297 && p.pages === 1, JSON.stringify(p));
  await done();
});

await step('Half A5: sale receipt prints on 148 × 105 mm with the compact layout and all content', async () => {
  await setSize('Half A5');
  expect(await page.isVisible('text=148 × 105 mm (A5 cut crosswise)'), 'Half A5 help');
  await printSale();
  const text = await page.evaluate(() => window.__printed[0]);
  expect(text.includes(saleId) && /Total/.test(text) && /Payment schedule/i.test(text), text.slice(0, 200));
  const logo = await page.locator('.print-root .doc-logo').evaluate((e) => getComputedStyle(e).width);
  expect(logo === '32px', 'logo ' + logo);
  const p = await pdfOf('half-a5-sale');
  expect(p.w === 148 && p.h === 105, JSON.stringify(p));
  await done();
});

await step('Half A5: payment receipt uses the same size', async () => {
  await page.goto(url + '#/sales/' + saleId);
  await page.evaluate(() => { window.__printed = []; });
  await page.locator('button[aria-label^="Print receipt"]').first().click();
  await page.waitForFunction(() => window.__printed.length > 0);
  expect(/Payment receipt/i.test(await page.evaluate(() => window.__printed[0])), 'payment receipt text');
  const p = await pdfOf('half-a5-payment');
  expect(p.w === 148 && p.h === 105 && p.pages === 1, JSON.stringify(p));
  await done();
});

await step('Statement is not affected by the receipt size', async () => {
  await page.goto(url + '#/sales/' + saleId);
  await page.locator('.page-header a[href*="#/customers/"]').first().click();
  await page.click('[role="tab"]:has-text("Statement")');
  await page.click('button:has-text("Print statement")');
  await page.waitForFunction(() => window.__printed.some((t) => /statement/i.test(t)));
  expect(await page.locator('.print-root .doc-receipt').count() === 0, 'statement uses receipt size');
  expect(await page.locator('.print-root style').count() === 0, 'statement sets a page size');
  await done();
});

await step('Dark theme: statement preview and receipts stay black on white', async () => {
  await page.goto(url + '#/settings/appearance');
  await page.click('.segmented label:has-text("Dark"), .segmented :text-is("Dark")');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark' || getComputedStyle(document.body).backgroundColor !== 'rgb(255, 255, 255)');
  await page.goto(url + '#/sales/' + saleId);
  await page.locator('.page-header a[href*="#/customers/"]').first().click();
  await page.click('[role="tab"]:has-text("Statement")');
  const doc = page.locator('.statement-preview .doc');
  await doc.waitFor();
  const c = await doc.evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
  expect(c[0] === 'rgb(255, 255, 255)' && c[1] === 'rgb(0, 0, 0)', 'statement colors ' + c);
  if (shots) await page.screenshot({ path: path.join(shots, 'dark-statement.png') });
  await printSale();
  const r = await page.locator('.print-root .doc').evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(r === 'rgb(255, 255, 255)', 'receipt background ' + r);
  await done();
  await page.goto(url + '#/settings/appearance');
  await page.click('.segmented label:has-text("Light"), .segmented :text-is("Light")');
});

await step('Back to A5 is saved and used', async () => {
  await setSize('A5');
  await printSale();
  expect(await page.locator('.print-root .doc-receipt[data-paper="A5"]').count() === 1, 'A5 layout again');
  await done();
});

await step('No console errors', async () => { expect(!errors.length, errors.join('\n')); });

await browser.close();
console.log(results.join('\n'));
console.log(failed ? `\n${failed} step(s) FAILED` : `\nAll ${results.length} steps passed`);
process.exit(failed ? 1 : 0);
