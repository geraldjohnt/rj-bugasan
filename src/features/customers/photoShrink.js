/*
 * Shrink a photo in the browser before it is saved (D-071). A 3–12 MB phone photo becomes a JPEG of at most
 * 1280 px on its longest side, normally 150–400 KB, never more than 700 KB, plus a 96 px square thumbnail.
 * Browsers apply the photo's EXIF rotation when drawing it, so portrait phone photos stay upright.
 */
import { DomainError } from '../../domain/errors.js';
import { checkUpload, fitWithin, centerSquare, dataUrlBytes, SHRINK_STEPS, PHOTO_TARGET_BYTES, PHOTO_MAX_BYTES, PHOTO_MAX_CHARS, THUMB_SIDE, THUMB_MAX_CHARS } from '../../domain/customerMedia.js';

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new DomainError('PHOTO_UNREADABLE', 'This photo could not be opened. If it is a HEIC photo from an iPhone, choose "Most compatible" (JPG) in the camera settings, or send it to yourself first.'));
    };
    img.src = url;
  });
}

function draw(img, sx, sy, sw, sh, w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // transparent PNGs get a white background in JPEG
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  return canvas;
}

/** file → { dataUrl, thumb, width, height, bytes, originalBytes } */
export async function shrinkPhoto(file) {
  checkUpload(file);
  const img = await loadImage(file);
  const W = img.naturalWidth, H = img.naturalHeight;
  if (!W || !H) throw new DomainError('PHOTO_UNREADABLE', 'This photo could not be opened.');

  let best = null;
  for (const step of SHRINK_STEPS) {
    const { width, height } = fitWithin(W, H, step.side);
    const dataUrl = draw(img, 0, 0, W, H, width, height).toDataURL('image/jpeg', step.quality);
    const bytes = dataUrlBytes(dataUrl);
    if (!best || bytes < best.bytes) best = { dataUrl, width, height, bytes };
    if (bytes <= PHOTO_TARGET_BYTES) break;
  }
  if (best.bytes > PHOTO_MAX_BYTES || best.dataUrl.length > PHOTO_MAX_CHARS) {
    throw new DomainError('PHOTO_TOO_BIG', 'This photo could not be made small enough. Try another picture.');
  }

  const sq = centerSquare(W, H);
  let thumb = draw(img, sq.sx, sq.sy, sq.side, sq.side, THUMB_SIDE, THUMB_SIDE).toDataURL('image/jpeg', 0.72);
  if (thumb.length > THUMB_MAX_CHARS) thumb = draw(img, sq.sx, sq.sy, sq.side, sq.side, THUMB_SIDE, THUMB_SIDE).toDataURL('image/jpeg', 0.5);
  return { ...best, thumb, originalBytes: file.size };
}
