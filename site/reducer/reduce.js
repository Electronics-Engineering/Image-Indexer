/** From a picture to one with fewer colors. */

import { SPACES } from './spaces.js';
import { RGB565, RGB888, ROUNDINGS, colorsOf16Bits, levelsFor, snap } from './depths.js';
import { isGlass, portion } from './picture.js';
import { factsOf } from './facts.js';
import { STENCILS, stencilFor, stencilOf } from './stencil.js';
import { settleEdges } from './edges.js';
import { GRAYS, graysOn, inGray } from './gray.js';
import { buildPalette } from './palette/build.js';
import { strengthOf } from './dither/strength.js';
import { EntryChooser, ValueChooser, floydSteinberg } from './dither/diffusion.js';
import { riemersma } from './dither/riemersma.js';
import { orderedEntries, orderedValues } from './dither/ordered.js';
import { reconsider } from './dither/reconsider.js';
import { removeLonely } from './dither/lonely.js';
import { compare } from './compare.js';
import { isLookedAt, sharesOf, sumOf, timesOf } from './times.js';

/** What the map of strengths, the last palette and the gray version are called among the things known about a picture. */
const STRENGTH = 'strength';
const PALETTE = 'palette';
const GRAY = 'in gray';
/** An indexed PNG file can't have more. */
const MOST_ENTRIES = 256;

/**
 * @typedef {Object} Settings
 * @property {'palette' | 'rgb565' | 'gray' | 'opacity' | 'exact'} mode
 *   `palette` picks the best colors, `rgb565` gives every pixel its own 16-bit color, and `gray` its own gray. `opacity`
 *   keeps only the opacity, like a stencil: it is black until a program gives it another color. `exact` changes nothing.
 * @property {number} colors  most entries of the palette, 1 to 256; a transparent one counts as well
 * @property {import('./depths.js').Depth} depth  the bits for red, green, blue and the opacity of every color. With
 *   [5, 6, 5, 8], for example, there are only colors that a 16-bit display can show. The modes `gray` and `opacity` keep
 *   all bits of the opacity, and `rgb565` doesn't look at this.
 * @property {'replicate' | 'centered' | 'truncate' | 'high'} rounding  how a display makes eight bits of fewer ones
 * @property {'floyd-steinberg' | 'riemersma' | 'ordered' | 'none'} dither
 * @property {number} strength  of the dithering, 0 to 1
 * @property {'oklab' | 'srgb' | 'linear'} space  where colors are compared
 * @property {boolean} isQuick  whether a good result is enough, for example for a picture that is only shown while a
 *   slider moves. Otherwise the best palette is looked for and every pixel is considered a second time, which takes a few
 *   seconds for a large photo. If the best palette is known from before, a quick result has it as well.
 * @property {'alpha' | 'dark' | 'bright'} stencil  what the mode `opacity` takes as opaque: what is opaque in the picture, or
 *   its dark or bright parts. If nothing is transparent, `alpha` means the same as `dark`.
 * @property {number[][]} pinned  colors the palette must have, as [red, green, blue] or [red, green, blue, opacity]
 */

/** @type {Settings} */
const DEFAULTS = {
  mode: 'palette',
  colors: 256,
  depth: RGB888,
  rounding: 'replicate',
  dither: 'floyd-steinberg',
  strength: 1,
  space: 'oklab',
  isQuick: false,
  stencil: 'alpha',
  pinned: [],
};

const CHOICES = {
  mode: ['palette', 'rgb565', 'gray', 'opacity', 'exact'],
  rounding: Object.keys(ROUNDINGS),
  dither: ['floyd-steinberg', 'riemersma', 'ordered', 'none'],
  space: Object.keys(SPACES),
  stencil: STENCILS,
};
const isByte = (value) => Number.isInteger(value) && value >= 0 && value <= 255;

/**
 * Fill in the settings that weren't given, and refuse wrong ones. A misspelled name must not pass as "no wish".
 * @param {Partial<Settings>} given
 * @returns {Settings}
 */
