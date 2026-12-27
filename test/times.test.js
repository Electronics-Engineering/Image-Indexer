import test from 'node:test';
import assert from 'node:assert/strict';

import { checked } from '../site/reducer/reduce.js';
import { isLookedAt, sharesOf, sumOf, timesOf } from '../site/reducer/times.js';
import { Pace, guessedSize, timeFor } from '../site/app/duration.js';
import { START, orderOf } from '../site/app/order.js';

test('shares follow each other from 0 to 1, as long as the times', () => {
  const shares = sharesOf({ one: 10, nothing: 0, two: 30 });
  assert.deepEqual(shares, { one: [0, 0.25], nothing: [0.25, 0.25], two: [0.25, 1] });
  assert.deepEqual(sharesOf({ nothing: 0 }), { nothing: [0, 0] });
});

test('the time grows with the picture, and gets shorter with more hands', () => {
  const time = (pixels, settings, hands) => sumOf(timesOf(pixels, checked(settings), hands));
  assert.ok(time(8e6, { colours: 18 }) > time(1e6, { colours: 18 }) + 3000);
  assert.ok(time(8e6, { colours: 256 }) > time(8e6, { colours: 18 }));
  assert.ok(time(8e6, { colours: 18 }, 8) < time(8e6, { colours: 18 }) * 0.7);
  assert.ok(time(8e6, { colours: 18, isQuick: true }) < time(8e6, { colours: 18 }) * 0.4);
  for (const settings of [{ mode: 'exact' }, { mode: 'grey' }, { mode: 'opacity' }, { mode: 'rgb565' }, { dither: 'none' }, { strength: 0 }]) {
    assert.ok(time(1e6, settings) > 0 && Number.isFinite(time(1e6, settings)), JSON.stringify(settings));
  }
});

test('in a batch, a photo counts much more than an icon', () => {
  const time = (width, height, changes = {}) => timeFor(orderOf({ ...START, ...changes }), { width, height });
  assert.ok(time(5120, 2160) > 60 * time(48, 48), 'measured: 20 s and 0.15 s');
  assert.ok(time(5120, 2160, { size: '320x240' }) < time(5120, 2160) / 4, 'if it gets smaller, there is less to do');
  for (const changes of [{ kind: 'exact' }, { level: 'fast' }, ...['i1', 'i8', 'l8', 'a8', 'c16', 'c24'].flatMap((way) => [16, 24].map((depth) => ({ kind: 'display', way, depth: String(depth) })))]) {
    assert.ok(Number.isFinite(time(800, 480, changes)) && time(800, 480, changes) > 20, JSON.stringify(changes));
  }
});

test('the size of a picture is guessed until it is known', () => {
  const pixels = (size, type) => { const { width, height } = guessedSize({ size, type }); return width * height; };
  assert.ok(pixels(3000, 'image/png') < 10_000, 'an icon');
  assert.ok(pixels(2.2e6, 'image/jpeg') > 5e6, 'a photo');
  assert.deepEqual(guessedSize({ size: 0, type: '' }), { width: 1, height: 1 });
});

test('the time that is left follows from how fast it has been', () => {
  const pace = new Pace();
  assert.equal(pace.left(0, 1000), null, 'nobody knows at the beginning');
  assert.equal(pace.left(0.25, 3000), 6000);
  assert.equal(pace.left(0.5, 5000), 4000);
  pace.restart();
  assert.equal(pace.left(0.5, 9000), null);
  assert.equal(pace.left(0.75, 10000), 1000, 'only what came after the change counts');
  assert.equal(pace.left(0.1, 11000), null, 'more pictures were added');
});

test('only small pictures get a second look if it has to be quick', () => {
  const settings = checked({});
  assert.ok(isLookedAt(3e6, { ...settings, isQuick: true }) && !isLookedAt(5e6, { ...settings, isQuick: true }) && isLookedAt(5e6, settings));
  assert.ok(!isLookedAt(1e6, { ...settings, dither: 'ordered' }) && !isLookedAt(1e6, { ...settings, strength: 0 }));
});
