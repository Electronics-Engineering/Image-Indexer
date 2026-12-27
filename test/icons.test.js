import test from 'node:test';
import assert from 'node:assert/strict';

import { RGB565 } from '../site/reducer/depths.js';
import { finish, pictureFrom } from '../site/reducer/picture.js';
import { pixelsOf, reduce } from '../site/reducer/reduce.js';
import { button, chance, greyRamp, painted, sun } from './pictures.js';

/* Icons with very few colours. On a small display every single pixel can be seen, so they have to be clean. */

const METHODS = ['floyd-steinberg', 'riemersma', 'ordered', 'none'];
const reduced = ({ rgba, width, height }, settings) => finish(reduce(finish(pictureFrom(rgba, width, height)), settings));

/** How much of a pixel is covered by a shape, from the distance to its edge. That is how programs draw smooth edges. */
const cover = (distance) => Math.max(0, Math.min(1, 0.5 - distance));
const mix = (one, two, share) => one.map((value, c) => Math.round(value * (1 - share) + two[c] * share));

/** A green sign with a white square and a yellow sun on it, and a soft shadow around it: like the page's own icon. */
function sign(size = 96) {
  const at = (value) => value * size / 96;
  const box = (x, y, left, top, right, bottom) => Math.max(at(left) - x, x - at(right), at(top) - y, y - at(bottom));
  const isSun = (x, y) => Math.hypot(x + 0.5 - at(32), y + 0.5 - at(32)) < at(9);
  const picture = painted(size, size, (px, py) => {
    const x = px + 0.5, y = py + 0.5;
    const board = cover(box(x, y, 14, 14, 82, 82));
    let colour = [8, 130 - Math.round(y / size * 60), 85 - Math.round(y / size * 35)];
    colour = mix(colour, [246, 196, 69], cover(Math.hypot(x - at(32), y - at(32)) - at(9)));
    colour = mix(colour, [255, 255, 255], cover(box(x, y, 40, 44, 74.5, 74.5)));
    const shadow = 0.4 * Math.max(0, 1 - Math.max(0, box(x, y, 14, 17, 82, 85)) / at(8)) ** 2;
    const opacity = board + (1 - board) * shadow;
    return opacity < 1 / 512 ? [0, 0, 0, 0] : [...colour.map((value) => Math.round(value * board / opacity)), Math.round(opacity * 255)];
  });
  return { ...picture, isSun };
}

const isLike = (pixels, o, colour, off) => Math.hypot(pixels[o] - colour[0], pixels[o + 1] - colour[1], pixels[o + 2] - colour[2]) < off;

test('there are no dots around an icon, where it is transparent or has a soft shadow', () => {
  for (const [name, picture] of Object.entries({ sign: sign(), button: button(64), 'small button': button(40) })) {
    const { rgba, width, height } = picture;
    for (const colours of [2, 3, 4, 6]) {
      for (const dither of METHODS) {
        const pixels = pixelsOf(reduced(picture, { colours, dither, depth: RGB565 }));
        const opacity = (x, y) => pixels[(y * width + x) * 4 + 3];
        for (let y = 1; y < height - 1; y++) {
          for (let x = 1; x < width - 1; x++) {
            if (rgba[(y * width + x) * 4 + 3] > 127) continue;
            const around = [];
            for (let v = y - 1; v <= y + 1; v++) for (let u = x - 1; u <= x + 1; u++) if (u !== x || v !== y) around.push(opacity(u, v));
            const isDot = around.every((other) => other < opacity(x, y) - 60);
            assert.ok(!isDot, `${name}, ${colours} colours, ${dither}: a dot at ${x}, ${y}`);
          }
        }
      }
    }
  }
});

