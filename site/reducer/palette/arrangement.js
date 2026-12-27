/**
 * The entries of a palette, and which groups of colours belong to each of them: always to the nearest one.
 *
 * When entries move, most colours can't be affected, and the distances between the entries tell which ones: a colour can
 * only change to an entry that is closer to its own one than twice its own distance. So a change costs little, and the
 * result is exactly the same as if every colour had been compared with every entry. A change can also be taken back.
 *
 * Entries only stand on colours that can be stored. So what is measured here is what the finished palette will have.
 */

import { searchesFor } from './nearest.js';

const NUMBERS = 5; // four coordinates and the weight
/**
 * An error of more than this counts more than proportionally, where black and white are 255 apart. The eye finds a few
 * pixels in a completely wrong colour much worse than many that are a little off.
 */
const LARGE = 40;
/** Less than this is nothing. Rounding alone doesn't get that far. */
const STILL = 1e-9;
/**
 * Each round of refinement wins less than the one before. If something is tried and the error is still higher than this
 * many times the last win, the next rounds won't be enough.
 */
const HOPE = 3;
/** While something is tried, entries only move if that wins at least this share of what is missing. */
const MATTERS = 0.1;

/** How much a pixel adds to the error of a palette, from the squared distance to its entry. */
export const costOf = (squared) => squared * (1 + squared / (LARGE * LARGE));

export class Arrangement {
  /**
   * @param {import('./groups.js').Groups} groups
   * @param {Float64Array} points  the entries, four coordinates each
   * @param {Uint8Array} opaque  for every entry whether it is opaque. Opaque colours only belong to opaque entries.
   * @param {number} fixed  so many entries at the front never move
   * @param {(point: Float64Array, isOpaque: boolean) => void} store  moves a point to the closest one that can be stored
   */
  constructor(groups, points, opaque, fixed, store) {
    const count = opaque.length;
    this.groups = groups;
    this.count = count;
    this.fixed = fixed;
    this.store = store;
    this.point = new Float64Array(4);
    this.points = points.slice();
    this.opaque = opaque.slice();
    this.error = 0; // of all pixels in total, see costOf()

    this.entryOf = new Uint8Array(groups.count);
    this.off = new Float64Array(groups.count); // squared distance from its entry
    this.sums = new Float64Array(count * NUMBERS); // of the colours that an entry follows, by weight
    this.furthest = new Float64Array(count); // no colour of an entry has a larger squared distance
    this.isStale = new Uint8Array(count); // other colours belong to it since it moved the last time
    // The colours of every entry, as a chain that begins with head
    this.head = new Int32Array(count).fill(-1);
    this.next = new Int32Array(groups.count);
    this.previous = new Int32Array(groups.count);
    // The same colours, those furthest away from their entry first, as long as nothing changes
    this.lists = new Array(count).fill(null);
    this.isListed = new Uint8Array(count);

    this.moved = new Uint8Array(count); // entries that have just moved
    this.isMoved = new Uint8Array(count);
    // Entries around another one, the closest first: all of them, and only those that have just moved
    this.near = new Uint8Array(count);
    this.gaps = new Float64Array(count);
    this.nearMoved = new Uint8Array(count);
    this.gapsMoved = new Float64Array(count);
    this.fresh = new Float64Array(groups.count); // the new squared distance of colours whose entry has moved

    // What was there before a change that may be taken back
    this.isKeeping = false;
    this.change = 0;
    this.keptIn = new Int32Array(groups.count).fill(-1); // the last change in which a colour was kept
    this.keptEntryIn = new Int32Array(count).fill(-1);
    this.kept = new Int32Array(groups.count);
    this.keptCount = 0;
    this.oldEntryOf = new Uint8Array(groups.count);
    this.oldOff = new Float64Array(groups.count);
    this.keptEntries = [];
    this.old = {
      error: 0,
      points: new Float64Array(count * 4),
      sums: new Float64Array(count * NUMBERS),
      furthest: new Float64Array(count),
      opaque: new Uint8Array(count),
      isStale: new Uint8Array(count),
      isListed: new Uint8Array(count),
    };
    for (let entry = fixed; entry < count; entry++) this.put(entry, points, entry * 4);
    this.assign();
  }

