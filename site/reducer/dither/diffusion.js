/**
 * Dithering by passing on the error: what a pixel gets too bright or too dark, its neighbours make up for.
 *
 * It is light that adds up on a screen. So errors are amounts of light, and the result is neither brighter nor darker
 * than the original there. This goes from pixel to pixel and never looks back, so it is only the first pass: after it,
 * every pixel is considered once more, see reconsider.js.
 *
 * Only opaque pixels take part, and they only get opaque entries. What one can see through gets its nearest entry.
 */

import { toLight, toValue } from '../light.js';
import { amountsOf } from '../spaces.js';

/**
 * The longest error that is passed on: as far as the closest entries are from the picked one on average. More than that
 * is an error that no entry around here can make up for. It would pile up and end as noise or as a halo.
 */
const CLOSEST = 3;

/**
 * Picks an entry of a palette for one pixel after the other, each with an error added to its colour.
 */
export class EntryChooser {
  /**
   * @param {import('../picture.js').Picture} picture
   * @param {import('../palette/build.js').Palette} palette
   * @param {import('../spaces.js').Space} space
   * @param {Uint8Array} strength  for each pixel, see strength.js
   * @param {number} share  0 to 1, for the whole picture
   */
  constructor(picture, palette, space, strength, share) {
    this.ids = picture.ids;
    this.colours = picture.colours;
    this.own = amountsOf(space, picture.colours);
    this.entries = amountsOf(space, palette.colours);
    this.limits = limitsOf(palette, this.entries);
    this.search = palette.searches.opaque;
    this.nearestOf = palette.nearestOf;
    this.partners = palette.partners;
    this.count = palette.count;
    this.space = space;
    this.strength = strength;
    this.scale = share / 255;
    this.point = new Float64Array(4);
    /** What the neighbours of the last pixel have to make up for: three amounts of light. */
    this.rest0 = 0;
    this.rest1 = 0;
    this.rest2 = 0;
  }

  /**
   * @param {number} p  the pixel
   * @param {number} e0 @param {number} e1 @param {number} e2  the error it has to make up for
   * @returns {number} what to store for it
   */
  choose(p, e0, e1, e2) {
    const { own, entries, point } = this;
    const id = this.ids[p];
    const guess = this.nearestOf[id];
    const force = this.strength[p] * this.scale;
    if (force === 0 || this.colours[id * 4 + 3] !== 255) {
      this.rest0 = this.rest1 = this.rest2 = 0;
      return guess;
    }
    // The colour with the error. An amount may be less than nothing: if that were forgotten, a missing red could never
    // be made up for, and the green and blue that are left would lead to a wrong entry.
    const o = id * 3;
    let a0 = own[o] + e0 * force, a1 = own[o + 1] + e1 * force, a2 = own[o + 2] + e2 * force;
    this.space.pointOfAmounts(a0, a1, a2, point);
    const entry = this.search.find(point[0], point[1], point[2], point[3], guess);
    if (entry !== guess && this.partners[guess * this.count + entry] === 0) {
      this.rest0 = this.rest1 = this.rest2 = 0; // nothing here can make up for the error
      return guess;
    }
    const t = entry * 3;
    a0 -= entries[t];
    a1 -= entries[t + 1];
    a2 -= entries[t + 2];
    const length = Math.sqrt(a0 * a0 + a1 * a1 + a2 * a2);
    const limit = this.limits[entry];
    const keep = length > limit ? force * limit / length : force;
    this.rest0 = a0 * keep;
    this.rest1 = a1 * keep;
    this.rest2 = a2 * keep;
    return entry;
  }
}

/** For every opaque entry, how far the closest other ones are away on average. */
function limitsOf({ count, colours, searches: { opaque } }, entries) {
  return new Float64Array(count).map((_, entry) => {
    if (colours[entry * 4 + 3] !== 255) return 0;
    const closest = Math.min(CLOSEST, opaque.size - 1);
    let sum = 0;
    for (let i = 1; i <= closest; i++) {
      const other = opaque.order[entry * count + i];
      sum += Math.hypot(entries[entry * 3] - entries[other * 3], entries[entry * 3 + 1] - entries[other * 3 + 1], entries[entry * 3 + 2] - entries[other * 3 + 2]);
    }
    return closest > 0 ? sum / closest : 0;
  });
}

