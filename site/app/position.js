/**
 * Where the picture is on the stage, and how large. Only numbers: viewer.js draws it and listens to mouse and fingers.
 *
 * Places on the stage are given in its pixels, from the top left corner.
 */

const CLOSEST = 32; // pixels of the stage for each pixel of the picture
const MARGIN = 0.96; // share of the stage that a picture fills
const ENLARGED = 12; // small pictures are shown at most this much larger at first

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

  /** The stage has another size. What was in its middle stays there, unless all of the picture was shown. */
  resize(width, height) {
    const { fits, room } = this;
    this.room = { width, height };
    if (!this.width) return;
    if (fits || this.zoom < this.smallest) this.fit();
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
    this.move(to.x - from.x, to.y - from.y);
  }

  /**
   * Move the picture, but never away from the stage.
   *
   * A large picture always covers the place that it has when all of it is shown, so zooming out brings it back there. Of
   * a small one, at least as much as its real size stays on the stage. Both rules hold after zooming in if they held
   * before, because the picture then covers all that it has covered. So the pointer never loses its point.
   */
  move(dx, dy) {
    const { fitting, smallest, zoom, room } = this;
    const within = (from, size, space) => {
      const least = size * smallest;
      const start = fitting > 1 ? 0 : (space - least) / 2;
      return between(start + least - size * zoom, from, space - start - least);
    };
    this.left = within(this.left + dx, this.width, room.width);
    this.top = within(this.top + dy, this.height, room.height);
  }
}
