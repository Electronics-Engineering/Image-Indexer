/**
 * The coordinates in which colours are compared.
 *
 * Every colour becomes a point with four coordinates, and the straight distance between two points says how different
 * the two colours look. The fourth coordinate is the opacity.
 *
 * A half-transparent colour looks different on every background. So two colours are compared on black and on white, and
 * both differences count the same. For a channel `c` with the opacity `a`, the mean of the two squared differences is
 * exactly the squared distance between the points (a * (c - 127.5), 127.5 * a). Opaque colours keep their plain
 * distance that way, and all fully transparent ones are the same point.
 *
 * Points can't be averaged, because it is light that adds up. So every space also says which three amounts of light its
 * coordinates are made of. For OkLab, they are what the three kinds of cones in the eye take in. Whatever mixes pixels
 * adds up those amounts, and compares afterwards.
 */

import { toLight, toValue } from './light.js';

/** Half of the way from black to white, which is 255 in every space. */
const MIDDLE = 127.5;

/**
 * @typedef {Object} Space
 * @property {string} name
 * @property {number} weight  the fourth coordinate of an opaque colour
 * @property {(r: number, g: number, b: number, a: number, out: Float64Array | Float32Array, at: number) => void} point
 *   From a colour to its point. Channels run from 0 to 255 and don't have to be whole, the opacity runs from 0 to 1.
 * @property {(c0: number, c1: number, c2: number, out: Float64Array) => void} channels
 *   From the first three coordinates, already without opacity, back to channels from 0 to 255.
 * @property {number[]} amounts
 *   Nine numbers that make three amounts of red, green and blue light. All of them are 0 for black and 1 for white.
 * @property {number[]} light  nine numbers for the way back
 * @property {(a0: number, a1: number, a2: number, out: Float64Array) => void} pointOfAmounts
 *   The point of an opaque colour from its three amounts. They can be less than nothing or more than white: no screen
 *   can show that, but dithering has to know it.
 * @property {(amount: number) => number} slope  how much further the point moves with a little more of an amount
 * @property {number[]} counts
 *   How such little moves add up to a squared distance: the factors of the three squares, then of the products of the
 *   first and the second one, the first and the third, and the second and the third.
 */

/* ---- OkLab ---- */

const ROOT_STEPS = 4096;
const ROOTS = new Float64Array(ROOT_STEPS + 2).map((_, i) => Math.cbrt(i / ROOT_STEPS));
const SMALL = 256; // the root is steep near zero, so values below 1/256 have a table of their own
const SMALL_ROOTS = new Float64Array(ROOT_STEPS + 2).map((_, i) => Math.cbrt(i / ROOT_STEPS / SMALL));

/** Cube root. For numbers from 0 to 1 four times as fast as Math.cbrt, and off by less than 0.00004. */
function cubeRoot(value) {
  if (!(value >= 0 && value <= 1)) return Math.cbrt(value);
  let table = ROOTS;
  let place = value * ROOT_STEPS;
  if (value < 1 / SMALL) {
    table = SMALL_ROOTS;
    place *= SMALL;
  }
  const step = place | 0;
  return table[step] + (table[step + 1] - table[step]) * (place - step);
}

/**
 * Black on a screen isn't quite dark: some light shines through it, and it reflects the room. So this share of white is
 * added to everything. Without it, the darkest colours would count as very different, although nobody can tell them
 * apart, and a palette would waste its entries on them.
 */
const GLARE = 0.005;
/** With that, the root of black isn't 0 any more. So black gets its place back, and white is 255 away from it again. */
const BLACK = Math.cbrt(GLARE);
const RANGE = 255 / (Math.cbrt(1 + GLARE) - BLACK);
const START = RANGE * BLACK + MIDDLE;

/** Lightness, green to red and blue to yellow, each made of the cube roots of the three amounts. */
const [LIGHTNESS, GREEN_RED, BLUE_YELLOW] = [
  [0.2104542553, 0.7936177850, -0.0040720468],
  [1.9779984951, -2.4285922050, 0.4505937099],
  [0.0259040371, 0.7827717662, -0.8086757660],
];
/** In fine grain, the eye sees colours less well than light and dark. So their squares count less. */
const COLOUR_IN_GRAIN = 0.5;

