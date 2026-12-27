/**
 * Everything that takes time, away from the page, so that it never stands still.
 *
 * A worker does one job after the other: open a file, reduce its colours, write the result. It keeps the last picture,
 * because the next job mostly is the same one with other settings. While it reduces colours, a new job ends the old one.
 * Only writing a file can't be interrupted; the page then replaces the worker, see work.js.
 *
 * For a large picture, a worker asks the page for helpers, which run the same code, and gives them parts of its work.
 */

import { timesFor } from './duration.js';
import { OUTDATED, VERSION } from './hire.js';
import { open } from './open.js';
import { FORMATS } from './outputs.js';
import { zipOf } from '../files/zip.js';
import { lookAgain } from '../reducer/dither/reconsider.js';
import { factsOf } from '../reducer/facts.js';
import { pictureFrom } from '../reducer/picture.js';
import { flatten, pixelsOf, reduce } from '../reducer/reduce.js';
import { resize, sizeFor } from '../reducer/resize.js';
import { sharesOf } from '../reducer/times.js';

/**
 * @typedef {Object} Job
 * @property {number} job      its number; a higher one replaces a lower one
 * @property {number} picture  which picture it is about
 * @property {Blob} file
 * @property {string} source  what the file is called. A drawing has another one for each size
 * @property {Object} settings  for reduce()
 * @property {{ width: number, height: number, fit: 'inside' | 'cover' } | null} box  the new size
 * @property {string} format   a key of FORMATS
 * @property {number[] | null} ground  red, green and blue behind transparent pixels, or nothing if they stay transparent
 * @property {{ variable: string, bits?: number, swapped?: boolean, rounding?: string, level?: 'best' | 'fast' }} options  for the file
 * @property {boolean} shown      whether the page wants to see it
 * @property {string} original    what the page shows as the original right now, in the words of this worker
 * @property {boolean} isQuick    whether a good result is enough, because the settings are just changing
 * @property {boolean} written    whether the page wants the file
 * @property {{ file: Blob, about: Object } | null} [ready]  a PNG file that is already there, so that it only has to be shown
 * @property {string} key         what the page calls these settings
 * @property {number} [hands]     how many helpers may share the work
 * @property {boolean} [stop]     there is nothing to do any more
 */

/** Work goes on for so many milliseconds until the worker looks for a new job. */
const SLICE = 40;
/** So long the page has to ask for something newer before a file is written. */
const BREATH = 60;

class Replaced extends Error {}

/** Say something to whoever has given the work: the page, or the worker that this one helps. */
let say = (...message) => self.postMessage(...message);

let current = 0; // number of the newest job
let hands = 1; // helpers for it
let begin = 0; // when it began
let opened = null; // the last file: { source, ...Opened }
let turn = Promise.resolve(); // files are opened one after the other
let prepared = null; // the last picture in the wanted size: { key, source, rgba, resized }

const pause = (() => {
  const { port1, port2 } = new MessageChannel(); // unlike a timer, this takes no time at all
  const waiting = [];
  port1.onmessage = () => waiting.shift()();
  return () => new Promise((resolve) => { waiting.push(resolve); port2.postMessage(0); });
})();

/** Say how far a job is, and how many milliseconds are left if it goes on like that. */
function tell(job, share, kind = 'progress') {
  say({ job, kind, share, left: (performance.now() - begin) * (1 - share) / Math.max(share, 0.001) });
}

/** Run a generator, tell the page how far it is, and give up if there is a new job. */
async function follow(job, steps, from, to) {
  const scaled = (share) => from + (to - from) * share;
  let since = performance.now();
  let step = steps.next();
  while (!step.done) {
    const { value } = step;
    if (typeof value === 'object') await shareOut(job, value, scaled);
    else if (performance.now() - since > SLICE) {
      tell(job, scaled(value));
      await pause();
      if (job !== current) throw new Replaced();
      since = performance.now();
    }
    step = steps.next();
  }
  return step.value;
}

/* ---- helpers ---- */

/** Another worker that does parts of the work of this one. */
class Helper {
  /** @param {MessagePort} port  the line to it */
  constructor(port) {
    this.port = port;
    port.onmessage = ({ data }) => {
      if (data.job !== this.job) return;
      if (data.kind === 'progress') this.heard(data.share);
      if (data.kind === 'part') this.resolve(data.result);
      if (data.kind === 'failed') this.reject(new Error(data.message));
    };
  }

