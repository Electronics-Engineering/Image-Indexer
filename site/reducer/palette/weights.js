/** How much each colour of a picture counts for the palette. */

import { mixesOf } from '../edges.js';

/** With more entries than this, every pixel counts the same. */
const FEW = 4;

/**
 * If there are only two, three or four entries, they should go to what matters most. So the mixes on edges count less. And
 * the fainter something is, the less it counts: an icon without its shadow still looks right, but one with a white sun
 * instead of a yellow one doesn't. Only what isn't there at all counts fully, or it could get a colour.
 *
 * @param {import('../picture.js').Picture} picture
 * @param {number} entries
 * @returns {Generator<number, { name: string, weights: ArrayLike<number> }>}  the same name means the same weights
 */
export function* weightsFor(picture, entries) {
  if (entries > FEW) return { name: 'all pixels', weights: picture.amounts };
  const share = entries / (2 * FEW);
  const isMix = yield* mixesOf(picture);
  const { ids, amounts, colours } = picture;
  const weights = Float64Array.from(amounts);
  for (let p = 0; p < ids.length; p++) if (isMix[p] === 1) weights[ids[p]] -= 1 - share;
  for (let id = 0; id < weights.length; id++) {
    const opacity = colours[id * 4 + 3];
    if (opacity > 0) weights[id] *= (opacity / 255) ** 2;
  }
  return { name: `mixes at ${share}`, weights };
}
