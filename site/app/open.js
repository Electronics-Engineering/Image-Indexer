/** Opens a file of any kind that the browser can read, in a worker. */

import { isPng, partsOf, pixelsFrom } from '../files/png-reader.js';

/**
 * @typedef {Object} Opened
 * @property {number} width
 * @property {number} height
 * @property {Uint8Array} rgba
 * @property {Uint8Array | null} resolution  of a PNG file, to be written again
 * @property {boolean} exact   whether these are really the pixels of the file
 * @property {string[]} notes  what somebody should know about it
 */

/** Rows that are taken out of the browser at once. Some browsers can't handle a canvas as large as a photo. */
const STRIP = 1024;

/** Files longer than this aren't searched for a second picture. */
const SEARCHED = 1 << 26;

/**
 * @param {Blob} file
 * @returns {Promise<Opened>}
 * @throws {Error} with a message for the user
 */
export async function open(file) {
  const bytes = new Uint8Array(await file.arrayBuffer().catch(() => {
    throw new Error('The file can’t be read. Was it moved, changed or deleted?');
  }));
  const notes = [];
  if (isPng(bytes)) {
    try {
      const parts = partsOf(bytes);
      if (parts.animated) notes.push('It moves. Only its first picture is used.');
      if (parts.depth === 16) notes.push('It has 16 bits for each channel. They become 8.');
      if (!parts.managed) {
        const rgba = await pixelsFrom(parts);
        const { width, height, resolution } = parts;
        return { width, height, rgba, resolution, exact: parts.depth < 16, notes };
      }
      notes.push('It has its own colour profile. The colours are converted to sRGB.');
    } catch {
      notes.length = 0; // the browser may still be able to read it
    }
  } else if (movesOn(bytes)) notes.push('It moves. Only its first picture is used.');
  return { ...await throughBrowser(file), resolution: null, exact: false, notes };
}

async function throughBrowser(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Your browser can’t read this file as a picture.');
  }
  const { width, height } = bitmap;
  try {
    const rgba = new Uint8Array(width * height * 4);
    const canvas = new OffscreenCanvas(width, Math.min(STRIP, height));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    for (let y = 0; y < height; y += STRIP) {
      const rows = Math.min(STRIP, height - y);
      context.clearRect(0, 0, width, STRIP);
      context.drawImage(bitmap, 0, -y);
      rgba.set(context.getImageData(0, 0, width, rows).data, y * width * 4);
    }
    return { width, height, rgba };
  } catch {
    throw new Error(`${width} × ${height} pixels are too many for this browser.`);
  } finally {
    bitmap.close();
  }
}

/** Whether a GIF or WebP file has more than one picture. */
function movesOn(bytes) {
  const text = (from, to) => String.fromCharCode(...bytes.subarray(from, to));
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return text(12, 16) === 'VP8X' && (bytes[20] & 2) !== 0;
  if (text(0, 3) !== 'GIF' || bytes.length > SEARCHED) return false;
  const sizeOfTable = (flags) => (flags & 0x80 ? 3 << ((flags & 7) + 1) : 0);
  const skipBlocks = (at) => {
    while (at < bytes.length && bytes[at] !== 0) at += bytes[at] + 1;
    return at + 1;
  };
  let pictures = 0;
  for (let at = 13 + sizeOfTable(bytes[10]); at < bytes.length && pictures < 2;) {
    if (bytes[at] === 0x21) at = skipBlocks(at + 2); // an extension
    else if (bytes[at] === 0x2c) { // a picture
      pictures += 1;
      at = skipBlocks(at + 11 + sizeOfTable(bytes[at + 9]));
    } else break;
  }
  return pictures > 1;
}
