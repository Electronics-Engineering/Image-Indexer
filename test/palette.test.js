import test from 'node:test';
import assert from 'node:assert/strict';

import { finish, pictureFrom, pointsOf } from '../site/reducer/picture.js';
import { toValue } from '../site/reducer/light.js';
import { SPACES, amountsOf, colourOf } from '../site/reducer/spaces.js';
import { Nearest, searchesFor } from '../site/reducer/palette/nearest.js';
import { buildPalette } from '../site/reducer/palette/build.js';
import { MOST_GROUPS, groupsOf } from '../site/reducer/palette/groups.js';
import { split } from '../site/reducer/palette/split.js';
import { Arrangement, costOf } from '../site/reducer/palette/arrangement.js';
import { weightsFor } from '../site/reducer/palette/weights.js';
import { RGB565, RGB888, ROUNDINGS, canStore, closestIn, levelsFor, pack, snap } from '../site/reducer/depths.js';
import { strengthOf } from '../site/reducer/dither/strength.js';
import { pixelsOf, reduce } from '../site/reducer/reduce.js';
import { anything, button, chance, greyRamp, logo, painted, photo, scopeScreen } from './pictures.js';

test('every colour survives the way into each space and back', () => {
  const point = new Float64Array(4), colour = new Uint8Array(4);
  for (const space of Object.values(SPACES)) {
    for (let i = 0; i < 40000; i++) {
      const given = [(i * 7) & 255, (i * 31 + (i >> 5)) & 255, (i * 101 + (i >> 9)) & 255, [255, 254, 128, 20][i & 3]];
      space.point(...given.slice(0, 3), given[3] / 255, point, 0);
      colourOf(space, point, 0, colour, 0);
      assert.deepEqual([...colour], given, space.name);
    }
  }
});

test('OkLab has the values of its author, apart from the glare of a screen', () => {
  // From https://bottosson.github.io/posts/oklab/. A screen adds half a percent of white to everything, so with that much
  // less light, the values have to be his. Lightness runs from -127.5 to 127.5 here, and black has its own root.
  const glare = 0.005, black = Math.cbrt(glare), range = 255 / (Math.cbrt(1 + glare) - black);
  const point = new Float64Array(4);
  const lab = (...rgb) => {
    const [a0, a1, a2] = amountsOf(SPACES.oklab, Uint8Array.from([...rgb, 255]));
    SPACES.oklab.pointOfAmounts(a0 - glare, a1 - glare, a2 - glare, point);
    return [(point[0] + 127.5) / range + black, point[1] / range, point[2] / range];
  };
  const close = (found, wanted) => found.forEach((value, i) => assert.ok(Math.abs(value - wanted[i]) < 0.0005, `${found}`));
  close(lab(255, 255, 255), [1, 0, 0]);
  close(lab(0, 0, 0), [0, 0, 0]);
  close(lab(255, 0, 0), [0.62796, 0.22486, 0.12585]);
  close(lab(0, 255, 0), [0.86644, -0.23389, 0.1795]);
  close(lab(0, 0, 255), [0.45201, -0.03246, -0.31153]);
});

test('every space gives the same point for a colour and for its light, and leads back to the colour', () => {
  const { whole } = chance(9);
  const one = new Float64Array(4), other = new Float64Array(4), back = new Uint8Array(4);
  for (const space of Object.values(SPACES)) {
    for (const [value, wanted] of [[0, -127.5], [255, 127.5]]) {
      space.point(value, value, value, 1, one, 0);
      assert.ok(Math.abs(one[0] - wanted) < 0.01, `${space.name}: ${value} is at ${one[0]}`);
    }
    for (let i = 0; i < 2000; i++) {
      const colour = Uint8Array.from([whole(0, 255), whole(0, 255), whole(0, 255), 255]);
      const amounts = amountsOf(space, colour);
      space.point(...colour.subarray(0, 3), 1, one, 0);
      space.pointOfAmounts(...amounts, other);
      const about = `${space.name} ${colour}`;
      assert.ok(Math.hypot(...one.map((value, c) => value - other[c])) < 0.01, `${about}: ${one} and ${other}`);
      colourOf(space, one, 0, back, 0);
      assert.deepEqual(back, colour, about);
      const light = [0, 1, 2].map((c) => space.light[c * 3] * amounts[0] + space.light[c * 3 + 1] * amounts[1] + space.light[c * 3 + 2] * amounts[2]);
      light.forEach((amount, c) => assert.ok(Math.abs(toValue(amount) - colour[c]) < 0.02, about));
    }
  }
});

