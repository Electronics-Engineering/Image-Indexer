/** Writes PNG files that are as small as possible. */

import { crc32 } from './crc.js';
import { SIGNATURE } from './png-reader.js';
import { forPng } from './compress.js';
import { pixelsOf } from '../reducer/reduce.js';

/**
 * @typedef {Object} PngOptions
 * @property {'best' | 'fast'} [level]
 * @property {Uint8Array | null} [resolution]  content of a pHYs chunk, so that a screenshot keeps its size in documents
 */

/** The fewest bits that can tell so many entries apart. Three, five, six and seven bits don't exist in PNG files. */
export function bitsFor(count) {
  return count <= 2 ? 1 : count <= 4 ? 2 : count <= 16 ? 4 : 8;
}

/**
 * Put several pixels into each byte, the first one into the highest bits. Every row begins with a new byte.
 *
 * @param {ArrayLike<number>} stored  entry of every pixel
 * @param {number} width @param {number} height
 * @param {1 | 2 | 4 | 8} bits  for each pixel
 * @returns {Uint8Array}
 */
export function packed(stored, width, height, bits) {
  if (bits === 8) return Uint8Array.from(stored);
  const each = 8 / bits; // pixels in a byte
  const stride = Math.ceil(width / each);
  const bytes = new Uint8Array(stride * height);
  for (let y = 0, p = 0; y < height; y++) {
    const start = y * stride;
    for (let x = 0; x < width; x++, p++) bytes[start + ((x / each) | 0)] |= stored[p] << (8 - bits - (x % each) * bits);
  }
  return bytes;
}

/**
 * Write a reduced picture: with a palette if it has at most 256 colours, otherwise with the full colour of each pixel.
 *
 * @param {import('../reducer/reduce.js').Reduced} reduced
 * @param {PngOptions} [options]
 * @returns {Uint8Array}
 */
export function pngFrom(reduced, options) {
  return reduced.count <= 256 && reduced.colours.length <= 1024 && !reduced.opacity
    ? withPalette(reduced, options) : withoutPalette(reduced, pixelsOf(reduced), options);
}

function withPalette({ width, height, stored, colours, count }, { level = 'best', resolution } = {}) {
  const bits = bitsFor(count);
  const palette = new Uint8Array(count * 3);
  let opacities = 0; // up to the last entry that isn't opaque
  for (let entry = 0; entry < count; entry++) {
    palette.set(colours.subarray(entry * 4, entry * 4 + 3), entry * 3);
    if (colours[entry * 4 + 3] < 255) opacities = entry + 1;
  }
  return file([
    ['IHDR', header(width, height, bits, 3)],
    ...(resolution ? [['pHYs', resolution]] : []),
    ['PLTE', palette],
    ...(opacities > 0 ? [['tRNS', Uint8Array.from({ length: opacities }, (_, i) => colours[i * 4 + 3])]] : []),
    ['IDAT', smallest(packed(stored, width, height, bits), height, 1, level)],
    ['IEND', new Uint8Array(0)],
  ]);
}

/**
 * What all pixels have in common is left out: the opacity if nothing is transparent, and two of the three colours if
 * everything is grey.
 */
function withoutPalette({ width, height }, rgba, { level = 'best', resolution } = {}) {
  let opaque = true, grey = true;
  for (let o = 0; o < rgba.length && (opaque || grey); o += 4) {
    if (rgba[o + 3] !== 255) opaque = false;
    if (rgba[o] !== rgba[o + 1] || rgba[o] !== rgba[o + 2]) grey = false;
  }
  const channels = [0, ...(grey ? [] : [1, 2]), ...(opaque ? [] : [3])];
  const samples = channels.length;
  const plain = new Uint8Array(width * height * samples);
  for (let o = 0, at = 0; o < rgba.length; o += 4) for (let i = 0; i < samples; i++) plain[at++] = rgba[o + channels[i]];
  return file([
    ['IHDR', header(width, height, 8, (grey ? 0 : 2) + (opaque ? 0 : 4))],
    ...(resolution ? [['pHYs', resolution]] : []),
    ['IDAT', smallest(plain, height, samples, level)],
    ['IEND', new Uint8Array(0)],
  ]);
}

/* ---- filters ---- */

/**
 * A filter stores differences to neighbours instead of the bytes themselves, and each row can have its own. Which way
 * to choose them is best depends on the picture, and only a try can tell.
 */
const WAYS = [
  () => 0, // no filter: best for most pictures with a palette
  () => 1, // the difference to the left: best for logos with soft edges
  () => 2, // the difference to the row above
  leastDifferences,
  fewestPairs,
];

/** Pictures up to this many bytes are tried as a whole and at the best level. */
const SMALL = 250_000;
/** Of larger ones, so many bytes have to be enough. */
const SAMPLE = 1_000_000;
const BAND = 32; // rows of a sample that belong together

