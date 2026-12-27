import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { finish, pictureFrom } from '../site/reducer/picture.js';
import { pixelsOf, reduce } from '../site/reducer/reduce.js';
import { RGB565, ROUNDINGS, levelsFor } from '../site/reducer/depths.js';
import { binaryFrom, headerFrom, pixelValues } from '../site/files/display.js';
import { lvglBinaryFrom, lvglFormat, lvglHeaderFrom, lvglMemory, lvglSourceFrom } from '../site/files/lvgl.js';
import { greyRamp, logo, painted, photo } from './pictures.js';

/** Reduced without looking for the best palette, which only matters where a test asks for it. */
const reduced = ({ rgba, width, height }, settings) => finish(reduce(finish(pictureFrom(rgba, width, height)), { isQuick: true, ...settings }));

/** What a display shows for 16-bit values. */
function shownBy({ values }, list) {
  return Array.from(list, (value) => [values[0][value >> 11], values[1][(value >> 5) & 63], values[2][value & 31], 255]).flat();
}

test('16-bit pixels are the colours of the picture, with every rounding and byte order', () => {
  for (const rounding of Object.keys(ROUNDINGS)) {
    for (const settings of [{ mode: 'rgb565', rounding }, { colours: 32, depth: RGB565, rounding }]) {
      const result = reduced(photo(40, 30), settings);
      const values = pixelValues(result, { rounding });
      assert.deepEqual(shownBy(levelsFor(RGB565, rounding), values), [...pixelsOf(result)]);
      const swapped = pixelValues(result, { rounding, swapped: true });
      assert.ok(swapped.every((value, i) => value === (((values[i] & 255) << 8) | (values[i] >> 8))));
    }
  }
});

/** Reads the plain binary file of a picture with a palette the way firmware would. */
function readIndexed(bytes, width, height, bits, sizeOfColour, colourAt) {
  const start = sizeOfColour << bits, stride = Math.ceil(width * bits / 8);
  assert.equal(bytes.length, start + stride * height);
  const pixels = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const byte = bytes[start + y * stride + ((x * bits) >> 3)];
      const entry = (byte >> (8 - bits - ((x * bits) & 7))) & ((1 << bits) - 1);
      pixels.push(...colourAt(bytes.subarray(entry * sizeOfColour, (entry + 1) * sizeOfColour)));
    }
  }
  return pixels;
}

test('the binary file has the palette first, then rows that begin with a new byte', () => {
  const levels = levelsFor(RGB565, 'replicate');
  for (const [colours, bits] of [[2, 1], [3, 2], [11, 4], [200, 8]]) {
    const result = reduced(photo(37, 11), { colours, depth: RGB565 });
    for (const swapped of [false, true]) {
      const pixels = readIndexed(binaryFrom(result, { swapped }), 37, 11, bits, 2,
        ([a, b]) => shownBy(levels, [swapped ? (a << 8) | b : (b << 8) | a]));
      assert.deepEqual(pixels, [...pixelsOf(result)]);
    }
  }
  const direct = binaryFrom(reduced(photo(5, 3), { mode: 'rgb565' }));
  assert.equal(direct.length, 5 * 3 * 2);
});

test('LVGL files have the header and the bytes that LVGL 9 expects', () => {
  const head = (bytes) => {
    const view = new DataView(bytes.buffer);
    return [bytes[0], bytes[1], ...[2, 4, 6, 8, 10].map((at) => view.getUint16(at, true))];
  };
  const opaque = lvglBinaryFrom(reduced(photo(21, 13), { mode: 'rgb565' }));
  assert.deepEqual(head(opaque), [0x19, 0x12, 0, 21, 13, 42, 0]);
  assert.equal(opaque.length, 12 + 42 * 13);
  assert.equal(lvglBinaryFrom(reduced(photo(21, 13), { mode: 'rgb565' }), { swapped: true })[1], 0x1b);

  const icon = reduced(logo(24), { mode: 'rgb565' });
  const soft = lvglBinaryFrom(icon, { swapped: true });
  assert.deepEqual(head(soft), [0x19, 0x14, 0, 24, 24, 48, 0], 'with opacity there is only one byte order');
  assert.deepEqual([...soft.subarray(12 + 48 * 24)], [...logo(24).rgba.filter((_, i) => i % 4 === 3)], 'opacities at the end');

  for (const [colours, format, bits] of [[2, 0x07, 1], [4, 0x08, 2], [16, 0x09, 4], [100, 0x0a, 8]]) {
    const result = reduced(logo(25), { colours });
    const bytes = lvglBinaryFrom(result);
    assert.deepEqual(head(bytes), [0x19, format, 0, 25, 25, Math.ceil(25 * bits / 8), 0]);
    const pixels = readIndexed(bytes.subarray(12), 25, 25, bits, 4, ([b, g, r, a]) => [r, g, b, a]);
    assert.deepEqual(pixels, [...pixelsOf(result)]);
  }
  const wide = (width, height, opacity) => reduced(painted(width, height, () => [1, 2, 3, opacity]), { mode: 'exact' });
  assert.throws(() => lvglBinaryFrom(wide(1, 70000, 255)), /65535 pixels/);
  assert.throws(() => lvglBinaryFrom(wide(16384, 1, 100)), /65535 bytes in a row/, 'four bytes for each pixel');
  assert.deepEqual(head(lvglBinaryFrom(wide(16384, 1, 255))).slice(-2), [49152, 0], 'three bytes for each pixel fit');
});

