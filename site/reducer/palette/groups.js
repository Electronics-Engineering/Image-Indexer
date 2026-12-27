/**
 * The colours of a picture, gathered into at most a few ten thousand groups. The search for the best palette goes by
 * them, so its cost doesn't grow with the size of the picture.
 */

import { Numbers } from '../picture.js';

/** With more groups, the search for the best palette would take too long. At the end, every colour counts on its own. */
export const MOST_GROUPS = 1 << 15;

/**
 * @typedef {Object} Groups
 * @property {number} count
 * @property {number} opaque  from this group on they are opaque, all before it are a little transparent
 * @property {Float64Array} points  the average colour of each group, four coordinates
 * @property {Float64Array} weights  how much each group counts, see weights.js
 */

/**
 * Gather colours that only differ in their lowest bits. As few bits as possible are left out, first of blue, then of red,
 * then of green, because that is how little the eye sees them. If there are few colours, none are left out. An opaque
 * colour and one that isn't never get into the same group. Pixels without any colour aren't in a group, because they have
 * an entry of their own.
 *
 * @param {import('../picture.js').Picture} picture
 * @param {Float64Array} points  the point of every colour
 * @param {ArrayLike<number>} [amounts]  how much every colour counts, by default its pixels
 * @param {number} [most]  groups. With Infinity, every colour is on its own.
 * @returns {Groups}
 */
export function groupsOf(picture, points, amounts = picture.amounts, most = MOST_GROUPS) {
  const { count } = picture;
  if (count <= most) return sorted(picture, { count, points, weights: Float64Array.from(amounts) }, picture.colours);

  const keys = new Uint32Array(picture.colours.buffer, picture.colours.byteOffset, count);
  for (let step = 1; ; step++) {
    const [green, red, blue] = [0, 1, 2].map((more) => (0xff << Math.floor((step + more) / 3)) & 0xff);
    const mask = red | (green << 8) | (blue << 16) | (red << 24);
    const numbers = new Numbers();
    const groupOf = new Uint32Array(count);
    for (let i = 0; i < count && numbers.count <= most; i++) {
      const key = keys[i];
      groupOf[i] = numbers.of((key >>> 24 === 255 ? (key & mask) | 0xff000000 : key & mask) >>> 0);
    }
    if (numbers.count > most) continue; // leave out one more bit

    const sums = new Float64Array(numbers.count * 4);
    const weights = new Float64Array(numbers.count);
    for (let i = 0; i < count; i++) {
      const group = groupOf[i];
      for (let c = 0; c < 4; c++) sums[group * 4 + c] += points[i * 4 + c] * amounts[i];
      weights[group] += amounts[i];
    }
    for (let i = 0; i < sums.length; i++) sums[i] /= weights[i >> 2];
    return sorted(picture, { count: numbers.count, points: sums, weights }, new Uint8Array(numbers.keys.buffer));
  }
}

/** Put the opaque groups behind the others, and leave out the one without any colour. */
function sorted(picture, { count, points, weights }, colours) {
  if (picture.opaque) return { count, opaque: 0, points, weights };
  const all = Array.from({ length: count }, (_, i) => i).filter((i) => points[i * 4 + 3] > 0);
  const kept = [...all.filter((i) => colours[i * 4 + 3] !== 255), ...all.filter((i) => colours[i * 4 + 3] === 255)];
  return {
    count: kept.length,
    opaque: all.reduce((sum, i) => sum + (colours[i * 4 + 3] !== 255), 0),
    points: Float64Array.from({ length: kept.length * 4 }, (_, o) => points[kept[o >> 2] * 4 + (o & 3)]),
    weights: Float64Array.from(kept, (i) => weights[i]),
  };
}
