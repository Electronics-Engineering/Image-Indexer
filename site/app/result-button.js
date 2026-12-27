/**
 * The button that hands out the result. Until there is one, it says what the page is doing, how far that is, and how long it
 * will still take.
 */

import { FillingButton } from './filling-button.js';
import { working } from './words.js';

/** Work that is done sooner than this isn't worth mentioning. In milliseconds. */
const LATE = 400;
/** The time that is left doesn't change more often than this. */
const PACE = 1000;
/** Nothing is said about it before this share is done, or this time has passed: until then, it is hardly more than a guess. */
const EARLY = { share: 0.2, time: 5000 };

export class ResultButton extends FillingButton {
  /** @param {string} [what]  is done, see working() */
  constructor(button, what) {
    super(button);
    this.what = what;
    this.work = null;
  }

  ready(text, isPossible) {
    clearInterval(this.clock);
    this.work = null;
    super.ready(text, isPossible);
  }

  /** Something has to be worked out first. */
  wait() {
    if (this.work) return;
    this.hold();
    this.work = { since: performance.now(), share: 0, left: null, leftAt: 0, isWriting: false };
    this.clock = setInterval(() => this.draw(), 250);
  }

  /** The worker says how far it is. It counts from the beginning again if the settings have changed. */
  hear({ kind, share, left }) {
    const { work } = this;
    if (!work) return;
    const now = performance.now();
    if (share < work.share) Object.assign(work, { left: null, leftAt: 0 });
    Object.assign(work, { share, isWriting: kind === 'writing' });
    const isEarly = share < EARLY.share && now - work.since < EARLY.time;
    if (!isEarly && (now - work.leftAt > PACE || work.isWriting)) Object.assign(work, { left, leftAt: now });
    if (work.isWriting) work.end = now + left;
    this.draw();
  }

  draw() {
    const { work } = this;
    const now = performance.now();
    if (!work || now - work.since < LATE) return;
    if (!work.isWriting) this.fill(working(work, this.what), work.share);
    else { // writing can't report anything, so the button goes on by itself for as long as it should take
      const left = Math.max(0, work.end - now);
      this.fill(working({ ...work, left }), 1, left);
    }
  }
}
