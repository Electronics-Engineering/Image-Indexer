/**
 * Changes the size of a picture. Averages are taken in light and not in stored values, so thin bright lines keep their
 * brightness, and transparent pixels don't leave dark edges.
 *
 * The filter (Lanczos) keeps edges sharp, but on its own it draws dark and bright rims along them. So no new pixel may
 * be darker or brighter than the old ones in its place. Even areas stay exactly even that way.
 */

import { toLight, toValue } from './light.js';

const REACH = 3; // of the filter, in pixels of the smaller picture

const LIGHT = new Float32Array(256).map((_, value) => toLight(value));
/** Parts of a step from one byte to the next that fractions are counted in. */
export const PARTS = 254;

/**
 * Work out which part of a picture goes where.
 *
 * @param {number} width @param {number} height  of the picture
 * @param {number} boxWidth @param {number} boxHeight  the wanted size
 * @param {'inside' | 'cover'} fit
 *   `inside` keeps the whole picture and never enlarges it, `cover` fills the box and cuts off what doesn't fit.
 * @returns {{ width: number, height: number, area: { x: number, y: number, width: number, height: number } }}
 */
export function sizeFor(width, height, boxWidth, boxHeight, fit) {
  if (fit === 'inside') {
    const scale = Math.min(1, boxWidth / width, boxHeight / height);
    return {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
      area: { x: 0, y: 0, width, height },
    };
  }
  const scale = Math.max(boxWidth / width, boxHeight / height);
  const area = { width: boxWidth / scale, height: boxHeight / scale };
  return {
    width: boxWidth,
    height: boxHeight,
    area: { x: (width - area.width) / 2, y: (height - area.height) / 2, ...area },
  };
}

/**
 * @param {Uint8Array | Uint8ClampedArray} rgba
 * @param {number} width @param {number} height
 * @param {{ width: number, height: number, area: { x: number, y: number, width: number, height: number } }} to
 * @param {Int8Array} [fractions]  receives what opaque pixels lose by the rounding, three for each new pixel, see PARTS
 * @returns {Generator<number, Uint8Array>}
 */
export function* resize(rgba, width, height, to, fractions) {
  const { area } = to;
  const columns = weightsFor(width, area.x, area.width, to.width);
  const rows = weightsFor(height, area.y, area.height, to.height);

  // First every row gets its new width. Only the rows that are needed for the second step are worked out.
  const top = rows[0].from;
  const bottom = rows[to.height - 1].from + rows[to.height - 1].weights.length;
  const narrow = new Float32Array((bottom - top) * to.width * 4);
  const line = new Float32Array(width * 4);
  for (let y = top; y < bottom; y++) {
    for (let o = 0, s = y * width * 4; o < line.length; o += 4, s += 4) {
      const opacity = rgba[s + 3] / 255;
      line[o] = LIGHT[rgba[s]] * opacity;
      line[o + 1] = LIGHT[rgba[s + 1]] * opacity;
      line[o + 2] = LIGHT[rgba[s + 2]] * opacity;
      line[o + 3] = opacity;
    }
    mix(line, columns, narrow, (y - top) * to.width * 4);
    if ((y & 63) === 63) yield (y - top) / (bottom - top) * 0.7;
  }

  // Then every column its new height.
  const result = new Uint8Array(to.width * to.height * 4);
  const sums = new Float32Array(to.width * 4);
  const least = new Float32Array(sums.length);
  const most = new Float32Array(sums.length);
  for (let y = 0; y < to.height; y++) {
    const { from, weights, first, last } = rows[y];
    sums.fill(0);
    least.fill(Infinity);
    most.fill(-Infinity);
    for (let i = 0; i < weights.length; i++) {
      const weight = weights[i];
      const s = (from - top + i) * to.width * 4;
      for (let o = 0; o < sums.length; o++) sums[o] += narrow[s + o] * weight;
      if (i < first || i > last) continue;
      for (let o = 0; o < sums.length; o++) {
        const value = narrow[s + o];
        if (value < least[o]) least[o] = value;
        if (value > most[o]) most[o] = value;
      }
    }
    for (let o = 0; o < sums.length; o++) sums[o] = within(sums[o], least[o], most[o]);
    for (let o = 0, d = y * to.width * 4; o < sums.length; o += 4, d += 4) {
      const alpha = Math.round(Math.min(1, sums[o + 3]) * 255);
      if (!(alpha > 0)) continue; // fully transparent, all four bytes stay 0
      for (let c = 0; c < 3; c++) {
        const value = toValue(sums[o + c] / sums[o + 3]);
        result[d + c] = value + 0.5; // cuts off the rest
        if (fractions && alpha === 255) fractions[(d >> 2) * 3 + c] = Math.round((value - result[d + c]) * PARTS);
      }
      result[d + 3] = alpha;
    }
    if ((y & 63) === 63) yield 0.7 + y / to.height * 0.3;
  }
  return result;
}

function within(value, least, most) {
  return value < least ? least : value > most ? most : value;
}

/** For every new pixel the old ones it is made of, how much of each, and which of them (first to last) are in its place. */
function weightsFor(size, start, length, wanted) {
  const scale = length / wanted; // old pixels for each new one
  const spread = Math.max(1, scale);
  return Array.from({ length: wanted }, (_, i) => {
    const center = start + (i + 0.5) * scale;
    const from = Math.max(0, Math.ceil(center - REACH * spread - 0.5));
    const end = Math.min(size, Math.floor(center + REACH * spread + 0.5));
    const weights = new Float32Array(Math.max(1, end - from));
    let sum = 0;
    for (let k = 0; k < weights.length; k++) sum += weights[k] = lanczos((from + k + 0.5 - center) / spread);
    for (let k = 0; k < weights.length; k++) weights[k] /= sum;
    return {
      from, weights,
      first: Math.max(0, Math.floor(center - spread / 2 - 0.5) - from),
      last: Math.min(weights.length - 1, Math.ceil(center + spread / 2 - 0.5) - from),
    };
  });
}

function lanczos(x) {
  if (x === 0) return 1;
  if (Math.abs(x) >= REACH) return 0;
  const angle = Math.PI * x;
  return REACH * Math.sin(angle) * Math.sin(angle / REACH) / (angle * angle);
}

/** One row in its new width. */
function mix(line, places, out, at) {
  for (let i = 0; i < places.length; i++, at += 4) {
    const { from, weights, first, last } = places[i];
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let k = 0, s = from * 4 + c; k < weights.length; k++, s += 4) sum += line[s] * weights[k];
      let least = Infinity, most = -Infinity;
      for (let k = first, s = (from + first) * 4 + c; k <= last; k++, s += 4) {
        if (line[s] < least) least = line[s];
        if (line[s] > most) most = line[s];
      }
      out[at + c] = within(sum, least, most);
    }
  }
}
