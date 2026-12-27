import test from 'node:test';
import assert from 'node:assert/strict';

import { toLight, toValue } from '../site/reducer/light.js';
import { RGB565, RGB888 } from '../site/reducer/depths.js';
import { finish, pictureFrom } from '../site/reducer/picture.js';
import { compare } from '../site/reducer/compare.js';
import { flatten, pixelsOf, reduce } from '../site/reducer/reduce.js';
import { SPACES } from '../site/reducer/spaces.js';
import { buildPalette } from '../site/reducer/palette/build.js';
import { EntryChooser, floydSteinberg } from '../site/reducer/dither/diffusion.js';
import { reconsider } from '../site/reducer/dither/reconsider.js';
import { strengthOf } from '../site/reducer/dither/strength.js';
import { button, chance, greyRamp, logo, painted, photo, scopeScreen, sun } from './pictures.js';

/** Reduced without looking for the best palette, which only matters where a test asks for it. */
const reduced = ({ rgba, width, height }, settings) => finish(reduce(finish(pictureFrom(rgba, width, height)), { isQuick: true, ...settings }));

/**
 * How far the average colour of small squares is from the original, 0 to 255. Dithering makes it small. On a screen it is
 * the light that adds up.
 */
function averageError({ rgba, width, height }, result, side = 12) {
  const pixels = pixelsOf(result);
  let sum = 0, count = 0;
  for (let top = 0; top + side <= height; top += side) {
    for (let left = 0; left + side <= width; left += side) {
      for (let c = 0; c < 3; c++, count++) {
        let before = 0, after = 0;
        for (let y = top; y < top + side; y++) {
          for (let x = left; x < left + side; x++) {
            before += toLight(rgba[(y * width + x) * 4 + c]);
            after += toLight(pixels[(y * width + x) * 4 + c]);
          }
        }
        sum += Math.abs(toValue(after / side / side) - toValue(before / side / side));
      }
    }
  }
  return sum / count;
}

test('a smooth ramp is dithered, so that no bands stay', () => {
  const ramp = greyRamp(300, 60);
  for (const colours of [4, 16]) {
    const bands = averageError(ramp, reduced(ramp, { colours, dither: 'none' }));
    for (const dither of ['floyd-steinberg', 'riemersma', 'ordered']) {
      const error = averageError(ramp, reduced(ramp, { colours, dither }));
      assert.ok(error < bands * 0.7, `${dither} with ${colours} colours: ${error.toFixed(2)}, bands ${bands.toFixed(2)}`);
    }
  }
});

test('on a screen, dithering makes a picture neither brighter nor darker', () => {
  const ramp = greyRamp(300, 60);
  for (const settings of [{ colours: 6 }, { colours: 16, depth: RGB565 }, { mode: 'rgb565' }]) {
    for (const dither of ['floyd-steinberg', 'riemersma', 'ordered']) {
      const pixels = pixelsOf(reduced(ramp, { ...settings, dither }));
      let darkest = 255, lightest = 0; // nothing beyond them can be mixed
      for (let o = 0; o < pixels.length; o += 4) {
        darkest = Math.min(darkest, pixels[o]);
        lightest = Math.max(lightest, pixels[o]);
      }
      let before = 0, after = 0, count = 0;
      for (let o = 0; o < pixels.length; o += 4) {
        if (ramp.rgba[o] < darkest || ramp.rgba[o] > lightest) continue;
        before += toLight(ramp.rgba[o]);
        after += toLight(pixels[o]);
        count++;
      }
      const shift = toValue(after / count) - toValue(before / count);
      assert.ok(Math.abs(shift) < 1.5, `${dither} ${JSON.stringify(settings)}: ${shift.toFixed(2)}`);
    }
  }
});

test('black and white dots give as much light as the grey they stand for', () => {
  // A grey of 128 gives a fifth of the light of white. So it takes one white dot of five, and not every other one.
  const { next } = chance(3);
  const grey = painted(120, 120, () => { const value = 124 + Math.round(next() * 8); return [value, value, value]; });
  for (const dither of ['floyd-steinberg', 'riemersma', 'ordered']) {
    const pixels = pixelsOf(reduced(grey, { colours: 2, pinned: [[0, 0, 0], [255, 255, 255]], dither }));
    let white = 0;
    for (let o = 0; o < pixels.length; o += 4) white += pixels[o] / 255 / (pixels.length / 4);
    assert.ok(white > 0.15 && white < 0.27, `${dither}: ${(white * 100).toFixed(0)}% are white`);
  }
});

