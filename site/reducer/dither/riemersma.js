/**
 * Riemersma's dithering: the error is passed on along a path that winds through the picture and stays in one area for a
 * long time. The grain has no direction that way, while Floyd-Steinberg sometimes draws little worms.
 *
 * The path is a Hilbert curve. A single one for the whole picture would be a square as large as its longer side, and
 * a long narrow picture would mean walking through nothing most of the time. So each tile of 64 x 64 pixels has its own
 * curve. It begins and ends at the upper edge, in opposite corners, so the next tile goes on where the last one ended.
 */

const SIDE = 64;

/** How much of the error is still there at the next pixel. After 16 pixels a twentieth is left. */
const LASTS = 0.83;

/** Column and row of every step of the curve through one tile. */
const COLUMNS = new Uint8Array(SIDE * SIDE);
const ROWS = new Uint8Array(SIDE * SIDE);
for (let step = 0; step < SIDE * SIDE; step++) {
  let x = 0, y = 0;
  for (let size = 1, rest = step; size < SIDE; size *= 2, rest >>= 2) {
    const right = (rest >> 1) & 1;
    const down = (rest ^ right) & 1;
    if (down === 0) { // turn this quarter
      if (right === 1) [x, y] = [size - 1 - x, size - 1 - y];
      [x, y] = [y, x];
    }
    x += size * right;
    y += size * down;
  }
  COLUMNS[step] = x;
  ROWS[step] = y;
}

/**
 * @template {Uint8Array | Uint16Array} Output
 * @param {{ width: number, height: number }} picture
 * @param {import('./diffusion.js').EntryChooser | import('./diffusion.js').ValueChooser} chooser
 * @param {Output} output  receives what is chosen for each pixel
 * @returns {Generator<number, Output>}
 */
export function* riemersma({ width, height }, chooser, output) {
  const across = Math.ceil(width / SIDE);
  const error = new Float64Array(3);
  for (let top = 0; top < height; top += SIDE) {
    const forward = (top / SIDE) % 2 === 0; // every other row of tiles runs from right to left
    for (let i = 0; i < across; i++) {
      const left = (forward ? i : across - 1 - i) * SIDE;
      walkTile(width, height, left, top, forward, chooser, output, error);
    }
    yield Math.min(1, (top + SIDE) / height);
  }
  return output;
}

function walkTile(width, height, left, top, forward, chooser, output, error) {
  for (let step = 0; step < SIDE * SIDE; step++) {
    const x = left + (forward ? COLUMNS[step] : SIDE - 1 - COLUMNS[step]);
    const y = top + ROWS[step];
    if (x >= width || y >= height) continue;
    const p = y * width + x;
    output[p] = chooser.choose(p, error[0], error[1], error[2]);
    error[0] = error[0] * LASTS + chooser.rest0 * (1 - LASTS);
    error[1] = error[1] * LASTS + chooser.rest1 * (1 - LASTS);
    error[2] = error[2] * LASTS + chooser.rest2 * (1 - LASTS);
  }
}
