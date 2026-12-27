/**
 * Ordered dithering: two entries are mixed in a fixed, regular pattern. A pixel only depends on its own colour and
 * place, so equal areas of two pictures stay equal, and the pattern makes smaller files than a random grain.
 */

import { toLight } from '../light.js';
import { pointsOf } from '../picture.js';
import { amountsOf } from '../spaces.js';
import { CENTRE, ITSELF, countsOf, standsOut } from './eye.js';

const SIDE = 8;

/** Bayer's matrix as shares between 0 and 1: neighbours are as different as possible. */
const THRESHOLDS = new Float32Array(SIDE * SIDE).map((_, i) => {
  let x = i % SIDE, y = Math.floor(i / SIDE), value = 0;
  for (let size = SIDE; size > 1; size /= 2, x >>= 1, y >>= 1) value = value * 4 + ((x ^ y) & 1) * 2 + (y & 1);
  return (value + 0.5) / (SIDE * SIDE);
});

/** Entries that are looked at as partners of the nearest one. */
const PARTNERS = 24;
/** A partner that is further away than this can be seen in every single pixel. So it needs at least this share of them. */
const VISIBLE = 20;
const COMPANY = 1 / 8;

/**
 * @param {import('../picture.js').Picture} picture
 * @param {import('../palette/build.js').Palette} palette
 * @param {import('../spaces.js').Space} space
 * @param {Uint8Array} strength  for each pixel, see strength.js
 * @param {number} share  0 to 1, for the whole picture
 * @param {Uint8Array} output  receives the entry of every pixel
 * @returns {Generator<number, Uint8Array>}
 */
export function* orderedEntries(picture, palette, space, strength, share, output) {
  const { width, height, ids } = picture;
  const { nearestOf } = palette;
  const { partners, parts } = pairs(picture, palette, space);
  const scale = share / 255;
  for (let y = 0, p = 0; y < height; y++) {
    const row = (y % SIDE) * SIDE;
    for (let x = 0; x < width; x++, p++) {
      const id = ids[p];
      output[p] = mixed(nearestOf[id], partners[id], parts[id] * strength[p] * scale, THRESHOLDS[row + x % SIDE]);
    }
    if ((y & 63) === 63) yield y / height;
  }
  return output;
}

/** The pattern belongs to the higher one of both numbers. Otherwise it would turn over in the middle between them. */
function mixed(one, two, part, threshold) {
  return (two > one ? threshold < part : threshold > 1 - part) ? two : one;
}

/** For every opaque colour the entry that is best mixed with its nearest one, and how much of it, as the eye sees it. */
function pairs(picture, palette, space) {
  const { count, colours } = picture;
  const { searches, nearestOf, points: entries, isCoarse } = palette;
  const points = pointsOf(picture, space);
  const own = amountsOf(space, colours), possible = amountsOf(space, palette.colours), counts = countsOf(space, own);
  const { opaque: search } = searches;
  const partners = Uint8Array.from(nearestOf);
  const parts = new Float32Array(count);
  const alone = (entry, id) => standsOut((entries[entry * 4] - points[id * 4]) ** 2 + (entries[entry * 4 + 1] - points[id * 4 + 1]) ** 2
    + (entries[entry * 4 + 2] - points[id * 4 + 2]) ** 2 + (entries[entry * 4 + 3] - points[id * 4 + 3]) ** 2, isCoarse);
  for (let id = 0; id < count; id++) {
    if (colours[id * 4 + 3] !== 255) continue;
    const one = nearestOf[id], a = one * 3, o = id * 3, k = id * 6;
    const nearest = alone(one, id);
    let most = 0; // that is won by a partner
    for (let i = 1, tried = Math.min(PARTNERS, search.size - 1); i <= tried; i++) {
      const place = one * palette.count + i;
      const two = search.order[place], b = two * 3;
      if (palette.partners[one * palette.count + two] === 0) continue;
      // The way to the partner, squared, and how much of the error of the nearest one lies on it
      const d0 = possible[b] - possible[a], d1 = possible[b + 1] - possible[a + 1], d2 = possible[b + 2] - possible[a + 2];
      const e0 = own[o] - possible[a], e1 = own[o + 1] - possible[a + 1], e2 = own[o + 2] - possible[a + 2];
      const way = counts[k] * d0 * d0 + counts[k + 1] * d1 * d1 + counts[k + 2] * d2 * d2
        + counts[k + 3] * d0 * d1 + counts[k + 4] * d0 * d2 + counts[k + 5] * d1 * d2;
      const helps = counts[k] * d0 * e0 + counts[k + 1] * d1 * e1 + counts[k + 2] * d2 * e2
        + (counts[k + 3] * (d0 * e1 + d1 * e0) + counts[k + 4] * (d0 * e2 + d2 * e0) + counts[k + 5] * (d1 * e2 + d2 * e1)) / 2;
      // What is won by a part of the partner is `gain * part - bend * part * part`: the average gets better, but the
      // pattern can be seen, and every pixel of the partner on its own.
      const gain = 2 * helps - CENTRE * (way + ITSELF * (alone(two, id) - nearest));
      const bend = (1 - CENTRE) * way;
      if (!(gain > 0)) continue;
      const part = Math.min(1, gain / 2 / bend);
      if (part < COMPANY && search.gaps[place] > VISIBLE && !isCoarse) continue;
      const won = gain * part - bend * part * part;
      if (won > most) {
        most = won;
        partners[id] = two;
        parts[id] = part;
      }
    }
  }
  return { partners, parts };
}

/**
 * The same pattern for 16-bit colours: each channel is mixed from the two levels around it.
 *
 * @param {import('../picture.js').Picture} picture
 * @param {import('../depths.js').Levels} levels
 * @param {Uint8Array} strength
 * @param {number} share
 * @param {Uint16Array} output  receives the value of every pixel
 * @returns {Generator<number, Uint16Array>}
 */
export function* orderedValues(picture, levels, strength, share, output) {
  const { width, height, ids, colours } = picture;
  const scale = share / 255;
  const [red, green, blue] = [0, 1, 2].map((c) => neighbourLevels(levels.values[c], levels.nearest[c]));
  const levelOf = ({ nearest, partner, part }, value, force, threshold) => mixed(nearest[value], partner[value], part[value] * force, threshold);
  for (let y = 0, p = 0; y < height; y++) {
    const row = (y % SIDE) * SIDE;
    for (let x = 0; x < width; x++, p++) {
      const o = ids[p] * 4;
      const force = strength[p] * scale;
      const threshold = THRESHOLDS[row + x % SIDE];
      output[p] = (levelOf(red, colours[o], force, threshold) << 11)
        | (levelOf(green, colours[o + 1], force, 1 - threshold) << 5) // where the others are dark: that is more even
        | levelOf(blue, colours[o + 2], force, threshold);
    }
    if ((y & 63) === 63) yield y / height;
  }
  return output;
}

/** For every byte value its nearest level, the level on its other side, and how much of the light of that one is needed. */
function neighbourLevels(values, nearest) {
  const partner = new Uint8Array(256);
  const part = new Float32Array(256);
  for (let value = 0; value < 256; value++) {
    const level = nearest[value];
    const other = values[level] < value ? level + 1 : level - 1;
    partner[value] = level;
    if (values[level] === value || other < 0 || other === values.length) continue;
    partner[value] = other;
    part[value] = (toLight(value) - toLight(values[level])) / (toLight(values[other]) - toLight(values[level]));
  }
  return { nearest, partner, part };
}
