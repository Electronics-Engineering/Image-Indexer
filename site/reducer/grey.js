/** Pictures in grey, for formats that store how bright a pixel is and nothing else. */

import { pictureFrom } from './picture.js';
import { SPACES } from './spaces.js';

const { point, channels } = SPACES.oklab;
const place = new Float64Array(4);
const colour = new Float64Array(3);

/** The grey that looks as bright as a colour, from 0 to 255 and not rounded. A grey stays what it is. */
export function greyOf(red, green, blue) {
  point(red, green, blue, 1, place, 0);
  channels(place[0], 0, 0, colour); // the same lightness without any colour is also the closest grey
  return colour[0];
}

/**
 * The same picture in grey, and everything in it opaque: formats with greys store the opacity on its own. The picture still
 * knows where one could see through it.
 *
 * @param {import('./picture.js').Picture} picture
 * @returns {Generator<number, import('./picture.js').Picture>}
 */
export function* inGrey({ width, height, count, colours, ids, opaque }) {
  const greys = new Uint32Array(count);
  for (let id = 0, o = 0; id < count; id++, o += 4) {
    greys[id] = (Math.round(greyOf(colours[o], colours[o + 1], colours[o + 2])) * 0x010101 | 0xff000000) >>> 0;
  }
  const pixels = new Uint32Array(ids.length);
  for (let p = 0; p < pixels.length; p++) pixels[p] = greys[ids[p]];
  const grey = yield* pictureFrom(new Uint8Array(pixels.buffer), width, height);
  return { ...grey, glass: opaque ? null : Uint8Array.from(ids, (id) => (colours[id * 4 + 3] === 255 ? 0 : 1)) };
}

/** All greys that eight bits can store. */
export const GREYS = Array.from({ length: 256 }, (_, value) => [value, value, value]);

/**
 * What a display with fewer bits makes of them. With 16 bits, red and blue keep five, and green keeps six. So only 64 are
 * different, and every other one has a little tint. The green channel still has the six upper bits of the grey that is
 * stored.
 *
 * @param {import('./depths.js').Levels} levels
 * @returns {number[][]}
 */
export function greysOn({ values }) {
  const channels = values.slice(0, 3);
  const most = Math.max(...channels.map(({ length }) => length));
  return Array.from({ length: most }, (_, level) => channels.map((channel) => channel[Math.floor(level * channel.length / most)]));
}
