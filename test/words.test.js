import test from 'node:test';
import assert from 'node:assert/strict';

import { change, count, hex, size, some, time, working } from '../site/app/words.js';

test('sizes, changes, times and colours', () => {
  assert.deepEqual([0, 999, 1009, 1024, 15258, 1022976, 3365000, 2.5 * 1024 ** 3].map(size), ['0 B', '999 B', '1,009 B', '1 KB', '14.9 KB', '999 KB', '3.21 MB', '2.5 GB']);
  assert.equal(size(1023.6 * 1024), '1 MB');
  assert.deepEqual([[100, 15], [100, 100], [1000, 5], [100, 131], [100, 470], [100, 0]].map(([before, after]) => change(before, after)), ['85% smaller', '', '99.5% smaller', '31% larger', '4.7× as large', '100% smaller']);
  assert.deepEqual([85, 412, 12500].map(time), ['85 ms', '0.4 s', '12.5 s']);
  assert.equal(count(48211), '48,211');
  assert.deepEqual([some(['a']), some([...'abcdef']), some([...'abcdefgh'])], ['a', 'a, b, c, d, e, f', 'a, b, c, d, e and 3 more'], 'never “and 1 more”');
  assert.deepEqual([hex([4, 106, 69]), hex([4, 106, 69, 128])], ['#046A45', '#046A4580']);
});

test('the button says what the page does and how long it will still take', () => {
  const say = (share, seconds, isWriting = false) => working({ share, left: seconds === null ? null : seconds * 1000, isWriting });
  assert.equal(say(0.436, null), 'Optimizing 43%', 'at the beginning, nobody knows how long it takes');
  assert.equal(say(0.436, 9.6), 'Optimizing 43%, about 10 s left');
  assert.equal(say(0.98, 0.7), 'Optimizing 98%', 'the last moment isn’t worth counting');
  assert.equal(say(0.02, 150), 'Optimizing 2%, about 3 min left');
  assert.equal(say(0.8, 3, true), 'Writing the file, about 3 s left');
  assert.equal(say(1, 0, true), 'Writing the file');
  assert.equal(say(0.999, null), 'Optimizing 99%', 'it is only done when it is done');
  assert.equal(working({ share: 0.5, left: 40000, isWriting: false }, ''), '50%, about 40 s left', 'where there is less room');
});
