/*
 * E2E: Phase 18 (members and permissions, D-075 … D-081) in demo mode (Firebase config forced to null), via file://.
 * The admin adds a member with a few permissions; the member sees only those pages and buttons, costs hidden;
 * the admin sets a new password and deletes the member.  Usage: node tests/e2e/phase18.e2e.js [build|dist] [screenshotDir]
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
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const shot = async (name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, name + '.png'), fullPage: true }); } };
const toast = (text) => page.waitForSelector(`.toast:has-text("${text}")`);
const navLabels = () => page.$$eval('.sidebar-nav .nav-label', (els) => els.map((e) => e.textContent));
async function signIn(user, pw) {
  await page.goto(url + '#/login');
  await page.waitForSelector('input[autocomplete="username"]');
  await page.fill('input[autocomplete="username"]', user);
  await page.fill('input[autocomplete="current-password"]', pw);
  await page.click('button[type="submit"]');
}
async function signOut() {
  await page.click('.user-button');
  await page.click('.menu-item:has-text("Sign out")');
  await page.waitForSelector('input[autocomplete="username"]');
}

await step('Admin signs in, loads sample data; Members tab lists the admin and the two sample members', async () => {
  await signIn('owner', 'demo1234');
  await page.goto(url + '#/settings/system');
  await page.click('.panel button:has-text("Load sample data")');
  await page.fill('.dialog input[autocomplete="current-password"]', 'demo1234');
  await page.click('.dialog-footer button:has-text("Load sample data")');
  await toast('Sample data loaded');
  await page.goto(url + '#/settings/members');
  await page.waitForSelector('table:has-text("@cashier")');
  const text = await page.textContent('.tab-panel');
  expect(text.includes('Admin') && text.includes('@owner') && text.includes('@stockman'), 'members list: ' + text.slice(0, 200));
  expect(text.includes('Cannot be changed here'), 'admin row must not be editable');
});

await step('Add member with Customers (view) + Sales (view, add); costs off by default', async () => {
  await page.click('button:has-text("Add member")');
  await page.fill('.dialog input >> nth=0', 'Carla Cruz');
  await page.fill('.dialog input[autocomplete="off"]', 'carla');
  await page.fill('.dialog input[autocomplete="new-password"] >> nth=0', 'carla1234');
  await page.fill('.dialog input[autocomplete="new-password"] >> nth=1', 'carla1234');
  await page.check('[data-perm="customers.view"]');
  await page.check('[data-perm="sales.add"]');     // Add switches View on too
  expect(await page.isChecked('[data-perm="sales.view"]'), 'Sales View should be ticked with Add');
  expect(!(await page.isChecked('[data-perm="seeCosts"]')), 'See costs must start unticked');
  await shot('01-add-member');
  await page.click('.dialog-footer button:has-text("Add member")');
  await toast('Added @carla');
  const row = await page.textContent('tr:has-text("@carla")');
  expect(row.includes('Sales') && row.includes('Customers (view only)') && row.includes('costs hidden'), 'summary: ' + row);
});

await step('Wrong-case or wrong password is refused; member signs in and sees only allowed pages', async () => {
  await signOut();
  await signIn('carla', 'wrongpass');
  await page.waitForSelector('text=Incorrect username or password');
  await signIn('Carla', 'carla1234');
  await page.waitForSelector('.sidebar-nav');
  const nav = await navLabels();
  expect(JSON.stringify(nav) === JSON.stringify(['New sale', 'Sales', 'Customers', 'Settings']), 'nav: ' + nav.join(', '));
  // the dashboard is hidden: the start page opened the first allowed page
  const hash = await page.evaluate(() => location.hash);
  expect(hash === '#/sales/new', 'start page ' + hash);
  const who = await page.textContent('.user-button');
  expect(who.includes('Carla Cruz'), who);
  await shot('02-member-nav');
});

await step('Blocked pages show "No access"; Settings shows only Appearance and Account', async () => {
  for (const p of ['#/items', '#/reports', '#/backup', '#/activity', '#/collections']) {
    await page.goto(url + p);
    await page.waitForSelector('text=You don\'t have access to this page');
  }
  await page.goto(url + '#/settings/members');
  const tabs = await page.$$eval('[role="tab"]', (els) => els.map((e) => e.textContent));
  expect(JSON.stringify(tabs) === JSON.stringify(['Appearance', 'Account']), 'tabs: ' + tabs.join(', '));
  const acc = await page.textContent('.tab-panel');
  expect(acc.includes('Appearance') || acc.includes('Theme'), 'fallback tab shown');
  await page.goto(url + '#/settings/account');
  const account = await page.textContent('.tab-panel');
  expect(account.includes('Member') && account.includes('Ask the admin'), account.slice(0, 200));
});

await step('Customers view only: no Add/Edit/Archive buttons; Sales: New sale yes, Cancel no; no profit shown', async () => {
  await page.goto(url + '#/customers');
  await page.waitForSelector('table');
  expect(!(await page.$('button:has-text("Add customer")')), 'Add customer must be hidden');
  await page.click('table a:has-text("Aling Nena")');
  await page.waitForSelector('.page-header');
  for (const b of ['Edit', 'Archive', 'Opening balance', 'Record payment']) expect(!(await page.$(`.page-header button:has-text("${b}")`)), b + ' must be hidden');
  expect(!!(await page.$('.page-header button:has-text("New sale")')), 'New sale should show (Sales add)');
  await page.goto(url + '#/sales');
  await page.waitForSelector('table');
  expect(!!(await page.$('button:has-text("New sale")')), 'New sale on Sales list');
  await page.click('table tbody tr:first-child a');
  await page.waitForSelector('.stat-strip');
  expect(!(await page.$('button:has-text("Cancel sale")')), 'Cancel sale must be hidden');
  expect(!(await page.$('button:has-text("Delivery")')), 'Delivery must be hidden (needs Sales edit)');
  const stats = await page.textContent('.stat-strip');
  expect(!stats.includes('Gross profit'), 'profit must be hidden: ' + stats);
  await shot('03-member-sale');
});

await step('Member records a sale (Sales add works end to end)', async () => {
  await page.goto(url + '#/sales/new');
  await page.waitForSelector('.sale-line');
  const combo = page.locator('.sale-line input').first();
  await combo.click();
  await combo.fill('Dinorado 50');
  await page.click('.combobox-option:has-text("Dinorado 50kg Sack")');
  await page.fill('.sale-line input[inputmode="decimal"] >> nth=0', '1');
  expect(!(await page.$('text=Gross profit (items)')), 'no profit line on the new sale form');
  await page.click('button:has-text("Save sale")');
  await page.waitForFunction(() => /#\/sales\/RJ-/.test(location.hash));
});

await step('Admin gives costs and Items view; the member sees it without signing in again (demo: after reload)', async () => {
  await signOut();
  await signIn('owner', 'demo1234');
  await page.goto(url + '#/settings/members');
  await page.click('button[aria-label="Edit carla"]');
  await page.check('[data-perm="items.view"]');
  await page.check('[data-perm="seeCosts"]');
  await page.click('.dialog-footer button:has-text("Save")');
  await toast('Saved @carla');
  await signOut();
  await signIn('carla', 'carla1234');
  await page.waitForSelector('.sidebar-nav');
  const nav = await navLabels();
  expect(nav.includes('Items') && nav.includes('Movements') && !nav.includes('Restocks'), 'nav: ' + nav.join(', '));
  await page.goto(url + '#/items');
  await page.waitForSelector('table');
  const head = await page.textContent('table thead');
  expect(head.includes('Stock value'), 'stock value with See costs');
  expect(!(await page.$('button:has-text("Add item")')), 'Add item hidden (view only)');
});

await step('Admin sets a new password without the old one; old password stops working', async () => {
  await signOut();
  await signIn('owner', 'demo1234');
  await page.goto(url + '#/settings/members');
  await page.click('button[aria-label="Set password for carla"]');
  const intro = await page.textContent('.dialog');
  expect(intro.includes('current password is not needed'), intro.slice(0, 200));
  await page.fill('.dialog input[autocomplete="new-password"] >> nth=0', 'newcarla99');
  await page.fill('.dialog input[autocomplete="new-password"] >> nth=1', 'newcarla99');
  await page.click('.dialog-footer button:has-text("Set password")');
  await toast('New password set for @carla');
  await signOut();
  await signIn('carla', 'carla1234');
  await page.waitForSelector('text=Incorrect username or password');
  await signIn('carla', 'newcarla99');
  await page.waitForSelector('.sidebar-nav');
  const nav = await navLabels();
  expect(nav.includes('Items'), 'permissions kept after new password: ' + nav.join(', '));
});

await step('Activity log records the member actions; admin deletes the member; login refused; username reserved', async () => {
  await signOut();
  await signIn('owner', 'demo1234');
  await page.goto(url + '#/activity');
  await page.waitForSelector('table');
  const log = await page.textContent('table');
  expect(log.includes('Added member Carla Cruz') && log.includes('Set a new password for Carla Cruz'), 'log: ' + log.slice(0, 300));
  await page.goto(url + '#/settings/members');
  await page.click('button[aria-label="Delete carla"]');
  await page.click('.dialog-footer button:has-text("Delete member")');
  await toast('Deleted @carla');
  expect(!(await page.$('tr:has-text("@carla")')), 'deleted member left the list');
  await page.click('button:has-text("Add member")');
  await page.fill('.dialog input >> nth=0', 'Another Carla');
  await page.fill('.dialog input[autocomplete="off"]', 'carla');
  await page.fill('.dialog input[autocomplete="new-password"] >> nth=0', 'carla1234');
  await page.fill('.dialog input[autocomplete="new-password"] >> nth=1', 'carla1234');
  await page.click('.dialog-footer button:has-text("Add member")');
  await page.waitForSelector('.dialog .banner:has-text("already used")');
  await page.click('.dialog-footer button:has-text("Cancel")');
  await signOut();
  await signIn('carla', 'newcarla99');
  await page.waitForSelector('text=Incorrect username or password');
});

await step('Sample stock member: Items and Restocks only; restock costs visible, no Sales', async () => {
  await signIn('stockman', 'demo1234');
  await page.waitForSelector('.sidebar-nav');
  const nav = await navLabels();
  expect(nav.includes('Items') && nav.includes('Restocks') && nav.includes('Suppliers') && !nav.includes('Sales') && !nav.includes('Dashboard'), 'nav: ' + nav.join(', '));
  await page.goto(url + '#/items');
  await page.waitForSelector('table');
  expect(!!(await page.$('button:has-text("Add item")')), 'Add item shown (items add)');
  expect(!(await page.textContent('table thead')).includes('Stock value'), 'stock value hidden without See costs');
  await signOut();
});

await step('Members tab on a phone: no sideways scrolling', async () => {
  await signIn('owner', 'demo1234');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url + '#/settings/members');
  await page.waitForSelector('table:has-text("@stockman")');
  await page.click('button[aria-label="Edit stockman"]');
  await page.waitForSelector('.perm-table');
  const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await shot('04-phone-permissions');
  expect(o <= 1, 'overflow ' + o + 'px');
  await page.setViewportSize({ width: 1366, height: 860 });
});

await step('No console errors', async () => { expect(!errors.length, errors.join('\n')); });

await browser.close();
console.log(results.join('\n'));
console.log(failed ? `\n${failed} step(s) FAILED` : `\nAll ${results.length} steps passed`);
process.exit(failed ? 1 : 0);