test('LVGL pictures without a palette have the bytes of each pixel in the order that LVGL expects', () => {
  const pixelsIn = (file, bytes) => Array.from({ length: (file.length - 12) / bytes }, (_, p) => [...file.subarray(12 + p * bytes, 12 + (p + 1) * bytes)]);
  const colours = (result) => { const pixels = pixelsOf(result); return Array.from({ length: pixels.length / 4 }, (_, p) => [...pixels.subarray(p * 4, p * 4 + 4)]); };
  const soft = logo(24), plain = photo(24, 24);
  for (const [picture, settings, number, bytes, back] of [
    [plain, { mode: 'grey' }, 0x06, 1, ([grey]) => [grey, grey, grey, 255]],
    [soft, { mode: 'grey' }, 0x15, 2, ([grey, opacity]) => (opacity ? [grey, grey, grey, opacity] : null)],
    [plain, { mode: 'exact' }, 0x0f, 3, ([b, g, r]) => [r, g, b, 255]],
    [soft, { mode: 'exact' }, 0x10, 4, ([b, g, r, a]) => [r, g, b, a]],
  ]) {
    const result = reduced(picture, settings);
    const file = lvglBinaryFrom(result);
    const view = new DataView(file.buffer);
    assert.deepEqual([file[1], view.getUint16(8, true)], [number, 24 * bytes]);
    const expected = colours(result);
    pixelsIn(file, bytes).map(back).forEach((pixel, p) => { if (pixel) assert.deepEqual(pixel, expected[p]); else assert.equal(expected[p][3], 0); });
  }
  const only = lvglBinaryFrom(reduced(soft, { mode: 'opacity' }));
  assert.equal(only[1], 0x0e);
  assert.deepEqual([...only.subarray(12)], [...soft.rgba.filter((_, i) => i % 4 === 3)]);

  const onDisplay = reduced(greyRamp(60, 8), { mode: 'grey', depth: RGB565 });
  const { values } = levelsFor(RGB565, 'replicate');
  const drawn = [...lvglBinaryFrom(onDisplay).subarray(12)].map((v) => [values[0][v >> 3], values[1][v >> 2], values[2][v >> 3], 255]);
  assert.deepEqual(drawn, colours(onDisplay), 'a 16-bit display shows what the page has shown');
});