  /** Put an entry onto the closest colour to a point in a list that can be stored. */
  put(entry, list, at) {
    const { point } = this;
    for (let c = 0; c < 4; c++) point[c] = list[at + c];
    this.store(point, this.opaque[entry] === 1);
    this.points.set(point, entry * 4);
  }

  /** Give every colour to its nearest entry for the first time. */
  assign() {
    const { groups, points, opaque } = this;
    const searches = searchesFor(points, opaque);
    for (let i = 0, o = 0, guess = -1; i < groups.count; i++, o += 4) {
      const isOpaque = i >= groups.opaque;
      const search = isOpaque ? searches.opaque : searches.all;
      if (guess < 0 || (isOpaque && opaque[guess] === 0)) guess = search.first;
      guess = search.find(groups.points[o], groups.points[o + 1], groups.points[o + 2], groups.points[o + 3], guess);
      this.off[i] = 0;
      this.entryOf[i] = guess;
      this.link(i, guess);
      this.add(i, guess, 1);
      this.setOff(i, guess, this.squared(i, guess));
    }
  }

  /**
   * Add up the error of all colours again. The running sum is quick, but every change leaves a little rounding behind. For
   * a palette that is nearly perfect, that would soon be more than the error itself. This sum only depends on where the
   * entries are.
   *
   * @param {Float64Array} [sums]  receives the sum up to each colour
   */
  measure(sums) {
    const { off, groups: { weights } } = this;
    let sum = 0;
    for (let i = 0; i < off.length; i++) {
      sum += costOf(off[i]) * weights[i];
      if (sums) sums[i] = sum;
    }
    this.error = sum;
    return sum;
  }

  /* ---- small steps ---- */

  /** Squared distance between a colour and an entry. */
  squared(i, entry) {
    const { points, groups: { points: colours } } = this;
    const o = i * 4, e = entry * 4;
    const d0 = colours[o] - points[e], d1 = colours[o + 1] - points[e + 1];
    const d2 = colours[o + 2] - points[e + 2], d3 = colours[o + 3] - points[e + 3];
    return d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3;
  }

  /** Distance between two entries. */
  gap(one, two) {
    const { points } = this;
    const a = one * 4, b = two * 4;
    const d0 = points[a] - points[b], d1 = points[a + 1] - points[b + 1];
    const d2 = points[a + 2] - points[b + 2], d3 = points[a + 3] - points[b + 3];
    return Math.sqrt(d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3);
  }

  link(i, entry) {
    this.isListed[entry] = 0;
    const first = this.head[entry];
    this.next[i] = first;
    this.previous[i] = -1;
    if (first >= 0) this.previous[first] = i;
    this.head[entry] = i;
  }

  unlink(i, entry) {
    this.isListed[entry] = 0;
    const next = this.next[i], previous = this.previous[i];
    if (previous >= 0) this.next[previous] = next;
    else this.head[entry] = next;
    if (next >= 0) this.previous[next] = previous;
  }

  /** Count a colour in the average of an entry, or no longer. Only opaque colours decide how an opaque entry looks. */
  add(i, entry, sign) {
    if (this.opaque[entry] === 1 && i < this.groups.opaque) return;
    const { sums, groups: { points, weights } } = this;
    const s = entry * NUMBERS, o = i * 4, weight = weights[i] * sign;
    sums[s] += points[o] * weight;
    sums[s + 1] += points[o + 1] * weight;
    sums[s + 2] += points[o + 2] * weight;
    sums[s + 3] += points[o + 3] * weight;
    sums[s + 4] += weight;
    this.isStale[entry] = 1;
  }

  setOff(i, entry, squared) {
    this.error += (costOf(squared) - costOf(this.off[i])) * this.groups.weights[i];
    this.off[i] = squared;
    if (squared > this.furthest[entry]) this.furthest[entry] = squared;
  }

  /** A colour belongs to an entry now that has this squared distance. */
  give(i, entry, squared) {
    if (this.isKeeping) this.keep(i);
    const old = this.entryOf[i];
    if (old !== entry) {
      if (this.isKeeping) {
        this.keepEntry(old);
        this.keepEntry(entry);
      }
      this.unlink(i, old);
      this.link(i, entry);
      this.add(i, old, -1);
      this.add(i, entry, 1);
      this.entryOf[i] = entry;
    }
    this.setOff(i, entry, squared);
  }

