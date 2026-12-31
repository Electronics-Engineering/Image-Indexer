/** Works out the palette for a picture. */

import { once, pointsOf, portion } from '../picture.js';
import { partnersOf } from '../dither/partners.js';
import { toLight } from '../light.js';
import { colorOf } from '../spaces.js';
import { canStore, closestIn } from '../depths.js';
import { groupsOf } from './groups.js';
import { split } from './split.js';
import { Arrangement } from './arrangement.js';
import { search, settle } from './search.js';
import { searchesFor } from './nearest.js';
import { weightsFor } from './weights.js';

/**
 * An entry becomes the most frequent of its colors if that one has at least this share of the entry's pixels, and also
 * this share of the whole picture.
 */
const MAIN_COLOR = 0.5;
const LARGE_AREA = 0.02;
/** With so little work, the best palette is there at once, and nobody has to see another one before. */
const LITTLE_WORK = 1 << 14;
/**
 * If the colors of a picture are further away from their entries than this on average, the palette is far too small for it.
 * That is so for photos with two or three colors. Black and white are 255 apart.
 */
const COARSE = 22;
/** The mean squared distance of a palette is about as small as the format allows if it is less than this many times larger. */
const ABOUT = 1.5;

/**
 * @typedef {Object} Palette
 * @property {number} count
 * @property {Uint8Array} colors  red, green, blue and opacity of every entry
 * @property {Float64Array} points  the same entries in the space of the palette, four coordinates each
 * @property {{ all: import('./nearest.js').Nearest, opaque: import('./nearest.js').Nearest }} searches
 * @property {Uint8Array} nearestOf  for every color of the picture, its nearest entry
 * @property {Float64Array} off  and the squared distance to it
 * @property {Uint8Array} partners  which entries may be mixed, see partners.js
 * @property {boolean} isCoarse  whether only dots can show what is in between: the palette is far too small for the picture,
 *   or it is about as good as the format allows. An icon with transparent parts has to stay clean, whatever its palette.
 * @property {boolean} isBest  whether the best palette was looked for, or all colors are in it
 */

/**
 * What is opaque in the picture gets an opaque entry, and pixels without any color get one without any color. On a
 * display, an opacity of 254 instead of 255 already makes a pixel darker, and 1 instead of 0 draws a box around an icon.
 *
 * @param {import('../picture.js').Picture} picture
 * @param {Object} options
 * @param {import('../spaces.js').Space} options.space
 * @param {number} options.entries  as many as possible, 1 to 256
 * @param {import('../depths.js').Levels | null} options.levels  only colors that can be stored with them
 * @param {boolean} options.isQuick  don't look for a better palette than the first good one
 * @param {number[][]} options.pinned  colors that have to be in the palette: red, green, blue and opacity
 * @returns {Generator<number, Palette>}
 */