test('a screenshot with few colours stays exactly as it is with the default settings', () => {
  const screen = scopeScreen();
  const result = reduced(screen);
  assert.equal(result.count, 4);
  assert.equal(result.difference.none, true);
  assert.deepEqual(Uint8Array.from(pixelsOf(result)), screen.rgba);
});

test('even areas get no speckles, although a 16-bit display has other colours', () => {
  const screen = scopeScreen();
  for (const settings of [{ depth: RGB565 }, { mode: 'rgb565' }, { colours: 3 }]) {
    for (const dither of ['floyd-steinberg', 'riemersma', 'ordered']) {
      const pixels = pixelsOf(reduced(screen, { ...settings, dither }));
      const colours = new Map(); // for each colour of the screen, what became of it
      for (let o = 0; o < pixels.length; o += 4) {
        const from = screen.rgba.subarray(o, o + 3).join();
        if (from !== '8,17,12') continue; // the background
        const to = pixels.subarray(o, o + 3).join();
        colours.set(to, (colours.get(to) ?? 0) + 1);
      }
      assert.equal(colours.size, 1, `${dither} ${JSON.stringify(settings)}: ${[...colours].join(' | ')}`);
    }
  }
});

/** How far each pixel is from the original, 0 to 441. */
function distances(rgba, pixels) {
  return Float32Array.from({ length: rgba.length / 4 }, (_, p) => Math.hypot(
    pixels[p * 4] - rgba[p * 4], pixels[p * 4 + 1] - rgba[p * 4 + 1], pixels[p * 4 + 2] - rgba[p * 4 + 2],
  ));
}

test('an area that has a fitting entry gets no dots of another colour', () => {
  // The error of a fitting entry is tiny. Passed on, it would add up until a pixel gets a completely different colour.
  const picture = sun();
  for (const colours of [16, 48, 80]) {
    for (const dither of ['floyd-steinberg', 'riemersma', 'ordered']) {
      for (const more of [{}, { depth: RGB565 }, { depth: RGB565, rounding: 'high' }, { space: 'srgb' }, { space: 'linear', depth: RGB565 }]) {
        const off = distances(picture.rgba, pixelsOf(reduced(picture, { colours, dither, ...more })));
        let worst = 0;
        for (let p = 0; p < off.length; p++) if (picture.inside(p % picture.width, Math.floor(p / picture.width))) worst = Math.max(worst, off[p]);
        assert.ok(worst < 40, `${colours} colours, ${dither} ${JSON.stringify(more)}: a pixel in the sun is off by ${worst.toFixed(0)}`);
      }
    }
  }
});

test('an even area gets no dots, even if its entries are not quite right on average', () => {
  // The sun has a tiny bit less red than its entries. Passed on, that adds up until a pixel gets a far entry, again and
  // again. The first pass can't know that this is an even area and not a soft change. The second look sees it.
  const [width, height, radius] = [240, 160, 34];
  const fromSun = (x, y) => Math.hypot(x - width / 2, y - height / 2);
  for (const red of [253, 254]) {
    const { whole, next } = chance(4);
    const picture = painted(width, height, (x, y) => {
      if (fromSun(x, y) < radius) return [red + (next() < 0.4 ? 1 : 0), 246 + whole(-1, 1), 210 + whole(-1, 1)];
      const glow = Math.max(0, 1 - fromSun(x, y) / 160);
      return [40 + 212 * glow, 60 + 165 * glow, 90 + 60 * glow].map((value) => Math.round(value + whole(-3, 3)));
    });
    for (const colours of [32, 48, 64, 128]) {
      for (const dither of ['floyd-steinberg', 'riemersma']) {
        const pixels = pixelsOf(reduced(picture, { colours, dither, depth: RGB565, isQuick: false }));
        let dots = 0, all = 0;
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            if (fromSun(x, y) > radius - 2) continue;
            const o = (y * width + x) * 4;
            all++;
            if (Math.hypot(pixels[o] - red, pixels[o + 1] - 246, pixels[o + 2] - 210) > 18) dots++;
          }
        }
        assert.ok(dots < all * 0.002, `${red}, ${colours} colours, ${dither}: ${dots} dots in ${all} pixels`);
      }
    }
  }
});

/**
 * How far a picture is from its original for the eye. Half of it is every pixel on its own. The other half is the picture
 * as a whole: light is blurred a little, then colours are compared.
 */
