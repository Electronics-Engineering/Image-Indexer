/**
 * A first palette: all colours start in one box, and the box where a cut helps most is cut in two, until there are
 * enough boxes. Every box gives one entry, its average colour.
 *
 * What counts is how far colours are from their entry, not how many pixels there are. So a thin bright line on a large
 * dark screen gets its entry early.
 *
 * Opaque colours never share a box with others, because an average of both would make them a little transparent.
 */

import { Cutter } from './cut.js';

/**
 * @param {import('./groups.js').Groups} groups
 * @param {number} wanted  entries, at least 1
 * @param {boolean} clear  whether the palette has an entry without any colour besides
 * @returns {{ count: number, opaque: number, points: Float64Array, groups: import('./groups.js').Groups }}  From the
 *   entry `opaque` on, they are opaque. There are fewer entries than wanted if there aren't as many colours. The groups
 *   are the same ones, with those of each entry side by side, so that the memory of the computer is read in order.
 */
export function split(groups, wanted, clear) {
  const members = new Uint32Array(groups.count).map((_, i) => i);
  const cutter = new Cutter(groups, members);
  const opaque = groups.opaque < groups.count ? cutter.examine({ start: groups.opaque, end: groups.count }) : null;
  const others = groups.opaque > 0 ? cutter.examine({ start: 0, end: groups.opaque }) : null;
  const boxes = [opaque ?? others];
  let waiting = opaque && others; // until an entry for these colours helps more than another cut
  const help = waiting ? helps(groups, others, opaque, clear) : 0;
  while (boxes.length < wanted) {
    let box = boxes[0];
    for (const other of boxes) if (other.gain > box.gain) box = other;
    if (waiting && help >= box.gain) {
      boxes.push(waiting);
      waiting = null;
      continue;
    }
    if (!(box.gain > 0)) break; // every box holds a single colour
    const middle = cutter.cut(box);
    boxes.push(cutter.examine({ start: middle, end: box.end }));
    box.end = middle;
    cutter.examine(box);
  }

  boxes.sort((a, b) => a.start - b.start); // like the groups, the opaque ones are the last
  const points = new Float64Array(boxes.length * 4);
  boxes.forEach(({ sums }, i) => { for (let c = 0; c < 4; c++) points[i * 4 + c] = sums[c] / sums[4]; });
  return { count: boxes.length, opaque: boxes.filter(({ start }) => start < groups.opaque).length, points, groups: inOrder(groups, members) };
}

function inOrder({ count, opaque, points, weights }, members) {
  const sorted = { count, opaque, points: new Float64Array(count * 4), weights: new Float64Array(count) };
  for (let i = 0; i < count; i++) {
    const o = members[i] * 4;
    for (let c = 0; c < 4; c++) sorted.points[i * 4 + c] = points[o + c];
    sorted.weights[i] = weights[members[i]];
  }
  return sorted;
}

/** How much it helps if the colours that aren't opaque get an entry, and don't have to use an opaque one or none. */
function helps({ points, weights }, others, opaque, clear) {
  let help = 0;
  for (let i = others.start; i < others.end; i++) {
    let toOwn = 0, toOpaque = 0, toClear = 0;
    for (let c = 0; c < 4; c++) {
      const value = points[i * 4 + c];
      toOwn += (value - others.sums[c] / others.sums[4]) ** 2;
      toOpaque += (value - opaque.sums[c] / opaque.sums[4]) ** 2;
      toClear += value ** 2;
    }
    help += weights[i] * Math.max(0, (clear ? Math.min(toOpaque, toClear) : toOpaque) - toOwn);
  }
  return help;
}
