/** Finds out where a set of colours is best cut in two, so that all are closest to the average of their part. */

const SLICES = 64; // places along each axis where a box can be cut
const SUMS = 5; // four coordinates and the weight

/**
 * @typedef {Object} Box  some groups, one after the other in the list of members
 * @property {number} start
 * @property {number} end
 * @property {number[]} sums  of all four coordinates, each times its weight, and of the weights
 * @property {number} gain    how much the best cut helps, 0 if there is none
 * @property {number} axis    the best cut: along which coordinate, and before which slice
 * @property {number} low
 * @property {number} scale
 * @property {number} cut
 */

export class Cutter {
  /**
   * @param {import('./groups.js').Groups} groups
   * @param {Uint32Array} members  numbers of groups, in an order that cuts may change
   */
  constructor({ points, weights }, members) {
    this.points = points;
    this.weights = weights;
    this.members = members;
    this.slices = new Float64Array(SLICES * SUMS);
  }

  /**
   * Find the best cut of a box.
   *
   * @param {{ start: number, end: number }} box  receives everything else
   * @returns {Box}
   */
  examine(box) {
    const { points, weights, members, slices } = this;
    const low = [Infinity, Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity, -Infinity];
    const all = [0, 0, 0, 0, 0];
    for (let i = box.start; i < box.end; i++) {
      const o = members[i] * 4;
      const weight = weights[members[i]];
      for (let c = 0; c < 4; c++) {
        const value = points[o + c];
        if (value < low[c]) low[c] = value;
        if (value > high[c]) high[c] = value;
        all[c] += value * weight;
      }
      all[4] += weight;
    }
    box.sums = all;
    box.gain = 0;
    const whole = strength(all[0], all[1], all[2], all[3], all[4]);
    for (let axis = 0; axis < 4; axis++) {
      const scale = SLICES / (high[axis] - low[axis]);
      if (!(scale < 1e9)) continue; // no extent along this axis
      slices.fill(0);
      for (let i = box.start; i < box.end; i++) {
        const o = members[i] * 4;
        const weight = weights[members[i]];
        const s = Math.min(SLICES - 1, ((points[o + axis] - low[axis]) * scale) | 0) * SUMS;
        slices[s] += points[o] * weight;
        slices[s + 1] += points[o + 1] * weight;
        slices[s + 2] += points[o + 2] * weight;
        slices[s + 3] += points[o + 3] * weight;
        slices[s + 4] += weight;
      }
      let s0 = 0, s1 = 0, s2 = 0, s3 = 0, w = 0;
      for (let cut = 1; cut < SLICES; cut++) {
        const s = (cut - 1) * SUMS;
        if (slices[s + 4] === 0) continue; // the same as the cut before
        s0 += slices[s]; s1 += slices[s + 1]; s2 += slices[s + 2]; s3 += slices[s + 3]; w += slices[s + 4];
        if (all[4] - w <= 0) break; // nothing left on the other side
        const gain = strength(s0, s1, s2, s3, w)
          + strength(all[0] - s0, all[1] - s1, all[2] - s2, all[3] - s3, all[4] - w) - whole;
        if (gain > box.gain) Object.assign(box, { gain, axis, low: low[axis], scale, cut });
      }
    }
    return box;
  }

  /**
   * Cut a box that has a cut: the members of the first part go to the front.
   *
   * @param {Box} box
   * @returns {number} where the second part begins
   */
  cut(box) {
    const { points, members } = this;
    let middle = box.start;
    for (let i = box.start; i < box.end; i++) {
      const member = members[i];
      if (Math.min(SLICES - 1, ((points[member * 4 + box.axis] - box.low) * box.scale) | 0) < box.cut) {
        members[i] = members[middle];
        members[middle++] = member;
      }
    }
    return middle;
  }
}

/** Squared sums by weight: the higher in total, the closer the members of all boxes are to their averages. */
function strength(s0, s1, s2, s3, weight) {
  return (s0 * s0 + s1 * s1 + s2 * s2 + s3 * s3) / weight;
}