test('a soft shadow gets steps, but no dots', () => {
  // Where the shadow gets weaker from one pixel to the next, it must not get stronger in the result.
  for (const [name, picture] of Object.entries({ sign: sign(), button: button(64) })) {
    const { rgba, width, height } = picture;
    const isShadow = (p) => rgba[p * 4 + 3] < 255 && rgba[p * 4] + rgba[p * 4 + 1] + rgba[p * 4 + 2] === 0;
    for (const [colours, depth] of [[3, RGB565], [4, RGB565], [6, RGB565], [8, RGB565], [16, RGB565], [64, RGB565], [16, [4, 4, 4, 4]], [64, [2, 2, 2, 2]]]) {
      for (const dither of METHODS) {
        const pixels = pixelsOf(reduced(picture, { colours, dither, depth }));
        const check = (p, q) => {
          if (!isShadow(p) || !isShadow(q)) return;
          const [strong, weak] = rgba[p * 4 + 3] >= rgba[q * 4 + 3] ? [p, q] : [q, p];
          assert.ok(pixels[weak * 4 + 3] <= pixels[strong * 4 + 3], `${name}, ${colours} colours, ${dither}: a dot at ${weak % width}, ${Math.floor(weak / width)}`);
        };
        for (let y = 0, p = 0; y < height; y++) {
          for (let x = 0; x < width; x++, p++) {
            if (x + 1 < width) check(p, p + 1);
            if (y + 1 < height) check(p, p + width);
          }
        }
      }
    }
  }
});

test('what one can see through is never dithered, whatever the format', () => {
  const glass = painted(64, 64, (x, y) => [60 + x * 2, 120 + y, 200 - x, y < 40 ? 128 : 255]);
  for (const settings of [{ mode: 'rgb565' }, { mode: 'grey', depth: RGB565 }, { colours: 16 }, { colours: 16, depth: RGB565 }]) {
    const nearest = pixelsOf(reduced(glass, { ...settings, dither: 'none' }));
    for (const dither of METHODS.slice(0, 3)) {
      const pixels = pixelsOf(reduced(glass, { ...settings, dither }));
      const differences = (from, to) => {
        let count = 0;
        for (let o = from * 64 * 4; o < to * 64 * 4; o += 4) if ([0, 1, 2, 3].some((c) => pixels[o + c] !== nearest[o + c])) count += 1;
        return count;
      };
      assert.equal(differences(0, 40), 0, `${JSON.stringify(settings)}, ${dither}`);
      assert.ok(differences(40, 64) > 0, 'only the part that is opaque');
    }
  }
});

test('a small area in a colour of its own keeps it, even with four colours', () => {
  for (const size of [48, 64, 96, 128]) {
    const picture = sign(size);
    for (const dither of METHODS) {
      const pixels = pixelsOf(reduced(picture, { colours: 4, dither, depth: RGB565 }));
      const at = (x, y) => (Math.floor(y * size / 96) * size + Math.floor(x * size / 96)) * 4; // in a sign with 96 pixels
      const like = (what, x, y, colour, off) => assert.ok(isLike(pixels, at(x, y), colour, off),
        `${size} pixels, ${dither}: the ${what} is ${pixels.subarray(at(x, y), at(x, y) + 3)}`);
      assert.equal(pixels[at(2, 2) + 3], 0, 'the corner is transparent');
      like('sun', 32, 32, [246, 196, 69], 6);
      like('square', 57, 60, [255, 255, 255], 10);
      like('ground', 20, 70, [8, 90, 60], 45);
    }
  }
});

test('the edge between two colours gets no third one', () => {
  // Half white and half green is about as light as yellow. But a yellow rim around a white square is plain wrong.
  const picture = sign();
  const { width, height, isSun } = picture;
  for (const dither of METHODS) {
    const pixels = pixelsOf(reduced(picture, { colours: 4, dither }));
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 4;
        const isYellow = pixels[o + 3] > 0 && pixels[o] > pixels[o + 2] + 90 && pixels[o + 1] > pixels[o + 2] + 50;
        const isNear = isSun(x - 1, y) || isSun(x + 1, y) || isSun(x, y - 1) || isSun(x, y + 1) || isSun(x, y);
        assert.ok(!isYellow || isNear, `${dither}: yellow at ${x}, ${y}`);
      }
    }
  }
});

