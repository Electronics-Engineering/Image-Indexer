import test from 'node:test';
import assert from 'node:assert/strict';

import { factsOf } from '../site/reducer/facts.js';
import { greyOf, greysOn } from '../site/reducer/grey.js';
import { toLight, toValue } from '../site/reducer/light.js';
import { finish, pictureFrom } from '../site/reducer/picture.js';
import { pixelsOf, reduce } from '../site/reducer/reduce.js';
import { RGB565, ROUNDINGS, canStore, levelsFor } from '../site/reducer/depths.js';
import { SPACES } from '../site/reducer/spaces.js';
import { button, chance, greyRamp, logo, painted, photo } from './pictures.js';

const pictureOf = ({ rgba, width, height }) => finish(pictureFrom(rgba, width, height));
const reduced = (picture, settings) => finish(reduce(pictureOf(picture), { isQuick: true, ...settings }));

/** A sign in one colour with soft edges, as icons often are. */
const sign = (colour = [4, 106, 69], size = 48) => painted(size, size, (x, y) => {
  const opacity = Math.max(0, Math.min(1, size * 0.4 - Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2)));
  return opacity === 0 ? [0, 0, 0, 0] : [...colour, Math.round(opacity * 255)];
});

test('a grey stays what it is, and a colour gets the closest grey for the eye', () => {
  for (let value = 0; value < 256; value++) assert.equal(Math.round(greyOf(value, value, value)), value);
  const { whole } = chance(8);
  const one = new Float64Array(4), other = new Float64Array(4);
  for (let i = 0; i < 300; i++) {
    const colour = [whole(0, 255), whole(0, 255), whole(0, 255)];
    SPACES.oklab.point(...colour, 1, one, 0);
    let closest = -1, least = Infinity;
    for (let value = 0; value < 256; value++) {
      SPACES.oklab.point(value, value, value, 1, other, 0);
      const distance = Math.hypot(one[0] - other[0], one[1] - other[1], one[2] - other[2]);
      if (distance < least) { least = distance; closest = value; }
    }
    assert.ok(Math.abs(greyOf(...colour) - closest) < 0.6, `${colour}: ${greyOf(...colour).toFixed(2)}, closest is ${closest}`);
  }
});

test('with 24 bits, a grey picture stays exactly as it is, also where it is half-transparent', () => {
  const soft = painted(90, 30, (x, y) => [y * 8, y * 8, y * 8, Math.min(255, x * 3)]);
  for (const picture of [greyRamp(), soft]) {
    const result = reduced(picture, { mode: 'grey' });
    assert.equal(result.difference.none, true);
    assert.equal(result.isBest, true);
    assert.equal(result.opacity === null, picture !== soft);
  }
});

test('every colour becomes the grey of its lightness, and nothing else changes', () => {
  for (const picture of [photo(60, 40), button(40)]) {
    const pixels = pixelsOf(reduced(picture, { mode: 'grey' }));
    for (let o = 0; o < pixels.length; o += 4) {
      assert.equal(pixels[o + 3], picture.rgba[o + 3]);
      if (pixels[o + 3] === 0) continue;
      const grey = Math.round(greyOf(...picture.rgba.subarray(o, o + 3)));
      assert.deepEqual([...pixels.subarray(o, o + 3)], [grey, grey, grey]);
    }
  }
});

test('a 16-bit display has 64 greys, and the green of each has the upper six bits of what is stored', () => {
  for (const rounding of Object.keys(ROUNDINGS)) {
    const levels = levelsFor(RGB565, rounding);
    const greys = greysOn(levels);
    assert.equal(new Set(greys.map(String)).size, 64);
    greys.forEach((grey, level) => {
      // This is what LVGL makes of a grey on the way to a 16-bit display
      const stored = grey[1];
      assert.equal(stored >> 2, level);
      assert.deepEqual(grey, [levels.values[0][stored >> 3], levels.values[1][stored >> 2], levels.values[2][stored >> 3]]);
    });
  }
});

