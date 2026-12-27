import test from 'node:test';
import assert from 'node:assert/strict';

import { DEPTH_NAMES, WAYS, bitsIn, chosenFor, depthFor, rowsFor, stencilIn, wayOf } from '../site/app/formats.js';
import { binaryFrom, headerFrom } from '../site/files/display.js';
import { lvglBinaryFrom, lvglSourceFrom } from '../site/files/lvgl.js';
import { pngFrom } from '../site/files/png-writer.js';
import { factsOf } from '../site/reducer/facts.js';
import { RGB565, RGB888, levelsFor } from '../site/reducer/depths.js';
import { finish, pictureFrom } from '../site/reducer/picture.js';
import { reduce } from '../site/reducer/reduce.js';
import { logo, painted, photo, scopeScreen } from './pictures.js';

const START = { made: 'lvgl', depth: '16', way: 'i8', file: 'source', swapped: false, stencil: 'alpha' };
const pictureOf = ({ rgba, width, height }) => finish(pictureFrom(rgba, width, height));
/** What the page knows about a picture. */
const known = (picture) => ({ width: picture.width, height: picture.height, transparent: !picture.opaque, colours: picture.count, ...factsOf(picture) });
const names = (chosen, picture) => rowsFor({ ...START, ...chosen }, picture && known(pictureOf(picture))).map(({ name }) => name).join(' ');

test('every library lists its own formats by their names', () => {
  assert.equal(names({}, photo(20, 10)), 'I1 I2 I4 I8 L8 A8 RGB565');
  assert.equal(names({ depth: '24' }, photo(20, 10)), 'I1 I2 I4 I8 L8 A8 RGB565 RGB888');
  assert.equal(names({}, logo(20)), 'I1 I2 I4 I8 AL88 A8 RGB565A8');
  assert.equal(names({ depth: '24' }, logo(20)), 'I1 I2 I4 I8 AL88 A8 RGB565A8 ARGB8888');
  assert.equal(names({ swapped: true }, photo(20, 10)), 'I1 I2 I4 I8 L8 A8 RGB565_SWAPPED');
  assert.equal(names({ made: 'touchgfx' }, photo(20, 10)), 'L8 + L4 L8 + RLE L8 RGB565');
  assert.equal(names({ made: 'touchgfx', depth: '24' }, logo(20)), 'L8 + L4 L8 + RLE L8 ARGB8888');
  assert.equal(names({ made: 'own' }, photo(20, 10)), '1 bit 2 bits 4 bits 8 bits RGB565');
  assert.equal(names({}, null), 'I1 I2 I4 I8 L8 A8 RGB565', 'also before there is a picture');
});

test('a way that a library doesn’t know becomes the closest one, and comes back with the library', () => {
  const chosen = { ...START, way: 'a8' };
  assert.equal(wayOf(chosen), 'a8');
  assert.equal(wayOf({ ...chosen, made: 'touchgfx' }), 'i8');
  for (const made of ['lvgl', 'touchgfx', 'own']) {
    for (const depth of ['16', '24']) {
      for (const way of Object.keys(WAYS)) {
        const now = { ...START, made, depth, way };
        assert.ok(rowsFor(now, null).some((row) => row.way === wayOf(now)), JSON.stringify(now));
      }
    }
  }
});

test('the list says the name and the memory that the file then really has', () => {
  for (const source of [photo(33, 21), logo(27), scopeScreen(50, 31)]) {
    const picture = pictureOf(source);
    for (const depth of ['16', '24']) {
      for (const swapped of [false, true]) {
        for (const row of rowsFor({ ...START, depth, swapped }, known(picture))) {
          const { mode, colours = 256, bits } = WAYS[row.way];
          const result = finish(reduce(picture, { mode, colours, depth: depth === '16' ? RGB565 : RGB888, isQuick: true }));
          assert.equal(lvglBinaryFrom(result, { bits, swapped }).length - 12, row.memory, row.name);
          assert.match(lvglSourceFrom(result, 'x', { bits, swapped }), new RegExp(`LV_COLOR_FORMAT_${row.name},`));
        }
      }
    }
    if (!picture.opaque) continue;
    for (const file of ['source', 'binary']) {
      for (const row of rowsFor({ ...START, made: 'own', file }, known(picture))) {
        const { mode, colours = 256, bits } = WAYS[row.way];
        const result = finish(reduce(picture, { mode, colours, depth: RGB565, isQuick: true }));
        const chosen = { ...START, made: 'own', file, way: row.way };
        const { memory } = chosenFor(chosen, { ...known(picture), entries: result.count });
        if (file === 'binary') assert.equal(binaryFrom(result, { bits }).length, memory, row.name);
        else assert.ok(headerFrom(result, 'x', { bits }).includes(`pixels, ${memory} bytes.`), `${row.name}: ${memory}`);
        assert.ok(row.memory >= memory && row.memory - memory < 512, 'before that, the list is close');
        const others = rowsFor(chosen, { ...known(picture), entries: result.count }).filter(({ way }) => way !== row.way);
        assert.ok(others.every((other) => other.memory === rowsFor({ ...START, made: 'own', file }, known(picture)).find(({ way }) => way === other.way).memory));
      }
    }
  }
});

test('the list tells which formats lose nothing', () => {
  const enough = (picture) => rowsFor(START, known(pictureOf(picture))).filter(({ holds }) => holds.endsWith(', enough')).map(({ name }) => name).join(' ');
  assert.equal(enough(scopeScreen()), 'I2 I4 I8', 'it has four colours');
  assert.equal(enough(photo()), '');
  assert.equal(enough(painted(20, 20, (x, y) => [x * 12, x * 12, x * 12])), 'I8 L8');
  assert.equal(enough(painted(40, 40, (x, y) => [200, 0, 0, Math.min(255, x + y)])), 'I8 A8');
});

