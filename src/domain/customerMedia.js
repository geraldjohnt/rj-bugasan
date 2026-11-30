/*
 * Customer photos and location (Phase 17, D-071 … D-074). Pure functions: no I/O, no Firebase, no DOM.
 *
 * Photos: up to 3 labelled photos per customer. Each is shrunk in the browser and stored in Firestore
 * `customerPhotos/{customerId}_{slot}` (one document per photo, so lists never download them). The customer
 * document keeps a small summary per slot (`photos.<SLOT> = { thumb, width, height, bytes, at }`) and `mainPhoto`.
 * Location: `location = { lat, lng, note }` or null. Google Maps links open it; no API key is needed.
 */
import { DomainError } from './errors.js';

export const PHOTO_SLOTS = ['CUSTOMER', 'PLACE', 'ID'];
export const PHOTO_LABELS = { CUSTOMER: 'Customer', PLACE: 'House / Store', ID: 'ID' };

export const PHOTO_MAX_SIDE = 1280;          // longest side after shrinking (px)
export const PHOTO_TARGET_BYTES = 400 * 1024; // aim for this or less
export const PHOTO_MAX_BYTES = 700 * 1024;    // never store more than this (Firestore documents hold 1 MiB)
export const THUMB_SIDE = 96;                 // square avatar stored on the customer document
export const THUMB_MAX_CHARS = 20000;         // data-URL length limit for a thumbnail (rules check the same)
export const PHOTO_MAX_CHARS = 960000;        // data-URL length limit for a photo (rules check the same)
/** Phone photos are often 3–12 MB; anything bigger is unlikely to be a photo. */
export const UPLOAD_MAX_BYTES = 25 * 1024 * 1024;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

export const photoDocId = (customerId, slot) => `${customerId}_${slot}`;

/** Size that fits inside max × max, keeping the shape; never enlarges. */
export function fitWithin(width, height, max = PHOTO_MAX_SIDE) {
  const w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(height));
  const scale = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** Centre square crop of a width × height image: { sx, sy, side }. */
export function centerSquare(width, height) {
  const side = Math.min(width, height);
  return { sx: Math.round((width - side) / 2), sy: Math.round((height - side) / 2), side };
}

/** Number of bytes a base64 data URL decodes to. */
export function dataUrlBytes(dataUrl) {
  const s = String(dataUrl || '');
  const comma = s.indexOf(',');
  if (comma < 0) return 0;
  const b64 = s.slice(comma + 1);
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - pad;
}

const DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/**
 * Settings for the next shrink attempt: start at the full size and good quality, then lower the quality,
 * then the size, until the photo is small enough. Returns null when there is nothing left to try.
 */
export const SHRINK_STEPS = [
  { side: 1280, quality: 0.82 }, { side: 1280, quality: 0.72 }, { side: 1280, quality: 0.62 },
  { side: 1024, quality: 0.7 }, { side: 1024, quality: 0.6 }, { side: 800, quality: 0.65 }, { side: 640, quality: 0.6 },
];

/** Check a file the user chose before it is read. */
export function checkUpload(file) {
  if (!file) throw new DomainError('PHOTO_NONE', 'Choose a photo.');
  const type = String(file.type || '').toLowerCase();
  if (type && !type.startsWith('image/')) throw new DomainError('PHOTO_TYPE', 'This file is not a photo. Choose a JPG or PNG picture.');
  if (file.size > UPLOAD_MAX_BYTES) throw new DomainError('PHOTO_TOO_BIG', 'This file is larger than 25 MB. Choose a smaller photo.');
}

/** Validate a shrunk photo before saving it. */
export function validatePhoto(photo) {
  if (!photo || typeof photo !== 'object') throw new DomainError('PHOTO_NONE', 'Choose a photo.');
  const { dataUrl, thumb, width, height } = photo;
  if (!DATA_URL_RE.test(String(dataUrl || ''))) throw new DomainError('PHOTO_FORMAT', 'The photo could not be read. Try another picture.');
  if (String(dataUrl).length > PHOTO_MAX_CHARS || dataUrlBytes(dataUrl) > PHOTO_MAX_BYTES) {
    throw new DomainError('PHOTO_TOO_BIG', 'The photo is still too large after shrinking. Try another picture.');
  }
  if (!DATA_URL_RE.test(String(thumb || '')) || String(thumb).length > THUMB_MAX_CHARS) throw new DomainError('PHOTO_FORMAT', 'The photo preview could not be made. Try another picture.');
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 4096 || height > 4096) {
    throw new DomainError('PHOTO_FORMAT', 'The photo size could not be read. Try another picture.');
  }
  return { dataUrl, thumb, width, height, bytes: dataUrlBytes(dataUrl) };
}

export const assertSlot = (slot) => {
  if (!PHOTO_SLOTS.includes(slot)) throw new DomainError('PHOTO_SLOT', 'Unknown photo type.');
};

/** Slots that have a photo, in display order. */
export const photoSlotsOf = (customer) => PHOTO_SLOTS.filter((s) => customer && customer.photos && customer.photos[s]);

