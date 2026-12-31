/** The page: which pictures there are, which one is on screen, and what is said about them. */

import './theme.js';
import { ask, tell } from './dialog.js';
import { isDrawing, paint, paintedSize } from './drawings.js';
import { Pace, guessedSize, timeFor } from './duration.js';
import { example } from './examples.js';
import { showFigures } from './figures.js';
import { FillingButton } from './filling-button.js';
import { chosenFor } from './formats.js';
import { takeIn } from './intake.js';
import { PictureList } from './list.js';
import { openMenu } from './menu.js';
import { isForDisplay, orderOf } from './order.js';
import { FORMATS } from './outputs.js';
import { ResultButton } from './result-button.js';
import { NAMED, download, fileName, filesOf, packed, saveInto, variablesOf } from './save.js';
import { Settings } from './settings.js';
import { Thumbnails } from './thumbnails.js';
import { Viewer } from './viewer.js';
import { Work } from './work.js';
import { change, count, size, some, write } from './words.js';

const $ = (id) => document.getElementById(id);

/**
 * @typedef {Object} Item  one of the pictures
 * @property {number} id
 * @property {string} name
 * @property {string} folder  where it was, such as "icons/status/", or nothing
 * @property {Blob} file    the original
 * @property {number} size  of the original file, also if there is a copy of it by now
 * @property {boolean} isDrawing  whether it has to be painted first, see drawings.js
 * @property {{ key: string, picture: Promise<Blob> } | null} painted  the drawing as a picture, and for which size
 * @property {number} [width]  as soon as it is known. For a drawing, it is what it says itself
 * @property {number} [height]
 * @property {boolean} example
 * @property {import('./order.js').Choices | null} own  its own settings, if it doesn't have those of all others
 * @property {string} variable  its name in C
 * @property {{ key: string, file: Blob, about: Object } | null} result  the newest file, with the numbers from the worker, and what it belongs to, see keyFor()
 * @property {Object | null} about  the newest numbers from the worker, maybe only of a first version
 * @property {{ key: string, text: string } | null} problem  what is wrong, and with which settings that has happened
 * @property {number | null} share  how far the work is, if it is worked on
 * @property {number} left  how many milliseconds it will still take then
 */

/** @type {Item[]} */
const items = [];
/** @type {Item | null} */
let shown = null; // the one on screen
let lastId = 0;
let lastWish = 0; // counts the examples that were asked for. Only the last one is shown

const viewer = new Viewer();
const settings = new Settings({ changed: () => refresh(true), released: () => refresh(true), scoped: setOwn });
const work = new Work({ news, original: () => viewer.original, pixels: pixelsOf });
const list = new PictureList($('pictures'), { pick: (item) => { show(item); refresh(); }, remove });
const thumbnails = new Thumbnails(pictureOf, (item, canvas, { width, height }) => {
  if (!item.isDrawing) Object.assign(item, { width, height });
  list.picture(item, canvas);
  work.goOn(); // it only waits for that if it could be a large one
});
const button = new ResultButton($('download'));
const packer = new ResultButton($('download-all'), '');
const saver = new FillingButton($('save-all'));

/* ---- what a picture has to become ---- */

/** What the settings mean, until one of them changes. There are few different ones, but maybe many pictures. */
const meanings = new Map();
function meaningFor(item) {
  const choices = item.own ?? settings.common;
  if (!meanings.has(choices)) {
    const order = orderOf(choices);
    meanings.set(choices, { choices, order, key: JSON.stringify(order), isDisplay: isForDisplay(choices) });
  }
  return meanings.get(choices);
}

/** Equal keys mean equal files. Some files also contain the name of the picture. */
function keyFor(item) {
  const { key, order } = meaningFor(item);
  return NAMED.has(order.format) ? `${key} ${item.variable}` : key;
}

/** Whether its file is there. */
const isDone = (item) => item.result?.key === keyFor(item);
/** Whether nothing is left to do: its file is there, or it can't be made. */
const isSettled = (item) => isDone(item) || item.problem?.key === keyFor(item);
/** What is known about a picture. If its file is there, only that counts, whatever else has been tried meanwhile. */
const aboutOf = (item) => (isDone(item) ? item.result.about : item.about);

/** How large a picture is when a worker gets it, once that is known. A drawing already has the wanted size then. */
function sizeOf(item) {
  if (!item.width) return null;
  return item.isDrawing ? paintedSize(item, meaningFor(item).order.box) : item;
}

