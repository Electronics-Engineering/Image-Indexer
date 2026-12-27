/** The kinds of files that a reduced picture can become. */

import { binaryFrom, headerFrom } from '../files/display.js';
import { lvglBinaryFrom, lvglSourceFrom } from '../files/lvgl.js';
import { pngFrom } from '../files/png-writer.js';

/**
 * @typedef {Object} Format
 * @property {string} ending
 * @property {string} type  for the browser
 * @property {(reduced: import('../reducer/reduce.js').Reduced, options: Object) => Uint8Array | string} write
 */

/** @type {Record<string, Format>} */
export const FORMATS = {
  png: { ending: '.png', type: 'image/png', write: (reduced, { level, resolution }) => pngFrom(reduced, { level, resolution }) },
  header: { ending: '.h', type: 'text/x-c', write: (reduced, { variable, ...options }) => headerFrom(reduced, variable, options) },
  binary: { ending: '.bin', type: 'application/octet-stream', write: binaryFrom },
  'lvgl-source': { ending: '.c', type: 'text/x-c', write: (reduced, { variable, ...options }) => lvglSourceFrom(reduced, variable, options) },
  'lvgl-binary': { ending: '.bin', type: 'application/octet-stream', write: lvglBinaryFrom },
};
