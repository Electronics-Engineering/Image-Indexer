/**
 * Reads PNG files.
 *
 * The browser can do that as well, but its canvas keeps every colour multiplied with its opacity. Half-transparent
 * pixels come back slightly wrong from there, and "lossless" has to mean every single pixel.
 */

import { crc32 } from './crc.js';

export const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Samples for each pixel, by colour type. */
const SAMPLES = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };

/** The seven rounds of an interlaced file: first column, first row, and the steps to the next ones. */
const ROUNDS = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];

/** White, red, green and blue of sRGB as a file writes them: x and y, times 100,000. */
const PRIMARIES = [31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000];

/**
 * @typedef {Object} PngParts
 * @property {number} width
 * @property {number} height
 * @property {number} depth  bits for each sample
 * @property {number} type   colour type
 * @property {boolean} interlaced
 * @property {boolean} animated
 * @property {boolean} managed  whether the file says that its colours aren't plain sRGB
 * @property {Uint8Array | null} resolution  the content of the pHYs chunk
 * @property {Uint8Array | null} palette
 * @property {Uint8Array | null} opacities  the content of the tRNS chunk
 * @property {Uint8Array[]} data
 */

/** Whether a file begins like a PNG. */
export function isPng(bytes) {
  return bytes.length > 8 && SIGNATURE.every((byte, i) => bytes[i] === byte);
}

/**
 * Take a file apart without looking at its pixels.
 * @param {Uint8Array} bytes
 * @returns {PngParts}
 */
export function partsOf(bytes) {
  if (!isPng(bytes)) throw new Error('This is not a PNG file');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const parts = {
    width: 0, height: 0, depth: 0, type: 0, interlaced: false, animated: false, managed: false,
    resolution: null, palette: null, opacities: null, data: [],
  };
  let gamma = 0, plain = false, isWide = false;
  for (let at = 8; at + 12 <= bytes.length;) {
    const length = view.getUint32(at);
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const start = at + 8;
    if (start + length > bytes.length) {
      if (name !== 'IDAT') throw new Error('The file ends too early');
      parts.data.push(bytes.subarray(start)); // the rest may still be missing only a few rows
      break;
    }
    const content = bytes.subarray(start, start + length);
    const intact = at + 12 + length <= bytes.length
      && view.getUint32(start + length) === crc32(bytes.subarray(at + 4, start + length));
    if (!intact) {
      if (/^[A-Z]/.test(name)) throw new Error('The PNG file is damaged');
      // The others aren't essential, and nobody knows what is wrong in there.
    } else if (name === 'IHDR') {
      parts.width = view.getUint32(start);
      parts.height = view.getUint32(start + 4);
      [parts.depth, parts.type] = [content[8], content[9]];
      parts.interlaced = content[12] === 1;
      if (!parts.width || !parts.height || !DEPTHS[parts.type]?.includes(parts.depth) || content[12] > 1) {
        throw new Error('The PNG file has a wrong header');
      }
    } else if (name === 'PLTE') parts.palette = content;
    else if (name === 'tRNS') parts.opacities = content;
    else if (name === 'IDAT') parts.data.push(content);
    else if (name === 'pHYs' && length === 9) parts.resolution = content;
    else if (name === 'acTL') parts.animated = true;
    else if (name === 'sRGB') plain = true;
    else if (name === 'gAMA' && length === 4) gamma = view.getUint32(start);
    else if (name === 'cHRM' && length === 32) isWide = PRIMARIES.some((value, i) => Math.abs(view.getUint32(start + i * 4) - value) > 1000);
    else if (name === 'iCCP' && !plain) parts.managed = !/srgb/i.test(String.fromCharCode(...content.subarray(0, 79)));
    else if (name === 'cICP') parts.managed = !(content[0] === 1 && content[1] === 13);
    else if (name === 'IEND') break;
    at = start + length + 4;
  }
  if (!parts.width) throw new Error('The PNG file has no header');
  if (gamma && !plain && (isWide || Math.abs(gamma - 45455) > 500)) parts.managed = true; // browsers want both to be there
  return parts;
}

/**
 * Work out the pixels.
 * @param {PngParts} parts
 * @returns {Promise<Uint8Array>} red, green, blue and opacity for each pixel
 */
export async function pixelsFrom(parts) {
  const { width, height, depth, type, interlaced } = parts;
  if (type === 3 && !parts.palette) throw new Error('The PNG file has no palette');
  const bits = SAMPLES[type] * depth;
  const rounds = (interlaced ? ROUNDS : [[0, 0, 1, 1]])
    .map(([x, y, dx, dy]) => ({ x, y, dx, dy, w: Math.ceil((width - x) / dx), h: Math.ceil((height - y) / dy) }))
    .filter(({ w, h }) => w > 0 && h > 0);
  const size = rounds.reduce((sum, { w, h }) => sum + (Math.ceil(w * bits / 8) + 1) * h, 0);
  const raw = await inflate(parts.data, size);

  const rgba = new Uint8Array(width * height * 4);
  const paint = painterFor(parts, rgba);
  const whole = Math.max(1, bits >> 3); // bytes from one pixel to the next, for the filters
  let at = 0;
  for (const { x, y, dx, dy, w, h } of rounds) {
    const length = Math.ceil(w * bits / 8);
    let above = new Uint8Array(length);
    for (let row = 0; row < h; row++) {
      const line = raw.subarray(at + 1, at + 1 + length);
      unfilter(raw[at], line, above, whole);
      paint(line, w, ((y + row * dy) * width + x) * 4, dx * 4);
      above = line;
      at += length + 1;
    }
  }
  return rgba;
}