export function* buildPalette(picture, { space, entries, levels, isQuick, pinned }) {
  const points = pointsOf(picture, space);
  const { name, weights } = yield* portion(weightsFor(picture, entries), 0, 0.1);
  const colors = new Uint8Array(entries * 4);
  const known = new Set();
  let count = 0;
  const store = storing(space, levels);
  const wanted = new Float64Array(4);
  /** Add a color unless the palette has it already. */
  const add = (source, at) => {
    const color = source.slice(at, at + 4);
    if (levels) {
      space.point(color[0], color[1], color[2], color[3] / 255, wanted, 0);
      store(wanted, color[3] === 255, color);
    }
    if (color[3] === 0) color.fill(0);
    const key = nameOf(color);
    if (known.has(key)) return false;
    known.add(key);
    colors.set(color, 4 * count++);
    return true;
  };

  for (const color of pinned) add(Uint8Array.from(color), 0);
  const clear = !picture.opaque && hasClear(picture);
  if (clear && count < entries && entries > 1) add(new Uint8Array(4), 0);

  const missing = countMissing(picture, levels, known, entries - count);
  let isBest = true, least = 0; // the mean squared distance to the closest colors that can be stored
  if (missing <= entries - count) {
    // There is room for every color, so nothing has to change.
    for (let i = 0; i < picture.count; i++) add(picture.colors, i * 4);
  } else if (count < entries) {
    const groups = once(picture, `groups in ${space.name}: ${name}`, () => groupsOf(picture, points, weights));
    const closest = levels && closestOf(groups, store);
    if (closest) least = closest.off;
    if (closest && closest.colors.filter((color) => !known.has(nameOf(color))).length <= entries - count) {
      // There is room for the closest one of every color, so nothing can be better.
      for (const color of closest.colors) add(color, 0);
    } else {
      isBest = !isQuick || groups.count * entries <= LITTLE_WORK;
      const there = colors.subarray(0, count * 4);
      const found = yield* portion(bestEntries(groups, { picture, points, weights, space, store, there, room: entries - count, clear, isBest }), 0.1, 0.9);
      for (let i = 0; i < found.length; i += 4) add(found, i);
      fillUp(groups, space, entries, () => count, colors, add);
    }
    if (levels) for (const color of around(groups, space, levels)) if (count < entries) add(color, 0);
  }

  const order = inOrder(colors, count, space);
  const sorted = new Uint8Array(count * 4);
  order.forEach((from, to) => sorted.set(colors.subarray(from * 4, from * 4 + 4), to * 4));
  const searches = searchesIn(space, sorted, count);
  const nearestOf = assign(picture, points, searches);
  const off = Float64Array.from(nearestOf, (entry, i) => searches.all.squared(entry, points, i * 4));
  const isCoarse = picture.opaque && onlyDotsHelp(picture, weights, off, least);
  const palette = { count, colors: sorted, points: searches.all.points, searches, nearestOf, off, isCoarse, isBest };
  return { ...palette, partners: yield* portion(partnersOf(picture, palette, levels), 0.9, 1) };
}

/** Looks for the entries that come closest to a picture, together with those that are already there. */
function* bestEntries(groups, { picture, points, weights, space, store, there, room, clear, isBest }) {
  const first = split(groups, room, clear);
  const fixed = there.length / 4, count = fixed + first.count;
  const all = new Float64Array(count * 4);
  for (let i = 0; i < fixed; i++) pointAt(space, there, i, all);
  all.set(first.points, fixed * 4);
  const opaque = Uint8Array.from({ length: count }, (_, i) => (i < fixed ? there[i * 4 + 3] === 255 : i >= fixed + first.opaque));
  let arrangement = new Arrangement(first.groups, all, opaque, fixed, store);
  yield* search(arrangement, !isBest);
  if (groups.count < picture.count - 1 && isBest) {
    // The search went by groups of similar colors. Now every color counts on its own.
    const single = groupsOf(picture, points, weights, Infinity);
    arrangement = new Arrangement(single, arrangement.points, arrangement.opaque, fixed, store);
    yield* settle(arrangement, 1);
  }
  const found = new Uint8Array(first.count * 4);
  for (let i = 0; i < first.count; i++) colorOf(space, arrangement.points, (fixed + i) * 4, found, i * 4);
  preferMainColors(picture, points, space, there, fixed, found);
  return found;
}

/** The same for equal colors, and for all that can't be seen. */
const nameOf = (color) => (color[3] === 0 ? '' : color.join());

/** Whether a palette is far too small for its picture, or about as good as the format allows. */
function onlyDotsHelp({ count }, weights, off, least) {
  let sum = 0, all = 0;
  for (let i = 0; i < count; i++) {
    sum += off[i] * weights[i];
    all += weights[i];
  }
  return sum > all * COARSE * COARSE || sum < all * least * ABOUT;
}

