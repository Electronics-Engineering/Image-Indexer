/**
 * Stencils: how opaque every pixel is, and nothing else.
 *
 * Many symbols are drawn on a plain ground instead of a transparent one. Then their brightness says what belongs to them.
 * But the ground is often not quite white, and the symbol not quite black. If the brightness were taken as it is, there
 * would be a faint box around the symbol, and one could see through it. So a flat area at either end of the brightness
 * becomes completely transparent or completely opaque, and only what lies between them changes gradually.
 */

import { greyOf } from './grey.js';

/** What the opacity can be taken from. */
export const STENCILS = ['alpha', 'dark', 'bright'];

/**
 * Soft edges spread evenly over everything between a symbol and its ground. An area is flat if its brightness is at least so
 * many times as frequent as what is between them. Photos have no such areas at both ends.
 */
const FLAT = 8;
/** And no more than this share of its half may be further beyond it than this, of 255. Otherwise, it is no end. */
const FEW = 0.05;
const BEYOND = 30;
/** What is still so many times as frequent as a soft edge belongs to the area as well: compressed photos and scans are noisy. */
const NOISY = 3;
/** Noise doesn't reach further than this. */
const NOISE = 40;

/** What is used for a picture. If nothing in it is transparent, a stencil of its opacity would only be a filled rectangle. */
export const stencilFor = (stencil, isOpaque) => (isOpaque && stencil === 'alpha' ? 'dark' : stencil);

/**
 * The opacity of every pixel. What one can see through in the picture stays at least as transparent as it is.
 *
 * @param {import('./picture.js').Picture} picture
 * @param {'alpha' | 'dark' | 'bright'} stencil  whether to take the opacity as it is, or what is dark or bright as opaque
 * @returns {Uint8Array}
 */
export function stencilOf(picture, stencil) {
  const { ids, colours, count, opaque } = picture;
  const opacities = new Uint8Array(count).map((_, id) => colours[id * 4 + 3]);
  const from = stencilFor(stencil, opaque);
  if (from !== 'alpha') {
    const greys = Float32Array.from({ length: count }, (_, id) => greyOf(colours[id * 4], colours[id * 4 + 1], colours[id * 4 + 2]));
    const [dark, bright] = endsOf(picture, greys);
    for (let id = 0; id < count; id++) {
      // The ends are whole numbers, but the brightness of a colour isn't.
      const level = Math.round(greys[id]);
      const brightness = level <= dark ? 0 : level >= bright ? 1 : (greys[id] - dark) / (bright - dark);
      opacities[id] = Math.round(opacities[id] * (from === 'dark' ? 1 - brightness : brightness));
    }
  }
  return Uint8Array.from(ids, (id) => opacities[id]);
}

/** Up to where a picture is as dark, and from where on it is as bright as it gets. */
function endsOf({ count, colours, amounts }, greys) {
  // What is opaque decides. A black shadow around an icon isn't its darkest part.
  const opaque = new Float64Array(256), others = new Float64Array(256); // pixels for each brightness
  for (let id = 0; id < count; id++) (colours[id * 4 + 3] === 255 ? opaque : others)[Math.round(greys[id])] += colours[id * 4 + 3] > 0 ? amounts[id] : 0;
  const levels = opaque.some((pixels) => pixels > 0) ? opaque : others;
  const first = levels.findIndex((pixels) => pixels > 0), last = levels.findLastIndex((pixels) => pixels > 0);
  if (first === last) return [0, 255]; // everything is equally bright, so there is nothing to compare it with
  const middle = Math.floor((first + last) / 2);
  const dark = mostFrequent(levels, first, middle), bright = mostFrequent(levels, middle + 1, last);
  const third = (bright - dark) / 3;
  const between = Math.max(1, mean(levels, Math.round(dark + third), Math.round(bright - third)));
  return [flatEnd(levels, dark, first, middle, between), flatEnd(levels, bright, last, middle + 1, between)];
}

/** Pixels for each brightness on average, both ends included. */
function mean(levels, from, to) {
  const part = levels.subarray(Math.max(0, Math.min(from, to)), Math.max(from, to) + 1);
  return part.reduce((sum, pixels) => sum + pixels, 0) / part.length;
}

/** The brightness around which most pixels are, and there exactly the most frequent one. */
function mostFrequent(levels, from, to) {
  let main = from, most = -1;
  for (let level = from; level <= to; level++) {
    const near = mean(levels, level - 2, level + 2);
    if (near > most) { most = near; main = level; }
  }
  for (let level = Math.max(from, main - 2); level <= Math.min(to, main + 2); level++) if (levels[level] > levels[main]) main = level;
  return main;
}

/** Where the flat area at one end of the brightness stops, or the end itself if there is none. */
function flatEnd(levels, main, end, middle, between) {
  if (mean(levels, main - 2, main + 2) < between * FLAT) return end;
  const inwards = end <= middle ? 1 : -1;
  let half = 0, beyond = 0;
  for (let level = end; level !== middle + inwards; level += inwards) {
    half += levels[level];
    if ((main - level) * inwards > BEYOND) beyond += levels[level];
  }
  if (beyond > half * FEW) return end;
  let edge = main;
  while (Math.abs(edge - main) < NOISE && edge !== middle && mean(levels, edge + inwards, edge + 4 * inwards) > between * NOISY) edge += inwards;
  return edge;
}