/** Hand over the chunks one by one. If they are damaged, whoever reads the result will notice. */
async function feed(writer, chunks) {
  try {
    for (const chunk of chunks) {
      await writer.ready;
      await writer.write(chunk);
    }
    await writer.close();
  } catch { /* see above */ }
}

/** Unpack a zlib stream whose size is known. */
async function inflate(chunks, size) {
  const raw = new Uint8Array(size);
  const { readable, writable } = new DecompressionStream('deflate');
  const reader = readable.getReader();
  feed(writable.getWriter(), chunks);
  let at = 0;
  while (at < size) {
    const { done, value } = await reader.read().catch(() => ({ done: true, value: null }));
    if (done) throw new Error('The PNG file is damaged');
    raw.set(value.subarray(0, size - at), at);
    at += value.length;
  }
  reader.cancel().catch(() => {}); // more than the size says is of no interest
  return raw;
}

/** Undo the filter of a row in place. */
function unfilter(filter, line, above, whole) {
  if (filter === 0) return;
  if (filter > 4) throw new Error('The PNG file has an unknown filter');
  for (let i = 0; i < line.length; i++) {
    const left = i >= whole ? line[i - whole] : 0;
    const up = above[i];
    if (filter === 1) line[i] += left;
    else if (filter === 2) line[i] += up;
    else if (filter === 3) line[i] += (left + up) >> 1;
    else {
      const corner = i >= whole ? above[i - whole] : 0;
      const fromLeft = Math.abs(up - corner), fromUp = Math.abs(left - corner);
      const fromCorner = Math.abs(left + up - 2 * corner);
      line[i] += fromLeft <= fromUp && fromLeft <= fromCorner ? left : fromUp <= fromCorner ? up : corner;
    }
  }
}

/** A function that turns one row of samples into pixels. */
function painterFor({ depth, type, palette, opacities }, rgba) {
  if (type === 3) {
    const count = Math.floor(palette.length / 3);
    return (line, w, o, step) => {
      for (let i = 0; i < w; i++, o += step) {
        const entry = sampleAt(line, i, depth);
        if (entry < count) rgba.set(palette.subarray(entry * 3, entry * 3 + 3), o); // else it stays black
        rgba[o + 3] = opacities?.[entry] ?? 255;
      }
    };
  }
  // A single colour can be marked as transparent. It is compared before anything is rounded. It always has 16 bits there,
  // and only the lower ones count.
  const wide = depth === 16;
  const none = opacities && (type === 0 || type === 2)
    ? Array.from({ length: SAMPLES[type] }, (_, c) => ((opacities[c * 2] << 8) | opacities[c * 2 + 1]) & (2 ** depth - 1)) : null;
  if (type === 0) {
    const most = 2 ** depth - 1;
    return (line, w, o, step) => {
      for (let i = 0; i < w; i++, o += step) {
        const sample = sampleAt(line, i, depth);
        rgba[o] = rgba[o + 1] = rgba[o + 2] = Math.round(sample * 255 / most);
        rgba[o + 3] = none && sample === none[0] ? 0 : 255;
      }
    };
  }
  const samples = SAMPLES[type];
  const colours = samples > 2 ? 3 : 1;
  const alpha = samples % 2 === 0;
  return (line, w, o, step) => {
    for (let i = 0, s = 0; i < w; i++, o += step) {
      const first = s;
      for (let c = 0; c < samples; c++, s += wide ? 2 : 1) {
        const value = wide ? Math.round(((line[s] << 8) | line[s + 1]) / 257) : line[s];
        if (alpha && c === samples - 1) rgba[o + 3] = value;
        else if (colours === 1) rgba[o] = rgba[o + 1] = rgba[o + 2] = value;
        else rgba[o + c] = value;
      }
      if (alpha) continue;
      const hidden = none?.every((value, c) => value === (wide
        ? (line[first + c * 2] << 8) | line[first + c * 2 + 1] : line[first + c]));
      rgba[o + 3] = hidden ? 0 : 255;
    }
  };
}

function sampleAt(line, i, depth) {
  if (depth === 8) return line[i];
  if (depth === 16) return (line[i * 2] << 8) | line[i * 2 + 1];
  const bit = i * depth;
  return (line[bit >> 3] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
}