/** How many pixels there are to work on, once that is known. */
function pixelsOf(id) {
  const item = items.find((one) => one.id === id);
  const { box } = meaningFor(item).order, known = sizeOf(item);
  return known ? Math.max(known.width * known.height, box?.fit === 'cover' ? box.width * box.height : 0) : undefined;
}

/** What a browser can open and a worker can read. A drawing is painted for that, but only once for each size. */
async function pictureOf(item) {
  if (!item.isDrawing) return item.file;
  const { box } = meaningFor(item).order;
  const key = JSON.stringify(box);
  if (item.painted?.key !== key) item.painted = { key, picture: painted(item, box) };
  return item.painted.picture;
}

async function painted(item, box) {
  const made = await paint(item.file, box);
  if (!made) return item.file; // the worker says what is wrong with it
  Object.assign(item, made.own);
  return made.picture;
}

/* ---- pictures come and go ---- */

/** @param {import('./folders.js').Found[]} found */
function add(found, asExample = false) {
  if (found.length === 0) return;
  if (!asExample) lastWish += 1; // an example that is still on its way comes too late
  const added = found.map(({ file, folder }) => ({
    id: ++lastId, name: file.name || 'pasted.png', folder, file, size: file.size, isDrawing: isDrawing(file), painted: null, example: asExample,
    own: null, variable: '', result: null, about: null, problem: null, share: null, left: 0,
  }));
  for (const item of items.filter((old) => old.example)) remove(item, true);
  items.push(...added);
  for (const item of added) list.add(item);
  thumbnails.add(added);
  show(added[0]);
  refresh();
}

/** @param {boolean} [more]  whether something else follows at once, so that nothing has to be drawn yet */
function remove(item, more = false) {
  const at = items.indexOf(item);
  items.splice(at, 1);
  list.delete(item);
  thumbnails.delete(item);
  if (item === shown) {
    shown = null;
    work.rest();
    clearScreen();
    if (!more && items.length > 0) show(items[Math.min(at, items.length - 1)]);
  }
  if (!more) refresh();
}

function show(item) {
  if (shown === item) return;
  shown = item;
  list.select(item);
  settings.use(item.own);
}

/** The settings are only for the picture on screen now, or for all of them again. */
function setOwn(isOwn) {
  if (!shown) return;
  shown.own = isOwn ? { ...settings.common } : null;
  settings.use(shown.own);
  refresh();
}

/* ---- work ---- */

/** What the right side shows: which picture, with which settings, and whether that is the best result for them. */
const NOTHING = { id: 0, key: '', isBest: false };
let after = NOTHING;
function clearScreen() {
  viewer.clear();
  after = NOTHING;
}
const isShown = (key) => after.id === shown?.id && after.key === key;

/**
 * Something has changed: start whatever is missing now.
 * @param {boolean} [isChanging]  more changes may follow soon
 */
function refresh(isChanging = false) {
  meanings.clear();
  if (items.length === 1 && items[0].own) { // a single picture just has the settings
    Object.assign(settings.common, items[0].own);
    items[0].own = null;
    settings.use(null);
  }
  settings.setSeveral(items.length > 1);
  for (const [item, variable] of variablesOf(items)) item.variable = variable;
  hasFolders = items.some(({ folder }) => folder !== items[0].folder);

  const messageFor = (item) => {
    const { order } = meaningFor(item);
    const isOnScreen = item === shown, isQuick = isOnScreen && settings.held; // while a slider is held, nobody needs the file
    return {
      picture: item.id,
      // Only when it is its turn: painting takes time, and until then there may be a copy, see keep()
      get file() { return item.isDrawing ? () => pictureOf(item) : item.file; },
      source: item.isDrawing ? `${item.id} ${JSON.stringify(order.box)}` : `${item.id}`,
      ...order,
      options: { ...order.options, variable: item.variable },
      shown: isOnScreen,
      isQuick,
      written: !isDone(item) && !isQuick,
      ready: isOnScreen && isDone(item) && order.format === 'png' ? item.result : null,
      key: keyFor(item),
    };
  };
  if (shown) {
    const message = messageFor(shown);
    if (message.written || !isShown(message.key) || !after.isBest) work.look(message);
    else work.rest(); // or it would go on with the picture, or the settings, that were on screen for a moment
  }
  const missing = items.filter((item) => item !== shown && !isSettled(item));
  const wanted = new Set(missing);
  for (const item of items) if (item !== shown && !wanted.has(item)) item.share = null;
  // Small ones first: then most of them are done soon.
  work.later(missing.sort((a, b) => a.size - b.size).map(messageFor), isChanging);
  draw();
  for (const item of items) describe(item);
  pace.restart();
  sum();
}

