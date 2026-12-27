/** The part "Numbers": what is known about a result, and its palette. */

import { count, hex, time, write } from './words.js';

const $ = (id) => document.getElementById(id);

/** What a difference in OkLab means, from 0 to 100. */
function visibility(difference) {
  return difference < 1 ? 'not visible' : difference < 2 ? 'hardly visible' : difference < 5 ? 'visible' : 'clearly visible';
}

/** @param {Object} about  from the worker */
export function showFigures(about) {
  const { from, width, height, difference } = about;
  const colours = about.mode === 'rgb565' ? `${count(about.count)} of 65,536` : count(about.count);
  const lines = [
    ['Size', from.width === width && from.height === height ? `${width} × ${height}` : `${from.width} × ${from.height} → ${width} × ${height}`],
    ['Colours', from.colours === about.count ? colours : `${count(from.colours)} → ${colours}`],
    ['Difference for the eye', difference.none ? 'none' : `${difference.visible.toFixed(2)}, ${visibility(difference.visible)}`],
    ['Difference in numbers', difference.none ? 'none' : `${difference.psnr.toFixed(1)} dB (PSNR)`],
    ['Every pixel as in the file', about.exact ? 'yes' : 'no'],
    ['Time', time(about.time)],
  ];
  const list = $('figures');
  lines.flat().forEach((text, i) => write(list.children[i] ?? list.appendChild(document.createElement(i % 2 === 0 ? 'dt' : 'dd')), text));
  const swatches = [];
  for (let o = 0; o < (about.colours?.length ?? 0); o += 4) {
    const [r, g, b, a] = about.colours.subarray(o, o + 4);
    const swatch = document.createElement('i');
    swatch.style.backgroundColor = `rgb(${r} ${g} ${b} / ${a / 255})`;
    swatch.title = hex(a < 255 ? [r, g, b, a] : [r, g, b]);
    swatches.push(swatch);
  }
  $('swatches').replaceChildren(...swatches);
  $('swatches').setAttribute('aria-label', `Palette with ${swatches.length} colours`);
}
