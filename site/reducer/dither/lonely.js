/**
 * Takes lonely dots away. A few dots that are far from each other don't hide a step, they only catch the eye. So a dot has
 * to have others of its kind close to it, or the pixel gets the entry that looks most like it after all. Only in the middle
 * of a rough area, such as grass in a photo, nobody sees them.
 */

/** A dot can be seen on its own if its entry is further away than this from the nearest one. Black and white are 255 apart. */
const VISIBLE = 16;
/** So many others have to be around it, at most AROUND pixels away in each direction. */
const COMPANY = 3;
const AROUND = 2;
/** An area is rough if there is a larger step than this between neighbours in the picture, of 255. */
const ROUGH = 16;

/**
 * @param {import('../picture.js').Picture} picture
 * @param {import('../palette/build.js').Palette} palette
 * @param {Uint8Array} stored  the entry of every pixel, changed in place
 * @returns {Generator<number, void>}
 */
export function* removeLonely({ width, height, ids, shown }, { count, points, nearestOf, isCoarse }, stored) {
  if (isCoarse) return; // even single dots are needed there, or dark areas would be plain black
  const isVisible = new Uint8Array(count * count);
  for (let one = 0; one < count; one++) {
    for (let two = 0; two < count; two++) {
      let squared = 0;
      for (let c = 0; c < 4; c++) squared += (points[one * 4 + c] - points[two * 4 + c]) ** 2;
      isVisible[one * count + two] = squared > VISIBLE * VISIBLE ? 1 : 0;
    }
  }
  const isStep = (p, q) => {
    const a = ids[p] * 4, b = ids[q] * 4;
    for (let c = 0; c < 4; c++) if (Math.abs(shown[a + c] - shown[b + c]) > ROUGH) return true;
    return false;
  };
  const isRough = (p, x, y) => (x > 0 && isStep(p, p - 1)) || (x + 1 < width && isStep(p, p + 1))
    || (y > 0 && isStep(p, p - width)) || (y + 1 < height && isStep(p, p + width));
  for (let y = 0, p = 0; y < height; y++) {
    const top = Math.max(0, y - AROUND), bottom = Math.min(height - 1, y + AROUND);
    for (let x = 0; x < width; x++, p++) {
      const entry = stored[p], nearest = nearestOf[ids[p]];
      if (entry === nearest || isVisible[nearest * count + entry] === 0 || isRough(p, x, y)) continue;
      const left = Math.max(0, x - AROUND), right = Math.min(width - 1, x + AROUND);
      let company = -1; // itself doesn't count
      for (let v = top; v <= bottom; v++) for (let u = left; u <= right; u++) if (stored[v * width + u] === entry) company++;
      if (company < COMPANY) stored[p] = nearest;
    }
    if ((y & 63) === 63) yield y / height;
  }
}
