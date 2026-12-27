/**
 * Pictures for LVGL 9, the graphics library for microcontrollers: a file in C, or a binary one that is loaded while the
 * program runs. The format is the one of LVGL's own converter, scripts/LVGLImage.py.
 */

import { packed } from './png-writer.js';
import { bitsOf, joined, littleEndian, numbers, pixelValues } from './display.js';

const MAGIC = 0x19;

/**
 * The formats that a picture can get: their numbers in lv_color_format_t, and the bits for each pixel. LVGL can draw L8
 * and AL88 since version 9.2, and it has RGB565_SWAPPED since 9.3.
 */
const FORMATS = {
  L8: [0x06, 8],
  I1: [0x07, 1],
  I2: [0x08, 2],
  I4: [0x09, 4],
  I8: [0x0a, 8],
  A8: [0x0e, 8],
  RGB888: [0x0f, 24],
  ARGB8888: [0x10, 32],
  RGB565: [0x12, 16],
  RGB565A8: [0x14, 24],
  AL88: [0x15, 16],
  RGB565_SWAPPED: [0x1b, 16],
};

/**
 * What LVGL calls the format of a reduced picture.
 *
 * @param {import('../reducer/reduce.js').Settings['mode']} mode  how it was reduced
 * @param {Object} about
 * @param {number} [about.bits]  for each pixel, if it has a palette: 1, 2, 4 or 8
 * @param {boolean} [about.transparent]  whether something in it isn't opaque
 * @param {boolean} [about.swapped]  whether the two bytes of 16-bit colours are exchanged
 */
export function lvglFormat(mode, { bits, transparent = false, swapped = false }) {
  switch (mode) {
    case 'palette': return `I${bits}`;
    case 'grey': return transparent ? 'AL88' : 'L8';
    case 'opacity': return 'A8';
    case 'rgb565': return transparent ? 'RGB565A8' : swapped ? 'RGB565_SWAPPED' : 'RGB565'; // no swapped one with opacity
    default: return transparent ? 'ARGB8888' : 'RGB888';
  }
}

/** Bytes in a row. In RGB565A8, the opacities follow after all the colours. */
const strideOf = (format, width) => Math.ceil(width * (format === 'RGB565A8' ? 16 : FORMATS[format][1]) / 8);

/** Bytes that a picture in one of the formats needs in the memory, with its palette. */
export function lvglMemory(format, width, height) {
  const [, bits] = FORMATS[format];
  return Math.ceil(width * bits / 8) * height + (format.startsWith('I') ? 4 << bits : 0);
}

/**
 * @typedef {Object} LvglOptions
 * @property {1 | 2 | 4 | 8} [bits]  for each pixel, if the picture has a palette. The fewest that are enough if not given
 * @property {boolean} [swapped]     see display.js
 * @property {string} [rounding]     see display.js
 */

/** The format of a picture, and its bytes as LVGL wants them. */
function content(reduced, options = {}) {
  const { mode, width, height, stored, colours, count, opacity } = reduced;
  const bits = mode === 'palette' ? bitsOf(reduced, options) : 0;
  const transparent = opacity !== null || colours.some((value, i) => i % 4 === 3 && value < 255);
  const format = lvglFormat(mode, { bits, transparent, swapped: options.swapped });
  const stride = strideOf(format, width);
  if (width > 65535 || height > 65535 || stride > 65535) { // the header has 16 bits for each of them
    throw new RangeError(`LVGL pictures can have at most 65535 pixels each way, and 65535 bytes in a row. In ${format}, a row of this one has ${stride}.`);
  }

  /** Some of the bytes of each pixel's colour, one pixel after the other: 0 is red, 1 green, 2 blue and 3 the opacity. */
  const channels = (...order) => {
    const bytes = new Uint8Array(stored.length * order.length);
    for (let p = 0, at = 0; p < stored.length; p++) for (const c of order) bytes[at++] = colours[stored[p] * 4 + c];
    return bytes;
  };

  switch (format) {
    case 'I1': case 'I2': case 'I4': case 'I8': {
      // The palette always has as many entries as the bits can tell apart: blue, green, red and opacity.
      const palette = new Uint8Array(4 << bits);
      for (let o = 0; o < count * 4; o += 4) palette.set([colours[o + 2], colours[o + 1], colours[o], colours[o + 3]], o);
      return { format, stride, data: joined(palette, packed(stored, width, height, bits)) };
    }
    case 'L8': // the green channel of a grey is its brightness, also as a 16-bit display shows it, see grey.js
      return { format, stride, data: channels(1) };
    case 'AL88': {
      const greys = channels(1);
      const data = new Uint8Array(greys.length * 2);
      for (let p = 0; p < greys.length; p++) {
        data[p * 2] = greys[p];
        data[p * 2 + 1] = opacity[p];
      }
      return { format, stride, data };
    }
    case 'A8':
      return { format, stride, data: channels(3) };
    case 'RGB888':
      return { format, stride, data: channels(2, 1, 0) };
    case 'ARGB8888':
      return { format, stride, data: channels(2, 1, 0, 3) };
    default: {
      const values = littleEndian(pixelValues(reduced, { ...options, swapped: format === 'RGB565_SWAPPED' }));
      return { format, stride, data: joined(values, opacity ?? []) };
    }
  }
}