/** What a worker has to say. */
function news(id, data, key) {
  const item = items.find((one) => one.id === id);
  if (!item) {
    data.bitmap?.close();
    return;
  }
  const isOnScreen = item === shown;
  if (data.kind === 'progress' || data.kind === 'writing') {
    const isNew = item.share === null;
    Object.assign(item, { share: data.share, left: data.left });
    if (isNew) describe(item);
    else list.fill(item, data.share);
    if (isOnScreen && !settings.held) button.hear(data);
    sumSoon();
    return; // nothing else has changed
  }
  if (data.bitmap) {
    if (!isOnScreen) {
      data.bitmap.close();
      return;
    }
    if (data.kind === 'before') {
      viewer.set(0, data.bitmap, data.transparent, data.original, id);
      after = NOTHING; // the right side is empty now, or doesn't belong to the left one
    } else {
      viewer.set(1, data.bitmap, data.transparent, '', id);
      after = { id, key, isBest: data.isBest };
      Object.assign(item, { about: data.about, problem: data.problem ? { key, text: data.problem } : null });
      if (data.isLast) item.share = null;
    }
  }
  if (data.kind === 'written') Object.assign(item, { result: { key, file: data.file, about: data.about }, about: data.about, share: null, problem: null });
  if (data.kind === 'failed') {
    // What is there already stays. If only the connection is missing, the picture isn't to blame, and it gets another chance.
    Object.assign(item, { share: null, problem: { key: data.isLost ? '' : key, text: data.message } });
    if (isOnScreen) clearScreen();
  }
  if (isOnScreen) draw();
  describe(item);
  sumSoon();
}

/* ---- the picture on screen ---- */

/** Something that is true for a shorter time than this isn't worth saying, in milliseconds. */
const SHORT = 400;
let tagged = 0;

/** Say what the right side shows, as long as it isn't the best result. */
function tag() {
  const key = shown && keyFor(shown);
  const text = !shown || shown.problem || settings.held || (isShown(key) && after.isBest) ? 'After'
    : isShown(key) ? 'After: first version' : 'After: still working';
  clearTimeout(tagged);
  if (text === 'After') write($('after-tag'), text);
  else tagged = setTimeout(() => write($('after-tag'), text), SHORT);
}

/** What the settings have to know about a picture, see formats.js. */
function knownOf(item) {
  const about = aboutOf(item);
  if (!about) return null;
  const { width, height, transparent, from, facts } = about;
  const known = { width, height, transparent, hasGround: from.transparent, colors: from.colors, ...facts };
  if (about.key === keyFor(item)) known.entries = about.count;
  return known;
}

/** What a picture is called and needs in the memory with its settings. */
const formatOf = (item) => chosenFor(meaningFor(item).choices, knownOf(item));

/** Bytes in the memory. The library may still make some formats smaller. */
const memoryIn = ({ memory, isLess }) => `${isLess ? '< ' : ''}${size(memory)}`;

/** Its PNG file, if it is one, even if it is still from older settings. */
const smallerOf = ({ result }) => (result?.file.type === FORMATS.png.type ? result.file : null);

/** Say everything about the picture on screen. */
function draw() {
  // Until a picture has its first result, the list of formats keeps what it says. Otherwise it would flicker.
  if (!shown || shown.about || shown.problem) settings.setPicture(shown && knownOf(shown));
  const isReady = Boolean(shown) && isDone(shown);
  const about = shown && aboutOf(shown);
  const trouble = shown?.problem?.text ?? '';
  const problem = trouble && !isShown(keyFor(shown)) ? `${shown.name}: ${trouble}` : ''; // if there is a picture, a note is enough
  $('empty').hidden = Boolean(shown) && !problem;
  write($('empty-text'), problem || 'Drop pictures or folders here, or paste a picture.');
  $('empty-text').classList.toggle('selectable', problem !== '');
  $('stage').classList.toggle('nothing', !shown || problem !== '');
  tag();

  const notes = [...about?.notes ?? [], ...(trouble && !problem ? [trouble] : [])];
  const isDisplay = isForDisplay(settings.now);
  $('sizes').classList.toggle('nothing', !shown || (problem !== '' && !isReady)); // its place stays, or everything above would move
  $('sizes').classList.toggle('old', !isReady);
  $('size-arrow').hidden = isDisplay;
  write($('size-unit'), isDisplay ? 'of memory' : '');
  const pixels = about ? `${about.width} × ${about.height}` : '';
  let isLarger = false, isSmaller = false;
  if (isDisplay) { // on a microcontroller, only the memory counts
    write($('size-before'), '');
    write($('size-after'), about ? memoryIn(formatOf(shown)) : '…');
    write($('saving'), pixels);
  } else {
    const smaller = shown && smallerOf(shown);
    isLarger = Boolean(smaller) && smaller.size > shown.size && !shown.isDrawing; // that has no pixels, so it can't be compared
    write($('size-before'), shown ? size(shown.size) : '');
    write($('size-after'), smaller ? size(smaller.size) : '…');
    isSmaller = Boolean(smaller) && smaller.size < shown.size && !shown.isDrawing;
    write($('saving'), shown?.isDrawing ? pixels : smaller ? change(shown.size, smaller.size) : '');
    if (isLarger && isReady) notes.push(settings.advice());
  }
  $('saving').classList.toggle('larger', isLarger);
  $('saving').classList.toggle('smaller', isSmaller);
  $('notes').hidden = notes.length === 0;
  write($('notes'), notes.join('\n'));
  if (shown && !isReady && !problem) button.wait();
  else button.ready(`Download ${labelFor(orderOf(settings.now).format)}`, isReady);
  if (about) showFigures(about);
}

