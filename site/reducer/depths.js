/**
 * Colours with fewer than eight bits for each channel, as displays, graphics chips and their libraries store them.
 *
 * Before such a colour is shown, its channels get eight bits again, and there are several ways to do that. The steps
 * between two levels aren't all the same, so no formula finds the nearest level for every way. A table with an entry for
 * each byte value does.
 */

/**
 * @typedef {number[]} Depth  the bits for red, green, blue and the opacity, 1 to 8 each
 */

/** @type {Depth} All that a PNG file can store. */
export const RGB888 = [8, 8, 8, 8];
/** @type {Depth} The colours of 16-bit displays. The opacity is stored on its own there, with all its bits. */
export const RGB565 = [5, 6, 5, 8];

/** How the missing low bits are filled when a channel gets its eight bits back. */
export const ROUNDINGS = {
  /** With its own high bits, as nearly all displays do. Black and white are exact. */
  replicate(level, bits) {
    let value = 0;
    for (let shift = 8 - bits; shift > -bits; shift -= bits) value |= shift > 0 ? level << shift : level >> -shift;
    return value;
  },
  /** With a value in the middle. The smallest error on average, but no pure black or white. */
  centered: (level, bits) => (level << (8 - bits)) | (bits === 6 ? 0b10 : ((1 << (8 - bits)) - 1) >> 1),
  /** With zeros. Everything gets a little darker, and there is no pure white. */
  truncate: (level, bits) => level << (8 - bits),
  /** With ones. Everything gets a little brighter, and there is no pure black. */
  high: (level, bits) => (level << (8 - bits)) | ((1 << (8 - bits)) - 1),
};

/**
 * @typedef {Object} Levels
 * @property {Uint8Array[]} values   for red, green, blue and the opacity: from a level to its byte value
 * @property {Uint8Array[]} nearest  for the same: from a byte value to the nearest level, the lower one if in doubt
 */

/**
 * @param {Depth} depth
 * @param {keyof typeof ROUNDINGS} [rounding]
 * @returns {Levels}
 */
export function levelsFor(depth, rounding = 'replicate') {
  if (!Object.hasOwn(ROUNDINGS, rounding)) {
    throw new RangeError(`Unknown rounding "${rounding}"; there are ${Object.keys(ROUNDINGS).join(', ')}`);
  }
  // What is opaque or can't be seen at all has to stay so, whatever a display does with its colours.
  const values = depth.map((bits, c) => new Uint8Array(1 << bits).map((_, level) => ROUNDINGS[c < 3 ? rounding : 'replicate'](level, bits)));
  return { values, nearest: values.map(nearestIn) };
}

function nearestIn(values) {
  const nearest = new Uint8Array(256);
  for (let value = 0, level = 0; value < 256; value++) {
    while (level + 1 < values.length && values[level + 1] - value < value - values[level]) level++;
    nearest[value] = level;
  }
  return nearest;
}

/** Whether a colour can be stored exactly. */
export function canStore({ values, nearest }, colours, at) {
  for (let c = 0; c < 4; c++) if (values[c][nearest[c][colours[at + c]]] !== colours[at + c]) return false;
  return true;
}

/** Move every channel of a colour to its nearest level. */
export function snap({ values, nearest }, colours, at) {
  for (let c = 0; c < 4; c++) colours[at + c] = values[c][nearest[c][colours[at + c]]];
}

/**
 * Finds a colour that can be stored and looks like a wanted one. The nearest level in every channel isn't always the best
 * choice for the eye. So the levels on both sides of the wanted value are tried in all combinations. For a few colours in a
 * hundred, one that is a step further away would be a little closer, but pictures don't get better with it.
 *
 * @param {Levels} levels
 * @param {import('./spaces.js').Space} space
 * @returns {(point: ArrayLike<number>, at: number, colour: Uint8Array) => void}  gets the wanted point, and the colour
 *   there with whole channels, which becomes the one that was found. An opaque one stays opaque.
 */
export function closestIn({ values, nearest }, space) {
  const tried = new Float64Array(4);
  const one = new Uint8Array(4), other = new Uint8Array(4); // on both sides of the wanted value
  return (point, at, colour) => {
    let open = 0; // channels with two levels to choose from
    for (let c = 0; c < 4; c++) {
      const value = colour[c], level = nearest[c][value];
      one[c] = other[c] = values[c][level];
      if (one[c] === value) continue;
      const next = one[c] < value ? level + 1 : level - 1;
      if (next < 0 || next === values[c].length) continue;
      other[c] = values[c][next];
      open |= 1 << c;
    }
    let least = Infinity, best = 0;
    for (let choice = 0; choice < 16; choice++) {
      if ((choice & ~open) !== 0) continue;
      for (let c = 0; c < 4; c++) colour[c] = choice >> c & 1 ? other[c] : one[c];
      space.point(colour[0], colour[1], colour[2], colour[3] / 255, tried, 0);
      let squared = 0;
      for (let c = 0; c < 4; c++) squared += (tried[c] - point[at + c]) ** 2;
      if (squared < least) { least = squared; best = choice; }
    }
    for (let c = 0; c < 4; c++) colour[c] = best >> c & 1 ? other[c] : one[c];
  };
}

/** The colour of every 16-bit value, four bytes each, as a display shows them. */
export function coloursOf16Bits(rounding) {
  const { values: [reds, greens, blues] } = levelsFor(RGB565, rounding);
  const colours = new Uint8Array(65536 * 4).fill(255);
  for (let value = 0, o = 0; value < 65536; value++, o += 4) {
    colours[o] = reds[value >> 11];
    colours[o + 1] = greens[(value >> 5) & 63];
    colours[o + 2] = blues[value & 31];
  }
  return colours;
}

/** The 16 bits of a colour in RGB565. Always with the same levels that it was moved to, or neighbours get mixed up. */
export function pack({ nearest }, colours, at) {
  return (nearest[0][colours[at]] << 11) | (nearest[1][colours[at + 1]] << 5) | nearest[2][colours[at + 2]];
}
