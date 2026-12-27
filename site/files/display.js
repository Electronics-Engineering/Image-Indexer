/**
 * Pictures for microcontrollers with a display: the plain bytes, or a header file in C.
 *
 * A picture is either in RGB565, two bytes for each pixel, or it has a palette in RGB565 and only a few bits for each
 * pixel.
 */

import { RGB565, levelsFor, pack } from '../reducer/depths.js';
import { bitsFor, packed } from './png-writer.js';

/**
 * @typedef {Object} DisplayOptions
 * @property {1 | 2 | 4 | 8} [bits]  for each pixel, if the picture has a palette. The fewest that are enough if not given
 * @property {boolean} [swapped]  exchange the two bytes of each colour, as most displays on an SPI bus expect them
 * @property {string} [rounding]  how the display fills up its 16 bits; the same as when the picture was reduced
 */

const swap = (value) => ((value & 0xff) << 8) | (value >> 8);

/** The bits for each pixel of a picture with a palette. */
export function bitsOf({ count }, { bits = bitsFor(count) } = {}) {
  if (count > 1 << bits) throw new RangeError(`${count} colours don't fit into ${bits} bits`);
  return bits;
}

/** The colours of a palette in RGB565. */
function paletteValues({ colours, count }, { swapped = false, rounding = 'replicate' } = {}) {
  const levels = levelsFor(RGB565, rounding);
  const values = Uint16Array.from({ length: count }, (_, entry) => pack(levels, colours, entry * 4));
  return swapped ? values.map(swap) : values;
}

/** The colour of every pixel in RGB565. */
export function pixelValues(reduced, options = {}) {
  if (reduced.mode === 'rgb565') return options.swapped ? reduced.stored.map(swap) : reduced.stored;
  const palette = paletteValues(reduced, options);
  return Uint16Array.from(reduced.stored, (entry) => palette[entry]);
}

/** 16-bit numbers as bytes, the lower one first, whatever the computer does. */
export function littleEndian(values) {
  const bytes = new Uint8Array(values.length * 2);
  for (let i = 0; i < values.length; i++) {
    bytes[i * 2] = values[i] & 0xff;
    bytes[i * 2 + 1] = values[i] >> 8;
  }
  return bytes;
}

/** One array after the other. */
export function joined(...arrays) {
  const bytes = new Uint8Array(arrays.reduce((sum, { length }) => sum + length, 0));
  arrays.reduce((at, array) => { bytes.set(array, at); return at + array.length; }, 0);
  return bytes;
}

/**
 * Only the bytes. With a palette, all colours that the bits can tell apart come first, unused ones as 0, and then the
 * pixels. Every row begins with a new byte.
 *
 * @param {import('../reducer/reduce.js').Reduced} reduced
 * @param {DisplayOptions} [options]
 * @returns {Uint8Array}
 */
export function binaryFrom(reduced, options) {
  if (reduced.mode === 'rgb565') return littleEndian(pixelValues(reduced, options));
  const bits = bitsOf(reduced, options);
  const palette = new Uint16Array(1 << bits);
  palette.set(paletteValues(reduced, options));
  return joined(littleEndian(palette), packed(reduced.stored, reduced.width, reduced.height, bits));
}

/** Bytes that a picture needs in the memory of a microcontroller: its pixels, and two for each colour of a palette. */
export function memoryFor(bits, width, height, colours = 0) {
  return Math.ceil(width * bits / 8) * height + 2 * colours;
}

const PIXELS_IN_BYTE = { 1: 'Eight pixels', 2: 'Four pixels', 4: 'Two pixels', 8: 'One pixel' };

/**
 * A header file in C with everything that is needed to draw the picture.
 *
 * @param {import('../reducer/reduce.js').Reduced} reduced
 * @param {string} variable  how its names begin, see variableFor()
 * @param {DisplayOptions} [options]
 * @returns {string}
 */
export function headerFrom(reduced, variable, options = {}) {
  const { width, height, count } = reduced;
  const macro = variable.toUpperCase();
  const order = options.swapped ? ', with the two bytes exchanged for the SPI bus' : '';
  const direct = reduced.mode === 'rgb565';
  const bits = direct ? 16 : bitsOf(reduced, options);
  const stride = Math.ceil(width * bits / 8);
  const defines = [
    ['WIDTH', width, 'columns'],
    ['HEIGHT', height, 'rows'],
    ...(direct ? [] : [
      ['COLOURS', count, 'entries of the palette'],
      ['BITS', bits, 'for each pixel'],
      ['STRIDE', stride, 'bytes from one row to the next'],
    ]),
  ];
  const longest = Math.max(...defines.map(([key]) => key.length));
  const digits = Math.max(...defines.map(([, value]) => String(value).length));
  const arrays = direct ? [
    `/** @brief Pixels from the top left, row by row. Red is in the upper 5 bits, then 6 bits of green and 5 of blue${order}. */`,
    `static const uint16_t ${variable}_pixels[${width * height}] = {`,
    numbers(pixelValues(reduced, options), 4, 12),
    '};',
  ] : [
    `/** @brief Colours of the palette in RGB565: 5 bits of red, 6 of green and 5 of blue${order}. */`,
    `static const uint16_t ${variable}_palette[${count}] = {`,
    numbers(paletteValues(reduced, options), 4, 12),
    '};',
    '',
    bits === 8 ? '/** @brief The entry of every pixel from the top left, row by row. */'
      : `/** @brief The entries of all pixels. ${PIXELS_IN_BYTE[bits]} are in each byte, the left one in the upper bits. Every row begins with a new byte. */`,
    `static const uint8_t ${variable}_pixels[${stride * height}] = {`,
    numbers(packed(reduced.stored, width, height, bits), 2, 16),
    '};',
  ];
  return [
    '/**',
    ` * @file ${variable}.h`,
    ` * @brief Picture of ${width} x ${height} pixels, ${memoryFor(bits, width, height, direct ? 0 : count)} bytes. Made with Image Reducer.`,
    ' */',
    `#ifndef ${macro}_H`,
    `#define ${macro}_H`,
    '',
    '#include <stdint.h>',
    '',
    ...defines.map(([key, value, meaning]) => `#define ${macro}_${key.padEnd(longest)} ${`${value}U`.padEnd(digits + 1)}  // ${meaning}`),
    '',
    ...arrays,
    '',
    `#endif  // ${macro}_H`,
    '',
  ].join('\n');
}

/** Numbers in hexadecimal, so many in each line. */
export function numbers(values, digits, each) {
  const words = Array.from({ length: digits === 2 ? 256 : 0 }, (_, i) => `0x${i.toString(16).toUpperCase().padStart(2, '0')}`);
  const word = digits === 2 ? (value) => words[value] : (value) => `0x${value.toString(16).toUpperCase().padStart(4, '0')}`;
  const lines = [];
  for (let start = 0; start < values.length; start += each) {
    let line = '   ';
    for (let i = start; i < Math.min(values.length, start + each); i++) line += ` ${word(values[i])},`;
    lines.push(line);
  }
  return lines.join('\n');
}
