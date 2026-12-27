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
const picture = time('count the colours', () => finish(pictureFrom(rgba, width, height)));
time('256 colours, quick look, first time', () => finish(reduce(picture, { isQuick: true })));
time('256 colours, quick look, another setting', () => finish(reduce(picture, { colours: 200, isQuick: true })));
const best = time('256 colours, best palette', () => finish(reduce(picture, {})));
time('small: 64 colours, ordered', () => finish(reduce(picture, { colours: 64, dither: 'ordered' })));
time('16-bit colours', () => finish(reduce(picture, { mode: 'rgb565' })));
time('write the PNG file', () => pngFrom(best));
time('make it fit 800 x 480', () => finish(resize(rgba, width, height, sizeFor(width, height, 800, 480, 'inside'))));

// Nearly every pixel has a colour of its own here. So this shows what each colour costs, which photos hide.
const { whole } = chance(3);
const noise = painted(1400, 1000, () => [whole(0, 255), whole(0, 255), whole(0, 255)]);
const colourful = finish(pictureFrom(noise.rgba, noise.width, noise.height));
console.log(`\n${noise.width} x ${noise.height} pixels of noise with ${colourful.count} colours`);
time('256 colours, quick look, first time', () => finish(reduce(colourful, { isQuick: true })));
time('256 colours, quick look, another setting', () => finish(reduce(colourful, { colours: 200, isQuick: true })));
time('256 colours, best palette', () => finish(reduce(colourful, {})));
time('small: 64 colours, ordered', () => finish(reduce(colourful, { colours: 64, dither: 'ordered' })));