const labelFor = (format) => (format === 'png' ? 'PNG' : `${FORMATS[format].ending} file`);

/* ---- the list ---- */

/** Whether the pictures are from different folders. */
let hasFolders = false;

/** Say in the list how it stands with a picture. */
function describe(item) {
  const { name, folder, own, share } = item;
  const { isDisplay } = meaningFor(item);
  const isReady = isDone(item);
  const about = aboutOf(item), smaller = smallerOf(item);
  const problem = isReady ? '' : item.problem?.text ?? '';
  // As long as there is nothing new, the old numbers stay, but one can see that they are old.
  const numbers = !item.result ? '' : isDisplay ? formatIn(item) : smaller ? `${size(item.size)} → ${size(smaller.size)}` : '';
  list.describe(item, {
    folder: hasFolders && folder ? `${folder.split('/').at(-2)}/` : '',
    text: problem || numbers || (share === null ? 'waiting …' : 'optimizing …'),
    title: `${folder}${name}${about ? `, ${about.width} × ${about.height} pixels` : ''}${problem ? `: ${problem}` : ''}`,
    share: isReady || problem ? null : share,
    isOld: !isReady && !problem,
    isProblem: problem !== '',
    isOwn: own !== null,
  });
}

function formatIn(item) {
  const format = formatOf(item);
  return `${format.name}, ${memoryIn(format)}`;
}

/** While the files are packed or saved, the buttons say how far that is. */
let isSaving = false;
/** How fast all of them get done. */
const pace = new Pace();

/** Several workers say all the time how far they are. The sums don't have to follow every word. In milliseconds. */
const PAUSE = 100;
let summing = 0;
function sumSoon() {
  summing ||= setTimeout(sum, PAUSE);
}

/** Say how far all of them are, and what that has saved. */
function sum() {
  clearTimeout(summing);
  summing = 0;
  if (items.length < 2) {
    if ($('batch').contains(document.activeElement)) $('add').focus(); // or the keyboard would begin at the top again
    $('batch').hidden = true;
    return;
  }
  $('batch').hidden = false;
  const good = items.filter((item) => !item.problem?.key || isDone(item)); // or it only waits for a connection
  const bad = items.length - good.length;
  let done = 0, all = 0, passed = 0, counted = 0, before = 0, smaller = 0, memory = 0;
  for (const item of good) {
    const isReady = isDone(item);
    const time = timeFor(meaningFor(item).order, sizeOf(item) ?? guessedSize(item.file)); // a photo counts more than an icon
    done += isReady;
    all += time;
    passed += time * (isReady ? 1 : item.share ?? 0);
    if (!item.result) continue;
    const png = smallerOf(item);
    if (meaningFor(item).isDisplay) memory += formatOf(item).memory;
    else if (png) { before += item.size; smaller += png.size; } else continue;
    counted += 1;
  }
  const isWaiting = !items.every(isSettled); // also for those that couldn't be read with other settings
  const isReady = done > 0 && !isWaiting;
  write($('batch-count'), `${isWaiting ? `${count(done)} of ${count(good.length)} ready` : `${count(items.length)} pictures`}${bad > 0 ? `, ${count(bad)} can’t be read` : ''}`);
  const sums = [...(smaller > 0 ? [`${size(before)} → ${size(smaller)}`] : []), ...(memory > 0 ? [`${size(memory)} of memory`] : [])];
  write($('batch-size'), counted === 0 ? 'Nothing is ready yet' : `${sums.join(', ')}${counted < good.length ? ' so far' : ''}`);
  $('batch-size').classList.toggle('old', isWaiting);
  if (isSaving) return;
  if (isWaiting) {
    const share = all > 0 ? passed / all : 0;
    const left = pace.left(share);
    // All of them can't be ready before the one on screen is.
    const least = shown && shown.share !== null ? shown.left : 0;
    packer.wait();
    packer.hear({ kind: 'progress', share, left: left && Math.max(left, least) });
  } else packer.ready('Download all as ZIP', isReady);
  saver.ready('Save into a folder', isReady);
}

