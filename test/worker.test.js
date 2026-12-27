import test from 'node:test';
import assert from 'node:assert/strict';

import { pngFrom } from '../site/files/png-writer.js';
import { finish, pictureFrom } from '../site/reducer/picture.js';
import { reduce } from '../site/reducer/reduce.js';
import { button } from './pictures.js';

/* What the worker needs of a browser. A bitmap only has to have a size here. */
globalThis.self = { postMessage: (data) => said.push(data) };
globalThis.ImageData = class {
  constructor(data, width, height) { Object.assign(this, { data, width, height }); }
};
globalThis.createImageBitmap = async ({ width, height }) => ({ width, height, close() {} });

/** What the worker has said, but the page hasn't heard yet. */
const said = [];

/** The worker keeps a line to itself open. Without closing it, the test would never end. */
const lines = [];
const { MessageChannel: Line } = globalThis;
globalThis.MessageChannel = function MessageChannel() {
  const line = new Line();
  lines.push(line);
  return line;
};
test.after(() => { for (const { port1 } of lines) port1.close(); });

/** The page's end of the line to the worker. The worker itself runs right here. */
globalThis.Worker = class {
  postMessage(message) { self.onmessage({ data: message }); }

  terminate() {}
};

await import('../site/app/worker.js');
const { Work } = await import('../site/app/work.js');

const until = async (isSo) => {
  for (let i = 0; i < 20000 && !isSo(); i++) await new Promise((resolve) => { setTimeout(resolve, 1); });
  assert.ok(isSo(), 'the worker is done in time');
};
const hasSaid = (kind) => said.some((data) => data.kind === kind);

const pngOf = ({ rgba, width, height }) => new Blob([pngFrom(finish(reduce(finish(pictureFrom(rgba, width, height)), { mode: 'exact' })), { level: 'fast' })], { type: 'image/png' });
let lastJob = 1e6;
const jobFor = (file, source, more = {}) => ({
  job: ++lastJob, picture: 1, file, source, box: null, format: 'png', ground: null, original: '', shown: false, isQuick: false, written: true, key: source,
  settings: { colours: 4 }, options: { level: 'fast' }, ...more,
});
const tell = (message) => self.onmessage({ data: message });

test('the original comes again if the page couldn’t take it the first time', async () => {
  const { rgba, width, height } = button(64);
  const file = new Blob([pngFrom(finish(reduce(finish(pictureFrom(rgba, width, height)), { mode: 'exact' })))], { type: 'image/png' });

  /** What is on screen, in which size. If one side gets another size, the other one becomes empty, as in viewer.js. */
  const screen = { before: null, after: null };
  let name = '';
  const work = new Work({
    news(_, { kind, bitmap, original }) {
      if (kind !== 'before' && kind !== 'after') return;
      const other = kind === 'before' ? 'after' : 'before';
      screen[kind] = `${bitmap.width} x ${bitmap.height}`;
      if (screen[other] !== screen[kind]) screen[other] = null;
      if (kind === 'before') name = original;
    },
    original: () => (screen.before ? name : ''),
  });
  const { worker } = work.front;
  const hear = () => { for (const data of said.splice(0)) worker.onmessage({ data }); };
  const job = (box, isQuick) => ({
    picture: 1, file, source: '1', box, format: 'png', ground: [0, 0, 0], shown: true, isQuick, written: !isQuick, thumbnail: false,
    key: JSON.stringify(box), settings: { colours: 16 }, options: { variable: 'icon', level: 'fast' },
  });
  const choose = async (box) => {
    work.look(job(box, true)); // a click says "input" …
    await until(() => hasSaid('before'));
    work.look(job(box, false)); // … and "change" right after it. By now the worker may already have sent the original.
    await until(() => hasSaid('written'));
    hear();
  };

  await choose({ width: 60, height: 30, fit: 'cover' });
  assert.deepEqual(screen, { before: '60 x 30', after: '60 x 30' });
  await choose({ width: 60, height: 30, fit: 'inside' });
  assert.deepEqual(screen, { before: '30 x 30', after: '30 x 30' }, 'both sides show something, in the same size');
});