test('the distance between two colours is the mean of how they differ on black and on white', () => {
  const { point } = SPACES.srgb;
  const { whole } = chance(4);
  for (let i = 0; i < 500; i++) {
    const [a, b] = [0, 1].map(() => Array.from({ length: 4 }, () => whole(0, 255)));
    const p = new Float64Array(8);
    point(a[0], a[1], a[2], a[3] / 255, p, 0);
    point(b[0], b[1], b[2], b[3] / 255, p, 4);
    const found = [0, 1, 2, 3].reduce((sum, c) => sum + (p[c] - p[c + 4]) ** 2, 0);
    const on = (ground) => [0, 1, 2].reduce((sum, c) => {
      const seen = ([colour, alpha]) => colour * alpha / 255 + ground * (1 - alpha / 255);
      return sum + (seen([a[c], a[3]]) - seen([b[c], b[3]])) ** 2;
    }, 0);
    assert.ok(Math.abs(found - (on(0) + on(255)) / 2) < 1e-6);
  }
});

test('the search always finds the nearest entry, and the first of several', () => {
  const { next, whole } = chance(8);
  for (let round = 0; round < 80; round++) {
    const count = round < 4 ? round + 1 : whole(1, 256);
    const range = round % 3 ? 200 : 9; // with a small range, many entries are twins or equally near
    const points = Float64Array.from({ length: count * 4 }, () => Math.floor(next() * range));
    const nearest = new Nearest(points, count);
    for (let i = 0; i < 400; i++) {
      const query = Array.from({ length: 4 }, () => (round % 2 ? whole(-20, range + 20) : next() * range * 1.4 - 20));
      let best = 0;
      for (let entry = 1; entry < count; entry++) {
        if (nearest.squared(entry, query, 0) < nearest.squared(best, query, 0)) best = entry;
      }
      assert.equal(nearest.find(...query, whole(0, count - 1)), best);
    }
  }
});

test('without dithering every pixel gets the nearest entry', () => {
  const { rgba, width, height } = photo();
  const picture = finish(pictureFrom(rgba, width, height));
  for (const space of Object.values(SPACES)) {
    for (const depth of [RGB888, RGB565]) {
      const { stored, colours, count } = finish(reduce(picture, { isQuick: true, colours: 40, dither: 'none', space: space.name, depth }));
      const entries = new Float64Array(count * 4), point = new Float64Array(4);
      for (let o = 0; o < entries.length; o += 4) space.point(...colours.subarray(o, o + 3), 1, entries, o);
      const nearest = new Nearest(entries, count);
      for (let p = 0; p < stored.length; p += 7) {
        space.point(...rgba.subarray(p * 4, p * 4 + 3), 1, point, 0);
        for (let entry = 0; entry < count; entry++) {
          assert.ok(nearest.squared(entry, point, 0) >= nearest.squared(stored[p], point, 0) - 1e-9);
        }
      }
    }
  }
});

test('the palette is as large as wanted if there are enough colours', () => {
  const noise = painted(300, 300, (() => { const { whole } = chance(2); return () => [whole(0, 255), whole(0, 255), whole(0, 255)]; })());
  for (const { rgba, width, height } of [photo(), noise]) {
    const picture = finish(pictureFrom(rgba, width, height));
    for (const colours of [2, 17, 255, 256]) {
      for (const depth of [RGB888, RGB565]) {
        assert.equal(finish(reduce(picture, { isQuick: true, colours, depth, dither: 'none' })).count, colours, `${colours} colours, ${depth}`);
      }
    }
  }
});

test('many colours are gathered into groups that weigh the same', () => {
  const { whole } = chance(3);
  const { rgba, width, height } = painted(400, 300, () => [whole(0, 255), whole(0, 255), whole(0, 255)]);
  const picture = finish(pictureFrom(rgba, width, height));
  assert.ok(picture.count > MOST_GROUPS);
  const groups = groupsOf(picture, pointsOf(picture, SPACES.oklab));
  assert.ok(groups.count <= MOST_GROUPS && groups.count > MOST_GROUPS / 16);
  assert.equal(groups.weights.reduce((sum, weight) => sum + weight, 0), width * height);
});