test('a picture gets the format that was chosen for it, also if a smaller one would do', () => {
  const four = reduced(photo(31, 9), { colours: 4, depth: RGB565 });
  for (const [bits, number] of [[2, 0x08], [4, 0x09], [8, 0x0a]]) {
    const file = lvglBinaryFrom(four, { bits });
    assert.equal(file[1], number);
    assert.equal(file.length - 12, lvglMemory(`I${bits}`, 31, 9));
    assert.deepEqual(readIndexed(file.subarray(12), 31, 9, bits, 4, ([b, g, r, a]) => [r, g, b, a]), [...pixelsOf(four)]);
    const levels = levelsFor(RGB565, 'replicate');
    assert.deepEqual(readIndexed(binaryFrom(four, { bits }), 31, 9, bits, 2, ([a, b]) => shownBy(levels, [(b << 8) | a])), [...pixelsOf(four)]);
    assert.match(headerFrom(four, 'four', { bits }), new RegExp(`FOUR_BITS +${bits}U`));
  }
  for (const write of [lvglBinaryFrom, binaryFrom]) assert.throws(() => write(four, { bits: 1 }), /4 colours don't fit into 1 bits/);
});

test('the name and the memory of an LVGL format are known before the file is written', () => {
  for (const [picture, transparent] of [[photo(33, 7), false], [logo(23), true]]) {
    for (const settings of [{ colours: 2 }, { colours: 16 }, { mode: 'grey' }, { mode: 'opacity' }, { mode: 'rgb565' }, { mode: 'exact' }]) {
      for (const swapped of [false, true]) {
        const result = reduced(picture, settings);
        const format = lvglFormat(result.mode, { bits: settings.colours === 2 ? 1 : 4, transparent, swapped });
        const file = lvglBinaryFrom(result, { swapped });
        assert.equal(file.length - 12, lvglMemory(format, result.width, result.height), format);
        assert.match(lvglSourceFrom(result, 'x', { swapped }), new RegExp(`\\.cf = LV_COLOR_FORMAT_${format},`));
      }
    }
  }
  const hint = (picture) => lvglSourceFrom(reduced(picture, { mode: 'opacity' }), 'x').match(/lv_obj_set_style_image_recolor\(image, lv_color_hex\((0x[\dA-F]{6})\), 0\);/)[1];
  assert.equal(hint(painted(9, 9, (x) => [4, 106, 69, x * 30])), '0x046A45', 'the colour that it had');
  assert.equal(hint(logo(20)), '0xFFFFFF', 'it had several, so this is an example');
});

const compiler = ['cc', 'gcc', 'clang'].find((name) => spawnSync(name, ['--version']).status === 0);

test('C files compile without a warning, and firmware reads the right pixels from them', { skip: !compiler && 'no C compiler here' }, () => {
  const folder = mkdtempSync(join(tmpdir(), 'image-reducer-'));
  try {
    // Only what the files need of LVGL 9
    writeFileSync(join(folder, 'lvgl.h'), `#include <stdint.h>
#define LV_IMAGE_HEADER_MAGIC (0x19)
enum { LV_COLOR_FORMAT_L8 = 0x06, LV_COLOR_FORMAT_I2 = 0x08, LV_COLOR_FORMAT_A8 = 0x0e, LV_COLOR_FORMAT_RGB565 = 0x12, LV_COLOR_FORMAT_RGB565A8 = 0x14 };
typedef struct { uint32_t magic: 8; uint32_t cf: 8; uint32_t flags: 16; uint32_t w: 16; uint32_t h: 16; uint32_t stride: 16; uint32_t reserved_2: 16; } lv_image_header_t;
typedef struct { lv_image_header_t header; uint32_t data_size; const uint8_t * data; const void * reserved; } lv_image_dsc_t;
#define LV_IMAGE_DECLARE(var_name) extern const lv_image_dsc_t var_name
`);
    const run = (name, source, ...others) => {
      writeFileSync(join(folder, `${name}.c`), source);
      const program = join(folder, name);
      execFileSync(compiler, ['-std=c11', '-Wall', '-Wextra', '-Wpedantic', '-Werror', '-Wno-missing-field-initializers',
        '-I', folder, '-o', program, ...[name, ...others].map((file) => join(folder, `${file}.c`))]);
      return execFileSync(program, { maxBuffer: 1 << 26 });
    };
    const direct = reduced(photo(33, 17), { mode: 'rgb565' });
    writeFileSync(join(folder, 'full.h'), headerFrom(direct, 'full'));
    const values = run('direct', `#include <stdio.h>
#include "full.h"
int main(void) { for (unsigned i = 0; i < FULL_WIDTH * FULL_HEIGHT; i++) printf("%u ", (unsigned)full_pixels[i]); return 0; }
`).toString().trim().split(' ').map(Number);
    assert.deepEqual(values, [...direct.stored]);

    const small = reduced(photo(33, 17), { colours: 13, depth: RGB565 });
    writeFileSync(join(folder, 'small.h'), headerFrom(small, 'small'));
    const entries = run('indexed', `#include <stdio.h>
#include "small.h"
int main(void) {
    for (unsigned y = 0; y < SMALL_HEIGHT; y++) for (unsigned x = 0; x < SMALL_WIDTH; x++) {
        unsigned byte = small_pixels[y * SMALL_STRIDE + x * SMALL_BITS / 8U];
        printf("%u ", (unsigned)small_palette[(byte >> (8U - SMALL_BITS - x * SMALL_BITS % 8U)) & ((1U << SMALL_BITS) - 1U)]);
    }
    return 0;
}
`).toString().trim().split(' ').map(Number);
    assert.deepEqual(entries, [...pixelValues(small)]);

    for (const [picture, settings] of [
      [photo(33, 17), { mode: 'rgb565' }], [logo(20), { mode: 'rgb565' }], [logo(21), { colours: 4 }],
      [photo(30, 9), { mode: 'grey', depth: RGB565 }], [logo(19), { mode: 'opacity' }],
    ]) {
      const result = reduced(picture, settings);
      writeFileSync(join(folder, 'my_icon.c'), lvglSourceFrom(result, 'my_icon'));
      const bytes = run('show', `#include <stdio.h>
#include "lvgl.h"
extern const lv_image_dsc_t my_icon;
int main(void) { fwrite(&my_icon.header, 1, sizeof my_icon.header, stdout); fwrite(my_icon.data, 1, my_icon.data_size, stdout); return 0; }
`, 'my_icon');
      assert.deepEqual(new Uint8Array(bytes), lvglBinaryFrom(result), 'the same as the binary file');
    }

    // One header for several pictures, included twice
    const pictures = [['one', photo(33, 17)], ['another_one', logo(20)]];
    for (const [name, picture] of pictures) writeFileSync(join(folder, `${name}.c`), lvglSourceFrom(reduced(picture, { colours: 4 }), name));
    writeFileSync(join(folder, 'images.h'), lvglHeaderFrom(pictures.map(([variable]) => ({ variable, about: 'I2' })), 'images'));
    assert.equal(run('several', `#include <stdio.h>
#include "images.h"
#include "images.h"
int main(void) { printf("%u %u", (unsigned)one.header.w, (unsigned)another_one.header.w); return 0; }
`, 'one', 'another_one').toString(), '33 20');
  } finally {
    rmSync(folder, { recursive: true });
  }
});