function seenError({ rgba, width, height }, pixels) {
  const { point } = SPACES.oklab;
  const one = new Float64Array(4), other = new Float64Array(4);
  const compared = (colours, to, x, y, isBlurred) => {
    const channel = (c) => {
      if (!isBlurred) return colours[(y * width + x) * 4 + c];
      let light = 0;
      for (const [dy, down] of [[-1, 1], [0, 4], [1, 1]]) {
        for (const [dx, right] of [[-1, 1], [0, 4], [1, 1]]) light += toLight(colours[((y + dy) * width + x + dx) * 4 + c]) * down * right / 36;
      }
      return toValue(light);
    };
    point(channel(0), channel(1), channel(2), 1, to, 0);
  };
  let sum = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      for (const isBlurred of [false, true]) {
        compared(rgba, one, x, y, isBlurred);
        compared(pixels, other, x, y, isBlurred);
        sum += ((one[0] - other[0]) ** 2 + (one[1] - other[1]) ** 2 + (one[2] - other[2]) ** 2) / 2;
      }
    }
  }
  return Math.sqrt(sum / width / height);
}

test('the second look brings a picture closer to the original for the eye', () => {
  let total = 0;
  for (const [name, picture] of Object.entries({ sun: sun(), photo: photo(120, 80), ramp: greyRamp(200, 40) })) {
    const { rgba, width, height } = picture;
    const source = finish(pictureFrom(rgba, width, height));
    const strength = finish(strengthOf(source));
    for (const entries of [4, 16, 64]) {
      const palette = finish(buildPalette(source, { space: SPACES.oklab, entries, levels: null, isQuick: true, pinned: [] }));
      const chooser = new EntryChooser(source, palette, SPACES.oklab, strength, 1);
      const stored = finish(floydSteinberg(source, chooser, new Uint8Array(width * height)));
      const first = seenError(picture, pixelsOf({ stored, colours: palette.colours }));
      const [quick, best] = [true, false].map((isQuick) => {
        const again = stored.slice();
        finish(reconsider(source, { palette }, SPACES.oklab, strength, 1, again, isQuick));
        return seenError(picture, pixelsOf({ stored: again, colours: palette.colours }));
      });
      const about = `${name}, ${entries} entries: ${first.toFixed(3)} became ${quick.toFixed(3)} quickly and ${best.toFixed(3)} at best`;
      assert.ok(quick < first && best < first * 0.98, about);
      total += Math.log(best / first) / 9;
    }
  }
  assert.ok(total < -0.05, `on average: ${((Math.exp(total) - 1) * 100).toFixed(1)}%`);
});

test('it doesn’t matter who does which part of the work, or when', () => {
  /** Like finish(), but the parts are done from the last to the first, and each as if it were sent to another worker. */
  const shared = (steps) => {
    let parts = 0, step = steps.next();
    for (; !step.done; step = steps.next()) {
      if (typeof step.value !== 'object') continue;
      const { run, count, part, done } = step.value;
      const all = Array.from({ length: count }, (_, i) => structuredClone(part(i)));
      for (let i = count - 1; i >= 0; i--) done(i, structuredClone(finish(run(all[i]))));
      parts += count;
    }
    return { ...step.value, parts };
  };
  const large = photo(90, 700), fractions = Int8Array.from({ length: 90 * 700 * 3 }, (_, i) => (i * 37) % 255 - 127);
  for (const settings of [{ colours: 16 }, { mode: 'rgb565', isQuick: true }, { colours: 5, depth: RGB565, dither: 'riemersma' }]) {
    const alone = finish(reduce(finish(pictureFrom(large.rgba, 90, 700, fractions)), settings));
    const { parts, ...together } = shared(reduce(finish(pictureFrom(large.rgba, 90, 700, fractions)), settings));
    assert.equal(parts, 13, 'seven bands and six seams');
    assert.deepEqual(together.stored, alone.stored);
    assert.deepEqual(together.colours, alone.colours);
  }
});