export function checked(given = {}) {
  for (const name of Object.keys(given)) {
    if (!Object.hasOwn(DEFAULTS, name)) {
      throw new TypeError(`Unknown setting "${name}"; there are ${Object.keys(DEFAULTS).join(', ')}`);
    }
  }
  const settings = { ...DEFAULTS, ...given };
  for (const [name, choices] of Object.entries(CHOICES)) {
    if (!choices.includes(settings[name])) {
      throw new RangeError(`${name} can't be ${JSON.stringify(settings[name])}, only ${choices.join(', ')}`);
    }
  }
  const { colors, strength, pinned, depth } = settings;
  if (!Array.isArray(depth) || depth.length !== 4 || !depth.every((bits) => Number.isInteger(bits) && bits >= 1 && bits <= 8)) {
    throw new TypeError('depth has to be the bits for red, green, blue and the opacity, such as [5, 6, 5, 8]');
  }
  if (!Number.isInteger(colors) || colors < 1 || colors > MOST_ENTRIES) {
    throw new RangeError(`colors has to be a whole number from 1 to ${MOST_ENTRIES}, not ${colors}`);
  }
  if (typeof strength !== 'number' || !(strength >= 0 && strength <= 1)) {
    throw new RangeError(`strength has to be a number from 0 to 1, not ${strength}`);
  }
  if (!Array.isArray(pinned) || !pinned.every((c) => Array.isArray(c) && [3, 4].includes(c.length) && c.every(isByte))) {
    throw new TypeError('pinned has to be a list of colors such as [[255, 0, 0], [0, 0, 0, 128]]');
  }
  if (pinned.length > colors) {
    throw new RangeError(`${pinned.length} pinned colors don't fit into a palette of ${colors}`);
  }
  return settings;
}

/**
 * @typedef {Object} Reduced
 * @property {number} width
 * @property {number} height
 * @property {'palette' | 'rgb565' | 'gray' | 'opacity' | 'exact'} mode
 * @property {Uint8Array | Uint16Array | Uint32Array} stored  a number for every pixel
 * @property {Uint8Array} colors  what each number stands for: red, green, blue and opacity
 * @property {number} count  how many different colors are used
 * @property {Uint8Array | null} opacity  for every pixel, if the colors can't tell because they are 16-bit values or grays
 * @property {import('./compare.js').Difference} difference
 * @property {boolean} [isBest]  false if the result can be better without isQuick
 * @property {number[]} [ownColor]  red, green and blue of the picture if only the opacity is left, and all of it had one color
 */

/**
 * Reduce the colors of a picture. A generator like all long work here: it yields the share that is done.
 *
 * @param {import('./picture.js').Picture} picture
 * @param {Partial<Settings>} given
 * @param {number} [hands]  how many workers share what can be shared. Only the progress depends on it
 * @returns {Generator<number | import('./picture.js').Shared, Reduced>}
 */
export function* reduce(picture, given, hands = 1) {
  const settings = checked(given);
  const { width, height } = picture;
  const { mode, strength: share } = settings;
  const dither = share === 0 ? 'none' : settings.dither;
  const { compare: comparing, ...steps } = timesOf(width * height, settings, hands);
  const shares = sharesOf(steps);
  const [, end] = sharesOf({ steps: sumOf(steps), comparing }).steps;
  let result;
  if (mode === 'exact') {
    result = { stored: picture.ids, colors: picture.colors, count: picture.count, opacity: null };
    if (picture.count <= MOST_ENTRIES) result = compact(Uint8Array.from(picture.ids), picture.colors);
  } else {
    const way = { palette: toEntries, rgb565: toValues, gray: toGrays, opacity: toOpacity }[mode];
    result = yield* portion(way(picture, settings, dither, shares), 0, end);
  }
  const difference = yield* portion(compare(picture, result), end, 1);
  // Nothing can be better than no difference at all.
  return { width, height, mode, ...result, isBest: result.isBest !== false || difference.none, difference };
}

/** The levels of the channels, or null if all their bits are stored and nothing has to be rounded. */
const levelsOf = ({ depth, rounding }) => (depth.every((bits) => bits === 8) ? null : levelsFor(depth, rounding));

/** Whether the second look would find more with all the time it needs. */
const canLookBetter = (settings) => isLookedAt(1, { ...settings, isQuick: false });

