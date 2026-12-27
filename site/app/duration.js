/** How long pictures take, about. The page and the workers use the same numbers, so what they say fits together. */

import { sizeFor } from '../reducer/resize.js';
import { COUNTING, WRITING, sumOf, timesOf } from '../reducer/times.js';

/**
 * The steps of a job, once its file is open.
 *
 * @param {import('./worker.js').Job} job
 * @param {{ width: number, height: number }} original
 * @param {number} opening  how long it took to open the file
 */
export function timesFor({ settings, box, format, options, shown, isQuick, written, hands }, { width, height }, opening) {
  const size = box ? sizeFor(width, height, box.width, box.height, box.fit) : { width, height };
  const pixels = size.width * size.height, millions = pixels / 1e6;
  const timeOf = (isQuickOne) => sumOf(timesOf(pixels, { ...settings, isQuick: isQuickOne }, hands));
  const isExact = settings.mode === 'exact';
  return {
    opening,
    counting: COUNTING * (millions + (box ? width * height / 1e6 : 0)),
    quick: shown && !isExact ? timeOf(true) : 0,
    best: isQuick ? 0 : isExact ? COUNTING * millions : timeOf(false),
    writing: written ? WRITING[format === 'png' ? options.level ?? 'best' : 'display'] * millions : 0,
  };
}

/** Opening a file, in milliseconds for each million pixels, and what every job needs. */
const OPENING = 30;
const ALWAYS = 20;

/**
 * All of the work on a picture that isn't on screen.
 *
 * @param {ReturnType<typeof import('./order.js').orderOf>} order
 * @param {{ width: number, height: number }} original
 */
export const timeFor = (order, { width, height }) => ALWAYS + sumOf(timesFor(
  { ...order, shown: false, isQuick: false, written: true, hands: 1 }, { width, height }, OPENING * width * height / 1e6,
));

/** Pixels for each byte of a file. Photos in these formats are much smaller than others. */
const DENSITY = { 'image/jpeg': 5, 'image/webp': 6, 'image/avif': 10 };

/**
 * How large a picture may be, as long as nobody has opened it.
 * @param {Blob} file
 */
export function guessedSize({ size, type }) {
  const side = Math.max(1, Math.round(Math.sqrt(size * (DENSITY[type] ?? 1))));
  return { width: side, height: side };
}

/** Guesses how long something still takes from how fast it has been so far. */
export class Pace {
  /** Something has changed, so what was before doesn't count. */
  restart() {
    this.since = 0;
  }

  /** @param {number} share  0 to 1 @returns {number | null} milliseconds, or null if nobody can know yet */
  left(share, now = performance.now()) {
    if (!this.since || share < this.from) Object.assign(this, { since: now, from: share });
    return share > this.from ? (now - this.since) * (1 - share) / (share - this.from) : null;
  }
}
