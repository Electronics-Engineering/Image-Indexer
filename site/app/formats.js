/**
 * The ways to store a picture for a display: which ones a library knows, what they are called there, how much memory they
 * need, and what the image code has to do for them. The page lists them, so that everybody sees what there is to choose.
 */

import { memoryFor } from '../files/display.js';
import { lvglFormat, lvglMemory } from '../files/lvgl.js';
import { stencilFor } from '../reducer/stencil.js';
import { count, hex } from './words.js';

/**
 * @typedef {Object} Way
 * @property {import('../reducer/reduce.js').Settings['mode']} mode
 * @property {number} [colors]  most entries, if there is a palette
 * @property {1 | 2 | 4 | 8} [bits]  for each pixel, if there is a palette
 */

/** @type {Record<string, Way>} */
export const WAYS = {
  i1: { mode: 'palette', colors: 2, bits: 1 },
  i2: { mode: 'palette', colors: 4, bits: 2 },
  i4: { mode: 'palette', colors: 16, bits: 4 },
  i6: { mode: 'palette', colors: 64, bits: 8 }, // only TouchGFX makes a difference between this and the next one
  i8: { mode: 'palette', colors: 256, bits: 8 },
  l8: { mode: 'gray' },
  a8: { mode: 'opacity' },
  c16: { mode: 'rgb565' },
  c24: { mode: 'exact' },
};

/**
 * The formats that the colors of a PNG file can be limited to, each with the one that a picture with transparent parts gets
 * instead. The numbers are the bits of the channels.
 */
const DEPTHS = {
  RGB888: 'ARGB8888', RGB666: 'ARGB6666', RGB565: 'ARGB8565', RGB555: 'ARGB1555', RGB444: 'ARGB4444', RGB332: 'ARGB8332', RGB222: 'ARGB2222',
};
export const DEPTH_NAMES = Object.keys(DEPTHS);

/**
 * What the image code has to know about such a format.
 * @returns {import('../reducer/depths.js').Depth}
 */
export function bitsIn(name) {
  const [opacity, ...color] = DEPTHS[name].slice('ARGB'.length).split('').map(Number);
  return [...color, opacity];
}

/** What such a format is called for a picture, and what it can store. */
export function depthFor(name, picture) {
  const [red, green, blue, opacity] = bitsIn(name);
  const colors = `${count(2 ** (red + green + blue))} colors`;
  if (!picture?.transparent) return { name, text: `${colors} to choose from.` };
  return { name: DEPTHS[name], text: `${colors}, ${opacity === 1 ? 'but no soft edges or shadows' : `and ${2 ** opacity} steps of opacity`}.` };
}

/** What to take if a library or a display doesn't know a way. */
const INSTEAD = { i1: 'i4', i2: 'i4', i6: 'i8', l8: 'i8', a8: 'i8', c16: 'c24', c24: 'c16' };

/**
 * @typedef {Object} Chosen  the settings that matter here
 * @property {'lvgl' | 'touchgfx' | 'own'} made  who draws the picture
 * @property {'16' | '24'} depth  bits for the color of a pixel on the display
 * @property {string} way  the way that was chosen last; the library may not know it
 * @property {'source' | 'binary'} file
 * @property {boolean} swapped
 * @property {'alpha' | 'dark' | 'bright'} stencil  what a format that only stores opacities takes as opaque
 */

/**
 * @typedef {Object} Known  what has to be known about a picture
 * @property {number} width
 * @property {number} height
 * @property {boolean} transparent  whether something in it isn't opaque
 * @property {number} colors   how many different ones there are, also by their opacity
 * @property {boolean} isGray   see facts.js
 * @property {boolean} isSingle
 * @property {boolean} hasNothing
 * @property {number[]} average
 * @property {number} [entries]  how many entries the palette really has, once the picture is reduced in the chosen way
 */

/** @type {Known} as long as there is no picture */
const NOTHING = { width: 0, height: 0, transparent: false, colors: Infinity, isGray: false, isSingle: false, hasNothing: false, average: [0, 0, 0] };