test('on a 16-bit display, dithering hides the steps between the greys and keeps the brightness', () => {
  const ramp = greyRamp(400, 48);
  const light = (pixels, left, right, c) => {
    let sum = 0;
    for (let y = 0; y < 48; y++) for (let x = left; x < right; x++) sum += toLight(pixels[(y * 400 + x) * 4 + c]);
    return toValue(sum / 48 / (right - left));
  };
  const off = (result) => { // how far narrow stripes are from the original
    const pixels = pixelsOf(result);
    let sum = 0;
    for (let left = 0; left < 400; left += 8) for (let c = 0; c < 3; c++) sum += Math.abs(light(pixels, left, left + 8, c) - light(ramp.rgba, left, left + 8, c));
    return sum / 150;
  };
  const plain = off(reduced(ramp, { mode: 'grey', depth: RGB565, dither: 'none' }));
  for (const dither of ['floyd-steinberg', 'riemersma', 'ordered']) {
    const result = reduced(ramp, { mode: 'grey', depth: RGB565, dither });
    const pixels = pixelsOf(result);
    const levels = levelsFor(RGB565, 'replicate');
    for (let o = 0; o < pixels.length; o += 4) assert.ok(canStore(levels, pixels, o));
    assert.ok(result.count <= 64);
    assert.ok(off(result) < plain * 0.8, `${dither}: ${off(result).toFixed(2)}, without dithering ${plain.toFixed(2)}`);
    for (const c of [0, 1, 2]) assert.ok(Math.abs(light(pixels, 0, 400, c) - light(ramp.rgba, 0, 400, c)) < 1, dither);
  }
});

test('a stencil keeps every opacity and is black, as LVGL draws it', () => {
  for (const picture of [sign(), logo(40)]) {
    const result = reduced(picture, { mode: 'opacity' });
    assert.equal(result.isBest, true);
    const pixels = pixelsOf(result);
    for (let o = 0; o < pixels.length; o += 4) assert.deepEqual([...pixels.subarray(o, o + 4)], [0, 0, 0, picture.rgba[o + 3]]);
  }
  assert.equal(reduced(sign([0, 0, 0]), { mode: 'opacity' }).difference.none, true, 'a black sign stays what it is');
  assert.deepEqual(reduced(sign([4, 106, 69]), { mode: 'opacity' }).ownColour, [4, 106, 69], 'a program can give it back');
  assert.equal(reduced(logo(40), { mode: 'opacity' }).ownColour, undefined, 'it had several');

  // Some displays have no pure black.
  const levels = levelsFor(RGB565, 'high');
  const shown = pixelsOf(reduced(sign(), { mode: 'opacity', depth: RGB565, rounding: 'high' }));
  for (let o = 0; o < shown.length; o += 4) assert.ok(shown[o + 3] === 0 || canStore(levels, shown, o));
});

test('a stencil of nothing at all stays nothing', () => {
  const nothing = reduced(painted(5, 5, () => [9, 9, 9, 0]), { mode: 'opacity' });
  assert.deepEqual([...nothing.colours], [0, 0, 0, 0]);
});

test('the average colour is the one of all light together', () => {
  const half = painted(20, 20, (x) => (x < 10 ? [255, 0, 0, 255] : [0, 0, 255, 128]));
  const [red, green, blue] = factsOf(pictureOf(half)).average;
  assert.ok(Math.abs(red - toValue(2 / 3)) < 2 && green === 0 && Math.abs(blue - toValue(1 / 3)) < 2, 'twice as much red can be seen');
});

test('the facts tell which formats lose nothing', () => {
  const facts = (picture) => { const { isGrey, isSingle } = factsOf(pictureOf(picture)); return [isGrey, isSingle]; };
  assert.deepEqual(facts(greyRamp()), [true, false]);
  assert.deepEqual(facts(sign()), [false, true]);
  assert.deepEqual(facts(sign([80, 80, 80])), [true, true]);
  assert.deepEqual(facts(logo()), [false, false]);
  assert.deepEqual(facts(photo(30, 30)), [false, false]);
  assert.deepEqual(factsOf(pictureOf(sign())).average, [4, 106, 69]);
  assert.deepEqual([sign(), logo(), greyRamp(), photo(30, 30)].map((source) => factsOf(pictureOf(source)).hasNothing), [true, true, false, false]);
  // Tools that make pictures smaller round the colours of nearly transparent pixels
  const rough = painted(40, 10, (x) => (x < 20 ? [100, 50, 20, 255] : [104, 47, 25, 100]));
  assert.deepEqual(facts(rough), [false, true]);
});
