/**
 * Which entries of a palette may be mixed.
 *
 * Dots of a colour that is close to the others around it are a fine grain that hides steps. Dots of a colour that is far
 * away look like dirt. They are only right where the picture itself changes softly from one to the other, or it would
 * have a hard step there, and if there is no colour in between because so few bits are stored.
 *
 * All of that is about opaque pixels. What one can see through, such as the shadow of an icon, isn't mixed at all. Any dot
 * looks like dirt there, because it lies on a ground that nobody knows.
 */

/** Entries that are no further apart than this can always be mixed. Black and white are 255 apart. */
const CLOSE = 28;
/** A step from one pixel to the next is soft up to this size, of 255. */
const SOFT = 16;
/** So many of all changes from one entry to the other have to be soft. */
const SHARE = 0.15;

/**
 * @param {import('../picture.js').Picture} picture
 * @param {{ count: number, colours: Uint8Array, points: Float64Array, nearestOf: Uint8Array, isCoarse: boolean }} palette
 * @param {import('../depths.js').Levels | null} levels  if not everything can be stored
 * @returns {Generator<number, Uint8Array>}  for every entry and every other one, whether an opaque pixel that is nearest to
 *   the first one may get the second one: 1 at `first * count + second`
 */
export function* partnersOf({ width, height, ids, shown }, { count, colours, points, nearestOf, isCoarse }, levels) {
  const areNeighbours = (one, two) => [0, 1, 2].every((c) => {
    const step = levels.nearest[c][colours[one * 4 + c]] - levels.nearest[c][colours[two * 4 + c]];
    return step >= -1 && step <= 1;
  });
  const partners = new Uint8Array(count * count);
  if (isCoarse) return partners.fill(1); // there is nothing closer
  for (let one = 0; one < count; one++) {
    for (let two = 0; two < count; two++) {
      let squared = 0;
      for (let c = 0; c < 4; c++) squared += (points[one * 4 + c] - points[two * 4 + c]) ** 2;
      partners[one * count + two] = squared <= CLOSE * CLOSE || (levels && areNeighbours(one, two)) ? 1 : 0;
    }
  }
  if (!partners.includes(0)) return partners;

  const changes = new Uint32Array(count * count), soft = new Uint32Array(count * count);
  const look = (one, id, other) => {
    const two = nearestOf[other];
    if (partners[one * count + two] === 1) return;
    const pair = one < two ? one * count + two : two * count + one;
    changes[pair] += 1;
    for (let c = 0; c < 4; c++) if (Math.abs(shown[id * 4 + c] - shown[other * 4 + c]) > SOFT) return;
    soft[pair] += 1;
  };
  for (let y = 0, p = 0; y < height; y++) {
    for (let x = 0; x < width; x++, p++) {
      const id = ids[p], one = nearestOf[id];
      if (x + 1 < width) look(one, id, ids[p + 1]);
      if (y + 1 < height) look(one, id, ids[p + width]);
    }
    if ((y & 63) === 63) yield y / height;
  }
  for (let one = 0; one < count; one++) {
    for (let two = one + 1; two < count; two++) {
      const pair = one * count + two;
      if (soft[pair] > changes[pair] * SHARE) partners[pair] = partners[two * count + one] = 1;
    }
  }
  return partners;
}
