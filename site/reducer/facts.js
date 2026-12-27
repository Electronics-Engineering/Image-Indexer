/** What can be said about the colours of a picture before anything is reduced. */

import { toLight, toValue } from './light.js';
import { once } from './picture.js';

/** Colours that are off by no more than this, of 255, count as equal. Rounding alone already makes such differences. */
const SAME = 2;

/**
 * @typedef {Object} Facts
 * @property {number[]} average   the average colour of everything that can be seen: red, green and blue
 * @property {boolean} isGrey     whether there are only greys
 * @property {boolean} isSingle   whether everything has the same colour, apart from its opacity
 * @property {boolean} hasNothing whether there are pixels that can't be seen at all; a palette needs an entry for them
 */

/**
 * @param {import('./picture.js').Picture} picture
 * @returns {Facts}
 */
export function factsOf(picture) {
  return once(picture, 'facts', () => {
    const { count, colours, amounts } = picture;
    const sums = [0, 0, 0];
    let weights = 0;
    for (let i = 0, o = 0; i < count; i++, o += 4) {
      const weight = amounts[i] * colours[o + 3];
      weights += weight;
      for (let c = 0; c < 3; c++) sums[c] += weight * toLight(colours[o + c]);
    }
    const average = sums.map((sum) => (weights > 0 ? Math.round(toValue(sum / weights)) : 0));
    const hasNothing = colours.subarray(0, count * 4).some((value, i) => i % 4 === 3 && value === 0);
    let isGrey = true, isSingle = true;
    for (let o = 0; o < count * 4 && (isGrey || isSingle); o += 4) {
      const [red, green, blue, opacity] = colours.subarray(o, o + 4);
      const limit = SAME * 255 / opacity; // the less of a colour can be seen, the less it matters
      if (Math.max(red, green, blue) - Math.min(red, green, blue) > limit) isGrey = false;
      if (average.some((value, c) => Math.abs(value - colours[o + c]) > limit)) isSingle = false;
    }
    return { average, isGrey, isSingle, hasNothing };
  });
}
