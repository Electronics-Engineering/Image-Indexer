/**
 * Pixels on edges. Where two areas meet, most pictures have pixels that are a mix of both, so that the edge looks smooth.
 * With enough colours, they get something in between. With only a few, the entry that looks most like the mix can be a
 * completely different colour: a white sign on green gets a yellow rim. Such a pixel belongs to one of the two sides.
 */

import { pointsOf } from './picture.js';

/** From one side to the other it has to be a step of this size at least, of 255. */
const EDGE = 64;
/** A mix can be off by this much, because it was rounded. */
const ROUNDED = 6;
/** What differs less than this from one side is a part of it. */
const SIDE = 8;
/** What is darker or brighter than both neighbours in its row or column by more than this is a line of its own. */
const LINE = 24;
/** An entry that is further away from a colour than this looks like another colour. Black and white are 255 apart. */
const WRONG = 40;
/** And one that is no further away from the way between two others than this looks like a mix of them. */
const BETWEEN = 24;
/** What isn't a mix only gets another entry if that one is at most so many times further away. */
const WORTH = 4;

/** The four directions in which a pixel can have two sides: across, down, and both diagonals. */
const RIGHT = [1, 0, 1, 1];
const DOWN = [0, 1, 1, -1];

/** Whether an opaque pixel that isn't at the border has an edge around it. Most pixels of a photo don't, and that is quick to see. */
function hasEdge({ width, ids, shown }, p) {
  for (let i = 0; i < RIGHT.length; i++) {
    const beside = RIGHT[i] + DOWN[i] * width;
    const a = ids[p - beside] * 4, b = ids[p + beside] * 4;
    const red = shown[a] - shown[b], green = shown[a + 1] - shown[b + 1], blue = shown[a + 2] - shown[b + 2];
    if (red >= EDGE || red <= -EDGE || green >= EDGE || green <= -EDGE || blue >= EDGE || blue <= -EDGE) return true;
  }
  return false;
}

/** Whether a pixel is a mix of what is on two opposite sides of it: on a black ground, on a white one, and in its opacity. */
function isMix(picture, p) {
  const { width, height, ids, shown, opaque } = picture;
  const x = p % width, y = (p - x) / width;
  if (opaque && x > 0 && y > 0 && x + 1 < width && y + 1 < height && !hasEdge(picture, p)) return false;
  const own = ids[p], o = own * 4;
  const channels = opaque ? 3 : 7;
  let found = false;
  for (let i = 0; i < RIGHT.length; i++) {
    const right = RIGHT[i], down = DOWN[i], rows = down < 0 ? -down : down;
    if (x < right || x + right >= width || y < rows || y + rows >= height) continue;
    const one = ids[p - right - down * width], other = ids[p + right + down * width];
    if (one === own && other === own) continue;
    const a = one * 4, b = other * 4;
    let step = 0, fromOne = 0, fromOther = 0, outside = 0;
    for (let c = 0; c < channels; c++) {
      let here = shown[o + (c & 3)], there = shown[a + (c & 3)], beyond = shown[b + (c & 3)];
      if (c > 3) { // the ground is white now, and shines through
        here += 255 - shown[o + 3];
        there += 255 - shown[a + 3];
        beyond += 255 - shown[b + 3];
      }
      const low = there < beyond ? there : beyond, high = there < beyond ? beyond : there;
      const beside = here < low ? low - here : here - high;
      if (beside > outside) outside = beside;
      if (high - low > step) step = high - low;
      const off = here < there ? there - here : here - there, offOther = here < beyond ? beyond - here : here - beyond;
      if (off > fromOne) fromOne = off;
      if (offOther > fromOther) fromOther = offOther;
    }
    if (outside > LINE && (right === 0 || down === 0)) return false; // along a diagonal, every corner would be a line
    if (outside <= ROUNDED && step >= EDGE && fromOne >= SIDE && fromOther >= SIDE) found = true;
  }
  return found;
}

/** What the mixes of a picture are called among the things that are known about it. */
const MIXES = 'mixes';

/**
 * Find all mixes. That is only done once for a picture.
 *
 * @param {import('./picture.js').Picture} picture
 * @returns {Generator<number, Uint8Array>} 1 for every pixel that is one
 */
export function* mixesOf(picture) {
  const { width, ids, known } = picture;
  if (known.has(MIXES)) return known.get(MIXES);
  const mixes = new Uint8Array(ids.length);
  for (let p = 0; p < ids.length; p++) {
    if (isMix(picture, p)) mixes[p] = 1;
    if (p % (width * 32) === 0) yield p / ids.length;
  }
  known.set(MIXES, mixes);
  return mixes;
}

