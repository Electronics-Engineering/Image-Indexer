/** What can be said about the colors of a picture before anything is reduced. */

import { toLight, toValue } from './light.js';
import { once } from './picture.js';

/** Colors that are off by no more than this, of 255, count as equal. Rounding alone already makes such differences. */
const SAME = 2;

/**
 * @typedef {Object} Facts
 * @property {number[]} average   the average color of everything that can be seen: red, green and blue
 * @property {boolean} isGray     whether there are only grays
 * @property {boolean} isSingle   whether everything has the same color, apart from its opacity
 * @property {boolean} hasNothing whether there are pixels that can't be seen at all; a palette needs an entry for them
 */

/**
 * @param {import('./picture.js').Picture} picture
 * @returns {Facts}
 */
export function factsOf(picture) {
  return once(picture, 'facts', () => {
    const { count, colors, amounts } = picture;
    const sums = [0, 0, 0];
    let weights = 0;
    for (let i = 0, o = 0; i < count; i++, o += 4) {
      const weight = amounts[i] * colors[o + 3];
      weights += weight;
      for (let c = 0; c < 3; c++) sums[c] += weight * toLight(colors[o + c]);
    }
    const average = sums.map((sum) => (weights > 0 ? Math.round(toValue(sum / weights)) : 0));
    const hasNothing = colors.subarray(0, count * 4).some((value, i) => i % 4 === 3 && value === 0);
    let isGray = true, isSingle = true;
    for (let o = 0; o < count * 4 && (isGray || isSingle); o += 4) {
      const [red, green, blue, opacity] = colors.subarray(o, o + 4);
      const limit = SAME * 255 / opacity; // the less of a color can be seen, the less it matters
      if (Math.max(red, green, blue) - Math.min(red, green, blue) > limit) isGray = false;
      if (average.some((value, c) => Math.abs(value - colors[o + c]) > limit)) isSingle = false;
    }
    return { average, isGray, isSingle, hasNothing };
  });
}
