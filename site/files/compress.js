/** Compression for PNG and ZIP files, with libdeflate. See vendor/libdeflate/README.md. */

import { deflate, zlib } from '../vendor/libdeflate/index.js';

/** To tell a size at once. */
const FAST = 6;
/** To find out which of several ways is best. With less effort than this, the wrong one wins too often. */
const TRIAL = 9;

/**
 * The best level for so many bytes. Level 12 saves up to 15% with drawings, but needs seconds for a large photo and
 * saves nothing there.
 */
function thorough(size) {
  return size <= 3e6 ? 12 : size <= 1e7 ? 11 : 10;
}

/**
 * For the picture data of a PNG file.
 * @param {Uint8Array} bytes
 * @param {'best' | 'trial' | 'fast'} level
 */
export function forPng(bytes, level) {
  return zlib(bytes, level === 'fast' ? FAST : level === 'trial' ? TRIAL : thorough(bytes.length));
}

/** For a file in a ZIP archive, which has no zlib header. */
export const forZip = (bytes) => deflate(bytes, thorough(bytes.length));