  /* ---- refining ---- */

  /**
   * Move every entry to the average of its colours, and give colours to other entries that are nearer now. That is one
   * round of k-means.
   *
   * @param {number} [least]  entries that would win less than this by moving can wait for another round
   * @returns {number} how much smaller the error has become
   */
  refine(least = 0) {
    const { sums, point, points, fixed, count, moved, isMoved, isStale } = this;
    let many = 0;
    for (let entry = fixed; entry < count; entry++) {
      if (isStale[entry] === 0) continue;
      const s = entry * NUMBERS, e = entry * 4, weight = sums[s + 4];
      if (!(weight > STILL)) continue; // nobody needs it
      const p0 = sums[s] / weight, p1 = sums[s + 1] / weight, p2 = sums[s + 2] / weight, p3 = sums[s + 3] / weight;
      const now = (p0 - points[e]) ** 2 + (p1 - points[e + 1]) ** 2 + (p2 - points[e + 2]) ** 2 + (p3 - points[e + 3]) ** 2;
      if (now * weight < least) continue;
      if (this.isKeeping) this.keepEntry(entry);
      isStale[entry] = 0;
      point[0] = p0;
      point[1] = p1;
      point[2] = p2;
      point[3] = p3;
      this.store(point, this.opaque[entry] === 1);
      const then = (p0 - point[0]) ** 2 + (p1 - point[1]) ** 2 + (p2 - point[2]) ** 2 + (p3 - point[3]) ** 2;
      if (then > now - STILL) continue; // it already stands on the best colour
      points.set(point, e);
      moved[many++] = entry;
      isMoved[entry] = 1;
    }
    const before = this.error;
    if (many > 0) this.follow(many);
    return before - this.error;
  }

  /** Some entries have moved. Give all colours to the nearest one again. */
  follow(many) {
    const { groups, opaque, moved, isMoved, off, head, next, near, gaps, nearMoved, gapsMoved, fresh, furthest, count } = this;
    // Colours of an entry that has moved: any other entry may be nearer now if their own one is further away than
    // before. Otherwise only one that has moved as well.
    for (let m = 0; m < many; m++) {
      const own = moved[m];
      let most = 0, mostFurther = 0;
      for (let i = head[own]; i >= 0; i = next[i]) {
        const squared = this.squared(i, own);
        fresh[i] = squared;
        if (squared > most) most = squared;
        if (squared > off[i] && squared > mostFurther) mostFurther = squared;
      }
      if (this.isKeeping) this.keepEntry(own);
      this.isListed[own] = 0;
      furthest[own] = 0;
      const around = mostFurther > 0 ? this.look(own, 2 * Math.sqrt(mostFurther)) : 0;
      const aroundMoved = this.lookAtMoved(own, 2 * Math.sqrt(most), many);
      for (let i = head[own], following; i >= 0; i = following) {
        following = next[i];
        const squared = fresh[i];
        const isFurther = squared > off[i];
        const others = isFurther ? near : nearMoved;
        const distances = isFurther ? gaps : gapsMoved;
        const end = isFurther ? around : aroundMoved;
        let best = own, least = squared;
        if (end > 0 && distances[0] * distances[0] < 4 * squared) {
          const distance = Math.sqrt(squared);
          let reach = 2 * distance;
          for (let n = 0; n < end && distances[n] < reach; n++) {
            const entry = others[n];
            if (i >= groups.opaque && opaque[entry] === 0) continue;
            const other = this.squared(i, entry);
            if (other < least) {
              least = other;
              best = entry;
              reach = distance + Math.sqrt(least);
            }
          }
        }
        this.give(i, best, least);
      }
    }
    // Colours of all others: only an entry that has moved can take them.
    for (let own = 0; own < count; own++) {
      if (isMoved[own] === 1 || head[own] < 0) continue;
      const limit = 4 * furthest[own];
      let around = 0;
      for (let m = 0; m < many; m++) {
        const gap = this.gap(own, moved[m]);
        if (gap * gap >= limit) continue;
        near[around] = moved[m];
        gaps[around++] = gap * gap;
      }
      if (around === 0) continue;
      if (this.isKeeping && this.keptEntryIn[own] !== this.change) this.loseFromList(own, around);
      else this.lose(own, around);
    }
    for (let m = 0; m < many; m++) isMoved[moved[m]] = 0;
  }

