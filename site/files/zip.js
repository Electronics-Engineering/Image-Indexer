/** Puts several files into one ZIP archive. */

import { crc32 } from './crc.js';
import { forZip } from './compress.js';
import { joined } from './display.js';

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const UTF8 = 1 << 11; // names are in UTF-8
const STORED = 0;
const DEFLATED = 8;

/** What can be in one archive. */
const MOST_FILES = 65535;
const MOST_BYTES = 0xffffffff;

/**
 * Only one file at a time is in the memory. What can't get smaller isn't even copied: the archive just refers to it. PNG
 * files are compressed already, so nobody tries it with them.
 *
 * @param {{ name: string, content: Blob }[]} files  with different names. Folders are separated by "/"
 * @param {Object} [options]
 * @param {Date} [options.time]
 * @param {(share: number) => void} [options.heard]  gets the share that is done after every file
 * @returns {Promise<Blob>}
 */
export async function zipOf(files, { time = new Date(), heard = () => {} } = {}) {
  if (files.length > MOST_FILES) throw new RangeError(`A ZIP file can hold ${MOST_FILES} files at most.`);
  const parts = [];
  const directory = [];
  // Two numbers of 16 bits: time of day in steps of two seconds, and the date since 1980
  const clock = (time.getHours() << 11) | (time.getMinutes() << 5) | (time.getSeconds() >> 1);
  const date = (Math.max(0, time.getFullYear() - 1980) << 9) | ((time.getMonth() + 1) << 5) | time.getDate();
  let at = 0;
  for (const [i, { name, content }] of files.entries()) {
    const label = new TextEncoder().encode(name);
    const bytes = new Uint8Array(await content.arrayBuffer());
    const smaller = content.type === 'image/png' ? bytes : forZip(bytes);
    const deflated = smaller.length < bytes.length;
    const length = deflated ? smaller.length : bytes.length;
    const about = [
      [20, 2], [UTF8, 2], [deflated ? DEFLATED : STORED, 2], [clock, 2], [date, 2],
      [crc32(bytes), 4], [length, 4], [bytes.length, 4], [label.length, 2], [0, 2],
    ];
    const local = joined(numbers([[LOCAL, 4], ...about]), label);
    directory.push(numbers([[CENTRAL, 4], [20, 2], ...about, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]]), label);
    parts.push(local, deflated ? smaller : content);
    at += local.length + length;
    if (at > MOST_BYTES) throw new RangeError('A ZIP file can have 4 GB at most. Remove some pictures, or save them in two parts.');
    heard((i + 1) / files.length);
  }
  const list = new Uint8Array(await new Blob(directory).arrayBuffer()); // too many for the arguments of a function
  const end = numbers([[END, 4], [0, 4], [files.length, 2], [files.length, 2], [list.length, 4], [at, 4], [0, 2]]);
  return new Blob([...parts, list, end], { type: 'application/zip' });
}

/** Numbers with their sizes in bytes, the lowest byte first. */
function numbers(list) {
  const bytes = new Uint8Array(list.reduce((sum, [, size]) => sum + size, 0));
  let at = 0;
  for (const [value, size] of list) for (let i = 0; i < size; i++) bytes[at++] = (value >>> (i * 8)) & 0xff;
  return bytes;
}
