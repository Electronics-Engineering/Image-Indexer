/**
 * Looks for the palette that comes closest to the picture.
 *
 * Refining alone stops at the first palette that small steps can't improve, and that one is often several per cent
 * worse than the best. So entries are taken away and put somewhere else by chance, thousands of times, and stay there if
 * that is better. Nobody can tell whether the best palette of all is found. But after many tries in vain, there is
 * hardly anything left to win.
 *
 * The chance always begins with the same number, so a picture gets the same palette every time.
 */

/** So many tries in a row have to be in vain before the search ends: for each entry, and at least. */
const PATIENCE = 8;
const LEAST_PATIENCE = 600;
/** They are in vain if all of them together win less than this share of the error. */
const NOTHING = 1e-5;
/** Rounds of refinement for each try. */
const ROUNDS = 6;
/** Refining ends when a round wins less than this share of the error. */
const LITTLE = 1e-6;

/**
 * @param {import('./arrangement.js').Arrangement} arrangement  changed in place
 * @param {boolean} isQuick  only refine what is there
 * @returns {Generator<number, void>}  yields the share that is done, about
 */
export function* search(arrangement, isQuick) {
  yield* settle(arrangement, 0);
  if (isQuick) return;
  const { groups, count, fixed } = arrangement;
  const next = numbersByChance();
  const patience = Math.max(LEAST_PATIENCE, count * PATIENCE);
  const sums = new Float64Array(groups.count); // of the errors up to each colour
  let done = 0, before = arrangement.measure(sums);
  for (let tries = 1, inVain = 0; inVain < patience && arrangement.error > 0; tries++) {
    const entry = fixed + Math.floor(next() * (count - fixed));
    // Colours far away from their entry, and those of many pixels, are chosen more often.
    if (arrangement.tryMove(entry, placeIn(sums, next()), ROUNDS)) arrangement.measure(sums);
    if (before - arrangement.error > before * NOTHING) {
      before = arrangement.error;
      inVain = 0;
    } else inVain += 1;
    done = Math.max(done, tries / (tries + patience - inVain));
    yield done;
  }
  yield* settle(arrangement, done);
}

/** Refine until there is nothing left to win. That doesn't take long, so it only yields the share that was done before. */
export function* settle(arrangement, done) {
  for (let before = arrangement.measure(), won = Infinity; won > 0 && won > before * LITTLE;) {
    arrangement.refine();
    const now = arrangement.measure();
    won = before - now;
    before = now;
    yield done;
  }
}

/** The first colour up to which there is at least this share of the whole error. */
function placeIn(sums, share) {
  const wanted = share * sums[sums.length - 1];
  let low = 0, high = sums.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sums[middle] > wanted) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** Numbers from 0 to 1 that look like chance (mulberry32). */
function numbersByChance() {
  let state = 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
