import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import { Work } from '../site/app/work.js';

/** Stands in for a real worker: remembers what it is told, and says what the test wants. */
class FakeWorker {
  static all = [];

  constructor() {
    this.jobs = [];
    this.ended = false;
    FakeWorker.all.push(this);
  }

  postMessage(message) { this.jobs.push(message); }

  terminate() { this.ended = true; }

  /** Something about the newest job, or about an older one. */
  say(kind, more = {}, job = this.jobs.at(-1).job) { this.onmessage({ data: { job, kind, ...more } }); }
}

globalThis.Worker = FakeWorker;

const bitmap = { width: 100, height: 100, close() {} };

function start() {
  FakeWorker.all = [];
  const seen = [];
  const work = new Work({ news: (picture, data) => seen.push(`${data.kind} ${picture}`) });
  const settingsOf = () => FakeWorker.all[0].jobs.map(({ key }) => key);
  return { work, seen, worker: FakeWorker.all[0], settingsOf };
}

const job = (key, picture = 1) => ({ picture, key, shown: true, isQuick: false, written: true });
const quick = (key, picture = 1) => ({ picture, key, shown: true, isQuick: true, written: false });

test('while a slider is held, a job shows its result before the newest settings follow', () => {
  const { work, seen, worker, settingsOf } = start();
  work.look(quick('200 colours'));
  for (const key of ['150 colours', '100 colours', '64 colours']) work.look(quick(key));
  assert.deepEqual(settingsOf(), ['200 colours'], 'nothing disturbs it, however long it takes');
  worker.say('after', { bitmap, isLast: true });
  assert.deepEqual(seen, ['after 1'], 'its result is shown');
  assert.deepEqual(settingsOf(), ['200 colours', '64 colours'], 'the newest one follows, the others are skipped');
});

test('when the slider is let go, the best result for the last settings is looked for at once', () => {
  const { work, seen, worker, settingsOf } = start();
  work.look(quick('200 colours'));
  work.look(quick('16 colours'));
  work.look(job('16 colours'));
  assert.deepEqual(settingsOf(), ['200 colours', '16 colours']);
  assert.equal(worker.jobs[1].isQuick, false);
  worker.say('after', { bitmap, isLast: true }, worker.jobs[0].job);
  assert.deepEqual(seen, [], 'the old result comes too late');
  worker.say('after', { bitmap, isLast: false });
  worker.say('after', { bitmap, isLast: false });
  worker.say('written');
  assert.deepEqual(seen, ['after 1', 'after 1', 'written 1'], 'a good result first, then the best one and its file');
  assert.equal(worker.jobs.length, 2);
});

test('any other change replaces what is running', () => {
  const { work, settingsOf } = start();
  work.look(job('best'));
  work.look(job('small'));
  assert.deepEqual(settingsOf(), ['best', 'small']);
  work.look(quick('small', 2));
  assert.deepEqual(settingsOf(), ['best', 'small', 'small'], 'another picture never waits');
});

test('asking again for what is running doesn’t disturb it', () => {
  const { work, worker, settingsOf } = start();
  work.look(job('64 colours'));
  work.look(job('64 colours'));
  assert.deepEqual(settingsOf(), ['64 colours']);
  worker.say('after', { bitmap, isLast: false });
  work.look(job('64 colours'));
  assert.deepEqual(settingsOf(), ['64 colours'], 'nor while the best result is looked for');
});

test('back where it was, a slider doesn’t need another job', () => {
  const { work, worker, settingsOf } = start();
  work.look(quick('64 colours'));
  work.look(quick('80 colours'));
  work.look(quick('64 colours'));
  worker.say('after', { bitmap, isLast: true });
  assert.deepEqual(settingsOf(), ['64 colours']);
});

test('if there is nothing to do for the picture on screen, the worker stops and says no more', () => {
  const { work, seen, worker, settingsOf } = start();
  work.look(job('16 colours', 2)); // somebody picks another picture for a moment
  const { job: last } = worker.jobs[0];
  worker.say('progress', { share: 0.3 });
  work.rest(); // and goes back to one that is ready
  assert.equal(worker.jobs.at(-1).stop, true);
  for (const kind of ['progress', 'after', 'written']) worker.say(kind, { bitmap, isLast: false }, last);
  assert.deepEqual(seen, ['progress 2'], 'or its row in the list would look busy for ever');
  work.look(job('16 colours', 2));
  assert.deepEqual(settingsOf().filter(Boolean), ['16 colours', '16 colours'], 'it begins again when it is on screen again');
});