const IN_A_BYTE = { 1: '8 pixels in a byte', 2: '4 pixels in a byte', 4: '2 pixels in a byte', 8: '1 byte for each pixel' };

/** What the palette holds: all colors of the picture, or the best ones. */
function aboutPalette({ colors }, picture) {
  if (picture.colors <= colors) return picture.colors === 1 ? 'The only color of this picture fits in.' : `All ${count(picture.colors)} colors of this picture fit in.`;
  if (colors === 2 && picture.transparent && picture.hasNothing) return 'One of the 2 colors is “transparent” here, so all the rest gets a single one.';
  return `The page picks the best ${colors} colors${picture.transparent ? ', each with its own opacity' : ' for this picture'}.`;
}

/** Entries of the palette. Before the picture is reduced, nobody knows how many colors become the same on a display. */
const entriesIn = ({ colors }, picture) => picture.entries ?? Math.min(colors, picture.colors);

/** What the stencil of a picture is made of. Without a picture, nothing speaks against its alpha channel. */
export const stencilIn = ({ stencil }, picture) => stencilFor(stencil, Boolean(picture) && picture.width > 0 && !picture.transparent);

/** Whether a stencil holds everything of a picture, because all of it has one color. */
const isWholeAsStencil = (picture, chosen) => picture.isSingle && picture.transparent && stencilIn(chosen, picture) === 'alpha';

const LVGL = {
  ways: ({ depth }) => ['i1', 'i2', 'i4', 'i8', 'l8', 'a8', 'c16', ...(depth === '24' ? ['c24'] : [])],
  name: ({ mode, bits }, { transparent }, { swapped }) => lvglFormat(mode, { bits, transparent, swapped }),
  memory: (way, picture, chosen) => lvglMemory(LVGL.name(way, picture, chosen), picture.width, picture.height),
  text(way, picture, chosen) {
    const { transparent } = picture;
    switch (way.mode) {
      case 'palette': return `${IN_A_BYTE[way.bits]}. ${aboutPalette(way, picture)}`;
      case 'gray': return `${transparent ? '2 bytes for each pixel, because L8 knows no transparency' : '1 byte for each pixel: its gray'}. For LVGL 9.2 or newer.`;
      case 'opacity': {
        const hasColor = isWholeAsStencil(picture, chosen) && picture.average.some((value) => value > 0);
        return `1 byte for each pixel, like a stencil. LVGL draws it in black until you set ${hasColor ? `its color, ${hex(picture.average)}` : 'a color'}.`;
      }
      case 'rgb565':
        if (transparent) return '3 bytes for each pixel: 2 for its own color, and 1 for its opacity.';
        return chosen.swapped ? '2 bytes for each pixel, the upper one first. For LVGL 9.3 or newer.' : '2 bytes for each pixel: its own color.';
      default: return transparent ? '4 bytes for each pixel, 1 of them for its opacity. Nothing gets lost.' : '3 bytes for each pixel. Nothing gets lost.';
    }
  },
};

/** TouchGFX makes its data from a PNG file, so here it is about what to choose there. */
const TOUCHGFX = {
  ways: ({ depth }) => ['i4', 'i6', 'i8', depth === '24' ? 'c24' : 'c16'],
  name({ mode, colors }, { transparent }) {
    if (mode === 'palette') return { 16: 'L8 + L4', 64: 'L8 + RLE' }[colors] ?? 'L8';
    return transparent ? 'ARGB8888' : mode === 'exact' ? 'RGB888' : 'RGB565';
  },
  memory(way, picture) {
    const { width, height, transparent } = picture;
    if (way.mode !== 'palette') return width * height * (transparent ? 4 : way.mode === 'exact' ? 3 : 2);
    const palette = 4 + entriesIn(way, picture) * (transparent ? 4 : 3);
    return Math.ceil(width * (way.colors === 16 ? 4 : 8) / 8) * height + palette;
  },
  text(way, picture) {
    const { transparent } = picture;
    if (way.mode !== 'palette') return `In TouchGFX Designer, choose the format ${TOUCHGFX.name(way, picture)} and no dithering.`;
    const packing = { 16: ' with the compression L4', 64: ' with the compression RLE. Less dithering makes it smaller' }[way.colors] ?? '';
    return `In TouchGFX Designer, choose ${transparent ? 'L8_ARGB8888' : 'L8_RGB888'}${packing}.`;
  },
};