test('nobody sees where one part of the work ends and the next one begins', () => {
  // A band that didn't know what is beside it would leave a line there: errors that nobody makes up for.
  const { rgba, width, height } = greyRamp(256, 800);
  const source = finish(pictureFrom(rgba, width, height));
  const pixels = pixelsOf(finish(reduce(source, { colours: 6 })));
  const rows = Array.from({ length: height }, (_, y) => {
    let sum = 0;
    for (let x = 0; x < width; x++) sum += toLight(pixels[(y * width + x) * 4]);
    return sum / width;
  });
  const mean = rows.reduce((sum, light) => sum + light) / height;
  const spread = Math.sqrt(rows.reduce((sum, light) => sum + (light - mean) ** 2, 0) / height);
  for (const seam of [200, 400, 600]) {
    const near = (rows[seam - 1] + rows[seam]) / 2;
    assert.ok(Math.abs(near - mean) < 3 * spread, `the rows at ${seam} have ${near.toFixed(4)}, all others ${mean.toFixed(4)} +- ${spread.toFixed(4)}`);
  }
});

test('the second look leaves the brightness as it is', () => {
  const { rgba, width, height } = greyRamp(256, 64);
  const source = finish(pictureFrom(rgba, width, height));
  const strength = finish(strengthOf(source));
  for (const entries of [2, 4, 16]) {
    const palette = finish(buildPalette(source, { space: SPACES.oklab, entries, levels: null, isQuick: true, pinned: [] }));
    const stored = finish(floydSteinberg(source, new EntryChooser(source, palette, SPACES.oklab, strength, 1), new Uint8Array(width * height)));
    const mean = () => toValue(stored.reduce((sum, entry) => sum + toLight(palette.colours[entry * 4]), 0) / stored.length);
    const before = mean();
    finish(reconsider(source, { palette }, SPACES.oklab, strength, 1, stored));
    assert.ok(Math.abs(mean() - before) < 3, `${entries} entries: ${before.toFixed(1)} became ${mean().toFixed(1)}`);
  }
});

test('dithering adds no red where there is none', () => {
  // No pixel can have less than no red. If that part of an error is forgotten, the rest points to a wrong entry.
  const sea = painted(240, 160, (x, y) => (x < 200 ? [0, 150 + Math.round(x / 5), 170 + Math.round(y / 6)]
    : [90 + (y >> 2), 180 + (y >> 3), 198]));
  for (const colours of [6, 12]) {
    for (const dither of ['floyd-steinberg', 'riemersma', 'ordered']) {
      for (const depth of [RGB888, RGB565]) {
        const pixels = pixelsOf(reduced(sea, { colours, dither, depth }));
        let red = 0;
        for (let y = 0; y < 160; y++) for (let x = 0; x < 180; x++) red += pixels[(y * 240 + x) * 4];
        red /= 180 * 160;
        assert.ok(red < 1, `${colours} colours, ${dither}, ${depth}: ${red.toFixed(1)} of red on average`);
      }
    }
  }
});

test('what is opaque stays opaque, and what is transparent stays transparent', () => {
  // On a 16-bit display, an opacity of 254 already makes a pixel darker, and one of 1 draws a box around an icon.
  for (const [name, picture] of Object.entries({ button: button(48), logo: logo() })) {
    for (const colours of [2, 3, 4, 8, 16, 64, 256]) {
      for (const dither of ['floyd-steinberg', 'riemersma', 'ordered', 'none']) {
        for (const more of [{}, { depth: RGB565 }, { space: 'srgb' }, { isQuick: false }]) {
          const pixels = pixelsOf(reduced(picture, { colours, dither, ...more }));
          let see = 0, tinted = 0;
          for (let o = 3; o < pixels.length; o += 4) {
            if (picture.rgba[o] === 255 && pixels[o] !== 255) see++;
            if (picture.rgba[o] === 0 && pixels[o] !== 0) tinted++;
          }
          const about = `${name}, ${colours} colours, ${dither} ${JSON.stringify(more)}`;
          assert.equal(see, 0, `${about}: opaque pixels one can see through`);
          assert.equal(tinted, 0, `${about}: transparent pixels one can see`);
        }
      }
    }
  }
});

test('the same colour with another opacity is another colour', () => {
  const picture = painted(16, 16, (x) => [255, 0, 0, x % 2 ? 128 : 255]);
  const { count, colours } = reduced(picture, { colours: 16 });
  assert.equal(count, 2);
  assert.deepEqual([...colours], [255, 0, 0, 128, 255, 0, 0, 255]);
  const hidden = painted(16, 16, (x, y) => [x * 16, y * 16, 0, 0]);
  assert.equal(reduced(hidden, { colours: 16 }).count, 1, 'nobody sees the colour of a pixel without opacity');
});

