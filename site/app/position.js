/**
 * Where the picture is on the stage, and how large. Only numbers: viewer.js draws it and listens to mouse and fingers.
 *
 * Places on the stage are given in its pixels, from the top left corner.
 */

const CLOSEST = 32; // pixels of the stage for each pixel of the picture
const MARGIN = 0.96; // share of the stage that a picture fills
const ENLARGED = 12; // small pictures are shown at most this much larger at first
const KEPT = 0.25; // share of a large picture that can't be moved away

const between = (least, value, most) => Math.max(least, Math.min(most, value));

/** @typedef {{ x: number, y: number }} Place */

export class Position {
  constructor() {
    this.room = { width: 1, height: 1 }; // the stage
    this.width = 0; // of the picture, in its own pixels
    this.height = 0;
    this.zoom = 1; // pixels of the stage for each pixel of the picture
    this.left = 0; // the picture's corner on the stage
    this.top = 0;
  }

  /** The zoom at which the whole picture is visible. Small pictures get larger in whole steps. */
  get fitting() {
    const zoom = Math.min(this.room.width / this.width, this.room.height / this.height) * MARGIN;
    return zoom > 1 ? Math.min(Math.floor(zoom), ENLARGED) : zoom;
  }

  /** The smallest zoom. It shows all of a large picture, and a small one in its real size. */
  get smallest() {
    return Math.min(this.fitting, 1);
  }

  /** Whether the picture is where fit() puts it. */
  get fits() {
    const off = (from, size, space) => Math.abs(from - (space - size * this.zoom) / 2);
    return this.zoom === this.fitting && off(this.left, this.width, this.room.width) < 0.5
      && off(this.top, this.height, this.room.height) < 0.5;
  }

  /** Whether a part of the picture is outside the stage. */
  get isCut() {
    const cut = (from, size, space) => from < -1 || from + size * this.zoom > space + 1;
    return cut(this.left, this.width, this.room.width) || cut(this.top, this.height, this.room.height);
  }

  /** Another picture, or none. All of it is shown at first. */
  show(width, height) {
    this.width = width;
    this.height = height;
    this.fit();
  }

  /** Show all of the picture in the middle. */
  fit() {
    if (!this.width) return;
    this.zoom = this.fitting;
    this.left = (this.room.width - this.width * this.zoom) / 2;
    this.top = (this.room.height - this.height * this.zoom) / 2;
  }

  /** The stage has another size. What was in its middle stays there, unless the picture was as large as fit() makes it. */
  resize(width, height) {
    const { room } = this, isWhole = this.zoom === this.fitting;
    this.room = { width, height };
    if (!this.width) return;
    if (isWhole || this.zoom < this.smallest) this.fit();
    else this.move((width - room.width) / 2, (height - room.height) / 2);
  }

  /**
   * Zoom, and keep the point of the picture that is at a place of the stage there. If the place is beside the picture,
   * its closest point stays. Otherwise the picture would run away from the pointer.
   *
   * @param {number} zoom
   * @param {Place} from  a place of the stage
   * @param {Place} to  where the point goes, if two fingers zoom and move at once
   */
  zoomTo(zoom, from, to = from) {
    if (!this.width) return;
    const old = this.zoom;
    this.zoom = between(this.smallest, zoom, CLOSEST);
    const x = between(this.left, from.x, this.left + this.width * old);
    const y = between(this.top, from.y, this.top + this.height * old);
    this.left = x - (x - this.left) * this.zoom / old;
    this.top = y - (y - this.top) * this.zoom / old;
    // Also if it can't get any smaller, but somebody clearly wants that. Two fingers that only move are never quite still.
    if (this.fitting <= 1 && (this.zoom < old || zoom < old * 0.98)) this.gather(old);
    this.move(to.x - from.x, to.y - from.y);
  }

  /**
   * Move the picture, but never away from the stage. Of a large one, a part of what is seen when all of it is shown always
   * stays, and of a small one at least as much as its real size. That holds after zooming in if it held before, because the
   * picture then covers all that it has covered. So the pointer never loses its point.
   */
  move(dx, dy) {
    const { fitting, smallest, zoom, room } = this;
    const within = (from, size, space) => {
      const least = size * smallest * (fitting > 1 ? 1 : KEPT);
      return between(least - size * zoom, from, space - least);
    };
    this.left = within(this.left + dx, this.width, room.width);
    this.top = within(this.top + dy, this.height, room.height);
  }

  /**
   * Lead a large picture back to the middle while it gets smaller: a little with every step, so that nothing jumps, and all
   * the way when all of it is visible.
   *
   * @param {number} old  the zoom before
   */
  gather(old) {
    const { fitting, zoom, room } = this;
    const rest = zoom > fitting ? Math.log(zoom / fitting) / Math.log(old / fitting) : 0; // what is left of the way
    const closer = (from, size, space) => {
      const start = (space - size * fitting) / 2;
      const home = between(space - start - size * zoom, from, start); // it covers the place that it has when all of it is shown
      return home + (from - home) * rest;
    };
    this.left = closer(this.left, this.width, room.width);
    this.top = closer(this.top, this.height, room.height);
  }
}