/**
 * Give pixels on edges the colour of an area beside them if the palette has nothing that fits. That is so if the entry that
 * they would get is wrong, if no area beside them has it, and if it doesn't lie between two of these areas either. So a
 * line keeps its own colour, a smooth edge stays smooth, and only strange pixels are gone.
 *
 * @param {import('./picture.js').Picture} picture
 * @param {import('./palette/build.js').Palette} palette
 * @param {import('./spaces.js').Space} space
 * @returns {Generator<number, import('./picture.js').Picture>} the same one if nothing had to change
 */
export function* settleEdges(picture, palette, space) {
  const { colours, nearestOf, off, isCoarse } = palette;
  if (isCoarse) return picture; // everything is made of dots then
  const { width, height, ids } = picture;
  const all = picture.known.get(MIXES);
  const isMixed = all ? (p) => all[p] === 1 : (p) => isMix(picture, p); // with many entries, only a few have to be known
  const isOpaque = (id) => picture.colours[id * 4 + 3] === 255;
  const own = pointsOf(picture, space);
  const alike = [true, false].map((opaque) => mostAlike(picture, palette, opaque));
  const changed = new Map(); // from a pixel to its new colour

  const around = (p) => {
    const x = p % width, y = (p - x) / width;
    const pixels = [];
    for (let v = Math.max(0, y - 1); v <= Math.min(height - 1, y + 1); v++) {
      for (let u = Math.max(0, x - 1); u <= Math.min(width - 1, x + 1); u++) if (u !== x || v !== y) pixels.push(v * width + u);
    }
    return pixels;
  };
  const settle = (p, worth) => {
    const id = ids[p], entry = nearestOf[id];
    const areas = new Set(); // their entries
    for (const q of around(p)) if (!changed.has(q) && !isMixed(q)) areas.add(nearestOf[ids[q]]);
    if (areas.has(entry) || isBetween(palette, entry, [...areas])) return;
    let best = -1, least = off[id] * worth * worth;
    for (const area of areas) {
      const squared = distance(palette.points, area, own, id);
      if (squared >= least || (isOpaque(id) && colours[area * 4 + 3] !== 255)) continue;
      least = squared;
      best = area;
    }
    const to = best < 0 ? -1 : alike[isOpaque(id) ? 0 : 1][best];
    if (to >= 0) changed.set(p, to);
  };

  // Where an edge has a corner, a pixel has no opposite sides, but there are mixes next to it. Corners come first: if one
  // of them changes, the mixes beside it have lost what they relied on.
  const mixes = [];
  for (let p = 0; p < ids.length; p++) {
    if (off[ids[p]] > WRONG * WRONG) {
      if (isMixed(p)) mixes.push(p);
      else if (around(p).filter(isMixed).length > 1) settle(p, WORTH);
    }
    if (p % (width * 32) === 0) yield p / ids.length;
  }
  for (const p of mixes) settle(p, Infinity);
  if (changed.size === 0) return picture;

  const settled = { ...picture, ids: ids.slice(), fractions: picture.fractions?.slice() ?? null };
  for (const [p, id] of changed) {
    settled.ids[p] = id;
    settled.fractions?.fill(0, p * 3, p * 3 + 3);
  }
  return settled;
}

/** For every entry, the colour of the picture that is most like it: an opaque one, or any. */
function mostAlike({ count, colours }, palette, opaque) {
  const { nearestOf, off } = palette;
  const closest = new Int32Array(palette.count).fill(-1);
  for (let id = 0; id < count; id++) {
    const entry = nearestOf[id];
    if ((!opaque || colours[id * 4 + 3] === 255) && (closest[entry] < 0 || off[id] < off[closest[entry]])) closest[entry] = id;
  }
  return closest;
}

/** Squared distance between two points in two lists. */
function distance(points, i, others, j) {
  let squared = 0;
  for (let c = 0; c < 4; c++) squared += (points[i * 4 + c] - others[j * 4 + c]) ** 2;
  return squared;
}

/** Whether an entry looks like a mix of two others. */
function isBetween({ points }, entry, others) {
  const at = (i, c) => points[i * 4 + c];
  return others.some((one, i) => others.slice(i + 1).some((two) => {
    let way = 0, along = 0;
    for (let c = 0; c < 4; c++) {
      way += (at(two, c) - at(one, c)) ** 2;
      along += (at(two, c) - at(one, c)) * (at(entry, c) - at(one, c));
    }
    const share = Math.max(0, Math.min(1, along / way));
    let squared = 0;
    for (let c = 0; c < 4; c++) squared += (at(entry, c) - at(one, c) - share * (at(two, c) - at(one, c))) ** 2;
    return squared <= BETWEEN * BETWEEN;
  }));
}