/** OkLab by Björn Ottosson, on a real screen: distances are close to what people see. */
const oklab = {
  name: 'oklab',
  weight: MIDDLE,
  point(r, g, b, a, out, at) {
    const red = toLight(r), green = toLight(g), blue = toLight(b);
    const l = cubeRoot(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue + GLARE);
    const m = cubeRoot(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue + GLARE);
    const s = cubeRoot(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue + GLARE);
    out[at] = a * (RANGE * (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s) - START);
    out[at + 1] = a * RANGE * (1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s);
    out[at + 2] = a * RANGE * (0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s);
    out[at + 3] = a * MIDDLE;
  },
  channels(c0, c1, c2, out) {
    const lightness = (c0 + START) / RANGE, greenRed = c1 / RANGE, blueYellow = c2 / RANGE;
    const l = (lightness + 0.3963377774 * greenRed + 0.2158037573 * blueYellow) ** 3 - GLARE;
    const m = (lightness - 0.1055613458 * greenRed - 0.0638541728 * blueYellow) ** 3 - GLARE;
    const s = (lightness - 0.0894841775 * greenRed - 1.2914855480 * blueYellow) ** 3 - GLARE;
    out[0] = toValue(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
    out[1] = toValue(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
    out[2] = toValue(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
  },
  amounts: [
    0.4122214708, 0.5363325363, 0.0514459929,
    0.2119034982, 0.6806995451, 0.1073969566,
    0.0883024619, 0.2817188376, 0.6299787005,
  ],
  light: [
    4.0767416621, -3.3077115913, 0.2309699292,
    -1.2684380046, 2.6097574011, -0.3413193965,
    -0.0041960863, -0.7034186147, 1.7076147010,
  ],
  pointOfAmounts(a0, a1, a2, out) {
    const l = cubeRoot(a0 + GLARE), m = cubeRoot(a1 + GLARE), s = cubeRoot(a2 + GLARE);
    out[0] = RANGE * (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s) - START;
    out[1] = RANGE * (1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s);
    out[2] = RANGE * (0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s);
    out[3] = MIDDLE;
  },
  slope: (amount) => RANGE / 3 / cubeRoot(amount + GLARE) ** 2,
  counts: [[0, 0], [1, 1], [2, 2], [0, 1], [0, 2], [1, 2]].map(([i, j]) => (i === j ? 1 : 2)
    * (LIGHTNESS[i] * LIGHTNESS[j] + COLOUR_IN_GRAIN * (GREEN_RED[i] * GREEN_RED[j] + BLUE_YELLOW[i] * BLUE_YELLOW[j]))),
};

/* ---- red, green and blue ---- */

const PLAIN = { amounts: [1, 0, 0, 0, 1, 0, 0, 0, 1], light: [1, 0, 0, 0, 1, 0, 0, 0, 1], counts: [1, 1, 1, 0, 0, 0] };

/** Like toValue(), and beyond black and white it goes on as steeply as it is there. */
const toAnyValue = (light) => (light < 0 ? light * 255 * 12.92 : light > 1 ? 255 + (light - 1) * WHITE_SLOPE : toValue(light));
const WHITE_SLOPE = 255 * 1.055 / 2.4;

/** The stored numbers themselves. Gives the smallest error in numbers, though not for the eye. */
const srgb = {
  ...PLAIN,
  name: 'srgb',
  weight: MIDDLE * Math.sqrt(3), // white differs from black in three channels here
  point(r, g, b, a, out, at) {
    out[at] = a * (r - MIDDLE);
    out[at + 1] = a * (g - MIDDLE);
    out[at + 2] = a * (b - MIDDLE);
    out[at + 3] = a * srgb.weight;
  },
  channels(c0, c1, c2, out) {
    out[0] = c0 + MIDDLE;
    out[1] = c1 + MIDDLE;
    out[2] = c2 + MIDDLE;
  },
  pointOfAmounts(a0, a1, a2, out) {
    srgb.point(toAnyValue(a0), toAnyValue(a1), toAnyValue(a2), 1, out, 0);
  },
  slope: (amount) => (amount <= 0.0031308 ? 255 * 12.92 : WHITE_SLOPE * amount ** (1 / 2.4 - 1)),
};

/** Amounts of light, for LED walls and other displays without a curve. */
const linear = {
  ...PLAIN,
  name: 'linear',
  weight: srgb.weight,
  point(r, g, b, a, out, at) {
    srgb.point(255 * toLight(r), 255 * toLight(g), 255 * toLight(b), a, out, at);
  },
  channels(c0, c1, c2, out) {
    out[0] = toValue((c0 + MIDDLE) / 255);
    out[1] = toValue((c1 + MIDDLE) / 255);
    out[2] = toValue((c2 + MIDDLE) / 255);
  },
  pointOfAmounts(a0, a1, a2, out) {
    srgb.point(255 * a0, 255 * a1, 255 * a2, 1, out, 0);
  },
  slope: () => 255,
};

/** @type {Record<string, Space>} */
export const SPACES = { oklab, srgb, linear };

/* ---- between colours, points and amounts ---- */

const byte = (value) => Math.max(0, Math.min(255, Math.round(value))) || 0; // 0 as well without a number
const scratch = new Float64Array(3);

/**
 * The colour of a point, rounded to bytes.
 * @param {Space} space
 * @param {ArrayLike<number>} points
 * @param {number} from  index of the first coordinate
 * @param {Uint8Array} out  receives red, green, blue and opacity
 * @param {number} at
 */
export function colourOf(space, points, from, out, at) {
  const opacity = points[from + 3] / space.weight;
  const alpha = byte(opacity * 255);
  if (alpha === 0) {
    out.fill(0, at, at + 4);
    return;
  }
  space.channels(points[from] / opacity, points[from + 1] / opacity, points[from + 2] / opacity, scratch);
  out[at] = byte(scratch[0]);
  out[at + 1] = byte(scratch[1]);
  out[at + 2] = byte(scratch[2]);
  out[at + 3] = alpha;
}

/**
 * The three amounts of light that every colour gives. The opacity doesn't matter here: only opaque pixels are dithered.
 *
 * @param {Space} space
 * @param {Uint8Array} colours  red, green, blue and opacity of each
 * @returns {Float32Array} three numbers for each colour
 */
export function amountsOf({ amounts }, colours) {
  const result = new Float32Array(colours.length / 4 * 3);
  for (let o = 0, t = 0; o < colours.length; o += 4, t += 3) {
    const red = toLight(colours[o]), green = toLight(colours[o + 1]), blue = toLight(colours[o + 2]);
    result[t] = amounts[0] * red + amounts[1] * green + amounts[2] * blue;
    result[t + 1] = amounts[3] * red + amounts[4] * green + amounts[5] * blue;
    result[t + 2] = amounts[6] * red + amounts[7] * green + amounts[8] * blue;
  }
  return result;
}