/** Where dithering helps, for every pixel. It is only worked out once for a picture, and not at all without dithering. */
function* strengthFor(picture, dither) {
  if (dither === 'none') return new Uint8Array(picture.ids.length);
  if (!picture.known.has(STRENGTH)) {
    const strength = yield* strengthOf(picture);
    // What one can see through looks different on every ground, and dots in a shadow look like dirt.
    if (!picture.opaque || picture.glass) for (let p = 0; p < strength.length; p++) if (isGlass(picture, p)) strength[p] = 0;
    picture.known.set(STRENGTH, strength);
  }
  return picture.known.get(STRENGTH);
}

/** Give every pixel an entry of the best palette. */
function* toEntries(picture, settings, dither, shares) {
  const { colors: entries, isQuick, pinned, strength: share } = settings;
  const space = SPACES[settings.space];
  const levels = levelsOf(settings);
  const strength = yield* portion(strengthFor(picture, dither), ...shares.strength);
  // The dithering doesn't matter for the palette. So while somebody tries it out, the palette is still there.
  const key = JSON.stringify([settings.space, entries, levels && [settings.depth, settings.rounding], pinned]);
  let last = picture.known.get(PALETTE);
  if (last?.key !== key || !(last.palette.isBest || isQuick)) {
    const palette = yield* portion(buildPalette(picture, {
      space, entries, levels, isQuick, pinned: pinned.map(([r, g, b, opacity = 255]) => [r, g, b, opacity]),
    }), ...shares.palette);
    last = { key, palette, settled: yield* portion(settleEdges(picture, palette, space), ...shares.edges) };
    picture.known.set(PALETTE, last);
  }
  const { palette, settled } = last;
  yield shares.first[0];
  const output = new Uint8Array(picture.ids.length);
  if (dither === 'none') {
    for (let p = 0; p < output.length; p++) output[p] = palette.nearestOf[settled.ids[p]];
  } else if (dither === 'ordered') {
    yield* portion(orderedEntries(settled, palette, space, strength, share, output), ...shares.first);
  } else {
    const method = dither === 'riemersma' ? riemersma : floydSteinberg;
    const chooser = new EntryChooser(settled, palette, space, strength, share);
    yield* portion(method(settled, chooser, output), ...shares.first);
    if (isLookedAt(output.length, settings)) yield* portion(reconsider(settled, { palette }, space, strength, share, output, isQuick), ...shares.second);
    yield* portion(removeLonely(settled, palette, output), ...shares.lonely);
  }
  const isBest = palette.isBest && !(isQuick && canLookBetter(settings));
  return { ...compact(output, palette.colors, pinned.length > 0), isBest };
}

/** Give every pixel its own 16-bit color. */
function* toValues(picture, settings, dither, shares) {
  const { strength: share, isQuick } = settings;
  const levels = levelsFor(RGB565, settings.rounding);
  const output = new Uint16Array(picture.ids.length);
  const strength = yield* portion(strengthFor(picture, dither), ...shares.strength);
  if (dither === 'ordered') {
    yield* portion(orderedValues(picture, levels, strength, share, output), ...shares.first);
  } else {
    const method = dither === 'riemersma' ? riemersma : floydSteinberg;
    const chooser = new ValueChooser(picture, levels, strength, dither === 'none' ? 0 : share);
    yield* portion(method(picture, chooser, output), ...shares.first);
    if (isLookedAt(output.length, settings)) {
      yield* portion(reconsider(picture, { rounding: settings.rounding }, SPACES[settings.space], strength, share, output, isQuick), ...shares.second);
    }
  }
  const used = new Uint8Array(65536);
  for (let p = 0; p < output.length; p++) used[output[p]] = 1;
  const opacity = picture.opaque ? null : opacitiesOf(picture);
  const colors = colorsOf16Bits(settings.rounding);
  return { stored: output, colors, count: used.reduce((sum, one) => sum + one, 0), opacity, isBest: !(isQuick && canLookBetter(settings)) };
}

