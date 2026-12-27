/** What the files of several pictures are called, and how they get onto the computer. */

import { lvglHeaderFrom } from '../files/lvgl.js';
import { distinct, safe, stemOf, variableFor, wordsOf } from '../files/names.js';
import { zipOf } from '../files/zip.js';
import { hire } from './hire.js';
import { FORMATS } from './outputs.js';

/** The kinds of files that contain the name of the picture. */
export const NAMED = new Set(['header', 'lvgl-source']);
/** What the header for all LVGL pictures is called. No picture can have this name, see variableFor(). */
const HEADER = 'images';

/**
 * Names for C, each only once. Pictures with equal names are told apart by their folders if possible, because icons often
 * come in several sizes: 24/ok.png and 48/ok.png become img_ok_24 and img_ok_48.
 *
 * @template {{ name: string, folder: string }} T
 * @param {T[]} pictures
 * @returns {Map<T, string>}
 */
export function variablesOf(pictures) {
  const plain = pictures.map(({ name }) => variableFor(name));
  const times = new Map();
  for (const name of plain) times.set(name, (times.get(name) ?? 0) + 1);
  const names = pictures.map(({ name, folder }, i) => {
    const last = folder.split('/').at(-2);
    return last && times.get(plain[i]) > 1 ? variableFor(`${stemOf(name)}_${last}.png`) : plain[i];
  });
  const different = distinct(names, '_');
  return new Map(pictures.map((picture, i) => [picture, different[i]]));
}

/** The name of a file. TouchGFX names a picture after its file, so a PNG file keeps its name. */
export function fileName({ name, variable }, format) {
  const stem = NAMED.has(format) ? variable : format === 'png' ? stemOf(name) : wordsOf(name);
  return stem + FORMATS[format].ending;
}

/**
 * All files of a list, each in the folder that its picture came from.
 *
 * @param {{ picture: { name: string, folder: string, variable: string }, content: Blob, format: string, about: string }[]} list
 *   `format` is a key of FORMATS, and `about` says a few words about the picture for a programmer
 * @returns {{ name: string, content: Blob }[]}
 */
export function filesOf(list) {
  const names = distinct(list.map(({ picture, format }) => safe(picture.folder + fileName(picture, format))));
  const files = list.map(({ content }, i) => ({ name: names[i], content }));
  const declared = list.filter(({ format }) => format === 'lvgl-source').map(({ picture: { variable }, about }) => ({ variable, about }));
  if (declared.length > 1) files.push({ name: `${HEADER}.h`, content: new Blob([lvglHeaderFrom(declared, HEADER)], { type: 'text/x-c' }) });
  return files;
}

/** Let the browser put a file where it puts all downloads. */
export function download(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000); // some browsers read it a while after the click
}

/**
 * Put files into one archive. A worker does it, or the page would stand still while a large one is made. Only if there can't
 * be another worker now, see hire.js, the page does it itself.
 *
 * @param {{ name: string, content: Blob }[]} files
 * @param {(share: number) => void} heard  gets the share that is done
 * @returns {Promise<Blob>}
 */
export async function packed(files, heard) {
  const worker = hire();
  try {
    const file = await new Promise((resolve, reject) => {
      worker.onmessage = ({ data: { kind, share, file: made, message, isLost } }) => {
        if (kind === 'progress') heard(share);
        else if (kind === 'packed') resolve(made);
        else if (isLost) resolve(null);
        else reject(new Error(message));
      };
      worker.onerror = (event) => {
        event.preventDefault();
        if (event.message) reject(new Error(event.message));
        else resolve(null);
      };
      worker.postMessage({ job: 1, files });
    });
    return file ?? await zipOf(files, { heard });
  } finally {
    worker.terminate();
  }
}

/** Find a file in a folder, or in a folder inside it. With `create`, everything that isn't there yet is made. */
async function find(folder, name, create = false) {
  const path = name.split('/');
  const last = path.pop();
  let place = folder;
  for (const part of path) place = await place.getDirectoryHandle(part, { create });
  return place.getFileHandle(last, { create });
}

/**
 * Write files into a folder, and into the folders inside it that their names speak of. If one can't be written, the others
 * still are.
 *
 * @param {FileSystemDirectoryHandle} folder
 * @param {{ name: string, content: Blob }[]} files
 * @param {Object} on
 * @param {(names: string[]) => Promise<boolean>} on.ask  whether these files, which are already there, may be replaced
 * @param {(old: File) => Promise<void>} on.keep  gets every file just before it is replaced
 * @param {(share: number) => void} on.heard  gets the share that is done after every file
 * @returns {Promise<{ name: string, reason: string }[]>} the files that couldn't be written
 */
export async function saveInto(folder, files, { ask, keep, heard }) {
  const there = new Map(), doubtful = new Map();
  for (const { name } of files) {
    try {
      there.set(name, await find(folder, name));
    } catch (error) {
      if (error.name !== 'NotFoundError') doubtful.set(name, error); // nobody knows if it is there, so it must not be touched
    }
  }
  if (there.size > 0 && !await ask([...there.keys()])) return [];
  const failed = [];
  for (const [i, { name, content }] of files.entries()) {
    try {
      if (doubtful.has(name)) throw doubtful.get(name);
      if (there.has(name)) await keep(await there.get(name).getFile());
      const stream = await (await find(folder, name, true)).createWritable(); // the old file stays until the new one is complete
      await stream.write(content);
      await stream.close();
    } catch (error) {
      failed.push({ name, reason: error.message });
    }
    heard((i + 1) / files.length);
  }
  return failed;
}
