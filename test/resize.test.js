import test from 'node:test';
import assert from 'node:assert/strict';

import { finish } from '../site/reducer/picture.js';
import { PARTS, resize, sizeFor } from '../site/reducer/resize.js';
import { logo, painted, photo } from './pictures.js';

const resized = ({ rgba, width, height }, to) => finish(resize(rgba, width, height, to));
const whole = ({ width, height }, w, h) => ({ width: w, height: h, area: { x: 0, y: 0, width, height } });
const light = (value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);

test('a picture fits into a box without being enlarged, or covers it', () => {
  assert.deepEqual(sizeFor(4000, 3000, 800, 480, 'inside'), { width: 640, height: 480, area: { x: 0, y: 0, width: 4000, height: 3000 } });
  assert.deepEqual(sizeFor(100, 50, 800, 480, 'inside'), { width: 100, height: 50, area: { x: 0, y: 0, width: 100, height: 50 } });
  assert.deepEqual(sizeFor(4000, 3000, 240, 240, 'cover'), { width: 240, height: 240, area: { x: 500, y: 0, width: 3000, height: 3000 } });
  assert.deepEqual(sizeFor(100, 50, 200, 200, 'cover').area, { x: 25, y: 0, width: 50, height: 50 });
  assert.equal(sizeFor(5000, 2, 100, 100, 'inside').height, 1, 'never nothing');
});

test('the same size gives the same pixels', () => {
  const picture = photo(50, 40);
  assert.deepEqual(resized(picture, whole(picture, 50, 40)), picture.rgba);
});

test('an even area stays even, up and down', () => {
  const picture = painted(70, 50, () => [200, 30, 77, 128]);
  for (const [w, h] of [[20, 11], [1, 1], [130, 90], [70, 3]]) {
    const pixels = resized(picture, whole(picture, w, h));
    for (let o = 0; o < pixels.length; o += 4) assert.deepEqual([...pixels.subarray(o, o + 4)], [200, 30, 77, 128]);
  }
});

test('thin bright lines keep their light', () => {
  const lines = painted(400, 400, (x) => (x % 4 === 0 ? [255, 255, 255] : [0, 0, 0]));
  const pixels = resized(lines, whole(lines, 50, 50));
  const middle = pixels[(25 * 50 + 25) * 4];
  assert.ok(Math.abs(light(middle) - 0.25) < 0.02, `a quarter of the light became ${light(middle).toFixed(3)}`);
});

test('no rims appear along edges: only colours between the old ones', () => {
  const line = painted(400, 300, (x) => (x > 190 && x < 210 ? [255, 224, 0] : [30, 40, 50]));
  for (const [w, h] of [[133, 100], [57, 43], [900, 675]]) {
    const pixels = resized(line, whole(line, w, h));
    for (let o = 0; o < pixels.length; o += 4) {
      assert.ok(pixels[o] >= 30 && pixels[o + 1] >= 40 && pixels[o + 2] <= 50, `${pixels.subarray(o, o + 3)}`);
    }
    assert.deepEqual([...pixels.subarray(0, 3)], [30, 40, 50], 'the ground stays as it is');
  }
});

test('soft edges on nothing get no dark rim', () => {
  const picture = logo(200);
  const pixels = resized(picture, whole(picture, 40, 40));
  for (let o = 0; o < pixels.length; o += 4) {
    if (pixels[o + 3] < 16) continue;
    assert.ok(pixels[o] > 215, `red is ${pixels[o]} where the opacity is ${pixels[o + 3]}`);
  }
  assert.deepEqual([...pixels.subarray(0, 4)], [0, 0, 0, 0]);
});

test('only the wanted part is used', () => {
  const picture = painted(300, 100, (x) => (x < 100 ? [255, 0, 0] : x < 200 ? [0, 255, 0] : [0, 0, 255]));
  const pixels = resized(picture, sizeFor(300, 100, 20, 20, 'cover'));
  const middle = pixels.subarray((10 * 20 + 10) * 4, (10 * 20 + 10) * 4 + 3);
  assert.deepEqual([...middle], [0, 255, 0]);
});

test('the fractions say exactly what the rounding took away', () => {
  const { rgba, width, height } = photo(120, 90);
  const to = { width: 60, height: 45, area: { x: 0, y: 0, width, height } };
  const fractions = new Int8Array(60 * 45 * 3);
  const small = finish(resize(rgba, width, height, to, fractions));
  assert.deepEqual(small, finish(resize(rgba, width, height, to)), 'the picture is the same');
  assert.ok(fractions.some((part) => part > PARTS / 4) && fractions.some((part) => part < -PARTS / 4));
  assert.ok(fractions.every((part) => Math.abs(part) <= PARTS / 2));
  const even = painted(40, 40, (x) => (x % 2 ? [101, 101, 101] : [100, 100, 100]));
  const half = new Int8Array(20 * 20 * 3);
  const grey = finish(resize(even.rgba, 40, 40, { width: 20, height: 20, area: { x: 0, y: 0, width: 40, height: 40 } }, half));
  const middle = (10 * 20 + 10);
  assert.ok(Math.abs(grey[middle * 4] + half[middle * 3] / PARTS - 100.5) < 0.05, 'between 100 and 101');
});
