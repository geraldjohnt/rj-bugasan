/*
 * E2E: Phase 20 — notification bell (D-087 … D-089) and the one-line Search / "As of" toolbar on reports without a
 * period, in demo mode (Firebase config forced to null), opened via file://.
 * Usage: node tests/e2e/phase20.e2e.js [build|dist] [screenshotDir]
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
  catch (e) { failed++; results.push(`FAIL ${name}\n     ${String(e.message).split('\n').slice(0, 3).join(' | ')}`); }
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
const shot = async (name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, name + '.png'), fullPage: false }); } };
const toast = (text) => page.waitForSelector(`.toast:has-text("${text}")`);
const bell = () => page.locator('.notif-button');
const panel = () => page.locator('.notif-panel');
async function openBell() { if (!(await panel().count())) await bell().click(); await panel().waitFor(); }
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

await step('Sign in and load sample data', async () => {
  await page.goto(url + '#/settings/system');
  await page.fill('input[autocomplete="username"]', 'owner');
  await page.fill('input[autocomplete="current-password"]', 'demo1234');
  await page.click('button[type="submit"]');
  await page.click('.panel button:has-text("Load sample data")');
  await page.fill('.dialog input[autocomplete="current-password"]', 'demo1234');
  await page.click('.dialog-footer button:has-text("Load sample data")');
  await toast('Sample data loaded');
});

await step('Bell sits just left of the user name and shows a count', async () => {
  await page.goto(url + '#/');
  await page.waitForSelector('.notif-badge');
  const b = await bell().boundingBox();
  const u = await page.locator('.user-button').boundingBox();
  expect(b.x + b.width <= u.x + 1 && Math.abs((b.y + b.height / 2) - (u.y + u.height / 2)) < 6, `bell ${JSON.stringify(b)} user ${JSON.stringify(u)}`);
  const n = Number((await page.locator('.notif-badge').innerText()).replace('+', ''));
  expect(n >= 3, 'count ' + n);
  expect(/Notifications, \d+/.test(await bell().getAttribute('aria-label')), 'aria-label');
});

await step('Dashboard: backup banner gone, Needs attention still there', async () => {
  await page.waitForSelector('.panel-title:has-text("Needs attention")');
  expect(!(await page.locator('main .banner:has-text("backup")').count()), 'backup banner still on dashboard');
});

await step('Panel: backup pinned at the top, then Needs attention, then Today', async () => {
  await openBell();
  const body = page.locator('.notif-body > *');
  expect(await body.nth(0).getAttribute('data-notif') === 'backup', 'backup not first');
  expect((await body.nth(0).innerText()).includes('No backup has been downloaded yet'), 'backup text');
  const t = await panel().innerText();
  expect(t.indexOf('NEEDS ATTENTION') > 0 || t.indexOf('Needs attention') > 0, 'needs attention: ' + t.slice(0, 200));
  expect(/overdue installment/.test(t), 'overdue entry');
  expect(t.includes('Collection round: Rodel Bautista customers') && t.includes('Event · 14:00'), 'today event');
  const iAtt = t.search(/needs attention/i), iToday = t.search(/\nToday\n|^Today$/im);
  expect(iAtt < iToday || iToday === -1, 'order');
  await shot('01-panel');
});

await step('Escape closes the panel; a Today entry opens its page and closes the panel', async () => {
  await page.keyboard.press('Escape');
  await panel().waitFor({ state: 'detached' });
  await openBell();
  await page.click('.notif-item:has-text("Collection round")');
  await page.waitForFunction(() => location.hash.startsWith('#/calendar'));
  expect(!(await panel().count()), 'panel still open');
});

await step('"Back up now" in the pinned notice opens Backup (the Backup page keeps its reminder)', async () => {
  await openBell();
  await page.click('.notif-pinned button:has-text("Back up now")');
  await page.waitForFunction(() => location.hash === '#/backup');
  await page.waitForSelector('main .banner:has-text("No backup has been downloaded yet")');
});

await step('Member without Backup or Items rights: no pinned backup, only allowed entries', async () => {
  await signOut();
  await signIn('cashier', 'demo1234');
  await page.waitForSelector('.notif-button');
  await openBell();
  const t = await panel().innerText();
  expect(!(await page.locator('.notif-pinned').count()), 'member sees backup');
  expect(!/out of stock|low on stock|restock/i.test(t), 'member sees items/restocks: ' + t);
  expect(/overdue installment/.test(t), 'member should see collections');
  await page.keyboard.press('Escape');
  await signOut();
  await signIn('owner', 'demo1234');
  await page.waitForSelector('.notif-button');
});

await step('Reports without a period: "Search", box and "As of" on one line', async () => {
  for (const tab of ['aging', 'inventory']) {
    await page.goto(url + '#/reports/' + tab);
    await page.waitForSelector('.inline-search-input');
    const l = await page.locator('.inline-search-label').boundingBox();
    const i = await page.locator('.inline-search-input').boundingBox();
    const a = await page.locator('.inline-search-asof').boundingBox();
    const mid = (b) => b.y + b.height / 2;
    expect(l.x < i.x && i.x + i.width <= a.x + 1, `${tab} order ${l.x} ${i.x} ${a.x}`);
    expect(Math.abs(mid(l) - mid(i)) < 4 && Math.abs(mid(a) - mid(i)) < 4, `${tab} not one line`);
    expect((await page.locator('.inline-search-asof').innerText()).startsWith('As of'), 'as of text');
  }
  await page.fill('.inline-search-input', 'malagkit');
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1);
  await shot('02-inline-search');
});

await step('Phone width: bell panel fits the screen, no sideways scrolling', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url + '#/');
  await page.waitForSelector('.notif-badge');
  await page.waitForTimeout(400); // let the sidebar finish sliding away after the resize
  await openBell();
  const p = await panel().boundingBox();
  const onTop = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y).closest('.notif-panel'), [p.x + 12, p.y + 30]);
  expect(onTop, 'panel is covered at its left edge');
  expect(p.x >= 0 && p.x + p.width <= 390 + 1 && p.y + p.height <= 844 + 1, 'panel ' + JSON.stringify(p));
  const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(o <= 1, 'overflow ' + o + 'px');
  await shot('03-phone-panel');
  await page.keyboard.press('Escape');
  await page.goto(url + '#/reports/aging');
  await page.waitForSelector('.inline-search-input');
  const o2 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(o2 <= 1, 'aging overflow ' + o2 + 'px');
  await shot('04-phone-aging');
  await page.setViewportSize({ width: 1366, height: 860 });
});

await step('Sidebar shows the version at the bottom; after the last menu item when the menu scrolls (D-091)', async () => {
  const version = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')).version;
  await page.goto(url + '#/');
  await page.waitForSelector('.sidebar-version');
  expect((await page.locator('.sidebar-version').innerText()).includes(version), 'version text');
  const geo = () => page.evaluate(() => {
    const nav = document.querySelector('.sidebar-nav'), v = document.querySelector('.sidebar-version');
    const items = [...nav.querySelectorAll('.nav-item')], last = items[items.length - 1];
    return { scrolls: nav.scrollHeight > nav.clientHeight + 1, navBottom: nav.getBoundingClientRect().bottom, vBottom: v.getBoundingClientRect().bottom,
      vTop: v.offsetTop, lastBottom: last.offsetTop + last.offsetHeight };
  });
  let g = await geo();
  expect(!g.scrolls && g.navBottom - g.vBottom < 16, 'not at the bottom: ' + JSON.stringify(g));
  await page.setViewportSize({ width: 1366, height: 480 });
  g = await geo();
  expect(g.scrolls && g.vTop >= g.lastBottom, 'not after the menu: ' + JSON.stringify(g));
  await page.evaluate(() => { const n = document.querySelector('.sidebar-nav'); n.scrollTop = n.scrollHeight; });
  await shot('05-version-scrolled');
  await page.setViewportSize({ width: 1366, height: 860 });
});

await step('No console errors', async () => { expect(!errors.length, errors.join('\n')); });

await browser.close();
console.log(results.join('\n'));
console.log(failed ? `\n${failed} step(s) FAILED` : `\nAll ${results.length} steps passed`);
process.exit(failed ? 1 : 0);