/** The plain data: a palette with 16-bit colors, or a 16-bit color for each pixel. */
const OWN = {
  ways: () => ['i1', 'i2', 'i4', 'i8', 'c16'],
  name: ({ mode, bits }) => (mode === 'palette' ? `${bits} bit${bits > 1 ? 's' : ''}` : 'RGB565'),
  memory(way, picture, { file }) {
    const { width, height } = picture;
    if (way.mode !== 'palette') return memoryFor(16, width, height);
    return memoryFor(way.bits, width, height, file === 'binary' ? way.colors : entriesIn(way, picture)); // a binary file has all
  },
  text: (way, picture) => (way.mode === 'palette' ? `${IN_A_BYTE[way.bits]}, and a palette in RGB565. ${aboutPalette(way, { ...picture, transparent: false })}`
    : '2 bytes for each pixel: its own color in RGB565.'),
};

const MADE = { lvgl: LVGL, touchgfx: TOUCHGFX, own: OWN };

/** The way that is used: the one that was chosen, or the closest one that there is. */
export function wayOf(chosen) {
  const ways = MADE[chosen.made].ways(chosen);
  return ways.includes(chosen.way) ? chosen.way : INSTEAD[chosen.way];
}

const holdsIn = ({ mode, colors }) => ({
  palette: `${colors} colors`, gray: '256 grays', opacity: 'only opacity', rgb565: '65,536 colors', exact: 'every color',
}[mode]);

/** Whether a picture has no more colors than this way can store. */
function isEnough({ mode, colors }, picture, chosen) {
  if (mode === 'palette') return picture.colors <= colors;
  if (mode === 'gray') return picture.isGray;
  return mode === 'opacity' && isWholeAsStencil(picture, chosen);
}

/** Why a way can't work: in short for the list, and as a sentence. */
function obstacle({ mode }, name, { made, file }) {
  if (made === 'lvgl' && mode === 'gray' && file === 'binary') {
    return ['only as a C file', `LVGL can’t draw ${name} from a binary file. Choose the C file below.`];
  }
  return null;
}

/**
 * @typedef {Object} Row  one way in the list
 * @property {string} way
 * @property {string} name    as the library calls it
 * @property {string} holds   how many colors it can store, or why it can't be chosen
 * @property {number} memory  bytes that the picture needs like this, or 0 if there is none
 * @property {boolean} isLess  whether a library may still make it smaller
 * @property {string} text    what it means
 * @property {boolean} isPossible
 */

/** One way for a picture. */
function rowFor(key, chosen, known) {
  const made = MADE[chosen.made], way = WAYS[key];
  const picture = key === wayOf(chosen) ? known : { ...known, entries: undefined };
  const name = made.name(way, picture, chosen);
  const problem = obstacle(way, name, chosen);
  return {
    way: key,
    name,
    holds: problem?.[0] ?? `${holdsIn(way)}${isEnough(way, picture, chosen) ? ', enough' : ''}`,
    memory: picture.width > 0 ? made.memory(way, picture, chosen) : 0,
    isLess: key === 'i6',
    text: problem?.[1] ?? made.text(way, picture, chosen),
    isPossible: !problem,
  };
}

/**
 * Everything that can be chosen for a picture.
 * @param {Chosen} chosen
 * @param {Known | null} picture
 * @returns {Row[]}
 */
export function rowsFor(chosen, picture) {
  return MADE[chosen.made].ways(chosen).map((key) => rowFor(key, chosen, picture ?? NOTHING));
}

/** The way that is used for a picture. */
export const chosenFor = (chosen, picture) => rowFor(wayOf(chosen), chosen, picture ?? NOTHING);