/** Compress the rows of a picture, each with the filter that makes the result small. */
function smallest(plain, height, whole, level) {
  const stride = plain.length / height;
  if (plain.length <= SMALL && level === 'best') {
    return WAYS.map((way) => forPng(filtered(plain, stride, height, whole, way), level))
      .reduce((best, one) => (one.length < best.length ? one : best));
  }
  const sample = sampleOf(plain, stride, height);
  const sizes = WAYS.map((way) => forPng(filtered(sample, stride, sample.length / stride, whole, way), 'trial').length);
  const way = WAYS[sizes.indexOf(Math.min(...sizes))];
  return forPng(filtered(plain, stride, height, whole, way), level);
}

/** Bands of rows from all over a picture. */
function sampleOf(plain, stride, height) {
  if (plain.length <= SAMPLE || height <= BAND) return plain;
  const bands = Math.max(1, Math.floor(SAMPLE / stride / BAND));
  const size = stride * BAND;
  const sample = new Uint8Array(bands * size);
  for (let i = 0; i < bands; i++) {
    const row = Math.floor((height - BAND) * (i + 0.5) / bands);
    sample.set(plain.subarray(row * stride, row * stride + size), i * size);
  }
  return sample;
}

/**
 * Put the chosen filter and the filtered bytes of each row one after the other.
 * @param {(rows: Uint8Array[]) => number} choose  gets the row with each of the five filters
 */
function filtered(plain, stride, height, whole, choose) {
  const out = new Uint8Array((stride + 1) * height);
  const tries = Array.from({ length: 5 }, () => new Uint8Array(stride));
  const always = choose.length === 0 ? choose([]) : null; // it doesn't look at the row
  for (let y = 0; y < height; y++) {
    const start = y * stride, to = y * (stride + 1);
    if (always === 0) {
      out.set(plain.subarray(start, start + stride), to + 1);
      continue;
    }
    applyFilters(plain, start, stride, y > 0, whole, tries);
    const filter = always ?? choose(tries);
    out[to] = filter;
    out.set(tries[filter], to + 1);
  }
  return out;
}

function applyFilters(plain, start, stride, hasAbove, whole, [none, left, up, mean, paeth]) {
  for (let i = 0; i < stride; i++) {
    const value = plain[start + i];
    const a = i >= whole ? plain[start + i - whole] : 0;
    const b = hasAbove ? plain[start + i - stride] : 0;
    const c = hasAbove && i >= whole ? plain[start + i - stride - whole] : 0;
    const fromLeft = Math.abs(b - c), fromUp = Math.abs(a - c), fromCorner = Math.abs(a + b - 2 * c);
    none[i] = value;
    left[i] = value - a;
    up[i] = value - b;
    mean[i] = value - ((a + b) >> 1);
    paeth[i] = value - (fromLeft <= fromUp && fromLeft <= fromCorner ? a : fromUp <= fromCorner ? b : c);
  }
}

/** Good for photos: small differences in total. */
function leastDifferences(rows) {
  return lowest(rows, (row) => {
    let sum = 0;
    for (let i = 0; i < row.length; i++) sum += row[i] < 128 ? row[i] : 256 - row[i];
    return sum;
  });
}

const seen = new Uint32Array(65536); // by which row each pair of bytes was seen last
let turn = 0;

/** Good for drawings: few different pairs of bytes, so that much repeats. */
function fewestPairs(rows) {
  return lowest(rows, (row) => {
    turn += 1;
    let pairs = 0;
    for (let i = 1; i < row.length; i++) {
      const pair = (row[i - 1] << 8) | row[i];
      if (seen[pair] !== turn) {
        seen[pair] = turn;
        pairs += 1;
      }
    }
    return pairs;
  });
}

function lowest(rows, rate) {
  let best = 0, least = Infinity;
  rows.forEach((row, filter) => {
    const rating = rate(row);
    if (rating < least) { least = rating; best = filter; }
  });
  return best;
}

/* ---- file ---- */

function header(width, height, bits, type) {
  const bytes = new Uint8Array(13); // the last three stay 0: the only compression, the only filters, not interlaced
  const view = new DataView(bytes.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  bytes[8] = bits;
  bytes[9] = type;
  return bytes;
}

/** Each chunk is its length, its name, its content and a checksum over the last two. */
function file(chunks) {
  const size = chunks.reduce((sum, [, content]) => sum + content.length + 12, SIGNATURE.length);
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  bytes.set(SIGNATURE);
  let at = SIGNATURE.length;
  for (const [name, content] of chunks) {
    view.setUint32(at, content.length);
    for (let i = 0; i < 4; i++) bytes[at + 4 + i] = name.charCodeAt(i);
    bytes.set(content, at + 8);
    view.setUint32(at + 8 + content.length, crc32(bytes.subarray(at + 4, at + 8 + content.length)));
    at += content.length + 12;
  }
  return bytes;
}
