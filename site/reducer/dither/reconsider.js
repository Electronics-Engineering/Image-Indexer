/**
 * Chooses the colour of every pixel once more, with everything around it known.
 *
 * Passing on errors goes from pixel to pixel and never looks back. So it can't tell a sky, where a single pixel of a far
 * entry is the beginning of a soft change, from an even area, where it is only a dot. Here the picture is judged as the
 * eye sees it, see eye.js: a pixel gets another colour, or changes places with a neighbour, if the picture comes closer
 * to the original with it. That goes on until hardly anything changes any more.
 *
 * This takes most of the time that a large picture needs. So it is done in bands of rows, each as if the others stayed as
 * they are, and afterwards in the same way at the seams between them. Other workers can take some of them. The bands only
 * depend on the picture, so the result is the same on every computer.
 *
 * If the picture was made smaller, the original is the large one: its colours count with their fractions, as they were
 * before they were rounded.
 */

import { coloursOf16Bits } from '../depths.js';
import { toLight } from '../light.js';
import { isGlass, pointsOf } from '../picture.js';
import { PARTS } from '../resize.js';
import { SPACES, amountsOf } from '../spaces.js';
import { CENTRE, ITSELF, REACH, WEIGHTS, countsOf, standsOut } from './eye.js';

/** From this share of an error on, a pixel is looked at again if a neighbour has changed. */
const SOMETHING = 0.03;
/** How much more a pixel counts on its own if it is only dithered a little, see strength.js. */
const HELD = 0.5;
/** How often a pixel is looked at in the longest case. Nearly all changes happen in the first two or three rounds. */
const ROUNDS = 8;
const QUICK_ROUNDS = 1;
/** If a smaller share of the pixels than this has changed in a round, it is the last one. */
const FEW = 3e-3;
/** A smaller gain than this isn't one, or rounding could let two colours take turns forever. */
const LEAST_GAIN = 1e-6;
/** A band has about so many rows. With small ones, several workers are done at about the same time. */
const ROWS = 96;
/** So many rows on both sides of a seam are looked at once more. */
const SEAM = 8;
/** The seams are so much of the work, about. */
const SEAMS_PART = 0.03;

/**
 * @typedef {Object} Choice  what can be stored for a pixel
 * @property {Float32Array} own       for every colour of the picture its three amounts of light, see amountsOf()
 * @property {Float32Array} possible  the same for everything that can be stored
 * @property {Float32Array} counts    for every colour of the picture how differences count, see countsOf()
 * @property {number[]} amounts       how light is split into the three amounts, see spaces.js
 * @property {(stored: number, id: number) => boolean} fits  whether a pixel with this colour may be stored like this
 * @property {(stored: number, id: number) => number} alone
 *   how much a pixel stands out on its own if a colour of the picture is stored like this
 * @property {(id: number, now: number, seen: (stored: number) => number, itself: number) => number} best
 *   what to store for a colour of the picture instead of what is stored now. The sum of what is seen together with the
 *   neighbours and `itself` times what is seen alone has to become as small as possible.
 */

/** The entries of a palette. What is opaque stays opaque, and only partners are mixed, see partners.js. */
function entriesToChoose(picture, palette, space) {
  const { colours, nearestOf } = picture;
  const { points: entries, count, order, gaps, size, partners, isCoarse } = palette;
  const points = pointsOf(picture, space);
  const own = amountsOf(space, colours);
  const squared = (entry, id) => {
    const e = entry * 4, o = id * 4;
    const d0 = entries[e] - points[o], d1 = entries[e + 1] - points[o + 1];
    const d2 = entries[e + 2] - points[o + 2], d3 = entries[e + 3] - points[o + 3];
    return d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3;
  };
  const fits = (entry, id) => partners[nearestOf[id] * count + entry] === 1;
  return {
    own,
    possible: amountsOf(space, palette.colours),
    counts: countsOf(space, own),
    amounts: space.amounts,
    fits,
    alone: (entry, id) => standsOut(squared(entry, id), isCoarse),
    best(id, now, seen, itself) {
      const nearest = nearestOf[id];
      const off = Math.sqrt(squared(nearest, id));
      let best = now;
      let least = seen(now) + itself * standsOut(squared(now, id), isCoarse) - LEAST_GAIN;
      // From the nearest entry to the furthest: as soon as one stands out too much on its own, all that follow do.
      for (let i = nearest * count, end = i + size; i < end; i++) {
        const gap = gaps[i] - off;
        if (gap > 0 && itself * standsOut(gap * gap, isCoarse) >= least) break;
        const entry = order[i];
        if (entry === now || !fits(entry, id)) continue;
        const alone = itself * standsOut(squared(entry, id), isCoarse);
        if (alone >= least) continue;
        const sum = seen(entry) + alone;
        if (sum < least) {
          least = sum;
          best = entry;
        }
      }
      return best;
    },
  };
}