test('transparent areas stay transparent, and soft edges stay soft', () => {
  const picture = logo();
  const result = reduced(picture, { colours: 64 });
  const pixels = pixelsOf(result);
  let largest = 0;
  for (let o = 3; o < pixels.length; o += 4) largest = Math.max(largest, Math.abs(pixels[o] - picture.rgba[o]));
  assert.equal(pixels[3], 0, 'the corner');
  assert.ok(largest < 32, `an opacity is off by ${largest} of 255`);
  const soft = new Set(pixels.filter((_, i) => i % 4 === 3)).size;
  assert.ok(soft > 8, `only ${soft} different opacities are left`);
  assert.ok(result.count <= 64);
});

test('pictures that are completely transparent, tiny, long or in a single colour work with every method', () => {
  const odd = [
    painted(5, 4, () => [1, 2, 3, 0]), painted(1, 1, () => [9, 8, 7]), painted(1, 50, (x, y) => [y * 5, 0, 0]),
    painted(300, 1, (x) => [x & 255, x >> 8, 0]), painted(20, 10, () => [77, 77, 77]),
  ];
  for (const picture of odd) {
    for (const dither of ['none', 'floyd-steinberg', 'riemersma', 'ordered']) {
      for (const settings of [{ colours: 1 }, { colours: 2 }, { colours: 8, depth: RGB565 }, { mode: 'rgb565' }]) {
        const result = reduced(picture, { ...settings, dither });
        assert.equal(result.stored.length, picture.width * picture.height);
        assert.ok(result.count >= 1);
      }
    }
  }
});

test('one colour means one colour, even if something is transparent', () => {
  assert.equal(reduced(logo(), { colours: 1 }).count, 1);
  assert.equal(reduced(logo(), { colours: 2 }).count, 2);
});

test('pinned colours are always in the palette', () => {
  const pinned = [[255, 0, 0], [0, 255, 0], [1, 2, 3, 128]];
  const has = ({ colours }, [r, g, b, a = 255]) => {
    for (let o = 0; o < colours.length; o += 4) {
      if (colours[o] === r && colours[o + 1] === g && colours[o + 2] === b && colours[o + 3] === a) return true;
    }
    return false;
  };
  for (const picture of [greyRamp(), scopeScreen(), logo()]) {
    for (const colours of [3, 4, 16, 256]) {
      const result = reduced(picture, { colours, pinned });
      assert.ok(result.count <= colours);
      for (const colour of pinned) assert.ok(has(result, colour), `${colour} with ${colours} colours`);
    }
  }
});