test('where most pixels have one colour, the palette has exactly that one', () => {
  const { whole } = chance(5);
  const { rgba, width, height } = painted(200, 100, (x, y) => (x < 120 ? [31, 41, 59]
    : [whole(20, 60), whole(30, 80), whole(40, 90)]));
  const picture = finish(pictureFrom(rgba, width, height));
  const palette = finish(buildPalette(picture, {
    space: SPACES.oklab, entries: 8, levels: null, isQuick: false, pinned: [],
  }));
  const entries = Array.from({ length: palette.count }, (_, i) => palette.colours.subarray(i * 4, i * 4 + 3).join());
  assert.ok(entries.includes('31,41,59'), entries.join(' '));
});

test('16-bit colours come back unchanged with every rounding', () => {
  for (const rounding of Object.keys(ROUNDINGS)) {
    const levels = levelsFor(RGB565, rounding);
    for (let value = 0; value < 65536; value++) {
      const colour = [levels.values[0][value >> 11], levels.values[1][(value >> 5) & 63], levels.values[2][value & 31]];
      if (pack(levels, colour, 0) !== value) assert.fail(`${rounding}: ${colour} became ${pack(levels, colour, 0)}, not ${value}`);
    }
  }
  const white = new Uint8Array([255, 255, 255, 255]);
  const truncate = levelsFor(RGB565, 'truncate');
  snap(truncate, white, 0);
  assert.deepEqual([...white], [248, 252, 248, 255]);
  assert.equal(pack(truncate, white, 0), 0xffff);
  assert.throws(() => levelsFor(RGB565, 'up'), /Unknown rounding "up"; there are replicate/);
});

test('levels are spread evenly from black to white, with any number of bits', () => {
  const [one, two, three, four, five, six, seven, eight] = [1, 2, 3, 4, 5, 6, 7, 8].map((bits) => [...levelsFor([bits, bits, bits, bits]).values[0]]);
  assert.deepEqual(one, [0, 255]);
  assert.deepEqual(two, [0, 85, 170, 255]);
  assert.deepEqual(three, [0, 36, 73, 109, 146, 182, 219, 255]);
  assert.deepEqual(four, Array.from({ length: 16 }, (_, level) => level * 17));
  assert.deepEqual(eight, Array.from({ length: 256 }, (_, level) => level));
  [five, six, seven].forEach((levels) => levels.forEach((value, level) => assert.ok(Math.abs(value - level * 255 / (levels.length - 1)) < 1, `${level} became ${value}`)));
  // Programs that make fewer bits of a file just leave out the lower ones. Then the same level has to come out.
  [one, two, three, four, five, six, seven, eight].forEach((levels, i) => levels.forEach((value, level) => assert.equal(value >> (7 - i), level)));
  // Whatever a display does with its colours, something opaque stays opaque, and nothing stays nothing.
  for (const rounding of Object.keys(ROUNDINGS)) assert.deepEqual([...levelsFor([4, 4, 4, 1], rounding).values[3]], [0, 255]);
});

test('the closest colour that can be stored is never further away than the nearest level of each channel', () => {
  const wanted = new Float64Array(4), found = new Float64Array(4);
  const { whole } = chance(5);
  for (const space of Object.values(SPACES)) {
    for (const depth of [RGB565, [4, 4, 4, 4], [3, 3, 2, 8], [2, 2, 2, 2], [5, 5, 5, 1]]) {
      const levels = levelsFor(depth), find = closestIn(levels, space);
      const off = (colour) => { space.point(colour[0], colour[1], colour[2], colour[3] / 255, found, 0); return Math.hypot(...found.map((value, c) => value - wanted[c])); };
      for (let i = 0; i < 300; i++) {
        const colour = Uint8Array.of(whole(0, 255), whole(0, 255), whole(0, 255), i % 3 ? 255 : whole(1, 254));
        space.point(colour[0], colour[1], colour[2], colour[3] / 255, wanted, 0);
        const plain = colour.slice(), closest = colour.slice();
        snap(levels, plain, 0);
        find(wanted, 0, closest);
        assert.ok(canStore(levels, closest, 0), `${colour} became ${closest}`);
        assert.ok(off(closest) <= off(plain) + 1e-9, `${colour}: ${closest} is worse than ${plain}`);
        if (colour[3] === 255) assert.equal(closest[3], 255);
        if (canStore(levels, colour, 0)) assert.deepEqual(closest, colour);
      }
    }
  }
});

