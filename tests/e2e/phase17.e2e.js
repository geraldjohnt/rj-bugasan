/*
 * E2E: Phase 17 (customer photos D-071/D-072, backup option D-073, map pin and customers map D-074) in demo mode
 * (Firebase config forced to null), opened via file://. A ~5 MB photo is made in the page and uploaded; map tiles
 * are answered locally (the test must not depend on the internet).  Usage: node tests/e2e/phase17.e2e.js [build|dist] [screenshotDir]
 */
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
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

/** A plain 256×256 PNG used as every map tile. */
function tilePng() {
  const crc = (buf) => { let c, n, k, t = []; for (n = 0; n < 256; n++) { c = n; for (k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } c = 0xffffffff; for (const b of buf) c = t[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(256, 0); ihdr.writeUInt32BE(256, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc(256 * (1 + 256 * 3)); for (let y = 0; y < 256; y++) { const o = y * (1 + 768); for (let x = 0; x < 256; x++) { raw[o + 1 + x * 3] = 226; raw[o + 2 + x * 3] = 232; raw[o + 3 + x * 3] = 220; } }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const TILE = tilePng();
let tileRequests = 0;

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1366, height: 860 }, permissions: ['geolocation'], geolocation: { latitude: 14.5547, longitude: 121.0244, accuracy: 15 } });
await context.route(/tile\.openstreetmap\.org|server\.arcgisonline\.com/, (route) => { tileRequests++; route.fulfill({ status: 200, contentType: 'image/png', body: TILE }); });
await context.addInitScript(() => {
  Object.defineProperty(window, 'RJ_FIREBASE_CONFIG', { configurable: false, get: () => null, set: () => {} });
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const shot = async (name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, name + '.png'), fullPage: true }); } };
const toast = (text) => page.waitForSelector(`.toast:has-text("${text}")`);