test('what can’t work can’t be chosen, and the list says why', () => {
  const row = (name, chosen, picture) => rowsFor({ ...START, ...chosen }, known(pictureOf(picture))).find((one) => one.name === name);
  assert.equal(row('L8', {}, photo()).isPossible, true);
  assert.equal(row('L8', { file: 'binary' }, photo()).isPossible, false, 'LVGL only reads it from a C file');
  assert.match(row('AL88', { file: 'binary' }, logo()).text, /can’t draw AL88 from a binary file/);
  assert.ok(rowsFor(START, null).every(({ isPossible }) => isPossible), 'without a picture, nothing is ruled out');
});

test('a stencil works for every picture, and the page says what it is made of', () => {
  const sign = painted(40, 40, (x, y) => [200, 0, 0, Math.min(255, x + y)]);
  const row = (stencil, picture) => rowsFor({ ...START, stencil }, known(pictureOf(picture))).find(({ name }) => name === 'A8');
  for (const picture of [logo(), sign, photo()]) {
    for (const stencil of ['alpha', 'dark', 'bright']) {
      const { isPossible, text, holds } = row(stencil, picture);
      const isWhole = picture === sign && stencil === 'alpha';
      assert.equal(isPossible, true);
      assert.ok(text.endsWith(isWhole ? 'black until you set its colour, #C80000.' : 'black until you set a colour.'), text);
      assert.equal(holds, isWhole ? 'only opacity, enough' : 'only opacity');
    }
  }
  const made = (stencil, picture) => stencilIn({ stencil }, picture && known(pictureOf(picture)));
  assert.deepEqual([made('alpha', logo()), made('alpha', photo()), made('bright', photo()), made('alpha', null)], ['alpha', 'dark', 'bright', 'alpha']);
});

test('every format is explained in at most two lines', () => {
  for (const made of ['lvgl', 'touchgfx', 'own']) {
    for (const depth of ['16', '24']) {
      for (const file of ['source', 'binary']) {
        for (const picture of [photo(9, 9), logo(30), scopeScreen(), null]) {
          for (const swapped of [false, true]) {
            for (const { way, text } of rowsFor({ ...START, made, depth, file, swapped }, picture && known(pictureOf(picture)))) {
              assert.ok(text.length > 20 && text.length <= 104, `${made} ${way}: ${text.length} letters: ${text}`);
              assert.doesNotMatch(text, /undefined|NaN|Infinity/);
            }
          }
        }
      }
    }
  }
  assert.equal(chosenFor(START, known(pictureOf(scopeScreen()))).text, '1 byte for each pixel. All 4 colours of this picture fit in.');
  assert.match(chosenFor({ ...START, way: 'i1' }, known(pictureOf(logo(30)))).text, /One of the 2 colours is “transparent”/);
  assert.match(chosenFor({ ...START, way: 'i1' }, known(pictureOf(photo(9, 9)))).text, /picks the best 2 colours/);
});

test('the formats for a PNG file follow the picture', () => {
  const names = (picture) => DEPTH_NAMES.map((name) => depthFor(name, picture).name).join(' ');
  const icon = known(pictureOf(logo(30))), scenery = known(pictureOf(photo(9, 9)));
  assert.equal(names(scenery), 'RGB888 RGB666 RGB565 RGB555 RGB444 RGB332 RGB222');
  assert.equal(names(null), names(scenery), 'before there is a picture');
  assert.equal(names(icon), 'ARGB8888 ARGB6666 ARGB8565 ARGB1555 ARGB4444 ARGB8332 ARGB2222');
  assert.deepEqual(DEPTH_NAMES.map((name) => bitsIn(name).join('')), ['8888', '6666', '5658', '5551', '4444', '3328', '2222'], 'red, green, blue, opacity');
  assert.equal(depthFor('RGB565', scenery).text, '65,536 colours to choose from.');
  assert.equal(depthFor('RGB565', icon).text, '65,536 colours, and 256 steps of opacity.');
  assert.equal(depthFor('RGB555', icon).text, '32,768 colours, but no soft edges or shadows.');
  for (const name of DEPTH_NAMES) for (const picture of [icon, scenery]) assert.ok(depthFor(name, picture).text.length <= 53, 'it fits into one line');
});

test('a program that makes the chosen format out of the PNG file loses nothing', () => {
  // Such programs leave out the lower bits. Afterwards, a display or a graphics chip repeats the upper ones.
  for (const source of [photo(60, 40), logo(40)]) {
    for (const name of DEPTH_NAMES) {
      const depth = bitsIn(name);
      const file = pngFrom(finish(reduce(pictureOf(source), { colours: 64, depth, isQuick: true })));
      const { PLTE: colours, tRNS: opacities = [] } = chunksOf(file);
      const again = (value, bits) => levelsFor([bits, bits, bits, bits]).values[0][value >> (8 - bits)];
      colours.forEach((value, i) => assert.equal(again(value, depth[i % 3]), value, `${name}: colour ${value}`));
      opacities.forEach((value) => assert.equal(again(value, depth[3]), value, `${name}: opacity ${value}`));
    }
  }
});

/** The contents of a PNG file by the names of its chunks. */
function chunksOf(file) {
  const view = new DataView(file.buffer, file.byteOffset), chunks = {};
  for (let at = 8; at < file.length;) {
    const length = view.getUint32(at);
    chunks[String.fromCharCode(...file.subarray(at + 4, at + 8))] = file.subarray(at + 8, at + 8 + length);
    at += length + 12;
  }
  return chunks;
}