test('while the best result is looked for or its file is written, a new job starts at once', () => {
  const { work, worker, settingsOf } = start();
  work.look(job('200 colours'));
  worker.say('after', { bitmap, isLast: false });
  work.look(quick('100 colours'));
  assert.deepEqual(settingsOf(), ['200 colours', '100 colours']);
  work.look(job('100 colours'));
  worker.say('after', { bitmap, isLast: false });
  worker.say('writing');
  work.look(quick('50 colours'));
  assert.deepEqual(settingsOf(), ['200 colours', '100 colours', '100 colours', '50 colours']);
  assert.ok(!worker.ended, 'a small file is written in no time');
});

test('writing a large file is not waited for: its worker is replaced', () => {
  const { work, worker } = start();
  work.look(job('200 colours'));
  worker.say('after', { bitmap: { width: 4000, height: 3000 }, isLast: false });
  worker.say('writing');
  work.look(quick('100 colours'));
  assert.ok(worker.ended);
  assert.deepEqual(FakeWorker.all[1].jobs.map(({ key }) => key), ['100 colours']);
});

/* ---- all the other pictures ---- */

/** A computer with so many cores, and pictures with so many pixels. Gives the jobs of all workers but the first one. */
function batch(cores, pixels = {}) {
  FakeWorker.all = [];
  Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: cores }, configurable: true });
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout'] });
  const seen = [];
  const work = new Work({ news: (picture, data, key) => seen.push(`${data.kind} ${picture} ${key}`), pixels: (picture) => pixels[picture] ?? 1000 });
  const others = () => FakeWorker.all.slice(1);
  const pictures = () => others().filter(({ ended }) => !ended).map(({ jobs }) => (jobs.at(-1).stop ? 'stopped' : jobs.at(-1).picture));
  const later = (...messages) => { work.later(messages, false); mock.timers.tick(0); };
  return { work, seen, others, pictures, later };
}
const background = (picture, key = 'a') => ({ picture, key, shown: false, isQuick: false, written: true });
const PHOTO = 12e6;

afterEach(() => mock.timers.reset());

test('small pictures are worked on by as many workers as there is room for, large ones only by a few', () => {
  const small = batch(8);
  small.later(...Array.from({ length: 20 }, (_, i) => background(i + 1)));
  assert.deepEqual(small.pictures(), [1, 2, 3, 4, 5, 6, 7]);
  small.others()[2].say('written');
  assert.deepEqual(small.pictures(), [1, 2, 8, 4, 5, 6, 7], 'the next one follows');
  assert.equal(small.others()[0].jobs[0].hands, 1);

  const large = batch(16, { 1: 500, 2: PHOTO, 3: PHOTO, 4: PHOTO, 5: PHOTO });
  large.later(...[1, 2, 3, 4, 5].map((picture) => background(picture)));
  assert.deepEqual(large.pictures(), [1, 2, 3, 4], 'three large ones at the same time');
  assert.deepEqual(large.others().map(({ jobs }) => jobs[0].hands), [1, 4, 4, 4], 'each may use some of the other cores');
});

test('the picture on screen comes first', () => {
  const weak = batch(2);
  weak.work.look(job('a'));
  weak.later(background(2));
  assert.deepEqual(weak.pictures(), [], 'a small computer only does one thing');
  FakeWorker.all[0].say('after', { bitmap, isLast: false });
  FakeWorker.all[0].say('written');
  assert.deepEqual(weak.pictures(), [2]);

  const strong = batch(8);
  strong.work.look(job('a'));
  strong.later(...[2, 3, 4, 5, 6].map((picture) => background(picture)));
  assert.equal(strong.pictures().length + Work.hands, 7, 'the others only get the cores that it doesn’t need');
});