test('snapping goes to the nearest level, the lower one if in doubt', () => {
  for (const rounding of Object.keys(ROUNDINGS)) {
    const levels = levelsFor(RGB565, rounding);
    for (let c = 0; c < 3; c++) {
      for (let value = 0; value < 256; value++) {
        const off = levels.values[c].map((level) => Math.abs(level - value));
        assert.equal(levels.nearest[c][value], off.indexOf(Math.min(...off)), `${rounding} ${value}`);
      }
    }
    const colours = [...Array(256).keys()].flatMap((v) => [v, 255 - v, (v * 7) & 255, 9]);
    const snapped = Uint8Array.from(colours);
    for (let o = 0; o < snapped.length; o += 4) {
      snap(levels, snapped, o);
      assert.ok(canStore(levels, snapped, o));
      assert.equal(snapped[o + 3], 9, 'the opacity stays');
    }
  }
});

test('a palette only has colours that can be stored', () => {
  const formats = [...Object.keys(ROUNDINGS).map((rounding) => [RGB565, rounding]),
    ...[[6, 6, 6, 6], [5, 5, 5, 1], [4, 4, 4, 4], [3, 3, 2, 8], [2, 2, 2, 2], [1, 1, 1, 1]].map((depth) => [depth, 'replicate'])];
  for (const { rgba, width, height } of [photo(), logo(60)]) {
    const picture = finish(pictureFrom(rgba, width, height));
    for (const [depth, rounding] of formats) {
      const levels = levelsFor(depth, rounding);
      for (const colours of [2, 16, 256]) {
        const result = finish(reduce(picture, { isQuick: true, colours, depth, rounding }));
        const known = new Set();
        for (let o = 0; o < result.colours.length; o += 4) {
          assert.ok(canStore(levels, result.colours, o) || result.colours[o + 3] === 0, `${depth}: ${result.colours.subarray(o, o + 4)}`);
          known.add(result.colours.subarray(o, o + 4).join());
        }
        assert.equal(known.size, result.count, 'no entry is there twice');
        const pixels = pixelsOf(result);
        for (let o = 3; o < rgba.length; o += 4) if (rgba[o] === 0 || rgba[o] === 255) assert.equal(pixels[o], rgba[o], 'what is opaque or transparent stays so');
      }
    }
  }
});

test('if there is room for the closest colour of everything, the palette has just these', () => {
  const { oklab } = SPACES;
  const levels = levelsFor([2, 2, 2, 2]);
  const closest = closestIn(levels, oklab);
  const wanted = new Float64Array(4), stored = new Float64Array(4);
  for (const seed of [8112, ...Array(200).keys()]) { // number 8112 went wrong once
    const { whole, next } = chance(seed);
    const colours = Array.from({ length: whole(3, 9) }, () => [whole(0, 255), whole(0, 255), whole(0, 255), next() < 0.5 ? 255 : whole(1, 254)]);
    const { rgba } = painted(12, 12, (x, y) => (y === 0 ? [0, 0, 0, 0] : colours[Math.min(colours.length - 1, Math.floor(next() ** 2 * colours.length))]));
    const picture = finish(pictureFrom(rgba, 12, 12));
    const needed = new Set(['0,0,0,0']);
    const least = Array.from({ length: picture.count }, (_, i) => {
      const colour = picture.colours.slice(i * 4, i * 4 + 4);
      oklab.point(colour[0], colour[1], colour[2], colour[3] / 255, wanted, 0);
      closest(wanted, 0, colour);
      if (colour[3] === 0) colour.fill(0);
      needed.add(colour.join());
      oklab.point(colour[0], colour[1], colour[2], colour[3] / 255, stored, 0);
      return wanted.reduce((sum, value, c) => sum + (value - stored[c]) ** 2, 0);
    });
    const palette = finish(buildPalette(picture, { space: oklab, entries: needed.size, levels, isQuick: false, pinned: [] }));
    least.forEach((off, i) => assert.ok(palette.off[i] <= off + 1e-6, `picture ${seed}: ${palette.off[i]} instead of ${off}`));
  }
});

test('a colour that a display can’t show gets those around it as well, also if it is darker than all levels', () => {
  const { rgba } = painted(16, 16, () => [200, 100, 0]);
  const picture = finish(pictureFrom(rgba, 16, 16));
  const sizes = Object.keys(ROUNDINGS).map((rounding) => {
    const levels = levelsFor(RGB565, rounding);
    return [rounding, finish(buildPalette(picture, { space: SPACES.oklab, entries: 16, levels, isQuick: false, pinned: [] })).count];
  });
  assert.deepEqual(Object.fromEntries(sizes), { replicate: 4, centered: 4, truncate: 1, high: 4 }, 'two levels of red and of green, but only one of blue');
});

