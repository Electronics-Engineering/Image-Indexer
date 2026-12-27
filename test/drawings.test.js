import test from 'node:test';
import assert from 'node:assert/strict';

import { isDrawing, ownSize, paintedSize } from '../site/app/drawings.js';

const sizeOf = (said) => { const { width, height } = ownSize((name) => said[name] ?? null); return `${+width.toFixed(2)} x ${+height.toFixed(2)}`; };

test('a drawing says how large it is, in several ways', () => {
  assert.equal(sizeOf({ width: '48', height: '32px', viewBox: '0 0 24 24' }), '48 x 32');
  assert.equal(sizeOf({ width: '1em', height: '10mm' }), '16 x 37.8');
  assert.equal(sizeOf({ viewBox: '0 -960 960 480' }), '960 x 480', 'without a size, one unit of the view box is a pixel');
  assert.equal(sizeOf({ width: '100%', height: '100%', viewBox: '0,0,2400,240' }), '2400 x 240');
  assert.equal(sizeOf({ width: '48', viewBox: '0 0 24 12' }), '48 x 24', 'one side is enough');
  assert.equal(sizeOf({ height: '48', viewBox: '0 0 24 12' }), '96 x 48');
  assert.equal(sizeOf({ width: '0', height: 'auto', viewBox: '0 0 24 24' }), '24 x 24', 'nonsense counts for nothing');
  assert.equal(sizeOf({}), '300 x 150', 'as everywhere on the web');
  assert.equal(sizeOf({ viewBox: '0 0 0 0' }), '300 x 150');
});

test('a drawing is painted in the size that is wanted', () => {
  const icon = { width: 24, height: 24 };
  const at = (own, width, height, more) => { const { whole, x, y, ...part } = paintedSize(own, width ? { width, height, fit: 'inside', grows: true, ...more } : null); return `${part.width} x ${part.height} at ${x}, ${y} of ${whole.width} x ${whole.height}`; };
  assert.equal(at(icon), '24 x 24 at 0, 0 of 24 x 24');
  assert.equal(at(icon, 320, 240), '240 x 240 at 0, 0 of 240 x 240', 'it can get larger, because it has no pixels');
  assert.equal(at(icon, 1920, 1080, { grows: false }), '24 x 24 at 0, 0 of 24 x 24', '“at most” is only a limit');
  assert.equal(at({ width: 3000, height: 1500 }, 800, 600, { grows: false }), '800 x 400 at 0, 0 of 800 x 400');
  assert.equal(at(icon, 320, 240, { fit: 'cover' }), '320 x 240 at 0, 40 of 320 x 320');
  assert.equal(at({ width: 40000, height: 100 }), '4096 x 10 at 0, 0 of 4096 x 10', 'nobody needs 40,000 pixels without asking for them');
  assert.equal(at({ width: 0.4, height: 0.4 }), '1 x 1 at 0, 0 of 1 x 1');
});

test('a file is a drawing by its type or its name', () => {
  assert.deepEqual([['a.svg', ''], ['a.SVG', ''], ['a', 'image/svg+xml'], ['a.png', 'image/png'], ['svg.png', '']].map(([name, type]) => isDrawing({ name, type })), [true, true, true, false, false]);
});