/** All 16-bit values as points and as amounts of light, for the parts that follow. */
let lastValues = {};

/** The colours of a 16-bit display. The opacity is stored on its own there, so it doesn't matter. */
function valuesToChoose(picture, rounding, space) {
  const { colours } = picture;
  const own = amountsOf(space, colours);
  const pointsFor = (list) => {
    const points = new Float32Array(list.length);
    for (let o = 0; o < list.length; o += 4) space.point(list[o], list[o + 1], list[o + 2], 1, points, o);
    return points;
  };
  const name = `${rounding} ${space.name}`;
  if (lastValues.name !== name) {
    const possible = coloursOf16Bits(rounding);
    lastValues = { name, all: pointsFor(possible), possible: amountsOf(space, possible) };
  }
  const { all, possible } = lastValues, points = pointsFor(colours);
  const alone = (value, id) => {
    const v = value * 4, o = id * 4;
    const d0 = all[v] - points[o], d1 = all[v + 1] - points[o + 1], d2 = all[v + 2] - points[o + 2];
    return standsOut(d0 * d0 + d1 * d1 + d2 * d2);
  };
  return {
    own,
    possible,
    counts: countsOf(space, own),
    amounts: space.amounts,
    fits: () => true,
    alone,
    best(id, now, seen, itself) {
      let best = now;
      let least = seen(now) + itself * alone(now, id) - LEAST_GAIN;
      const tryIt = (value) => {
        let sum = seen(value);
        if (sum >= least) return;
        sum += itself * alone(value, id);
        if (sum >= least) return;
        least = sum;
        best = value;
      };
      // One level up or down in one of the channels, as long as that helps
      for (let from = -1; from !== best;) {
        from = best;
        const red = from >> 11, green = (from >> 5) & 63, blue = from & 31;
        if (red > 0) tryIt(from - (1 << 11));
        if (red < 31) tryIt(from + (1 << 11));
        if (green > 0) tryIt(from - (1 << 5));
        if (green < 63) tryIt(from + (1 << 5));
        if (blue > 0) tryIt(from - 1);
        if (blue < 31) tryIt(from + 1);
      }
      return best;
    },
  };
}

/**
 * What can be stored for a pixel: an entry of a palette, or a 16-bit value.
 *
 * @typedef {{ palette: import('../palette/build.js').Palette } | { rounding: string }} Possible  a display has several ways to
 *   round 16-bit values, see depths.js
 */

/**
 * @param {import('../picture.js').Picture} picture
 * @param {Possible} possible
 * @param {import('../spaces.js').Space} space
 * @param {Uint8Array} strength  for each pixel, see strength.js
 * @param {number} share  0 to 1, for the whole picture
 * @param {Uint8Array | Uint16Array} stored  what is stored for every pixel, changed in place
 * @param {boolean} isQuick  whether a good result is enough
 * @returns {Generator<number | import('../picture.js').Shared, void>}
 */