test('wrong settings are refused with a message that helps', () => {
  const picture = greyRamp(8, 8);
  const refused = [
    [{ colours: 0 }, /colours has to be a whole number from 1 to 256, not 0/],
    [{ colours: 257 }, /not 257/],
    [{ colours: 12.5 }, /not 12.5/],
    [{ colors: 16 }, /Unknown setting "colors"; there are .*colours/],
    [{ dither: 'floyd' }, /dither can't be "floyd", only floyd-steinberg, riemersma/],
    [{ space: 'hsv' }, /space can't be "hsv"/],
    [{ mode: 'png' }, /mode can't be "png"/],
    [{ rounding: 'up' }, /rounding can't be "up"/],
    [{ depth: [5, 6, 5] }, /depth has to be the bits/],
    [{ depth: [5, 6, 5, 0] }, /depth has to be the bits/],
    [{ depth: 'RGB565' }, /depth has to be the bits/],
    [{ strength: 'a lot' }, /strength has to be a number from 0 to 1/],
    [{ strength: 50 }, /not 50/],
    [{ strength: NaN }, /not NaN/],
    [{ pinned: [255, 0, 0] }, /pinned has to be a list of colours/],
    [{ pinned: [[256, 0, 0]] }, /pinned has to be a list of colours/],
    [{ colours: 2, pinned: [[1, 1, 1], [2, 2, 2], [3, 3, 3]] }, /3 pinned colours don't fit into a palette of 2/],
  ];
  for (const [settings, message] of refused) assert.throws(() => reduced(picture, settings), message);
  assert.throws(() => finish(pictureFrom(new Uint8Array(16), 0, 4)), /can't be 0 x 4 pixels/);
  assert.throws(() => finish(pictureFrom(new Uint8Array(15), 2, 2)), /2 x 2 pixels need 16 bytes, not 15/);
});

test('exact mode changes nothing, whatever the number of colours', () => {
  for (const picture of [scopeScreen(), photo(), logo()]) {
    const result = reduced(picture, { mode: 'exact' });
    assert.equal(result.difference.none, true);
    assert.equal(result.difference.psnr, Infinity);
    const pixels = pixelsOf(result);
    for (let o = 0; o < pixels.length; o += 4) {
      if (picture.rgba[o + 3] === 0) assert.equal(pixels[o + 3], 0);
      else assert.deepEqual([...pixels.subarray(o, o + 4)], [...picture.rgba.subarray(o, o + 4)]);
    }
  }
});

test('16-bit colours are fast and never further off than half a step', { timeout: 10_000 }, () => {
  const picture = photo(400, 300);
  const start = performance.now();
  const result = reduced(picture, { mode: 'rgb565', dither: 'none' });
  assert.ok(performance.now() - start < 5000);
  const largest = pixelsOf(result).reduce((most, value, i) => Math.max(most, Math.abs(value - picture.rgba[i])), 0);
  assert.ok(largest <= 4, `off by ${largest}`);
  assert.ok(result.stored instanceof Uint16Array);
});

test('a long narrow picture takes no longer than a square one of the same size', { timeout: 30_000 }, () => {
  const time = (width, height) => {
    const picture = finish(pictureFrom(photo(width, height).rgba, width, height));
    const start = performance.now();
    finish(reduce(picture, { isQuick: true, colours: 16, dither: 'riemersma' }));
    return performance.now() - start;
  };
  time(400, 400); // warm up
  const square = time(400, 400);
  const long = time(8000, 20);
  assert.ok(long < square * 5 + 200, `${long.toFixed(0)} ms against ${square.toFixed(0)} ms`);
});

test('more colours never make a picture worse', () => {
  const picture = photo();
  let before = Infinity;
  for (const colours of [2, 4, 8, 16, 32, 64, 128, 256]) {
    const { psnr, visible } = reduced(picture, { colours, dither: 'none' }).difference;
    assert.ok(visible <= before * 1.02, `${colours} colours: ${visible} after ${before}`);
    assert.ok(psnr > 0);
    before = visible;
  }
});

test('the same picture and settings give the same result, with any kind of byte array', () => {
  const { rgba, width, height } = photo();
  const settings = { colours: 32 };
  const first = reduced({ rgba, width, height }, settings);
  const shifted = new Uint8Array(rgba.length + 3);
  shifted.set(rgba, 3);
  const behindHeader = Buffer.concat([Buffer.alloc(54), rgba]).subarray(54); // as from a file that was read with Node
  for (const bytes of [rgba, Uint8ClampedArray.from(rgba), shifted.subarray(3), behindHeader]) {
    const again = reduced({ rgba: bytes, width, height }, settings);
    assert.deepEqual(again.stored, first.stored);
    assert.deepEqual(again.colours, first.colours);
  }
});

test('the difference is known for a picture of any shape', () => {
  for (const [width, height] of [[2_100_000, 1], [1, 2_100_000], [1, 1]]) {
    const picture = finish(pictureFrom(new Uint8Array(width * height * 4).fill(255), width, height));
    const { visible, psnr } = finish(compare(picture, { stored: new Uint8Array(width * height), colours: Uint8Array.of(0, 0, 0, 255), opacity: null }));
    assert.ok(visible > 90 && psnr === 0, `${width} x ${height}: ${visible}, ${psnr}`);
  }
});

test('progress goes from 0 to 1 and never back', () => {
  const picture = finish(pictureFrom(photo(300, 300).rgba, 300, 300));
  for (const settings of [{}, { dither: 'ordered' }, { dither: 'riemersma' }, { mode: 'rgb565' }, { mode: 'exact' }]) {
    const steps = reduce(picture, settings);
    let last = 0, reports = 0;
    for (let step = steps.next(); !step.done; step = steps.next(), reports++) {
      const { value } = step;
      const { from, to } = typeof value === 'object' ? value : { from: value, to: value }; // several parts, or a share
      assert.ok(from >= last && to >= from && to <= 1, `${from} to ${to} after ${last}`);
      last = to;
      if (typeof value === 'object') for (let i = 0; i < value.count; i++) value.done(i, finish(value.run(value.part(i))));
    }
    if (settings.mode !== 'exact') assert.ok(reports > 2);
  }
});

test('flatten puts a picture on a coloured ground', () => {
  const pixels = flatten(Uint8Array.from([10, 20, 30, 255, 200, 100, 0, 0, 200, 100, 0, 51]), [0, 0, 100]);
  assert.deepEqual([...pixels], [10, 20, 30, 255, 0, 0, 100, 255, 40, 20, 80, 255]);
});