/** A noisy JPEG of w × h made in the page (≈ 5 MB at 4000 × 3000). */
async function bigPhoto(w, h, hue) {
  const b64 = await page.evaluate(async ([w, h, hue]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(w, h);
    for (let i = 0; i < img.data.length; i += 4) { const n = Math.random() * 255; img.data[i] = (n + hue) % 255; img.data[i + 1] = n; img.data[i + 2] = 255 - n; img.data[i + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(s);
  }, [w, h, hue]);
  return Buffer.from(b64, 'base64');
}
const slotCard = (slot) => page.locator(`.photo-card[data-slot="${slot}"]`);
let custUrl = '';

await step('Sign in and load sample data (pins and a sample photo)', async () => {
  await page.goto(url + '#/settings/system');
  await page.fill('input[autocomplete="username"]', 'owner');
  await page.fill('input[autocomplete="current-password"]', 'demo1234');
  await page.click('button[type="submit"]');
  await page.click('.panel button:has-text("Load sample data")');
  await page.fill('.dialog input[autocomplete="current-password"]', 'demo1234');
  await page.click('.dialog-footer button:has-text("Load sample data")');
  await toast('Sample data loaded');
});

await step('Customers list shows the main photo as avatar, initials otherwise', async () => {
  await page.goto(url + '#/customers');
  await page.waitForSelector('tr:has-text("Aling Nena") img.avatar');
  expect(await page.locator('tr:has-text("Carmen Dela Cruz") .avatar-initials').innerText() === 'CD', 'initials');
  custUrl = await page.locator('tr:has-text("Carmen Dela Cruz") a').first().getAttribute('href');
});

await step('Customers → Map shows the 3 pinned customers; a pin opens name, balance and Google Maps links', async () => {
  await page.click('[role="tab"]:has-text("Map")');
  await page.waitForSelector('.map[data-state="ready"] .leaflet-marker-icon');
  expect(await page.locator('.leaflet-marker-icon').count() === 3, 'markers ' + await page.locator('.leaflet-marker-icon').count());
  await page.waitForFunction(() => document.querySelectorAll('.leaflet-tile-loaded').length > 0);
  expect(tileRequests > 0, 'no tiles requested');
  await page.locator('.leaflet-marker-icon[title="Mang Tonyo Carinderia"]').click();
  const pop = await page.locator('.leaflet-popup-content').innerText();
  expect(pop.includes('Mang Tonyo Carinderia') && /Balance|No balance/.test(pop) && pop.includes('Directions'), pop);
  const href = await page.locator('.leaflet-popup-content a:has-text("Open in Google Maps")').getAttribute('href');
  expect(href === 'https://www.google.com/maps/search/?api=1&query=14.581127,121.031654', href);
  await page.click('.map-kind:has-text("Satellite")');
  await page.waitForFunction(() => document.querySelectorAll('.leaflet-tile-loaded').length > 0);
  await shot('01-customers-map');
  await page.click('[role="tab"]:has-text("List")');
});

await step('A ~5 MB photo is shrunk to ≤ 700 KB, saved, and becomes the avatar', async () => {
  await page.goto(url + custUrl + '/photos');
  await page.waitForSelector('.photo-card[data-slot="CUSTOMER"]');
  const big = await bigPhoto(4000, 3000, 0);
  expect(big.length > 3 * 1024 * 1024, 'test photo only ' + big.length);
  await slotCard('CUSTOMER').locator('input[type="file"]:not([capture])').setInputFiles({ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: big });
  const t = await (await page.waitForSelector('.toast:has-text("Customer photo saved")', { timeout: 60000 })).innerText();
  const kb = Number((t.match(/→ (\d+) KB/) || [])[1]);
  expect(kb > 0 && kb <= 700, t);
  expect(/1280 × 960/.test(await slotCard('CUSTOMER').innerText()), await slotCard('CUSTOMER').innerText());
  await page.waitForSelector('.page-header img.avatar');
  expect(await slotCard('CUSTOMER').locator('.badge:has-text("Main")').count() === 1, 'main badge');
  await shot('02-photos');
});

await step('Replace keeps one photo with the new picture; the viewer loads the full photo', async () => {
  await slotCard('CUSTOMER').locator('input[type="file"]:not([capture])').setInputFiles({ name: 'IMG_0002.jpg', mimeType: 'image/jpeg', buffer: await bigPhoto(1500, 2000, 90) });
  await page.waitForSelector('.toast:has-text("Customer photo replaced")', { timeout: 60000 });
  expect(/960 × 1280/.test(await slotCard('CUSTOMER').innerText()), 'replaced size');
  await slotCard('CUSTOMER').locator('.photo-thumb').click();
  await page.waitForSelector('.dialog .photo-full img');
  const nat = await page.locator('.dialog .photo-full img').evaluate((i) => new Promise((r) => (i.complete ? r([i.naturalWidth, i.naturalHeight]) : (i.onload = () => r([i.naturalWidth, i.naturalHeight])))));
  expect(nat[0] === 960 && nat[1] === 1280, 'full photo ' + nat);
  await page.click('.dialog-footer button:has-text("Close")');
});

await step('Second photo, set as main, delete: main moves back', async () => {
  await slotCard('ID').locator('input[type="file"]:not([capture])').setInputFiles({ name: 'id.jpg', mimeType: 'image/jpeg', buffer: await bigPhoto(800, 500, 30) });
  await page.waitForSelector('.toast:has-text("ID photo saved")', { timeout: 60000 });
  await page.click('button[aria-label="Set ID as main photo"]');
  await toast('Main photo changed');
  await page.waitForSelector('.photo-card[data-slot="ID"] .badge:has-text("Main")');
  await page.click('button[aria-label="Delete ID photo"]');
  await page.click('.dialog-footer button:has-text("Delete photo")');
  await toast('Photo deleted');
  await page.waitForSelector('.photo-card[data-slot="ID"] .photo-thumb.is-empty');
  await page.waitForSelector('.photo-card[data-slot="CUSTOMER"] .badge:has-text("Main")');
});

await step('A non-photo file is refused with a clear message', async () => {
  await slotCard('PLACE').locator('input[type="file"]:not([capture])').setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
  await page.waitForSelector('.banner:has-text("not a photo")');
});

await step('Location: a short link is explained; a full Google Maps link sets the pin', async () => {
  await page.click('button:has-text("Set location")');
  await page.waitForSelector('.dialog .map[data-state="ready"]');
  const linkField = page.locator('.dialog .field:has(.field-label:text-is("Google Maps link or coordinates")) input');
  await linkField.fill('https://maps.app.goo.gl/AbCdEf123');
  await page.click('.dialog button:has-text("Use link")');
  await page.waitForSelector('.dialog .field-error:has-text("Short links")');
  await linkField.fill('https://www.google.com/maps/place/Chapel/@14.56,121.02,17z/data=!3m1!4b1!4m6!3m5!8m2!3d14.5612345!4d121.0234567');
  await page.click('.dialog button:has-text("Use link")');
  await page.waitForSelector('.dialog .location-coords:text-is("14.561235, 121.023457")');
  expect(await page.locator('.dialog .leaflet-marker-icon').count() === 1, 'pin on map');
});

await step('Location: tapping the map moves the pin; Use my location uses GPS', async () => {
  const box = await page.locator('.dialog .map').boundingBox();
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.6);
  await page.waitForFunction(() => document.querySelector('.dialog .location-coords').textContent !== '14.561235, 121.023457');
  await page.click('.dialog button:has-text("Use my location")');
  await page.waitForSelector('.dialog .location-coords:text-is("14.554700, 121.024400")');
  await page.fill('.dialog .field:has(.field-label:text-is("Landmark or directions (optional)")) input', 'Yellow house near the school');
  await shot('03-location-dialog');
  await page.click('.dialog-footer button:has-text("Save pin")');
  await toast('Map pin saved');
  await page.waitForSelector('.location-section .mono:text-is("14.554700, 121.024400")');
  const href = await page.locator('.location-section a:has-text("Directions")').getAttribute('href');
  expect(href === 'https://www.google.com/maps/dir/?api=1&destination=14.5547,121.0244', href);
  await page.waitForSelector('.location-section .leaflet-marker-icon');
});

await step('Summary shows the pin with Google Maps links; the customers map now has 4 pins', async () => {
  await page.goto(url + custUrl);
  await page.waitForSelector('.detail-list:has-text("Yellow house near the school") a:has-text("Open in Google Maps")');
  await page.goto(url + '#/customers');
  await page.click('[role="tab"]:has-text("Map")');
  await page.waitForSelector('.map[data-state="ready"] .leaflet-marker-icon');
  await page.waitForFunction(() => document.querySelectorAll('.leaflet-marker-icon').length === 4);
  await page.click('[role="tab"]:has-text("List")');
});

await step('Remove pin', async () => {
  await page.goto(url + custUrl + '/photos');
  await page.click('button:has-text("Remove pin")');
  await page.click('.dialog-footer button:has-text("Remove pin")');
  await toast('Map pin removed');
  await page.waitForSelector('button:has-text("Set location")');
});

await step('Backup: "Include customer photos" is on by default', async () => {
  await page.goto(url + '#/backup');
  const cb = page.locator('label.checkbox:has-text("Include customer photos") input');
  expect(await cb.isChecked(), 'not checked');
});

await step('Phone width: Photos & map tab fits without sideways scrolling', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url + custUrl + '/photos');
  await page.waitForSelector('.photo-grid');
  const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await shot('04-phone-photos');
  expect(o <= 1, 'overflow ' + o + 'px');
  await page.setViewportSize({ width: 1366, height: 860 });
});

await step('No console errors', async () => { expect(!errors.length, errors.join('\n')); });

await browser.close();
console.log(results.join('\n'));
console.log(failed ? `\n${failed} step(s) FAILED` : `\nAll ${results.length} steps passed`);
process.exit(failed ? 1 : 0);
