/**
 * Finds the entry of a palette that looks most like a colour: always the best one, never just a good one.
 *
 * The search starts at a guess and looks at the other entries in the order of their distance from it. An entry that is
 * further from the guess than the colour's own distance plus the best one so far can't win any more, and neither can all
 * that follow. With a good guess, that leaves a handful of 256 entries.
 */
export class Nearest {
  /**
   * @param {Float64Array} points  four coordinates for each entry
   * @param {number} count  at most 256 entries
   * @param {number[]} [allowed]  only these entries are found, and only they are a guess
   */
  constructor(points, count, allowed = Array.from({ length: count }, (_, i) => i)) {
    const size = allowed.length;
    this.points = points;
    this.count = count;
    this.size = size;
    this.first = allowed[0]; // a guess for the beginning
    this.order = new Uint8Array(count * count); // for each allowed entry all of them, the closest first, so itself
    this.gaps = new Float32Array(count * count); // and how far away they are
    this.safe = new Float64Array(count); // squared distance up to which nothing but the entry itself can be nearest
    // Sorting plain numbers is many times faster than sorting with a comparison, so each number holds the distance
    // in its upper digits and the entry in the lowest eight bits.
    const packed = new Float64Array(size);
    for (let place = 0; place < size; place++) {
      const from = allowed[place];
      for (let i = 0; i < size; i++) {
        packed[i] = Math.floor(Math.sqrt(this.squared(from, points, allowed[i] * 4)) * PRECISION) * 256 + allowed[i];
      }
      packed[place] = -256 + from; // twins have the distance 0 as well, and must not get in front of it
      packed.sort();
      for (let i = 0; i < size; i++) {
        const distance = Math.floor(packed[i] / 256);
        this.order[from * count + i] = packed[i] - distance * 256;
        this.gaps[from * count + i] = distance / PRECISION;
      }
      const half = size > 1 ? this.gaps[from * count + 1] / 2 - MARGIN : Infinity;
      this.safe[from] = half > 0 ? half * half : -1;
    }
  }

  /** Squared distance between an entry and a point in a list. */
  squared(entry, list, at) {
    const { points } = this;
    const o = entry * 4;
    const d0 = points[o] - list[at], d1 = points[o + 1] - list[at + 1];
    const d2 = points[o + 2] - list[at + 2], d3 = points[o + 3] - list[at + 3];
    return d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3;
  }

  /**
   * @param {number} c0 @param {number} c1 @param {number} c2 @param {number} c3  the colour's point
   * @param {number} guess  any allowed entry; the closer, the faster
   * @returns {number} the nearest entry, and the first of them if several are equally near
   */
  find(c0, c1, c2, c3, guess) {
    const { points, order, gaps, count, size } = this;
    let o = guess * 4;
    let d0 = points[o] - c0, d1 = points[o + 1] - c1, d2 = points[o + 2] - c2, d3 = points[o + 3] - c3;
    let least = d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3;
    if (least <= this.safe[guess]) return guess;
    let best = guess;
    const own = Math.sqrt(least) + MARGIN;
    let reach = own + own; // no entry beyond this distance from the guess can be better
    const row = guess * count;
    for (let i = row + 1; i < row + size && gaps[i] <= reach; i++) {
      const entry = order[i];
      o = entry * 4;
      d0 = points[o] - c0;
      d1 = points[o + 1] - c1;
      d2 = points[o + 2] - c2;
      d3 = points[o + 3] - c3;
      const squared = d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3;
      if (squared < least) {
        least = squared;
        best = entry;
        reach = own + Math.sqrt(squared) + MARGIN;
      } else if (squared === least && entry < best) {
        best = entry;
      }
    }
    return best;
  }
}

/**
 * Two searches: one that finds every entry, and one for opaque colours that only finds opaque entries. So nothing that
 * is opaque becomes a little transparent. They are the same if all entries are opaque, or none.
 *
 * @param {Float64Array} points
 * @param {ArrayLike<number>} opaque  for every entry whether it is opaque
 * @returns {{ all: Nearest, opaque: Nearest }}
 */
export function searchesFor(points, opaque) {
  const count = opaque.length;
  const all = new Nearest(points, count);
  const allowed = Array.from({ length: count }, (_, i) => i).filter((i) => opaque[i]);
  return { all, opaque: allowed.length > 0 && allowed.length < count ? new Nearest(points, count, allowed) : all };
}

/** Steps for each unit of distance in the sorted lists. */
const PRECISION = 1 << 16;
/** More than what rounding can do to a distance. */
const MARGIN = 1e-4;