/** For every group the closest color that can be stored: all different ones, and their mean squared distance. */
function closestOf({ count, opaque, points, weights }, store) {
  const found = new Map();
  const point = new Float64Array(4), color = new Uint8Array(4);
  let sum = 0, all = 0;
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 4; c++) point[c] = points[i * 4 + c];
    store(point, i >= opaque, color);
    for (let c = 0; c < 4; c++) sum += (point[c] - points[i * 4 + c]) ** 2 * weights[i];
    all += weights[i];
    const key = color[3] === 0 ? 0 : color[0] << 24 | color[1] << 16 | color[2] << 8 | color[3];
    if (!found.has(key)) found.set(key, color.slice());
  }
  return { colors: [...found.values()], off: sum / all };
}

/** Moves points to the closest color that can be stored. */
function storing(space, levels) {
  const closest = levels && closestIn(levels, space);
  return (point, isOpaque, color = new Uint8Array(4)) => {
    colorOf(space, point, 0, color, 0);
    if (isOpaque) color[3] = 255;
    if (closest) closest(point, 0, color);
    space.point(color[0], color[1], color[2], color[3] / 255, point, 0);
  };
}

/** Whether some pixels have no color at all. */
function hasClear({ count, colors }) {
  for (let o = 3; o < count * 4; o += 4) if (colors[o] === 0) return true;
  return false;
}

/** How many colors of the picture the palette would still need, at least `limit` + 1 if there are too many. */
function countMissing(picture, levels, known, limit) {
  const needed = new Set();
  for (let i = 0; i < picture.count && needed.size <= limit; i++) {
    if (levels && picture.colors[i * 4 + 3] > 0 && !canStore(levels, picture.colors, i * 4)) return Infinity;
    const key = nameOf(picture.colors.subarray(i * 4, i * 4 + 4));
    if (!known.has(key)) needed.add(key);
  }
  return needed.size;
}

/**
 * An average is a little off for each of its colors. For a large area of one and the same color, such as the
 * background of a window, the entry becomes exactly that one: the area stays clean, and the file gets smaller.
 */
function preferMainColors(picture, points, space, pinnedColors, pinnedCount, found) {
  const all = new Uint8Array(pinnedCount * 4 + found.length);
  all.set(pinnedColors.subarray(0, pinnedCount * 4));
  all.set(found, pinnedCount * 4);
  const count = all.length / 4;
  const nearestOf = assign(picture, points, searchesIn(space, all, count));
  const pixels = new Float64Array(count);
  const main = new Int32Array(count).fill(-1);
  for (let i = 0; i < picture.count; i++) {
    const entry = nearestOf[i];
    if (all[entry * 4 + 3] === 255 && picture.colors[i * 4 + 3] !== 255) continue; // it has to stay opaque
    pixels[entry] += picture.amounts[i];
    if (main[entry] < 0 || picture.amounts[i] > picture.amounts[main[entry]]) main[entry] = i;
  }
  for (let entry = pinnedCount; entry < count; entry++) {
    const amount = main[entry] < 0 ? 0 : picture.amounts[main[entry]];
    if (amount < pixels[entry] * MAIN_COLOR || amount < picture.ids.length * LARGE_AREA) continue;
    const from = main[entry] * 4;
    found.set(picture.colors.subarray(from, from + 4), (entry - pinnedCount) * 4);
  }
}

/**
 * Entries can fall together, above all when only a few colors can be stored. Free places then go to
 * the colors that are furthest from the palette.
 */
function fillUp(groups, space, entries, countNow, colors, add) {
  if (countNow() >= entries) return;
  const off = new Float64Array(groups.count).fill(Infinity); // squared distance to the nearest entry
  const point = new Float64Array(4);
  const consider = (entry) => {
    pointAt(space, colors, entry, point, 0);
    const end = colors[entry * 4 + 3] === 255 ? groups.count : groups.opaque; // opaque colors can't use the others
    for (let i = 0, o = 0; i < end; i++, o += 4) {
      const d0 = groups.points[o] - point[0], d1 = groups.points[o + 1] - point[1];
      const d2 = groups.points[o + 2] - point[2], d3 = groups.points[o + 3] - point[3];
      const squared = d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3;
      if (squared < off[i]) off[i] = squared;
    }
  };
  for (let entry = 0; entry < countNow(); entry++) consider(entry);
  const color = new Uint8Array(4);
  while (countNow() < entries) {
    let worst = -1;
    for (let i = 0; i < groups.count; i++) {
      if (off[i] > 0 && (worst < 0 || off[i] * groups.weights[i] > off[worst] * groups.weights[worst])) worst = i;
    }
    if (worst < 0) return; // every color is in the palette, or as close to it as it can get
    colorOf(space, groups.points, worst * 4, color, 0);
    if (add(color, 0)) consider(countNow() - 1);
    off[worst] = 0; // done with this one, whether it was new or not
  }
}