export function* reconsider(picture, possible, space, strength, share, stored, isQuick = false) {
  const { width, height } = picture;
  const count = Math.max(1, Math.round(height / ROWS));
  const edges = Array.from({ length: count + 1 }, (_, i) => Math.round(height * i / count));
  const bands = edges.slice(1).map((to, i) => [edges[i], to]);
  const seams = edges.slice(1, -1).map((edge) => [Math.max(0, edge - SEAM), Math.min(height, edge + SEAM)]);
  const cut = cutter(picture, possible, { space: space.name, strength, share, isQuick });
  const before = count > 1 ? stored.slice() : stored; // a band may not see what has already changed beside it
  const parts = (areas, source) => ({
    run: lookAgain,
    count: areas.length,
    part: (i, isHere) => cut(source, ...areas[i], isHere),
    done: (i, rows) => stored.set(rows, areas[i][0] * width),
  });
  yield { ...parts(bands, before), from: 0, to: count > 1 ? 1 - SEAMS_PART : 1 };
  if (count > 1) yield { ...parts(seams, stored), from: 1 - SEAMS_PART, to: 1 };
}

/** What can be stored for the pixels of a part, or of a whole picture. */
const choiceFor = (picture, space) => (picture.palette ? entriesToChoose(picture, picture.palette, space) : valuesToChoose(picture, picture.rounding, space));

/** Makes parts of a picture: some rows with a few more around them. If they are sent away, they only have their own colours. */
function cutter({ width, height, count, ids, colours, fractions, glass, known }, { palette, rounding }, settings) {
  const places = new Uint32Array(count); // of the colours in a part, from 1 on
  const sent = palette && (({ colours: entries, count: size, points, partners, isCoarse, searches: { opaque } }) => ({
    colours: entries, count: size, points, partners, isCoarse, order: opaque.order, gaps: opaque.gaps, size: opaque.size,
  }))(palette);
  const whole = { count, colours, nearestOf: palette?.nearestOf, palette: sent, rounding, known, choice: null };
  return (stored, from, to, isHere) => {
    const top = Math.max(0, from - REACH), bottom = Math.min(height, to + REACH);
    const start = top * width, end = bottom * width;
    const rows = { ...settings, width, height: bottom - top, from: from - top, to: to - top, stored: stored.slice(start, end), palette: sent, rounding };
    if (isHere) {
      whole.choice ??= choiceFor(whole, SPACES[settings.space]);
      return {
        ...rows,
        ...whole,
        ids: ids.subarray(start, end),
        strength: settings.strength.subarray(start, end),
        fractions: fractions?.subarray(start * 3, end * 3),
        glass: glass?.subarray(start, end),
      };
    }
    const used = [];
    const own = new Uint32Array(end - start);
    for (let p = start; p < end; p++) {
      const id = ids[p];
      if (places[id] === 0) places[id] = used.push(id);
      own[p - start] = places[id] - 1;
    }
    const ownColours = new Uint8Array(used.length * 4);
    used.forEach((id, i) => {
      places[id] = 0; // for the next part
      ownColours.set(colours.subarray(id * 4, id * 4 + 4), i * 4);
    });
    return {
      ...rows,
      count: used.length,
      colours: ownColours,
      nearestOf: palette && Uint8Array.from(used, (id) => palette.nearestOf[id]),
      ids: own,
      strength: settings.strength.slice(start, end),
      fractions: fractions?.slice(start * 3, end * 3),
      glass: glass?.slice(start, end),
    };
  };
}

/**
 * Look at some rows again, while the rows around them stay as they are.
 *
 * @param {Object} part  see cutter()
 * @returns {Generator<number, Uint8Array | Uint16Array>}  what is stored in these rows now
 */