test('dithering is for gradual changes, not for even areas and sharp edges', () => {
  const strengthAt = ({ rgba, width, height }) => {
    const map = finish(strengthOf(finish(pictureFrom(rgba, width, height))));
    return (x, y) => map[y * width + x];
  };
  const ramp = strengthAt(greyRamp(1024, 20));
  for (let x = 0; x < 1024; x += 13) assert.equal(ramp(x, 10), 255, `ramp at ${x}`);
  const down = strengthAt(painted(20, 400, (x, y) => Array(3).fill(100 + (y >> 4))));
  for (let y = 0; y < 400; y += 7) assert.equal(down(3, y), 255, `ramp downwards at ${y}`);
  const screen = strengthAt(scopeScreen());
  assert.equal(screen(17, 40), 0, 'the background');
  assert.equal(screen(40, 45), 0, 'a line of the grid');
  const edge = strengthAt(painted(40, 40, (x) => (x < 20 ? [0, 0, 0] : [255, 255, 255])));
  for (const x of [0, 19, 20, 39]) assert.equal(edge(x, 20), 0, `edge at ${x}`);
});

test('opaque colours only find opaque entries, and the nearest of these', () => {
  const { next, whole } = chance(21);
  for (const count of [1, 2, 7, 64, 256]) {
    const points = Float64Array.from({ length: count * 4 }, () => next() * 200 - 100);
    const opaque = Uint8Array.from({ length: count }, () => whole(0, 1));
    const { all, opaque: search } = searchesFor(points, opaque);
    const allowed = [...opaque.keys()].filter((entry) => opaque[entry] === 1 || !opaque.includes(1));
    for (let i = 0; i < 400; i++) {
      const colour = Float64Array.from({ length: 4 }, () => next() * 220 - 110);
      const off = allowed.map((entry) => all.squared(entry, colour, 0));
      const guess = allowed[whole(0, allowed.length - 1)];
      assert.equal(search.find(...colour, guess), allowed[off.indexOf(Math.min(...off))]);
    }
  }
});

/** What the search makes as small as possible: how far the colours of a picture are from their entries, large errors above all. */
function errorOf(picture, colours, count, entriesWanted = count) {
  const own = pointsOf(picture, SPACES.oklab);
  const { weights } = finish(weightsFor(picture, entriesWanted));
  const entries = new Float64Array(count * 4);
  for (let i = 0; i < count; i++) SPACES.oklab.point(...colours.subarray(i * 4, i * 4 + 3), colours[i * 4 + 3] / 255, entries, i * 4);
  const { all, opaque } = searchesFor(entries, Uint8Array.from({ length: count }, (_, i) => colours[i * 4 + 3] === 255));
  let sum = 0;
  for (let i = 0, o = 0; i < picture.count; i++, o += 4) {
    const search = picture.colours[o + 3] === 255 ? opaque : all;
    sum += weights[i] * costOf(search.squared(search.find(...own.subarray(o, o + 4), search.first), own, o));
  }
  return sum;
}

test('the palette of an icon comes close to the best one that a long search finds', () => {
  const picture = finish(pictureFrom(...Object.values(button(48))));
  for (const [entries, most] of [[4, 1.03], [8, 1.05], [16, 1.05]]) {
    const { colours, count } = finish(buildPalette(picture, { space: SPACES.oklab, entries, levels: null, isQuick: false, pinned: [] }));
    const ours = errorOf(picture, colours, count);
    // Again and again, one entry becomes a colour of the picture by chance, and that stays if it is better.
    const { whole } = chance(entries);
    let best = ours;
    let palette = colours;
    for (let i = 0; i < 1500; i++) {
      const other = palette.slice();
      other.set(picture.colours.subarray(...[0, 4].map(((from) => (add) => from + add)(whole(0, picture.count - 1) * 4))), whole(1, count - 1) * 4);
      const error = errorOf(picture, other, count);
      if (error < best) [best, palette] = [error, other];
    }
    assert.ok(Math.sqrt(ours / best) < most, `${entries} entries: ${((Math.sqrt(ours / best) - 1) * 100).toFixed(1)}% further away than possible`);
  }
});