/**
 * Picks the 16-bit value for one pixel after the other. Each channel is on its own here, because a display can show
 * every combination of its levels.
 */
export class ValueChooser {
  /**
   * @param {import('../picture.js').Picture} picture
   * @param {import('../depths.js').Levels} levels
   * @param {Uint8Array} strength
   * @param {number} share
   */
  constructor(picture, levels, strength, share) {
    this.ids = picture.ids;
    this.colours = picture.colours;
    this.nearest = levels.nearest;
    this.lights = Float64Array.from({ length: 256 }, (_, value) => toLight(value));
    this.levels = levels.values.map((values) => Float64Array.from(values, (value) => toLight(value)));
    /** Beyond black and white no level can make up for an error, so none may be larger than a step between two levels. */
    this.limits = this.levels.map((lights) => lights.map((light, i) => Math.max(light - (lights[i - 1] ?? light), (lights[i + 1] ?? light) - light)));
    this.strength = strength;
    this.scale = share / 255;
    this.rest0 = 0;
    this.rest1 = 0;
    this.rest2 = 0;
  }

  choose(p, e0, e1, e2) {
    const { colours, lights, levels: [reds, greens, blues], limits, nearest } = this;
    const o = this.ids[p] * 4;
    const force = this.strength[p] * this.scale;
    const r = lights[colours[o]] + e0 * force, g = lights[colours[o + 1]] + e1 * force, b = lights[colours[o + 2]] + e2 * force;
    const red = nearest[0][(toValue(r) + 0.5) | 0];
    const green = nearest[1][(toValue(g) + 0.5) | 0];
    const blue = nearest[2][(toValue(b) + 0.5) | 0];
    this.rest0 = within(r - reds[red], limits[0][red]) * force;
    this.rest1 = within(g - greens[green], limits[1][green]) * force;
    this.rest2 = within(b - blues[blue], limits[2][blue]) * force;
    return (red << 11) | (green << 5) | blue;
  }
}

function within(error, limit) {
  return error > limit ? limit : error < -limit ? -limit : error;
}

/**
 * Floyd-Steinberg: the error goes to the four neighbours that come later. Every other row runs from right to left,
 * so that no diagonal patterns appear.
 *
 * @template {Uint8Array | Uint16Array} Output
 * @param {{ width: number, height: number }} picture
 * @param {EntryChooser | ValueChooser} chooser
 * @param {Output} output  receives what is chosen for each pixel
 * @returns {Generator<number, Output>}
 */
export function* floydSteinberg({ width, height }, chooser, output) {
  let here = new Float64Array((width + 2) * 3); // errors for this row, with one place to spare at both ends
  let below = new Float64Array((width + 2) * 3);
  for (let y = 0; y < height; y++) {
    diffuseRow(chooser, output, y, width, here, below);
    [here, below] = [below, here];
    below.fill(0);
    if ((y & 31) === 31) yield y / height;
  }
  return output;
}

function diffuseRow(chooser, output, y, width, here, below) {
  const forward = y % 2 === 0;
  const next = forward ? 3 : -3;
  let p = forward ? y * width : (y + 1) * width - 1;
  let o = forward ? 3 : width * 3;
  for (let i = 0; i < width; i++, p += next / 3, o += next) {
    output[p] = chooser.choose(p, here[o], here[o + 1], here[o + 2]);
    const e0 = chooser.rest0 / 16, e1 = chooser.rest1 / 16, e2 = chooser.rest2 / 16;
    if (e0 === 0 && e1 === 0 && e2 === 0) continue;
    const ahead = o + next, behind = o - next;
    here[ahead] += e0 * 7;
    here[ahead + 1] += e1 * 7;
    here[ahead + 2] += e2 * 7;
    below[behind] += e0 * 3;
    below[behind + 1] += e1 * 3;
    below[behind + 2] += e2 * 3;
    below[o] += e0 * 5;
    below[o + 1] += e1 * 5;
    below[o + 2] += e2 * 5;
    below[ahead] += e0;
    below[ahead + 1] += e1;
    below[ahead + 2] += e2;
  }
}