export function* lookAgain(part) {
  const { width, ids, strength, share, stored, isQuick, from: top, to: bottom } = part;
  const choice = part.choice ?? choiceFor({ ...part, known: new Map() }, SPACES[part.space]);
  const { possible, counts, fits, alone, best } = choice;
  const rounds = isQuick ? QUICK_ROUNDS : ROUNDS;
  const errors = new Float32Array(width * (bottom - top) * 3); // how much too bright or too dark each pixel is after the blur of the eye
  const isOpen = new Uint8Array(width * (bottom - top)).fill(1); // pixels to look at

  /** The three amounts that would be best for a pixel, and the six factors of differences from them. */
  const need = new Float64Array(9);
  const seen = (number) => {
    const t = number * 3;
    const d0 = possible[t] - need[0], d1 = possible[t + 1] - need[1], d2 = possible[t + 2] - need[2];
    return need[3] * d0 * d0 + need[4] * d1 * d1 + need[5] * d2 * d2 + need[6] * d0 * d1 + need[7] * d0 * d2 + need[8] * d1 * d2;
  };

  /** How much a pixel counts on its own for every strength of the dithering, or 0 if it has to stay as it is. */
  const itselves = Float64Array.from({ length: 256 }, (_, value) => {
    const force = value / 255 * share;
    return force === 0 ? 0 : ITSELF + (1 - force) / force * HELD;
  });
  const itselfOf = (p) => (isGlass(part, p) ? 0 : itselves[strength[p]]);

  /** Give a pixel the best colour. */
  const choose = (p, at, itself) => {
    const id = ids[p], now = stored[p];
    for (let i = 0; i < 3; i++) need[i] = possible[now * 3 + i] - errors[at * 3 + i] / CENTRE;
    for (let i = 0; i < 6; i++) need[3 + i] = counts[id * 6 + i];
    const found = best(id, now, seen, itself);
    if (found === now) return false;
    change(p, found);
    return true;
  };

  /** Let two pixels change places if that is better. It leaves the average as it is, so it finds what choose() can't. */
  const exchange = (p, at, itself, other, atOther, weight) => {
    const one = stored[p], two = stored[other];
    if (one === two) return false;
    const itselfOther = itselfOf(other);
    if (itselfOther === 0) return false;
    const id = ids[p], idOther = ids[other];
    if (!fits(two, id) || !fits(one, idOther)) return false;
    const c = id * 6, k = idOther * 6, a = at * 3, b = atOther * 3;
    const d0 = possible[two * 3] - possible[one * 3], d1 = possible[two * 3 + 1] - possible[one * 3 + 1];
    const d2 = possible[two * 3 + 2] - possible[one * 3 + 2];
    // The change of the error, times the error itself and a half of the change
    const h0 = errors[a] - errors[b] + (CENTRE - weight) * d0;
    const h1 = errors[a + 1] - errors[b + 1] + (CENTRE - weight) * d1;
    const h2 = errors[a + 2] - errors[b + 2] + (CENTRE - weight) * d2;
    const sum = 2 * ((counts[c] + counts[k]) * d0 * h0 + (counts[c + 1] + counts[k + 1]) * d1 * h1 + (counts[c + 2] + counts[k + 2]) * d2 * h2)
      + (counts[c + 3] + counts[k + 3]) * (d0 * h1 + d1 * h0) + (counts[c + 4] + counts[k + 4]) * (d0 * h2 + d2 * h0)
      + (counts[c + 5] + counts[k + 5]) * (d1 * h2 + d2 * h1);
    // Both together have to win. More than what each of them counts on its own now, nothing can be won there.
    let won = itself * alone(one, id) + itselfOther * alone(two, idOther) - sum / 2 / CENTRE;
    if (won < LEAST_GAIN) return false;
    won -= itself * alone(two, id) + itselfOther * alone(one, idOther);
    if (won < LEAST_GAIN) return false;
    change(p, two);
    change(other, one);
    return true;
  };

  /** Store something else for a pixel, which changes what the eye sees around it. */
  const change = (p, number) => {
    const t = number * 3, before = stored[p] * 3;
    stored[p] = number;
    const x = p % width, y = (p - x) / width;
    const left = Math.max(-REACH, -x), right = Math.min(REACH, width - 1 - x);
    const d0 = possible[t] - possible[before], d1 = possible[t + 1] - possible[before + 1], d2 = possible[t + 2] - possible[before + 2];
    for (let dy = Math.max(-REACH, top - y); dy <= REACH && y + dy < bottom; dy++) {
      const down = WEIGHTS[dy + REACH];
      let at = (y + dy - top) * width + x + left;
      for (let dx = left; dx <= right; dx++, at++) {
        const weight = down * WEIGHTS[dx + REACH];
        errors[at * 3] += weight * d0;
        errors[at * 3 + 1] += weight * d1;
        errors[at * 3 + 2] += weight * d2;
        if (weight >= CENTRE * SOMETHING) isOpen[at] = 1;
      }
    }
  };

  const beside = WEIGHTS[REACH] * WEIGHTS[REACH + 1], across = WEIGHTS[REACH + 1] ** 2;
  blur(errors, part, choice, stored, top, bottom);
  for (let round = 0; round < rounds; round++) {
    let changed = 0;
    for (let y = top; y < bottom; y++) {
      for (let x = 0, p = y * width, at = (y - top) * width; x < width; x++, p++, at++) {
        if (isOpen[at] === 0) continue;
        isOpen[at] = 0;
        const itself = itselfOf(p);
        if (itself === 0) continue;
        if (choose(p, at, itself)) changed++;
        else if (round > 0 && !isQuick) {
          const isLast = y + 1 === bottom;
          if ((x + 1 < width && exchange(p, at, itself, p + 1, at + 1, beside))
            || (!isLast && exchange(p, at, itself, p + width, at + width, beside))
            || (!isLast && x + 1 < width && exchange(p, at, itself, p + width + 1, at + width + 1, across))
            || (!isLast && x > 0 && exchange(p, at, itself, p + width - 1, at + width - 1, across))) changed++;
        }
      }
      if ((y & 31) === 31) yield (round + (y - top) / (bottom - top)) / rounds;
    }
    if (changed < width * (bottom - top) * FEW) break;
  }
  return stored.slice(top * width, bottom * width);
}