  do(job, part, heard) {
    return new Promise((resolve, reject) => {
      if (this.problem) throw this.problem; // nobody would answer
      Object.assign(this, { job, heard, resolve, reject });
      this.port.postMessage({ job, part }, Object.values(part).filter(ArrayBuffer.isView).map(({ buffer }) => buffer));
    });
  }

  /** There is a newer job. */
  stop(job) {
    this.port.postMessage({ job, stop: true });
    this.reject?.(new Replaced());
  }

  /** It is gone, or never was there. */
  lose(problem) {
    this.problem = problem;
    this.reject?.(problem);
  }
}

/** @type {Map<number, Helper>} by the numbers that the page gives them */
const helpers = new Map();
let asked = 0; // how many there are or will be soon
/** For a picture with fewer pixels, helpers wouldn't be worth it. */
const LARGE = 5e5;

/** Helpers need a moment to start. So the page is asked for them as soon as it is clear that there will be work for them. */
function hireFor(pixels) {
  if (asked >= hands || hands < 2 || pixels < LARGE) return;
  self.postMessage({ kind: 'hire', count: hands - asked });
  asked = hands;
}

/** Do all parts of some work: several at the same time if there are helpers, or one after the other. */
async function shareOut(job, { run: steps, count, part, done, from, to }, scaled) {
  const at = (share) => scaled(from + (to - from) * share);
  /** Without helpers, which some browser may not allow, it only takes longer. */
  const alone = async (parts) => {
    let ready = count - parts.length;
    for (const i of parts) done(i, await follow(job, steps(part(i, true)), at(ready / count), at(++ready / count)));
  };
  const crew = [...helpers.values()].slice(0, Math.min(hands, count));
  if (crew.length < 2) {
    await alone(Array.from({ length: count }, (_, i) => i));
    return;
  }
  const shares = new Float64Array(count), left = [];
  let next = 0, told = 0;
  const heard = (i, share) => {
    shares[i] = share;
    if (performance.now() - told < SLICE) return;
    told = performance.now();
    tell(job, at(shares.reduce((sum, one) => sum + one) / count));
  };
  await Promise.all(crew.map(async (helper) => {
    while (next < count) {
      const i = next++;
      try {
        done(i, await helper.do(job, part(i), (share) => heard(i, share)));
        heard(i, 1);
      } catch (error) {
        if (error instanceof Replaced) throw error;
        left.push(i);
        return; // this one is of no use any more
      }
    }
  }));
  while (next < count) left.push(next++);
  await alone(left);
}

/** The only work that is shared: a part of the second look, see reconsider.js. */
async function help({ job, part }) {
  const result = await follow(job, lookAgain(part), 0, 1);
  say({ job, kind: 'part', result }, [result.buffer]);
}

/* ---- one job ---- */

/** Opening can't be interrupted. If somebody runs through the list, only the last picture is opened, not one after the other. */
function openFor(job) {
  const mine = turn.then(async () => {
    if (job.job !== current) throw new Replaced();
    if (opened && opened.source === job.source) return opened;
    opened = null;
    prepared = null; // room for the next one
    const file = await open(job.file);
    if (job.job !== current) throw new Replaced();
    opened = { source: job.source, opaque: isOpaque(file.rgba), ...file };
    return opened;
  });
  turn = mine.catch(() => {});
  return mine;
}

function isOpaque(rgba) {
  for (let o = 3; o < rgba.length; o += 4) if (rgba[o] !== 255) return false;
  return true;
}

/** The picture in the wanted size and on its ground, with its colours counted. */
async function prepare({ job, source: name, box, ground }, from, to) {
  const key = JSON.stringify([name, box, ground]);
  if (prepared?.key === key) return prepared;
  prepared = null;
  let { rgba, width, height } = opened;
  let resized = false;
  let fractions = null;
  if (box) {
    const size = sizeFor(width, height, box.width, box.height, box.fit);
    if (size.width !== width || size.height !== height || size.area.x > 0 || size.area.y > 0) {
      fractions = new Int8Array(size.width * size.height * 3);
      rgba = await follow(job, resize(rgba, width, height, size, fractions), from, (from + to) / 2);
      ({ width, height } = size);
      resized = true;
    }
  }
  if (ground) rgba = flatten(resized ? rgba : rgba.slice(), ground);
  const source = await follow(job, pictureFrom(rgba, width, height, fractions), resized ? (from + to) / 2 : from, to);
  prepared = { key, source, rgba, resized };
  return prepared;
}

const bitmapOf = (pixels, width, height) => createImageBitmap(new ImageData(
  new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.length), width, height,
));