/**
 * With few bits, even the closest color can have a wrong tint. Dithering makes up for that with the others around the
 * wanted one: those with the levels on both sides of it in every channel. Their parts say how much it needs of each.
 *
 * @returns {Uint8Array[]}  the colors, those that are needed most first
 */
function around(groups, space, { values, nearest }) {
  const needed = new Map();
  const color = new Uint8Array(4), low = [0, 0, 0], parts = [0, 0, 0];
  for (let i = groups.opaque; i < groups.count; i++) {
    colorOf(space, groups.points, i * 4, color, 0);
    for (let c = 0; c < 3; c++) {
      const level = nearest[c][color[c]];
      // Some displays make no pure black or white, so a color can be outside of all levels.
      low[c] = Math.max(0, Math.min(values[c].length - 2, values[c][level] > color[c] ? level - 1 : level));
      const from = toLight(values[c][low[c]]), to = toLight(values[c][low[c] + 1]);
      parts[c] = Math.max(0, Math.min(1, (toLight(color[c]) - from) / (to - from)));
    }
    for (let corner = 0; corner < 8; corner++) {
      let part = groups.weights[i], key = 0;
      for (let c = 0; c < 3; c++) {
        const isHigh = corner >> c & 1;
        part *= isHigh ? parts[c] : 1 - parts[c];
        key = (key << 8) | values[c][low[c] + isHigh];
      }
      if (part > 0) needed.set(key, (needed.get(key) ?? 0) + part);
    }
  }
  return [...needed].sort((a, b) => b[1] - a[1]).map(([key]) => Uint8Array.of(key >> 16, (key >> 8) & 255, key & 255, 255));
}

/** Transparent entries first, because a PNG file lists opacities only up to the last of them. Then from dark to light. */
function inOrder(colors, count, space) {
  const point = new Float64Array(4);
  const keys = Array.from({ length: count }, (_, i) => {
    pointAt(space, colors, i, point, 0);
    return { i, opacity: colors[i * 4 + 3], lightness: point[0] };
  });
  return keys.sort((a, b) => a.opacity - b.opacity || a.lightness - b.lightness || a.i - b.i).map(({ i }) => i);
}

function pointAt(space, colors, entry, out, at = entry * 4) {
  const o = entry * 4;
  space.point(colors[o], colors[o + 1], colors[o + 2], colors[o + 3] / 255, out, at);
}

/** The searches for entries that are given as colors. */
function searchesIn(space, colors, count) {
  const points = new Float64Array(count * 4);
  for (let i = 0; i < count; i++) pointAt(space, colors, i, points);
  return searchesFor(points, Array.from({ length: count }, (_, i) => colors[i * 4 + 3] === 255));
}

/** The nearest entry for every color of a picture. */
function assign(picture, points, { all, opaque }) {
  const nearestOf = new Uint8Array(picture.count);
  let guess = all.first, guessOpaque = opaque.first; // the last answer
  for (let i = 0, o = 0; i < picture.count; i++, o += 4) {
    if (picture.colors[o + 3] === 255) {
      guessOpaque = opaque.find(points[o], points[o + 1], points[o + 2], points[o + 3], guessOpaque);
      nearestOf[i] = guessOpaque;
    } else {
      guess = all.find(points[o], points[o + 1], points[o + 2], points[o + 3], guess);
      nearestOf[i] = guess;
    }
  }
  return nearestOf;
}