/* ---- files out ---- */

$('download').addEventListener('click', () => {
  const { order: { format }, isDisplay } = meaningFor(shown);
  const name = fileName(shown, format);
  // A smaller PNG file beside the original needs a name of its own. For TouchGFX, it has to keep the old one.
  download(shown.result.file, format === 'png' && !isDisplay ? name.replace(/\.png$/, '-reduced.png') : name);
});

/** All files of the list, with the names of their folders. */
const allFiles = () => filesOf(items.filter(isDone).map((item) => {
  const { order: { format }, isDisplay } = meaningFor(item);
  const { file, about: { width, height } } = item.result;
  return { picture: item, content: file, format, about: `${width} x ${height} pixels${isDisplay ? `, ${formatOf(item).name}, ${count(formatOf(item).memory)} bytes` : ''}` };
}));

/** Do something with all files. Meanwhile, its button fills up, and the other one waits. */
async function handOut(filling, verb, steps) {
  const hadFocus = filling.button === document.activeElement; // a button that waits loses it
  isSaving = true;
  (filling === packer ? saver : packer).hold();
  const heard = (share) => filling.fill(`${verb} ${Math.floor(share * 100)}%`, share);
  heard(0);
  try {
    await steps(heard);
  } catch (error) {
    await tell(`That didn’t work. ${error.message}`);
  } finally {
    isSaving = false;
    sum();
    if (hadFocus && document.activeElement === document.body) filling.button.focus();
  }
}

$('download-all').addEventListener('click', () => handOut(packer, 'Packing', async (heard) => {
  download(await packed(allFiles(), heard), 'reduced-pictures.zip');
}));

// Only some browsers let a page write into a folder, and only into one that somebody has chosen.
$('save-all').hidden = !('showDirectoryPicker' in window);
let isChoosing = false; // a double click would ask for the folder twice
$('save-all').addEventListener('click', async () => {
  if (isChoosing) return;
  isChoosing = true;
  let folder = null;
  try {
    folder = await window.showDirectoryPicker({ id: 'reduced', mode: 'readwrite' });
  } catch (error) {
    if (error.name !== 'AbortError') await tell(`That didn’t work. ${error.message}`);
    return;
  } finally {
    isChoosing = false;
  }
  await handOut(saver, 'Saving', async (heard) => {
    const failed = await saveInto(folder, allFiles(), { heard, ask: mayReplace, keep });
    if (failed.length === 0) return;
    await tell(`${failed.length === 1 ? 'One file' : `${count(failed.length)} files`} couldn’t be saved: ${some(failed.map(({ name }) => name))}. ${failed[0].reason}`);
  });
});

const mayReplace = (names) => ask(
  `${names.length === 1 ? 'This file is' : `${count(names.length)} files are`} already there: ${some(names)}. If you replace originals, they are lost.`, 'Replace',
);

/** A file is about to be replaced. If it may be an original, the page needs a copy, or one couldn't go on working with it. */
async function keep({ name, size: bytes, lastModified }) {
  for (const item of items) {
    const { file } = item;
    if (!(file instanceof File) || file.name !== name || file.size !== bytes || file.lastModified !== lastModified) continue;
    item.file = new Blob([await file.arrayBuffer()], { type: file.type });
  }
}

/* ---- the beginning ---- */

$('batch-clear').addEventListener('click', async () => {
  if (!await ask(`Remove all ${count(items.length)} pictures from this page? Your files stay where they are.`, 'Remove all')) return;
  while (items.length > 0) remove(items.at(-1), true);
  refresh();
});

takeIn(add);
addEventListener('online', () => refresh()); // some pictures may have waited for that
async function showExample(name) {
  const wish = ++lastWish;
  const file = await example(name);
  if (wish === lastWish) add([{ file, folder: '' }], items.every((item) => item.example)); // beside pictures of one's own, it is one of them
}
for (const entry of document.querySelectorAll('[data-example]')) entry.addEventListener('click', () => showExample(entry.dataset.example));
openMenu($('more'), $('menu'));
showExample('landscape');