test('a thin outline has no gaps', () => {
  // A brown line between a light area and nothing, a little turned, so that no pixel is completely brown for long.
  const size = 72, radius = 28;
  const from = (x, y) => Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) - radius;
  const picture = painted(size, size, (x, y) => {
    const inside = cover(from(x, y) - 0.8), line = cover(Math.abs(from(x, y)) - 0.8);
    if (inside + line === 0) return [0, 0, 0, 0];
    return [...mix([232, 190, 122], [92, 52, 8], line), Math.round(Math.min(1, inside + line) * 255)];
  });
  for (const colours of [3, 4, 8]) {
    for (const dither of METHODS) {
      const pixels = pixelsOf(reduced(picture, { colours, dither }));
      for (let angle = 0; angle < 360; angle += 3) {
        let darkest = 255;
        for (let r = radius - 2; r <= radius + 2; r += 0.5) {
          const x = Math.floor(size / 2 + r * Math.cos(angle * Math.PI / 180)), y = Math.floor(size / 2 + r * Math.sin(angle * Math.PI / 180));
          const o = (y * size + x) * 4;
          if (pixels[o + 3] > 200) darkest = Math.min(darkest, pixels[o + 1]);
        }
        assert.ok(darkest < 110, `${colours} colours, ${dither}: a gap at ${angle}°`);
      }
    }
  }
});

test('colours that are far apart are mixed where the picture changes softly between them, and nowhere else', () => {
  const pinned = [[24, 186, 148], [40, 40, 40], [255, 255, 255]];
  // The green gets darker and ends at a black bar. Black dots would give the right average, and look terrible.
  const bar = painted(120, 80, (x, y) => (y >= 64 ? [40, 40, 40] : [28 - (y >> 3), 200 - y, 160 - y]));
  const soft = painted(120, 80, (x) => mix([24, 186, 148], [40, 40, 40], x / 119));
  for (const dither of ['floyd-steinberg', 'riemersma', 'ordered']) {
    const black = (picture, left, top, right, bottom) => {
      const pixels = pixelsOf(reduced(picture, { colours: 3, pinned, dither }));
      let dots = 0;
      for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) if (pixels[(y * 120 + x) * 4 + 1] < 100) dots++;
      return dots / (right - left) / (bottom - top);
    };
    assert.equal(black(bar, 0, 0, 120, 63), 0, `${dither}: black dots on green`);
    const middle = [50, 60, 70].map((left) => black(soft, left, 0, left + 10, 80)).find((share) => share > 0.2 && share < 0.8);
    assert.ok(middle, `${dither}: a soft change has both colours in its middle`);
  }
});

test('no dot is alone', () => {
  for (const [name, picture] of Object.entries({ sun: sun(), sign: sign(), ramp: greyRamp(300, 60) })) {
    const { rgba, width, height } = picture;
    const off = (list, p, q) => Math.max(...[0, 1, 2, 3].map((c) => Math.abs(list[p * 4 + c] - list[q * 4 + c])));
    for (const colours of [4, 8, 16]) {
      for (const dither of ['floyd-steinberg', 'riemersma']) {
        const pixels = pixelsOf(reduced(picture, { colours, dither, depth: RGB565 }));
        for (let y = 2; y < height - 2; y++) {
          for (let x = 2; x < width - 2; x++) {
            const p = y * width + x;
            const around = [];
            for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) if (u || v) around.push(p + v * width + u);
            if (around.some((q) => off(rgba, p, q) > 24)) continue; // it is on an edge, or a detail of the picture
            const isAlone = around.every((q) => off(pixels, p, q) > 50);
            assert.ok(!isAlone, `${name}, ${colours} colours, ${dither}: a lonely dot at ${x}, ${y}`);
          }
        }
      }
    }
  }
});

test('a photo with two colours is made of dots all the same', () => {
  const { next } = chance(5);
  const photo = painted(160, 100, (x, y) => Array(3).fill(Math.round(30 + 190 * Math.abs(Math.sin(x / 50) * Math.cos(y / 45)) + next() * 12)));
  for (const dither of ['floyd-steinberg', 'riemersma', 'ordered']) {
    const { stored } = reduced(photo, { colours: 2, dither });
    let changes = 0;
    for (let p = 1; p < stored.length; p++) if (stored[p] !== stored[p - 1]) changes++;
    assert.ok(changes > stored.length * 0.12, `${dither}: only ${changes} changes in ${stored.length} pixels`);
  }
});
