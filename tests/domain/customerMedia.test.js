/* Phase 17 (D-071 … D-074): photo sizing, validation, main photo, location parsing. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fitWithin, centerSquare, dataUrlBytes, validatePhoto, checkUpload, nextMain, mainSlotOf, avatarOf, photoDocId,
  parseLocation, validateLocation, googleMapsUrl, googleDirectionsUrl, mapView, PHOTO_MAX_BYTES, SHRINK_STEPS,
} from '../../src/domain/customerMedia.js';

const b64 = (n) => 'A'.repeat(Math.ceil(n / 3) * 4);
const jpeg = (bytes) => `data:image/jpeg;base64,${b64(bytes)}`;
const photo = (o = {}) => ({ dataUrl: jpeg(300 * 1024), thumb: jpeg(3000), width: 1280, height: 960, ...o });

test('fitWithin keeps the shape, never enlarges; centre square crop', () => {
  assert.deepEqual(fitWithin(4000, 3000, 1280), { width: 1280, height: 960 });
  assert.deepEqual(fitWithin(3000, 4000, 1280), { width: 960, height: 1280 });
  assert.deepEqual(fitWithin(800, 600, 1280), { width: 800, height: 600 });
  assert.deepEqual(centerSquare(4000, 3000), { sx: 500, sy: 0, side: 3000 });
  assert.deepEqual(centerSquare(300, 500), { sx: 0, sy: 100, side: 300 });
  assert.ok(SHRINK_STEPS.every((s) => s.side <= 1280 && s.quality <= 0.85));
});

test('dataUrlBytes decodes base64 length (with padding)', () => {
  assert.equal(dataUrlBytes('data:image/jpeg;base64,QUJD'), 3);
  assert.equal(dataUrlBytes('data:image/jpeg;base64,QUI='), 2);
  assert.equal(dataUrlBytes('data:image/jpeg;base64,QQ=='), 1);
  assert.equal(dataUrlBytes(''), 0);
});

test('validatePhoto: format, ≤ 700 KB, thumbnail, size', () => {
  assert.equal(validatePhoto(photo()).bytes, 300 * 1024);
  assert.throws(() => validatePhoto(photo({ dataUrl: jpeg(PHOTO_MAX_BYTES + 3000) })), { code: 'PHOTO_TOO_BIG' });
  assert.throws(() => validatePhoto(photo({ dataUrl: 'data:image/svg+xml;base64,AAAA' })), { code: 'PHOTO_FORMAT' });
  assert.throws(() => validatePhoto(photo({ dataUrl: 'https://example.com/x.jpg' })), { code: 'PHOTO_FORMAT' });
  assert.throws(() => validatePhoto(photo({ thumb: jpeg(30000) })), { code: 'PHOTO_FORMAT' });
  assert.throws(() => validatePhoto(photo({ width: 0 })), { code: 'PHOTO_FORMAT' });
});

test('checkUpload: only pictures, at most 25 MB (a 5 MB phone photo is fine)', () => {
  assert.doesNotThrow(() => checkUpload({ type: 'image/jpeg', size: 5 * 1024 * 1024 }));
  assert.throws(() => checkUpload({ type: 'application/pdf', size: 1000 }), { code: 'PHOTO_TYPE' });
  assert.throws(() => checkUpload({ type: 'image/jpeg', size: 26 * 1024 * 1024 }), { code: 'PHOTO_TOO_BIG' });
  assert.throws(() => checkUpload(null), { code: 'PHOTO_NONE' });
});

test('main photo: kept if still there, else the first in order; avatar from main', () => {
  assert.equal(nextMain(null, ['ID']), 'ID');
  assert.equal(nextMain('ID', ['CUSTOMER', 'ID']), 'ID');
  assert.equal(nextMain('CUSTOMER', ['PLACE', 'ID']), 'PLACE');
  assert.equal(nextMain('CUSTOMER', []), null);
  const c = { photos: { PLACE: { thumb: 't-place' }, ID: { thumb: 't-id' } }, mainPhoto: 'CUSTOMER' };
  assert.equal(mainSlotOf(c), 'PLACE');
  assert.equal(avatarOf(c), 't-place');
  assert.equal(avatarOf({}), null);
  assert.equal(photoDocId('abc', 'ID'), 'abc_ID');
});

test('parseLocation: coordinates and Google Maps links', () => {
  assert.deepEqual(parseLocation('14.5995, 120.9842'), { lat: 14.5995, lng: 120.9842 });
  assert.deepEqual(parseLocation('(14.5995,120.9842)'), { lat: 14.5995, lng: 120.9842 });
  assert.deepEqual(parseLocation('https://www.google.com/maps/@14.6091,121.0223,17z'), { lat: 14.6091, lng: 121.0223 });
  // a place link: the exact pin (!3d!4d) wins over the view centre (@)
  assert.deepEqual(parseLocation('https://www.google.com/maps/place/Chapel/@14.60,121.00,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d14.6123456!4d121.0234567'),
    { lat: 14.612346, lng: 121.023457 });
  assert.deepEqual(parseLocation('https://maps.google.com/?q=10.3157,123.8854'), { lat: 10.3157, lng: 123.8854 });
  assert.deepEqual(parseLocation('https://www.google.com/maps/search/?api=1&query=10.3157%2C123.8854'), { lat: 10.3157, lng: 123.8854 });
  assert.throws(() => parseLocation('https://maps.app.goo.gl/AbCdEf123'), { code: 'LOCATION_SHORT_LINK' });
  assert.throws(() => parseLocation('Barangay San Jose'), { code: 'LOCATION_UNREADABLE' });
  assert.throws(() => parseLocation('95, 120'), { code: 'LOCATION_UNREADABLE' });
  assert.throws(() => parseLocation(''), { code: 'LOCATION_EMPTY' });
});

test('validateLocation, Google Maps URLs (no key) and map view', () => {
  assert.deepEqual(validateLocation({ lat: '14.1234567', lng: 121.5, note: ' Green gate ' }), { lat: 14.123457, lng: 121.5, note: 'Green gate' });
  assert.throws(() => validateLocation({ lat: 0, lng: 0 }), { code: 'LOCATION_INVALID' });
  assert.throws(() => validateLocation({ lat: 14, lng: 121, note: 'x'.repeat(201) }), { code: 'LOCATION_NOTE' });
  const loc = { lat: 14.5, lng: 121.25 };
  assert.equal(googleMapsUrl(loc), 'https://www.google.com/maps/search/?api=1&query=14.5,121.25');
  assert.equal(googleDirectionsUrl(loc), 'https://www.google.com/maps/dir/?api=1&destination=14.5,121.25');
  assert.equal(mapView([]).zoom, 6);
  assert.equal(mapView([loc]).zoom, 16);
  assert.deepEqual(mapView([loc, { lat: 14.7, lng: 121.05 }]).bounds, [[14.5, 121.05], [14.7, 121.25]]);
});