/** The main photo's slot (falls back to the first photo when the stored one is gone), or null. */
export function mainSlotOf(customer) {
  const slots = photoSlotsOf(customer);
  if (!slots.length) return null;
  return slots.includes(customer.mainPhoto) ? customer.mainPhoto : slots[0];
}

/** Thumbnail data URL of the main photo, or null. */
export function avatarOf(customer) {
  const s = mainSlotOf(customer);
  return s ? customer.photos[s].thumb : null;
}

/** Main photo after `slots` (the slots that will have a photo) change: keep it if still there, else the first. */
export function nextMain(currentMain, slots) {
  const have = PHOTO_SLOTS.filter((s) => slots.includes(s));
  if (!have.length) return null;
  return have.includes(currentMain) ? currentMain : have[0];
}

/* ------------------------------------------------------------------------------------------ location */

const num = (v) => (typeof v === 'number' ? v : Number(String(v).trim()));
export const validLatLng = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat === 0 && lng === 0);
/** 6 decimals ≈ 10 cm: plenty for a house. */
export const roundCoord = (v) => Math.round(v * 1e6) / 1e6;

const PAIR = '(-?\\d{1,3}(?:\\.\\d+)?)\\s*,\\s*(-?\\d{1,3}(?:\\.\\d+)?)';
const PATTERNS = [
  new RegExp('!3d(-?\\d{1,3}(?:\\.\\d+)?)!4d(-?\\d{1,3}(?:\\.\\d+)?)'), // the exact pin in a place link
  new RegExp('[?&](?:q|query|ll|destination|center|daddr|sll)=(?:loc:)?' + PAIR),
  new RegExp('@' + PAIR),                                            // map view centre
  new RegExp('^\\s*\\(?' + PAIR + '\\)?\\s*$'),                       // plain "14.59, 120.98"
];

/**
 * Read a location from coordinates or a Google Maps link. Returns { lat, lng }.
 * Short links (maps.app.goo.gl, goo.gl/maps) cannot be opened from the app: the user is told what to copy instead.
 */
export function parseLocation(text) {
  let s = String(text || '').trim();
  if (!s) throw new DomainError('LOCATION_EMPTY', 'Paste a Google Maps link or coordinates, e.g. 14.5995, 120.9842.');
  try { s = decodeURIComponent(s); } catch (e) { /* keep as typed */ }
  s = s.replace(/%2C/gi, ',');
  for (const re of PATTERNS) {
    const m = s.match(re);
    if (m) {
      const lat = num(m[1]), lng = num(m[2]);
      if (validLatLng(lat, lng)) return { lat: roundCoord(lat), lng: roundCoord(lng) };
    }
  }
  if (/(^|\/\/)(maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(s)) {
    throw new DomainError('LOCATION_SHORT_LINK', 'Short links (maps.app.goo.gl) cannot be read. Open the link, then copy the full address from the browser bar — or press and hold the pin in Google Maps and copy the numbers shown (e.g. 14.5995, 120.9842).');
  }
  throw new DomainError('LOCATION_UNREADABLE', 'No location found. Paste a Google Maps link or coordinates such as 14.5995, 120.9842.');
}

/** Validate { lat, lng, note } (note optional). Returns the cleaned location. */
export function validateLocation(loc) {
  if (!loc || typeof loc !== 'object') throw new DomainError('LOCATION_EMPTY', 'Set the location first.');
  const lat = num(loc.lat), lng = num(loc.lng);
  if (!validLatLng(lat, lng)) throw new DomainError('LOCATION_INVALID', 'This is not a valid location.');
  const note = String(loc.note || '').trim();
  if (note.length > 200) throw new DomainError('LOCATION_NOTE', 'Use 200 characters or fewer for the landmark.');
  return { lat: roundCoord(lat), lng: roundCoord(lng), note };
}

export const formatLatLng = (loc) => (loc ? `${loc.lat.toFixed(6)}, ${loc.lng.toFixed(6)}` : '');
/** Google Maps URLs (free, no API key): open the place, or directions from where the user is. */
export const googleMapsUrl = (loc) => `https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}`;
export const googleDirectionsUrl = (loc) => `https://www.google.com/maps/dir/?api=1&destination=${loc.lat},${loc.lng}`;

/** Map centre and zoom that show all pins (no pins: the Philippines). */
export function mapView(locations) {
  const pts = (locations || []).filter((l) => l && validLatLng(l.lat, l.lng));
  if (!pts.length) return { center: { lat: 12.8797, lng: 121.774 }, zoom: 6, bounds: null };
  if (pts.length === 1) return { center: { lat: pts[0].lat, lng: pts[0].lng }, zoom: 16, bounds: null };
  const lats = pts.map((p) => p.lat), lngs = pts.map((p) => p.lng);
  const bounds = [[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]];
  return { center: { lat: (bounds[0][0] + bounds[1][0]) / 2, lng: (bounds[0][1] + bounds[1][1]) / 2 }, zoom: null, bounds };
}
