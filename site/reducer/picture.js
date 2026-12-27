/**
 * A picture as a list of its different colours, and for every pixel the number of its colour.
 *
 * Even a large photo has far fewer colours than pixels. So everything that takes time is done once per colour, and a
 * pixel only looks up the result. It is also kept while somebody tries out settings.
 */

/**
 * @typedef {Object} Picture
 * @property {number} width
 * @property {number} height
 * @property {number} count      how many different colours there are
 * @property {Uint8Array} colours  red, green, blue and opacity of every colour
 * @property {Uint32Array} amounts  how many pixels have it
 * @property {Uint32Array} ids   for every pixel, the number of its colour
 * @property {Uint8Array | Float32Array} shown  every colour as it looks on black, and its opacity, all from 0 to 255
 * @property {boolean} opaque    whether nothing is transparent
 * @property {Map<string, any>} known  what was worked out already, for the next settings
 * @property {Int8Array | null} fractions  what every pixel has in addition to its colour if the picture was made smaller:
 *   red, green and blue, see PARTS in resize.js
 * @property {Uint8Array | null} [glass]  1 for every pixel that one could see through before the picture became grey
 */

/** Whether one can see through a pixel. */
export const isGlass = ({ ids, colours, glass }, p) => colours[ids[p] * 4 + 3] !== 255 || glass?.[p] === 1;

/** Pixels between two reports of the progress. */
const PORTION = 1 << 18;

/**
 * Count the colours of a picture. A generator, so that a long run can be watched and given up: it yields the share that
 * is done, and returns the picture.
 *
 * @param {Uint8Array | Uint8ClampedArray} rgba  four bytes for each pixel
 * @param {number} width
 * @param {number} height
 * @param {Int8Array | null} [fractions]  from resize()
 * @returns {Generator<number, Picture>}
 */
export function* pictureFrom(rgba, width, height, fractions = null) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new RangeError(`A picture can't be ${width} x ${height} pixels in size`);
  }
  const total = width * height;
  if (rgba.length !== total * 4) {
    throw new RangeError(`${width} x ${height} pixels need ${total * 4} bytes, not ${rgba.length}`);
  }
  // Four bytes at once. All systems with a browser store the lowest byte first, so red is the lowest one.
  const whole = rgba.byteOffset % 4 === 0 ? rgba : new Uint8Array(rgba); // slice() doesn't copy the buffers of Node
  const pixels = new Uint32Array(whole.buffer, whole.byteOffset, total);

  const numbers = new Numbers();
  const ids = new Uint32Array(total);
  let last = -1; // the previous pixel often has the same colour
  let lastId = 0;
  for (let start = 0; start < total; start += PORTION) {
    const end = Math.min(total, start + PORTION);
    for (let p = start; p < end; p++) {
      let key = pixels[p];
      if (key >>> 24 === 0) key = 0; // nobody sees the colour of a transparent pixel
      if (key !== last) {
        last = key;
        lastId = numbers.of(key);
      }
      ids[p] = lastId;
      numbers.amounts[lastId] += 1;
    }
    yield end / total;
  }

  const { count } = numbers;
  const colours = new Uint8Array(numbers.keys.slice(0, count).buffer);
  let opaque = true;
  for (let o = 3; o < colours.length && opaque; o += 4) opaque = colours[o] === 255;
  let shown = colours; // the same if nothing is transparent
  if (!opaque) {
    shown = new Float32Array(colours);
    for (let o = 0; o < shown.length; o++) if (o % 4 !== 3) shown[o] *= colours[o | 3] / 255;
  }
  return { width, height, count, colours, amounts: numbers.amounts.slice(0, count), ids, shown, opaque, known: new Map(), fractions };
}

/** Gives every different 32-bit key a number, in the order in which they come up, and has room to count them. */
export class Numbers {
  constructor() {
    this.count = 0;
    this.room = 1 << 12;
    this.keys = new Uint32Array(this.room);
    this.amounts = new Uint32Array(this.room);
    this.fill();
  }

  /** The table has twice as many places as there are keys. Each has the number of a key plus one, or 0 if it's empty. */
  fill() {
    this.table = new Uint32Array(this.room * 2);
    this.shift = Math.clz32(this.room * 2) + 1;
    for (let i = 0; i < this.count; i++) this.table[this.placeOf(this.keys[i])] = i + 1;
  }

  /** Where a key is, or where it belongs. */
  placeOf(key) {
    const { table, keys } = this;
    let place = Math.imul(key, 0x9e3779b1) >>> this.shift;
    while (table[place] !== 0 && keys[table[place] - 1] !== key) place = (place + 1) & (table.length - 1);
    return place;
  }

  of(key) {
    let place = this.placeOf(key);
    if (this.table[place] > 0) return this.table[place] - 1;
    if (this.count === this.room) {
      this.room *= 2;
      this.keys = grown(this.keys, this.room);
      this.amounts = grown(this.amounts, this.room);
      this.fill();
      place = this.placeOf(key);
    }
    this.keys[this.count] = key;
    this.table[place] = ++this.count;
    return this.count - 1;
  }
}

function grown(list, room) {
  const larger = new Uint32Array(room);
  larger.set(list);
  return larger;
}

/** Look something up that was worked out for a picture before, or do it now. */
export function once(picture, name, work) {
  if (!picture.known.has(name)) picture.known.set(name, work());
  return picture.known.get(name);
}

/** Every colour of a picture as a point of a space. */
export function pointsOf(picture, space) {
  return once(picture, `points in ${space.name}`, () => {
    const points = new Float64Array(picture.count * 4);
    const { colours } = picture;
    for (let o = 0; o < points.length; o += 4) {
      space.point(colours[o], colours[o + 1], colours[o + 2], colours[o + 3] / 255, points, o);
    }
    return points;
  });
}

/**
 * Work in parts that don't depend on each other. A generator can yield this instead of the share that is done. Whoever runs
 * it then does all the parts, in any order and wherever there is time for them, before the generator goes on.
 *
 * @typedef {Object} Shared
 * @property {(part: Object) => Generator<number, any>} run
 *   does one part. It only gets and returns what can be sent to another worker
 * @property {number} count
 * @property {(i: number, isHere?: boolean) => Object} part  makes a part. If it is done right here, nothing has to be copied
 * @property {(i: number, result: any) => void} done  takes the result of a part
 * @property {number} from  the share that is done before the parts
 * @property {number} to    and after them
 */

/** Let other work report its progress as a part of the whole. */
export function* portion(steps, from, to) {
  const scaled = (share) => from + (to - from) * share;
  let step = steps.next();
  while (!step.done) {
    const { value } = step;
    yield typeof value === 'object' ? { ...value, from: scaled(value.from), to: scaled(value.to) } : scaled(value);
    step = steps.next();
  }
  return step.value;
}

/** Run a generator to its end when nobody wants to watch it. */
export function finish(steps) {
  let step = steps.next();
  while (!step.done) {
    if (typeof step.value === 'object') {
      const { run, count, part, done } = step.value;
      for (let i = 0; i < count; i++) done(i, finish(run(part(i, true))));
    }
    step = steps.next();
  }
  return step.value;
}
