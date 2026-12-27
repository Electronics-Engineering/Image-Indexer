/** How much a reduced picture differs from the original, in numbers. */

import { SPACES } from './spaces.js';

/** So many pixels are enough for an average. Of larger pictures, only some of the rows are looked at. */
const ENOUGH = 1 << 20;

/**
 * @typedef {Object} Difference
 * @property {boolean} none    whether every single pixel is exactly the same
 * @property {number} visible  average difference for the eye from 0 to 100; below 2 hardly anybody sees it
 * @property {number} psnr     peak signal-to-noise ratio in dB, Infinity without a difference
 */

/**
 * Transparent pixels are compared on black and on white, see spaces.js.
 *
 * @param {import('./picture.js').Picture} picture
 * @param {{ stored: ArrayLike<number>, colours: Uint8Array, opacity: Uint8Array | null }} result
 * @returns {Generator<number, Difference>}
 */
export function* compare(picture, { stored, colours, opacity }) {
  const { ids, width, height } = picture;
  const none = isExact(picture, stored, colours, opacity);
  if (none) return { none, visible: 0, psnr: Infinity };
  yield 0.2;

  const { point } = SPACES.oklab;
  const one = new Float64Array(4), other = new Float64Array(4);
  const every = Math.max(1, Math.floor(width * height / ENOUGH));
  let visible = 0, squared = 0, count = 0;
  for (let y = Math.min(every >> 1, height - 1); y < height; y += every) { // at least one row
    for (let p = y * width; p < (y + 1) * width; p++) {
      const a = ids[p] * 4, b = stored[p] * 4;
      const before = picture.colours[a + 3], after = opacity ? opacity[p] : colours[b + 3];
      point(picture.colours[a], picture.colours[a + 1], picture.colours[a + 2], before / 255, one, 0);
      point(colours[b], colours[b + 1], colours[b + 2], after / 255, other, 0);
      visible += Math.hypot(one[0] - other[0], one[1] - other[1], one[2] - other[2], one[3] - other[3]);
      const clearer = before - after;
      for (let c = 0; c < 3; c++) {
        const onBlack = (picture.colours[a + c] * before - colours[b + c] * after) / 255;
        squared += (onBlack * onBlack + (onBlack - clearer) * (onBlack - clearer)) / 2;
      }
    }
    count += width;
    if (y % 64 < every) yield 0.2 + 0.8 * y / height;
  }
  return {
    none,
    visible: visible / count / 2.55,
    psnr: squared === 0 ? Infinity : 10 * Math.log10(255 * 255 * 3 * count / squared),
  };
}

function isExact(picture, stored, colours, opacity) {
  const { ids } = picture;
  const before = new Uint32Array(picture.colours.buffer, picture.colours.byteOffset, picture.count);
  const after = new Uint32Array(colours.buffer, colours.byteOffset, colours.length / 4);
  for (let p = 0; p < ids.length; p++) {
    const colour = opacity ? ((after[stored[p]] & 0xffffff) | (opacity[p] << 24)) >>> 0 : after[stored[p]];
    if (colour !== before[ids[p]] && !(colour >>> 24 === 0 && before[ids[p]] === 0)) return false;
  }
  return true;
}