/** Show a PNG file that is already there. */
async function showAgain({ job, ready: { file, about } }, problem = '') {
  const { rgba, width, height } = await open(file);
  const after = await bitmapOf(rgba, width, height);
  if (job !== current) throw new Replaced();
  self.postMessage({ job, kind: 'after', bitmap: after, transparent: about.transparent, about, problem, isBest: true, isLast: true }, [after]);
}

async function run(message) {
  const { job, format, options, settings, shown, isQuick, written, key } = message; // the key is only passed on
  hands = message.hands ?? 1;
  begin = performance.now();
  let file;
  try {
    file = await openFor(message);
  } catch (error) {
    if (error instanceof Replaced || !message.ready) throw error;
    await showAgain(message, error.message); // the original is gone, but what was made of it isn't
    return;
  }
  const shares = sharesOf(timesFor(message, file, performance.now() - begin));
  const { key: original, source, rgba, resized } = await prepare(message, ...shares.counting);
  const { width, height } = source;
  hireFor(width * height);
  // Only the page knows what it shows: something that was sent for an older job may have come too late.
  if (shown && original !== message.original) {
    const before = await bitmapOf(rgba, width, height);
    if (job !== current) throw new Replaced();
    self.postMessage({ job, kind: 'before', bitmap: before, transparent: !source.opaque, original }, [before]);
  }
  const start = performance.now();
  const describe = (reduced) => ({
    key,
    from: { width: file.width, height: file.height, colours: source.count, transparent: !file.opaque },
    width, height, resized,
    transparent: !source.opaque,
    facts: factsOf(source),
    count: reduced.count,
    mode: reduced.mode,
    colours: reduced.count <= 256 && reduced.mode !== 'rgb565' ? reduced.colours.slice(0, reduced.count * 4) : null,
    difference: reduced.difference,
    exact: reduced.difference.none && file.exact && !resized,
    notes: file.notes,
    time: performance.now() - start,
  });
  const show = async (reduced, isLast) => {
    const after = await bitmapOf(pixelsOf(reduced), width, height);
    if (job !== current) throw new Replaced();
    // One can always see through a stencil, even if it was made of a picture without transparency.
    const transparent = !source.opaque || reduced.mode === 'opacity';
    self.postMessage({ job, kind: 'after', bitmap: after, transparent, about: describe(reduced), isBest: reduced.isBest, isLast }, [after]);
  };
  if (message.ready) {
    await showAgain(message);
    return;
  }
  let reduced = null;
  if (shown && settings.mode !== 'exact') {
    // The best result can take some seconds. Until then, the page shows a good one.
    const good = await follow(job, reduce(source, { ...settings, isQuick: true }, hands), ...shares.quick);
    if (good.isBest) reduced = good;
    else {
      await show(good, isQuick);
      if (isQuick) return;
    }
  }
  reduced ??= await follow(job, reduce(source, settings, hands), ...shares.best);
  if (shown) await show(reduced, !written);
  if (!written) return;
  const about = describe(reduced);
  if (shown) await new Promise((resolve) => { setTimeout(resolve, BREATH); });
  if (job !== current) throw new Replaced();
  tell(job, shares.writing[0], 'writing'); // while it writes, it can't say anything
  const { type, write } = FORMATS[format];
  const content = write(reduced, { ...options, resolution: resized ? null : file.resolution });
  self.postMessage({ job, kind: 'written', file: new Blob([content], { type }), about, key });
}

/** Put files into one archive. */
async function pack({ job, files }) {
  const file = await zipOf(files, { heard: (share) => self.postMessage({ job, kind: 'progress', share }) });
  self.postMessage({ job, kind: 'packed', file });
}

/** Something to do, from the page or from the worker that this one helps. */
async function hear({ data }) {
  if ((self.wanted ?? VERSION) !== VERSION) { // whoever has hired this worker is older, so they may not understand each other
    say({ job: data.job, kind: 'failed', message: OUTDATED, isLost: true });
    return;
  }
  current = data.job;
  for (const helper of helpers.values()) helper.stop(current);
  if (data.stop) return;
  try {
    await (data.part ? help(data) : data.files ? pack(data) : run(data));
  } catch (error) {
    if (error instanceof Replaced) return;
    say({ job: data.job, kind: 'failed', message: error.message || String(error) });
  }
}

self.onmessage = (event) => {
  const { master, helper, number, lost, reason } = event.data;
  if (master) { // this worker is a helper
    say = (...message) => master.postMessage(...message);
    master.onmessage = hear;
  } else if (helper) helpers.set(number, new Helper(helper));
  else if (lost) {
    helpers.get(lost).lose(new Error(reason));
    helpers.delete(lost);
    asked -= 1;
  } else hear(event);
};
