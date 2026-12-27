import test from 'node:test';
import assert from 'node:assert/strict';

import { finish, pictureFrom } from '../site/reducer/picture.js';
import { pixelsOf, reduce } from '../site/reducer/reduce.js';
import { RGB565, RGB888, levelsFor } from '../site/reducer/depths.js';
import { pngFrom } from '../site/files/png-writer.js';
import { partsOf, pixelsFrom } from '../site/files/png-reader.js';
import { binaryFrom } from '../site/files/display.js';
import { lvglBinaryFrom } from '../site/files/lvgl.js';
import { anything, chance } from './pictures.js';

/** SECONDS=60 SEED=5 npm test looks longer, and elsewhere. A failure names the seed that repeats it. */
const SECONDS = Number(process.env.SECONDS ?? 3);
const SEED = Number(process.env.SEED ?? 1);

test('random pictures and settings keep every promise', { timeout: SECONDS * 1000 + 60_000 }, async (t) => {
  const end = performance.now() + SECONDS * 1000;
  let seed = SEED * 1_000_000;
  for (; performance.now() < end; seed++) {
    const random = chance(seed);
    const { pick, whole, next } = random;
    const { rgba, width, height } = anything(random);
    const settings = {
      mode: pick(['palette', 'palette', 'palette', 'palette', 'rgb565', 'grey', 'opacity', 'exact']),
      colours: pick([1, 2, 3, 4, 5, 16, 17, 64, 255, 256]),
      depth: pick([RGB888, RGB888, RGB565, RGB565, [6, 6, 6, 6], [5, 5, 5, 1], [4, 4, 4, 4], [3, 3, 2, 8], [2, 2, 2, 2], [whole(1, 8), whole(1, 8), whole(1, 8), whole(1, 8)]]),
      rounding: pick(['replicate', 'centered', 'truncate', 'high']),
      dither: pick(['floyd-steinberg', 'riemersma', 'ordered', 'none']),
      strength: pick([0, next(), 1]),
      space: pick(['oklab', 'srgb', 'linear']),
      isQuick: pick([true, false]),
      stencil: pick(['alpha', 'dark', 'bright']),
    };
    settings.pinned = Array.from({ length: Math.min(settings.colours, pick([0, 0, 0, 1, 3])) }, () => [whole(0, 255), whole(0, 255), whole(0, 255), pick([255, 90])]);
    const about = `seed ${seed}: ${width} x ${height}, ${JSON.stringify(settings)}`;
    try {
      const picture = finish(pictureFrom(rgba, width, height));
      const result = finish(reduce(picture, settings));
      const pixels = pixelsOf(result);
      const depth = settings.mode === 'rgb565' ? RGB565 : settings.depth;
      const isAll = depth.every((bits) => bits === 8);
      const levels = levelsFor(depth, isAll ? 'replicate' : settings.rounding).values;
      /** Whether so many channels of a pixel have values that can be stored. The modes with greys or opacities keep all of the opacity. */
      const isLegal = (pixel, channels) => pixel[3] === 0 || levels.slice(0, channels).every((values, c) => values.includes(pixel[c]));
      const seen = new Set(), before = new Set();
      let legal = true, sameOpacity = true, sameEnds = true, moreOpaque = false;
      for (let o = 0; o < pixels.length; o += 4) {
        seen.add(pixels.subarray(o, o + 4).join());
        before.add(rgba[o + 3] ? rgba.subarray(o, o + 4).join() : '');
        if (pixels[o + 3] > rgba[o + 3]) moreOpaque = true;
        if (pixels[o + 3] !== rgba[o + 3]) {
          sameOpacity = false;
          if (rgba[o + 3] === 0 || rgba[o + 3] === 255) sameEnds = false;
        }
        if (!isLegal(pixels.subarray(o, o + 4), settings.mode === 'palette' ? 4 : 3)) legal = false;
      }
      if (settings.mode === 'palette') {
        assert.ok(result.count <= settings.colours, `${result.count} colours`);
        assert.ok(settings.pinned.length > 0 || seen.size === result.count, 'every entry is used');
        if (settings.pinned.length === 0 && settings.colours > 1) assert.ok(sameEnds, 'opaque and transparent pixels stay that');
        assert.ok(legal, 'only colours that can be stored');
        if (isAll && before.size + settings.pinned.length <= settings.colours) assert.ok(result.difference.none, 'nothing had to change');
        assert.ok(result.stored.every((entry) => entry < result.count));
      }
      if (['rgb565', 'grey', 'opacity'].includes(settings.mode)) assert.ok(legal);
      if (['rgb565', 'grey'].includes(settings.mode) || (settings.mode === 'opacity' && settings.stencil === 'alpha' && !picture.opaque)) assert.ok(sameOpacity);
      if (settings.mode === 'opacity') assert.ok(!moreOpaque, 'nothing gets more opaque than it was');
      if (settings.mode === 'grey') assert.ok(result.count <= Math.max(...levels.slice(0, 3).map(({ length }) => length)));
      if (settings.mode === 'exact') assert.ok(result.difference.none);
      const { visible, psnr } = result.difference;
      assert.ok(visible >= 0 && visible < 150 && psnr > 0, JSON.stringify(result.difference));
      const back = await pixelsFrom(partsOf(pngFrom(result, { level: 'fast' })));
      for (let o = 0; o < pixels.length; o += 4) {
        if (back[o + 3] !== pixels[o + 3] || (back[o + 3] && [0, 1, 2].some((c) => back[o + c] !== pixels[o + c]))) {
          assert.fail(`the file differs at pixel ${o / 4}`);
        }
      }
      if (settings.mode !== 'exact') assert.ok(binaryFrom(result).length > 0);
      assert.ok(lvglBinaryFrom(result).length > 12);
    } catch (error) {
      throw new Error(`${about}: ${error.message}`, { cause: error });
    }
  }
  t.diagnostic(`${seed - SEED * 1_000_000} pictures`);
});