test('with other settings, only what doesn’t fit any more begins again', () => {
  const { others, pictures, later, seen } = batch(4);
  later(background(1), background(2), background(3), background(4));
  assert.deepEqual(pictures(), [1, 2, 3]);
  later(background(1), background(2, 'b'), background(4), background(5));
  assert.equal(others()[0].jobs.length, 1, 'the first one is not disturbed');
  assert.deepEqual(pictures(), [1, 2, 4]);
  assert.equal(others()[1].jobs.at(-1).key, 'b');
  others()[1].say('written', {}, others()[1].jobs[0].job);
  assert.deepEqual(seen, [], 'an old result comes too late');
  others()[1].say('written');
  assert.deepEqual(seen, ['written 2 b']);
});

test('while the settings change, nothing begins', () => {
  const { work, others } = batch(4);
  for (const key of ['a', 'b', 'c']) {
    work.later([background(1, key)], true);
    mock.timers.tick(500);
  }
  assert.deepEqual(others(), []);
  mock.timers.tick(100);
  assert.deepEqual(others()[0].jobs.map(({ key }) => key), ['c']);
});

test('workers with nothing to do only stay if their last picture was small', () => {
  const { others, later } = batch(8, { 1: 500, 2: PHOTO, 3: PHOTO });
  later(background(1), background(2), background(3));
  for (const worker of others()) worker.say('written');
  assert.deepEqual(others().map(({ ended }) => ended), [false, true, true]);
  later(background(4));
  assert.deepEqual(others()[0].jobs.map(({ picture }) => picture), [1, 4]);
  assert.equal(others().length, 3);
});

/* ---- when something fails ---- */

/** What a browser says if it can't load a worker, or if something goes wrong inside one. */
const breaks = (worker, message = undefined) => worker.onerror({ message, preventDefault() {} });

test('without a connection, nobody hires workers for ever', () => {
  const { seen, others, later } = batch(16);
  later(...Array.from({ length: 30 }, (_, i) => background(i + 2)));
  let tried = 0;
  while (tried < others().length && tried < 100) breaks(others()[tried++]);
  assert.equal(tried, 8, 'as many as there would have been');
  assert.deepEqual([seen.length, FakeWorker.all[0].jobs.length], [0, 1], 'the first worker is there from the beginning, so it does it all');
  breaks(FakeWorker.all[0]);
  assert.equal(seen.length, 30);
  assert.equal(new Set(seen).size, 30, 'every picture says once that it can’t be worked on');
  assert.ok(seen.every((text) => text.startsWith('failed')));

  later(background(2)); // there is a connection again, or somebody has changed something
  assert.deepEqual(others().at(-1).jobs.map(({ picture }) => picture), [2]);
  others().at(-1).say('written');
  assert.equal(seen.at(-1), 'written 2 a');
});

test('without a connection, the first worker does the list as well, but the picture on screen comes first', () => {
  const { work, seen, others, later } = batch(16);
  const [front] = FakeWorker.all;
  const last = () => { const { stop, picture, shown } = front.jobs.at(-1); return stop ? 'nothing' : `${picture}${shown ? ' on screen' : ''}`; };
  later(...[2, 3, 4].map((picture) => background(picture)));
  for (const worker of others()) breaks(worker);
  assert.equal(last(), '2');
  front.say('written');
  assert.equal(last(), '4');
  work.look(quick('a', 4)); // somebody picks just that one
  assert.equal(last(), '4 on screen', 'it wouldn’t be shown otherwise');
  later(background(3));
  breaks(others().at(-1)); // after every change, there is one more attempt
  assert.equal(last(), '4 on screen');
  front.say('after', { bitmap, isLast: true });
  assert.equal(last(), '3');
  front.say('written');
  assert.deepEqual(seen, ['written 2 a', 'after 4 a', 'written 3 a']);
});

test('without a connection, a worker that writes a large file isn’t given up', () => {
  const { work } = batch(8);
  const [front] = FakeWorker.all;
  const photo = { width: 4000, height: 3000, close() {} };
  for (const onLine of [false, true]) {
    navigator.onLine = onLine;
    work.look(job(`first, ${onLine}`));
    front.say('after', { bitmap: photo, isLast: false });
    front.say('writing');
    work.look(job(`second, ${onLine}`));
    assert.equal(front.ended, onLine, onLine ? 'another one is there sooner' : 'the next job waits');
  }
});