  /** Give the colours of an entry that hasn't moved to others around it that are nearer. Their gaps are squared here. */
  lose(own, around) {
    const { groups, opaque, off, head, next, near, gaps } = this;
    let most = 0;
    for (let i = head[own], following; i >= 0; i = following) {
      following = next[i];
      const limit = 4 * off[i];
      let best = own, least = off[i];
      for (let n = 0; n < around; n++) {
        if (gaps[n] >= limit || (i >= groups.opaque && opaque[near[n]] === 0)) continue;
        const other = this.squared(i, near[n]);
        if (other < least) {
          least = other;
          best = near[n];
        }
      }
      if (best !== own) this.give(i, best, least);
      else if (least > most) most = least;
    }
    if (this.isKeeping) this.keepEntry(own);
    this.furthest[own] = most;
  }

  /**
   * The same for an entry that hasn't changed since the beginning of a try. Only its furthest colours can be nearer to
   * another one, and they come first in its list. So most colours don't even have to be looked at.
   */
  loseFromList(own, around) {
    const { groups, opaque, off, near, gaps } = this;
    if (this.isListed[own] === 0) this.makeList(own);
    let closest = Infinity;
    for (let n = 0; n < around; n++) if (gaps[n] < closest) closest = gaps[n];
    const list = this.lists[own];
    let left = 0; // colours at the front of the list that have gone
    for (let place = 0; place < list.length; place++) {
      const i = list[place];
      const limit = 4 * off[i];
      if (closest >= limit) break;
      let best = own, least = off[i];
      for (let n = 0; n < around; n++) {
        if (gaps[n] >= limit || (i >= groups.opaque && opaque[near[n]] === 0)) continue;
        const other = this.squared(i, near[n]);
        if (other < least) {
          least = other;
          best = near[n];
        }
      }
      if (best === own) continue;
      if (left === place) left += 1;
      this.give(i, best, least);
    }
    if (left > 0) this.furthest[own] = left < list.length ? off[list[left]] : 0;
  }

  makeList(entry) {
    const { off, next } = this;
    const list = [];
    for (let i = this.head[entry]; i >= 0; i = next[i]) list.push(i);
    this.lists[entry] = Int32Array.from(list.sort((a, b) => off[b] - off[a]));
    this.isListed[entry] = 1;
  }

  /** Find the entries that have just moved within some distance of another one, the closest first. */
  lookAtMoved(own, limit, many) {
    const { nearMoved, gapsMoved, moved } = this;
    let found = 0;
    for (let m = 0; m < many; m++) {
      const entry = moved[m];
      if (entry === own) continue;
      const gap = this.gap(own, entry);
      if (gap >= limit) continue;
      let place = found++;
      for (; place > 0 && gapsMoved[place - 1] > gap; place--) {
        gapsMoved[place] = gapsMoved[place - 1];
        nearMoved[place] = nearMoved[place - 1];
      }
      gapsMoved[place] = gap;
      nearMoved[place] = entry;
    }
    return found;
  }

  /** Find the entries within some distance of another one, the closest first. Returns how many there are. */
  look(own, limit) {
    const { near, gaps, count } = this;
    let many = 0;
    for (let entry = 0; entry < count; entry++) {
      if (entry === own) continue;
      const gap = this.gap(own, entry);
      if (gap >= limit) continue;
      let place = many++;
      for (; place > 0 && gaps[place - 1] > gap; place--) {
        gaps[place] = gaps[place - 1];
        near[place] = near[place - 1];
      }
      gaps[place] = gap;
      near[place] = entry;
    }
    return many;
  }

  /* ---- trying something ---- */