test('running through the list only opens the last picture', async () => {
  let opened = 0;
  const file = pngOf(button(32));
  const watched = { arrayBuffer: async () => { opened += 1; return file.arrayBuffer(); } };
  said.length = 0;
  for (let i = 0; i < 9; i++) tell(jobFor(watched, `picture ${i}`));
  await until(() => hasSaid('written'));
  assert.deepEqual(said.filter(({ kind }) => kind === 'written').map(({ key }) => key), ['picture 8']);
  assert.ok(opened <= 2, `${opened} were opened`);
});

test('if the original is gone, a finished PNG file can still be shown', async () => {
  const file = pngOf(button(32));
  const gone = { arrayBuffer: async () => { throw new Error('NotReadableError'); } };
  const about = { transparent: true, notes: [] };
  said.length = 0;
  tell(jobFor(gone, 'gone', { shown: true, written: false, ready: { file, about } }));
  await until(() => hasSaid('after'));
  const [{ kind, bitmap, problem, isLast, about: same }] = said;
  assert.deepEqual([kind, bitmap.width, isLast, same], ['after', 32, true, about]);
  assert.match(problem, /file can’t be read/);
  said.length = 0;
  tell(jobFor(gone, 'gone')); // with other settings, there is nothing to work on
  await until(() => hasSaid('failed'));
  assert.match(said[0].message, /file can’t be read/);
});

/** What the helpers have got to do, and which of them will break down over it. */
const parts = [], breaking = new Set();

/** A second worker with a memory of its own, connected with the first one as the page does it. */
async function helperFor(number) {
  const { onmessage } = self;
  await import(`../site/app/worker.js?${number}`); // the same code once more
  const { onmessage: helper } = self;
  self.onmessage = onmessage;
  const { port1, port2 } = new MessageChannel();
  helper({ data: { master: port1 } });
  const { onmessage: hear } = port1;
  port1.onmessage = (event) => {
    if (event.data.part) parts.push(number);
    if (event.data.part && breaking.has(number)) tell({ lost: number, reason: 'out of memory' });
    else hear(event);
  };
  onmessage({ data: { helper: port2, number } });
}

test('whatever happens to the helpers of a large picture, the file is always the same', async () => {
  const width = 800, height = 640;
  const rgba = new Uint8Array(width * height * 4).fill(255);
  for (let y = 0, o = 0; y < height; y++) for (let x = 0; x < width; x++, o += 4) rgba[o] = rgba[o + 1] = rgba[o + 2] = (x * 255 / width) | 0;
  const file = pngOf({ rgba, width, height });

  /** Work on it once. Gives how many helpers the page was asked for, and which ones got something to do. */
  const files = new Set();
  const work = async (hands) => {
    said.length = 0;
    parts.length = 0;
    tell(jobFor(file, 'large', { hands }));
    await until(() => hasSaid('written') || hasSaid('failed'));
    const shares = said.filter(({ kind }) => kind === 'progress').map(({ share }) => share);
    assert.deepEqual(shares, shares.toSorted((a, b) => a - b), 'it never goes back');
    files.add(Buffer.from(await said.at(-1).file.arrayBuffer()).toString('base64'));
    return [said.find(({ kind }) => kind === 'hire')?.count ?? 0, [...new Set(parts)].sort()];
  };

  assert.deepEqual(await work(1), [0, []]);
  assert.deepEqual(await work(3), [3, []], 'as long as nobody comes, it works alone');
  for (const number of [1, 2, 3]) await helperFor(number);
  assert.deepEqual(await work(3), [0, [1, 2, 3]]);
  breaking.add(1);
  assert.deepEqual(await work(3), [0, [1, 2, 3]]);
  breaking.add(2).add(3);
  assert.deepEqual(await work(3), [1, [2, 3]], 'the page is asked for another one');
  assert.deepEqual(await work(3), [2, []]);
  assert.equal(files.size, 1);
});

test('a worker that is newer than the page doesn’t even begin', async () => {
  said.length = 0;
  self.wanted = '0.9.0';
  tell(jobFor(pngOf(button(32)), 'old page'));
  delete self.wanted;
  await until(() => hasSaid('failed'));
  assert.deepEqual(said.map(({ kind, isLost }) => [kind, isLost]), [['failed', true]]);
  assert.match(said[0].message, /new version/);
});