/** Give every pixel the gray that looks as bright as its color. */
function* toGrays(picture, settings, dither, shares) {
  let gray = picture.known.get(GRAY);
  if (!gray) {
    gray = yield* portion(inGray(picture), 0, 0.1);
    picture.known.set(GRAY, gray);
  }
  // A display with 24 bits shows all 256, and nobody sees a step between two of them. So there is nothing to hide.
  const levels = levelsOf(settings);
  const grays = levels ? graysOn(levels) : GRAYS;
  const steps = toEntries(gray, { ...settings, depth: RGB888, colors: grays.length, pinned: grays }, levels ? dither : 'none', shares);
  const { stored, colors, isBest } = yield* portion(steps, 0.1, 1);
  return { ...compact(stored, colors), opacity: picture.opaque ? null : opacitiesOf(picture), isBest };
}

/** Make a stencil, in black. */
function* toOpacity(picture, settings) {
  const color = Uint8Array.of(0, 0, 0, 255);
  const levels = levelsOf(settings); // not every display makes a pure black of it
  if (levels) snap(levels, color, 0);
  yield 0.5;
  const colors = new Uint8Array(MOST_ENTRIES * 4);
  for (let opacity = 1; opacity < MOST_ENTRIES; opacity++) {
    colors.set(color, opacity * 4);
    colors[opacity * 4 + 3] = opacity;
  }
  const { average, isSingle } = factsOf(picture);
  const hasColor = isSingle && stencilFor(settings.stencil, picture.opaque) === 'alpha';
  return { ...compact(stencilOf(picture, settings.stencil), colors), ...(hasColor ? { ownColor: average } : {}) };
}

function opacitiesOf({ ids, colors }) {
  const opacities = new Uint8Array(ids.length);
  for (let p = 0; p < ids.length; p++) opacities[p] = colors[ids[p] * 4 + 3];
  return opacities;
}

/** Leave out entries that no pixel uses. Pinned colors stay, somebody wants to have them. */
function compact(stored, colors, keepAll = false) {
  const used = new Uint8Array(MOST_ENTRIES);
  for (let p = 0; p < stored.length; p++) used[stored[p]] = 1;
  const kept = [];
  for (let entry = 0; entry < colors.length / 4; entry++) if (keepAll || used[entry]) kept.push(entry);
  // Transparent ones first: a PNG file lists opacities only up to the last entry that isn't opaque.
  kept.sort((a, b) => colors[a * 4 + 3] - colors[b * 4 + 3] || a - b);
  const places = new Uint8Array(MOST_ENTRIES);
  const left = new Uint8Array(kept.length * 4);
  kept.forEach((entry, place) => {
    places[entry] = place;
    left.set(colors.subarray(entry * 4, entry * 4 + 4), place * 4);
  });
  for (let p = 0; p < stored.length; p++) stored[p] = places[stored[p]];
  return { stored, colors: left, count: kept.length, opacity: null };
}

/**
 * The pixels of a reduced picture, four bytes each.
 * @param {Reduced} reduced
 * @returns {Uint8ClampedArray}
 */
export function pixelsOf({ stored, colors, opacity }) {
  const table = new Uint32Array(colors.buffer, colors.byteOffset, colors.length / 4);
  const pixels = new Uint32Array(stored.length);
  if (opacity) for (let p = 0; p < pixels.length; p++) pixels[p] = (table[stored[p]] & 0xffffff) | (opacity[p] << 24);
  else for (let p = 0; p < pixels.length; p++) pixels[p] = table[stored[p]];
  return new Uint8ClampedArray(pixels.buffer);
}

/** Put a picture on a colored ground, for outputs that know no transparency. Changes the pixels in place. */
export function flatten(rgba, [red, green, blue]) {
  for (let o = 0; o < rgba.length; o += 4) {
    const opacity = rgba[o + 3] / 255;
    if (opacity === 1) continue;
    rgba[o] = Math.round(rgba[o] * opacity + red * (1 - opacity));
    rgba[o + 1] = Math.round(rgba[o + 1] * opacity + green * (1 - opacity));
    rgba[o + 2] = Math.round(rgba[o + 2] * opacity + blue * (1 - opacity));
    rgba[o + 3] = 255;
  }
  return rgba;
}