  /**
   * Take an entry away and put it onto a colour. Refine a little, and leave it there if the palette is better then.
   *
   * @param {number} entry
   * @param {number} to  a group
   * @param {number} rounds  of refinement at most
   * @returns {boolean} whether it stayed
   */
  tryMove(entry, to, rounds) {
    const { groups, old, off, head, next, near, gaps, moved, isMoved } = this;
    this.isKeeping = true;
    this.change += 1;
    this.keptCount = 0;
    this.keptEntries.length = 0;
    old.error = this.error;
    const goal = this.error - Math.abs(this.error) * STILL; // rounding can make nothing a little less than nothing

    // Its colours go to the others. The closest entries to its old place come first. None of its colours can need one
    // that is further away than this: there and back to the colour, and on to the closest entry.
    this.keepEntry(entry);
    let closest = Infinity;
    for (let other = 0; other < this.count; other++) {
      if (other !== entry && (this.opaque[other] === 1 || this.opaque[entry] === 0)) closest = Math.min(closest, this.gap(entry, other));
    }
    const around = this.look(entry, 2 * Math.sqrt(this.furthest[entry]) + closest + STILL);
    for (let i = head[entry], following; i >= 0; i = following) {
      following = next[i];
      const distance = Math.sqrt(off[i]);
      let best = -1, least = Infinity, reach = Infinity;
      for (let n = 0; n < around && gaps[n] < reach; n++) {
        if (i >= groups.opaque && this.opaque[near[n]] === 0) continue;
        const squared = this.squared(i, near[n]);
        if (squared < least) {
          least = squared;
          best = near[n];
          reach = distance + Math.sqrt(least);
        }
      }
      if (best < 0) { // the only opaque entry has to stay
        this.takeBack();
        return false;
      }
      this.give(i, best, least);
    }

    this.opaque[entry] = to >= groups.opaque ? 1 : 0;
    this.put(entry, groups.points, to * 4);
    this.sums.fill(0, entry * NUMBERS, (entry + 1) * NUMBERS);
    this.furthest[entry] = 0;
    moved[0] = entry;
    isMoved[entry] = 1;
    this.follow(1);

    for (let round = 0; round < rounds && this.error >= goal; round++) {
      const won = this.refine((this.error - goal) * MATTERS);
      if (won <= 0 || this.error - goal > won * HOPE) break; // it won't get there any more
    }
    if (this.error < goal) {
      this.isKeeping = false;
      return true;
    }
    this.takeBack();
    return false;
  }

  keep(i) {
    if (this.keptIn[i] === this.change) return;
    this.keptIn[i] = this.change;
    this.kept[this.keptCount++] = i;
    this.oldEntryOf[i] = this.entryOf[i];
    this.oldOff[i] = this.off[i];
  }

  keepEntry(entry) {
    if (this.keptEntryIn[entry] === this.change) return;
    this.keptEntryIn[entry] = this.change;
    this.keptEntries.push(entry);
    const { old } = this;
    for (let c = 0; c < 4; c++) old.points[entry * 4 + c] = this.points[entry * 4 + c];
    for (let c = 0; c < NUMBERS; c++) old.sums[entry * NUMBERS + c] = this.sums[entry * NUMBERS + c];
    old.furthest[entry] = this.furthest[entry];
    old.opaque[entry] = this.opaque[entry];
    old.isStale[entry] = this.isStale[entry];
    old.isListed[entry] = this.isListed[entry];
  }

  /** Everything is as it was before the last try. */
  takeBack() {
    const { old } = this;
    for (let k = 0; k < this.keptCount; k++) {
      const i = this.kept[k];
      if (this.entryOf[i] !== this.oldEntryOf[i]) {
        this.unlink(i, this.entryOf[i]);
        this.link(i, this.oldEntryOf[i]);
        this.entryOf[i] = this.oldEntryOf[i];
      }
      this.off[i] = this.oldOff[i];
    }
    for (const entry of this.keptEntries) {
      for (let c = 0; c < 4; c++) this.points[entry * 4 + c] = old.points[entry * 4 + c];
      for (let c = 0; c < NUMBERS; c++) this.sums[entry * NUMBERS + c] = old.sums[entry * NUMBERS + c];
      this.furthest[entry] = old.furthest[entry];
      this.opaque[entry] = old.opaque[entry];
      this.isStale[entry] = old.isStale[entry];
      this.isListed[entry] = old.isListed[entry];
    }
    this.error = old.error;
    this.isKeeping = false;
  }
}
