import test from 'node:test';
import assert from 'node:assert/strict';

import { finish, pictureFrom } from '../site/reducer/picture.js';
import { pixelsOf, reduce } from '../site/reducer/reduce.js';
import { stencilOf } from '../site/reducer/stencil.js';
import { chance, logo, painted, photo } from './pictures.js';

const pictureOf = ({ rgba, width, height }) => finish(pictureFrom(rgba, width, height));
const stencil = (source, from) => stencilOf(pictureOf(source), from);

/** How much of each pixel a ring covers, with soft edges as programs draw them. */
const ring = (x, y) => Math.max(0, Math.min(1, 5 - Math.abs(Math.hypot(x - 23.5, y - 23.5) - 14)));
const mixed = (symbol, ground, share) => ground.map((value, c) => Math.round(value + (symbol[c] - value) * share));
/** A ring in one colour on a ground in another one. */
const symbol = (colour, ground, more = () => 0) => painted(48, 48, (x, y) => mixed(colour, ground, ring(x, y)).map((value) => value + more()));
const WHITE = [255, 255, 255], BLACK = [0, 0, 0];

test('a black symbol on white, drawn as a stencil on white, looks exactly the same', () => {
  const source = symbol(BLACK, WHITE);
  stencil(source, 'dark').forEach((opacity, p) => assert.equal(255 - opacity, source.rgba[p * 4]));
  const other = symbol(WHITE, BLACK);
  stencil(other, 'bright').forEach((opacity, p) => assert.equal(opacity, other.rgba[p * 4]));
});

test('a symbol becomes completely opaque and its ground completely transparent, whatever their colours', () => {
  const inside = 23 * 48 + 9, outside = 0; // on the ring, and in a corner
  for (const [colour, ground, from] of [
    [[4, 106, 69], WHITE, 'dark'], [[200, 30, 40], [240, 240, 240], 'dark'], [[60, 60, 60], [250, 246, 235], 'dark'],
    [WHITE, [20, 40, 90], 'bright'], [[246, 196, 69], [30, 30, 30], 'bright'],
  ]) {
    const opacities = stencil(symbol(colour, ground), from);
    assert.equal(opacities[inside], 255, `${colour} on ${ground}`);
    assert.equal(opacities[outside], 0, `${colour} on ${ground}`);
    const opposite = stencil(symbol(colour, ground), from === 'dark' ? 'bright' : 'dark');
    assert.deepEqual([opposite[inside], opposite[outside]], [0, 255], 'the other way round, it is the ground that stays');
  }
});

test('noise, as compressed photos have it, leaves no dots around a symbol', () => {
  // It is strong inside of a symbol and close to its edges, and hardly there further away.
  const { whole } = chance(4);
  for (const [colour, ground, from] of [[[4, 106, 69], [242, 242, 240], 'dark'], [[230, 230, 230], [30, 60, 110], 'bright']]) {
    const source = symbol(colour, ground);
    for (let p = 0; p < 48 * 48; p++) {
      const size = Math.abs(Math.hypot(p % 48 - 23.5, Math.floor(p / 48) - 23.5) - 14) < 9 ? 5 : 1;
      const noise = whole(-size, size) + whole(-size, size) + whole(-size, size);
      for (let c = 0; c < 3; c++) source.rgba[p * 4 + c] = Math.max(0, Math.min(255, source.rgba[p * 4 + c] + noise));
    }
    let faint = 0, outside = 0, solid = 0, inside = 0;
    stencil(source, from).forEach((opacity, p) => {
      const share = ring(p % 48, Math.floor(p / 48));
      if (share === 0) { outside++; if (opacity > 0) faint++; }
      if (share === 1) { inside++; if (opacity === 255) solid++; }
    });
    assert.ok(faint < outside * 0.02 && solid > inside * 0.95, `${faint} of ${outside} pixels of the ground can be seen, ${solid} of ${inside} in the symbol are opaque`);
  }
});

test('without transparency, a stencil is made of the dark parts, and with it, of the opacity', () => {
  const plain = symbol(BLACK, WHITE), icon = logo(40);
  assert.deepEqual(stencil(plain, 'alpha'), stencil(plain, 'dark'));
  assert.deepEqual([...stencil(icon, 'alpha')], [...icon.rgba].filter((_, i) => i % 4 === 3));
});

test('nothing gets more opaque than it is in the picture', () => {
  const icon = logo(40);
  for (const from of ['dark', 'bright']) stencil(icon, from).forEach((opacity, p) => assert.ok(opacity <= icon.rgba[p * 4 + 3]));
  // A black symbol that is already on a transparent ground doesn't change.
  const ready = painted(48, 48, (x, y) => [0, 0, 0, Math.round(255 * ring(x, y))]);
  assert.deepEqual(stencil(ready, 'dark'), stencil(ready, 'alpha'));
});

test('a photo keeps all its steps, and a single colour counts by itself', () => {
  const opacities = stencil(photo(80, 60), 'dark');
  assert.ok(Math.min(...opacities) === 0 && Math.max(...opacities) === 255);
  const ends = opacities.filter((opacity) => opacity === 0 || opacity === 255).length;
  assert.ok(ends < opacities.length * 0.03, `${ends} of ${opacities.length} pixels are at one of the ends`);
  assert.ok(stencil(painted(5, 5, () => WHITE), 'dark').every((opacity) => opacity === 0));
  assert.ok(stencil(painted(5, 5, () => BLACK), 'dark').every((opacity) => opacity === 255));
  assert.ok(stencil(painted(5, 5, () => WHITE), 'bright').every((opacity) => opacity === 255));
});

test('the reduced picture is a stencil in black', () => {
  const source = symbol(BLACK, WHITE);
  const pixels = pixelsOf(finish(reduce(pictureOf(source), { mode: 'opacity' })));
  for (let o = 0; o < pixels.length; o += 4) assert.deepEqual([...pixels.subarray(o, o + 4)], [0, 0, 0, 255 - source.rgba[o]]);
  assert.throws(() => finish(reduce(pictureOf(source), { mode: 'opacity', stencil: 'light' })), /stencil can't be "light"/);
});
