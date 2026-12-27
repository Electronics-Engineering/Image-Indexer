/**
 * How the eye sees the pixels of a screen.
 *
 * With fewer colours, nearly every pixel is a little wrong. What matters is how that looks on a screen where every pixel
 * of the picture has one of its own. Two things count:
 *
 * - The light of neighbouring pixels mixes in the eye, so their errors can make up for each other.
 * - Every single pixel can be seen all the same. If its colour is too far from the right one, it stands out as a dot.
 *
 * Without the first one, gradual changes would become steps, and tones would be wrong. Without the second one, there would
 * be grain everywhere, and dots in even areas.
 */

/** How much the eye blurs, as a standard deviation in pixels. */
const BLUR = 0.7;
/** Two pixels don't mix if this share of an error or less gets from one to the other. */
const NOTHING = 0.02;
/** How much a pixel on its own counts, compared to what the blur leaves of it. */
export const ITSELF = 3;
/** A single pixel hardly stands out if it is off by less than this, where black and white are 255 apart. */
const UNSEEN = 6;
/**
 * If a palette is far too small for a photo, nearly every pixel is far off anyway. So with such a palette, a pixel that is
 * off by more than this isn't much worse any more. Then the right tones win. With black and white alone, a dark grey would
 * be plain black otherwise.
 */
const STARK = 60;

/**
 * How much of an error gets from a pixel to the next ones in its row or column, itself in the middle. The blur is applied
 * twice, because errors count squared.
 */
export const WEIGHTS = (() => {
  const share = (distance) => Math.exp(-(distance ** 2) / (4 * BLUR ** 2));
  let reach = 1;
  while (share(reach + 1) > NOTHING) reach++;
  const weights = Array.from({ length: 2 * reach + 1 }, (_, i) => share(i - reach));
  const sum = weights.reduce((total, weight) => total + weight);
  return Float64Array.from(weights, (weight) => weight / sum);
})();
export const REACH = (WEIGHTS.length - 1) / 2;
/** What stays in the pixel itself. */
export const CENTRE = WEIGHTS[REACH] ** 2;

/**
 * How much a pixel stands out on its own.
 *
 * @param {number} squared  the squared distance between its colour and the right one
 * @param {boolean} [isCoarse]  whether the palette is far too small for the picture, see build.js
 */
export function standsOut(squared, isCoarse = false) {
  const seen = squared * squared / (squared + UNSEEN * UNSEEN);
  return isCoarse ? seen / (1 + squared / (STARK * STARK)) : seen;
}

/**
 * How differences in the three amounts of light count for the eye: the darker a colour is, the more.
 *
 * @param {import('../spaces.js').Space} space
 * @param {Float32Array} amounts  three for each colour, see amountsOf()
 * @returns {Float32Array} six factors for each colour: for the three squares, then for the three products
 */
export function countsOf({ slope, counts }, amounts) {
  const [k00, k11, k22, k01, k02, k12] = counts;
  const result = new Float32Array(amounts.length * 2);
  for (let a = 0, i = 0; a < amounts.length; a += 3, i += 6) {
    const s0 = slope(amounts[a]), s1 = slope(amounts[a + 1]), s2 = slope(amounts[a + 2]);
    result[i] = k00 * s0 * s0;
    result[i + 1] = k11 * s1 * s1;
    result[i + 2] = k22 * s2 * s2;
    result[i + 3] = k01 * s0 * s1;
    result[i + 4] = k02 * s0 * s2;
    result[i + 5] = k12 * s1 * s2;
  }
  return result;
}
