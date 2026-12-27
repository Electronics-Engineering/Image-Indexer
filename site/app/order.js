/** What somebody has chosen, in the words of the image code and of the files. Nothing in here knows the page. */

import { RGB565, RGB888 } from '../reducer/depths.js';
import { WAYS, bitsIn, wayOf } from './formats.js';

/**
 * @typedef {typeof START} Choices
 */

/** @typedef {{ width: number, height: number, fit: 'inside' | 'cover', grows: boolean }} Box  a wanted size, and whether a drawing may get larger for it */

/** Sizes that are only a limit. For all others, a drawing gets as large as it can. */
export const LIMITS = ['3840x2160', '1920x1080', '1280x720', '800x600'];

/** What is chosen when somebody comes for the first time. */
export const START = {
  kind: 'palette', colourDepth: 'RGB888', colours: 256, strength: 100, dither: 'floyd-steinberg', space: 'oklab', rounding: 'replicate', level: 'best',
  made: 'lvgl', depth: '16', way: 'i8', stencil: 'alpha', file: 'source', filled: false, ground: '#000000', swapped: false,
  size: 'original', width: 800, height: 480, fit: 'inside',
};

/** The kinds of files for a display, see outputs.js. TouchGFX makes its own ones from a PNG file. */
export const FILES = {
  lvgl: { source: 'lvgl-source', binary: 'lvgl-binary' },
  touchgfx: { source: 'png', binary: 'png' },
  own: { source: 'header', binary: 'binary' },
};

export const isForDisplay = ({ kind }) => kind === 'display';

/** What kind of file it becomes, a key of FORMATS in outputs.js. */
export const fileFor = (now) => (isForDisplay(now) ? FILES[now.made][now.file] : 'png');

/** Our own format only has 16-bit colours. */
export const isFor16Bits = ({ made, depth }) => made === 'own' || depth === '16';

/** Whether transparent parts get a colour. */
const isFilled = (now) => isForDisplay(now) && (now.made === 'own' || now.filled);

/** What the image code has to do. Only what matters is in there, or a change would start work that changes nothing. */
function steps(now) {
  const grain = { dither: now.dither, strength: now.strength / 100 };
  if (now.kind === 'exact') return { mode: 'exact' };
  if (now.kind === 'palette') return { mode: 'palette', colours: now.colours, depth: bitsIn(now.colourDepth), space: now.space, ...grain };
  const { mode, colours } = WAYS[wayOf(now)];
  const is16Bits = isFor16Bits(now);
  const depth = is16Bits ? RGB565 : RGB888;
  const rounding = is16Bits ? now.rounding : START.rounding;
  switch (mode) {
    case 'palette': return { mode, colours, depth, rounding, space: now.space, ...grain };
    case 'grey': return is16Bits ? { mode, depth, rounding, ...grain } : { mode };
    case 'opacity': return { mode, depth, rounding, stencil: now.stencil };
    case 'rgb565': return { mode, rounding, ...grain };
    default: return { mode };
  }
}

/**
 * Everything a worker needs to know, apart from the picture. Equal orders give equal files.
 * @param {Choices} now
 */
export function orderOf(now) {
  const settings = steps(now);
  const [width, height] = now.size === 'custom' ? [now.width, now.height] : now.size.split('x').map(Number);
  return {
    settings,
    box: now.size === 'original' ? null : { width, height, fit: now.fit, grows: !LIMITS.includes(now.size) },
    format: fileFor(now),
    ground: isFilled(now) ? [1, 3, 5].map((at) => parseInt(now.ground.slice(at, at + 2), 16)) : null,
    options: isForDisplay(now) ? { bits: WAYS[wayOf(now)].bits, swapped: now.swapped, rounding: settings.rounding } : { level: now.level },
  };
}
