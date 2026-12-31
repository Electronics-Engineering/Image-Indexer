/**
 * How long each step takes for a photo of 12 megapixels, and for noise. Run: node test/speed.js [megapixels]
 */

import { finish, pictureFrom } from '../site/reducer/picture.js';
import { reduce } from '../site/reducer/reduce.js';
import { resize, sizeFor } from '../site/reducer/resize.js';
import { pngFrom } from '../site/files/png-writer.js';
import { chance, painted, photo } from './pictures.js';

const megapixels = Number(process.argv[2] ?? 12);
const width = Math.round(Math.sqrt(megapixels * 1e6 * 4 / 3));
const height = Math.round(width * 3 / 4);

function time(label, work) {
  const start = performance.now();
  const result = work();
  console.log(`${label.padEnd(44)} ${((performance.now() - start) / 1000).toFixed(2).padStart(6)} s`);
  return result;
}

finish(reduce(finish(pictureFrom(photo().rgba, 160, 120)), {})); // let the compiler warm up
const { rgba } = photo(width, height);
console.log(`${width} x ${height} pixels`);
const picture = time('count the colors', () => finish(pictureFrom(rgba, width, height)));
time('256 colors, quick look, first time', () => finish(reduce(picture, { isQuick: true })));
time('256 colors, quick look, another setting', () => finish(reduce(picture, { colors: 200, isQuick: true })));
const best = time('256 colors, best palette', () => finish(reduce(picture, {})));
time('small: 64 colors, ordered', () => finish(reduce(picture, { colors: 64, dither: 'ordered' })));
time('16-bit colors', () => finish(reduce(picture, { mode: 'rgb565' })));
time('write the PNG file', () => pngFrom(best));
time('make it fit 800 x 480', () => finish(resize(rgba, width, height, sizeFor(width, height, 800, 480, 'inside'))));

// Nearly every pixel has a color of its own here. So this shows what each color costs, which photos hide.
const { whole } = chance(3);
const noise = painted(1400, 1000, () => [whole(0, 255), whole(0, 255), whole(0, 255)]);
const colorful = finish(pictureFrom(noise.rgba, noise.width, noise.height));
console.log(`\n${noise.width} x ${noise.height} pixels of noise with ${colorful.count} colors`);
time('256 colors, quick look, first time', () => finish(reduce(colorful, { isQuick: true })));
time('256 colors, quick look, another setting', () => finish(reduce(colorful, { colors: 200, isQuick: true })));
time('256 colors, best palette', () => finish(reduce(colorful, {})));
time('small: 64 colors, ordered', () => finish(reduce(colorful, { colors: 64, dither: 'ordered' })));