/**
 * @param {import('../reducer/reduce.js').Reduced} reduced
 * @param {LvglOptions} [options]
 * @returns {Uint8Array}
 */
export function lvglBinaryFrom(reduced, options) {
  const { format, stride, data } = content(reduced, options);
  const header = new Uint8Array(12); // the flags and the last two bytes stay 0
  const view = new DataView(header.buffer);
  header[0] = MAGIC;
  header[1] = FORMATS[format][0];
  view.setUint16(4, reduced.width, true);
  view.setUint16(6, reduced.height, true);
  view.setUint16(8, stride, true);
  return joined(header, data);
}

/** Projects have LVGL in different folders. */
const INCLUDE = `#ifdef __has_include
#if __has_include("lvgl.h") && !defined(LV_LVGL_H_INCLUDE_SIMPLE)
#define LV_LVGL_H_INCLUDE_SIMPLE
#endif
#endif

#ifdef LV_LVGL_H_INCLUDE_SIMPLE
#include "lvgl.h"
#else
#include "lvgl/lvgl.h"
#endif`;

/**
 * A header that declares several pictures at once, so that a program only has to include this one.
 *
 * @param {{ variable: string, about: string }[]} pictures  the names in C, and a few words for the reader
 * @param {string} name  of the file, without its ending
 */
export function lvglHeaderFrom(pictures, name) {
  const guard = `${name.toUpperCase()}_H`;
  const longest = Math.max(...pictures.map(({ variable }) => variable.length));
  return `/**
 * @file ${name}.h
 * @brief ${pictures.length === 1 ? 'The picture' : `All ${pictures.length} pictures`} for LVGL 9. Made with Image Reducer.
 */
#ifndef ${guard}
#define ${guard}

${INCLUDE}

#ifdef __cplusplus
extern "C" {
#endif

${pictures.map(({ variable, about }) => `LV_IMAGE_DECLARE(${variable});${' '.repeat(longest - variable.length)} /* ${about} */`).join('\n')}

#ifdef __cplusplus
}
#endif

#endif /* ${guard} */
`;
}

/** How a program gives a colour to a picture that only has opacities: the one that it had, or white as an example. */
function colourHint({ ownColour = [255, 255, 255] }) {
  const colour = ownColour.map((value) => value.toString(16).toUpperCase().padStart(2, '0')).join('');
  return `
 *        It only has opacities, like a stencil. LVGL draws it in black until you set a colour:
 *        lv_obj_set_style_image_recolor(image, lv_color_hex(0x${colour}), 0);`;
}

/**
 * @param {import('../reducer/reduce.js').Reduced} reduced
 * @param {string} variable  its name in C, see variableFor()
 * @param {LvglOptions} [options]
 * @returns {string}
 */
export function lvglSourceFrom(reduced, variable, options) {
  const { format, stride, data } = content(reduced, options);
  return `/**
 * @file ${variable}.c
 * @brief Picture of ${reduced.width} x ${reduced.height} pixels for LVGL 9 in the format ${format}, ${data.length} bytes. Made with Image Reducer.
 *        Declare it with LV_IMAGE_DECLARE(${variable}); and show it with lv_image_set_src(image, &${variable});${format === 'A8' ? colourHint(reduced) : ''}
 */
${INCLUDE}

#ifndef LV_ATTRIBUTE_MEM_ALIGN
#define LV_ATTRIBUTE_MEM_ALIGN
#endif

#ifndef LV_ATTRIBUTE_LARGE_CONST
#define LV_ATTRIBUTE_LARGE_CONST
#endif

static const LV_ATTRIBUTE_MEM_ALIGN LV_ATTRIBUTE_LARGE_CONST uint8_t ${variable}_map[] = {
${numbers(data, 2, 16)}
};

const lv_image_dsc_t ${variable} = {
    .header = {
        .magic = LV_IMAGE_HEADER_MAGIC,
        .cf = LV_COLOR_FORMAT_${format},
        .flags = 0,
        .w = ${reduced.width},
        .h = ${reduced.height},
        .stride = ${stride},
        .reserved_2 = 0,
    },
    .data_size = sizeof(${variable}_map),
    .data = ${variable}_map,
};
`;
}