test('workers that are there finish the list if no more can be loaded', () => {
  const { seen, others, later } = batch(16);
  later(...Array.from({ length: 12 }, (_, i) => background(i + 2)));
  const [good, ...rest] = others();
  for (const worker of rest) breaks(worker);
  for (let i = 0; i < 12; i++) for (const worker of [FakeWorker.all[0], good]) if (worker.jobs.length > 0) worker.say('written');
  assert.equal(others().length, 8, 'no more were tried');
  assert.deepEqual(seen.toSorted(), Array.from({ length: 12 }, (_, i) => `written ${i + 2} a`).toSorted(), 'each picture once');
});

test('after an update of the page, new workers are of no use, and the first one does it all', () => {
  const { seen, others, later } = batch(16);
  later(...[2, 3, 4].map((picture) => background(picture)));
  for (const worker of others()) worker.say('failed', { isLost: true });
  assert.deepEqual([others().map(({ ended }) => ended), seen], [[true, true, true], []]);
  for (let i = 0; i < 3; i++) FakeWorker.all[0].say('written');
  assert.deepEqual(seen.toSorted(), ['written 2 a', 'written 3 a', 'written 4 a']);
});

test('the page hires helpers for a worker, and they end with it', () => {
  const { work, worker } = start();
  work.look(job('16 colours'));
  worker.say('hire', { count: 2 }, undefined);
  const helpers = FakeWorker.all.slice(1);
  assert.equal(helpers.length, 2);
  const given = worker.jobs.filter(({ helper }) => helper).map(({ number }) => number);
  assert.deepEqual([given, helpers.map(({ jobs }) => Boolean(jobs[0].master))], [[1, 2], [true, true]]);
  breaks(helpers[1]);
  assert.deepEqual([worker.jobs.at(-1).lost, helpers[1].ended], [2, true], 'the worker knows that nobody will answer');
  breaks(worker, 'out of memory');
  assert.deepEqual(helpers.map(({ ended }) => ended), [true, true]);
  work.look(job('16 colours'));
  const { length } = FakeWorker.all;
  worker.say('hire', { count: 2 }, undefined);
  assert.equal(FakeWorker.all.length, length, 'nobody listens to a worker that has been replaced');
  for (const { jobs } of [worker, ...helpers]) for (const { master, helper } of jobs) (master ?? helper)?.close(); // or the test would never end
});

test('a worker that breaks down without any work is only replaced when there is some', () => {
  const { work, seen, worker } = start();
  breaks(worker);
  assert.equal(FakeWorker.all.length, 1);
  assert.deepEqual(seen, []);
  work.look(job('16 colours'));
  assert.equal(FakeWorker.all.length, 2);
  breaks(worker, 'too late');
  assert.deepEqual(seen, [], 'the old one doesn’t matter any more');
  breaks(FakeWorker.all[1], 'out of memory');
  assert.deepEqual(seen, ['failed 1']);
});

test('a drawing is painted when it is its turn, and only if somebody still wants it', async () => {
  const { work, worker } = start();
  const painted = [];
  const drawing = (picture) => ({ ...job('16 colours', picture), file: async () => { painted.push(picture); return `picture of ${picture}`; } });
  work.look(drawing(1));
  work.look(drawing(2));
  await null;
  await null;
  assert.deepEqual(painted, [1, 2]);
  assert.deepEqual(worker.jobs.map(({ file }) => file), ['picture of 2']);
  work.look(drawing(3));
  work.rest();
  await null;
  await null;
  assert.equal(worker.jobs.at(-1).stop, true, 'nothing follows');
});

test('after a job that failed, the newest settings follow too', () => {
  const { work, seen, worker, settingsOf } = start();
  work.look(quick('200 colours'));
  work.look(quick('100 colours'));
  worker.say('failed', { message: 'too large' });
  assert.deepEqual(seen, ['failed 1']);
  assert.deepEqual(settingsOf(), ['200 colours', '100 colours']);
});