test('looking for the best palette never makes it worse', () => {
  const { whole } = chance(8);
  const noise = painted(260, 200, () => [whole(0, 255), whole(0, 255), whole(0, 255)]); // more colours than groups
  for (const [name, { rgba, width, height }] of Object.entries({ button: button(40), photo: photo(), noise })) {
    const picture = finish(pictureFrom(rgba, width, height));
    for (const [entries, levels] of [[4, null], [4, levelsFor(RGB565, 'replicate')], [32, null]]) {
      const [quick, best] = [true, false].map((isQuick) => {
        const { colours, count } = finish(buildPalette(picture, { space: SPACES.oklab, entries, levels, isQuick, pinned: [] }));
        return errorOf(picture, colours, count);
      });
      assert.ok(best <= quick * 1.0001, `${name}, ${entries} entries: ${(best / quick).toFixed(4)} of the error`);
    }
  }
});

test('the search ends, also if only rounding is left to win', () => {
  const stepsFor = (rgba, width, height, entries, isQuick) => {
    const picture = finish(pictureFrom(rgba, width, height));
    const steps = buildPalette(picture, { space: SPACES.oklab, entries, levels: null, isQuick, pinned: [] });
    let count = 0;
    while (!steps.next().done && count < 50_000) count += 1;
    return count;
  };
  // Flat drawings with a few pixels that are off by one level, and room for all the other colours
  const amounts = [[221, 85, 51, 480], [17, 153, 102, 18480], [187, 170, 136, 22800], [51, 0, 17, 35038], [50, 0, 17, 2]];
  const list = amounts.flatMap(([r, g, b, amount]) => Array(amount).fill([r, g, b]));
  assert.ok(stepsFor(painted(320, 240, (x, y) => list[y * 320 + x]).rgba, 320, 240, 4, true) < 5000);
  const { next, whole } = chance(3);
  for (let round = 0; round < 150; round++) {
    const plain = Array.from({ length: whole(2, 6) }, () => [whole(0, 15) * 17, whole(0, 15) * 17, whole(0, 15) * 17]);
    const ends = plain.map(() => next() ** 3).map((share, i, all) => all.slice(0, i + 1).reduce((a, b) => a + b) / all.reduce((a, b) => a + b));
    const { rgba } = painted(160, 120, (x, y) => plain[ends.findIndex((end) => (y * 160 + x) / 19200 <= end)]);
    for (let i = whole(1, 4); i > 0; i--) {
      const o = whole(0, 19199) * 4 + whole(0, 2);
      rgba[o] += rgba[o] === 255 ? -1 : 1;
    }
    const steps = stepsFor(rgba, 160, 120, plain.length, round % 3 === 0);
    assert.ok(steps < 5000, `round ${round}: ${steps} steps`);
  }
});

test('every colour always belongs to its nearest entry, whatever is tried', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const random = chance(seed);
    const { rgba, width, height } = seed % 3 === 0 ? button(36) : seed % 4 === 0 ? logo() : anything(random);
    const picture = finish(pictureFrom(rgba, width, height));
    const all = groupsOf(picture, pointsOf(picture, SPACES.oklab));
    if (all.count < 3) continue;
    const { groups, points, count, opaque } = split(all, random.pick([2, 5, 16, 40]), false);
    if (count < 2) continue;
    const fixed = random.whole(0, 1);
    const arrangement = new Arrangement(groups, points, Uint8Array.from({ length: count }, (_, i) => i >= opaque), fixed, () => {});
    const check = (when) => {
      let error = 0;
      for (let i = 0; i < groups.count; i++) {
        const own = arrangement.squared(i, arrangement.entryOf[i]);
        for (let entry = 0; entry < count; entry++) {
          if (i >= groups.opaque && arrangement.opaque[entry] === 0) continue;
          assert.ok(arrangement.squared(i, entry) >= own - 1e-6, `seed ${seed}, ${when}: an entry is nearer`);
        }
        assert.ok(Math.abs(own - arrangement.off[i]) < 1e-6, `seed ${seed}, ${when}: a distance is wrong`);
        error += costOf(own) * groups.weights[i];
      }
      assert.ok(Math.abs(error - arrangement.error) <= 1e-6 * (1 + error), `seed ${seed}, ${when}: the error is wrong`);
    };
    check('at first');
    for (let round = 0; round < 3; round++) arrangement.refine();
    check('refined');
    for (let i = 0; i < 15; i++) {
      const before = arrangement.error;
      const stayed = arrangement.tryMove(fixed + random.whole(0, count - fixed - 1), random.whole(0, groups.count - 1), 6);
      check(`try ${i}`);
      assert.ok(stayed ? arrangement.error < before : arrangement.error === before);
    }
  }
});