/** The light of one step up from a value, for every byte. */
const STEPS = Float64Array.from({ length: 256 }, (_, value) => {
  const from = Math.max(0, value - 0.5), to = Math.min(255, value + 0.5);
  return (toLight(to) - toLight(from)) / (to - from);
});

/**
 * The error of some rows after the blur of the eye. Beyond the border of the picture, there is no error, and nothing makes
 * up for pixels that one can see through: they look different on every ground.
 */
function blur(errors, part, { own, possible, amounts }, stored, top, bottom) {
  const { width, height, ids, colours, fractions } = part;
  errors.fill(0);
  const line = new Float32Array((width + 2 * REACH) * 3);
  const narrow = new Float32Array(width * 3);
  for (let y = Math.max(0, top - REACH); y < Math.min(height, bottom + REACH); y++) {
    for (let x = 0, p = y * width, l = REACH * 3; x < width; x++, p++, l += 3) {
      if (isGlass(part, p)) {
        line[l] = line[l + 1] = line[l + 2] = 0;
        continue;
      }
      const o = ids[p] * 3, t = stored[p] * 3;
      line[l] = possible[t] - own[o];
      line[l + 1] = possible[t + 1] - own[o + 1];
      line[l + 2] = possible[t + 2] - own[o + 2];
      if (!fractions) continue;
      const c = ids[p] * 4;
      const red = fractions[p * 3] / PARTS * STEPS[colours[c]];
      const green = fractions[p * 3 + 1] / PARTS * STEPS[colours[c + 1]];
      const blue = fractions[p * 3 + 2] / PARTS * STEPS[colours[c + 2]];
      for (let i = 0; i < 3; i++) line[l + i] -= amounts[i * 3] * red + amounts[i * 3 + 1] * green + amounts[i * 3 + 2] * blue;
    }
    narrow.fill(0);
    for (let i = 0; i < WEIGHTS.length; i++) {
      const weight = WEIGHTS[i];
      for (let o = 0, l = i * 3; o < narrow.length; o++, l++) narrow[o] += line[l] * weight;
    }
    for (let to = Math.max(top, y - REACH); to <= y + REACH && to < bottom; to++) {
      const weight = WEIGHTS[to - y + REACH];
      for (let o = 0, b = (to - top) * width * 3; o < narrow.length; o++, b++) errors[b] += narrow[o] * weight;
    }
  }
}
