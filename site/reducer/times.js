/**
 * How long everything takes, about, so that the progress is honest: half of it should be half of the time.
 *
 * The numbers are milliseconds on a usual computer, mostly for each million pixels. A faster computer needs less for all of
 * them, so only how they relate to each other matters.
 */

/**
 * For a quick result, the pixels of larger pictures than this aren't considered a second time. Such a picture is shown so
 * much smaller than it is that nobody can see a single one of them.
 */
const QUICK_PIXELS = 4e6;

/** Whether every pixel is considered a second time. The regular pattern follows a fixed rule. */
export const isLookedAt = (pixels, { dither, strength, isQuick }) => strength > 0 && ['floyd-steinberg', 'riemersma'].includes(dither)
  && (!isQuick || pixels <= QUICK_PIXELS);

/** The palette hardly depends on the size of a picture, unless it is as small as an icon. */
const paletteFor = (pixels, { colours = 256, isQuick }) => (isQuick ? 400 : 1800 + 8 * colours) * Math.min(1, Math.sqrt(pixels) / 700);
const secondLook = ({ mode, isQuick }) => (mode === 'rgb565' ? 1000 : 850) / (isQuick ? 3 : 1);

/** Eight hands are about three times as fast as one. They need time to start, and share one memory. */
const speedOf = (hands) => hands / (1 + (hands - 1) / 4);

/**
 * The steps of reduce().
 *
 * @param {number} pixels
 * @param {import('./reduce.js').Settings} settings
 * @param {number} [hands]  how many workers share the second look
 */
export function timesOf(pixels, settings, hands = 1) {
  const millions = pixels / 1e6;
  const { mode, dither, isQuick } = settings;
  const isDithered = dither !== 'none' && settings.strength > 0;
  return {
    strength: isDithered ? 55 * millions : 0,
    palette: mode === 'rgb565' ? 0 : paletteFor(pixels, settings),
    edges: 10 * millions,
    first: (isDithered ? 140 : 10) * millions,
    second: isLookedAt(pixels, settings) ? secondLook(settings) * millions / speedOf(hands) : 0,
    lonely: 15 * millions,
    compare: 40 * millions,
  };
}

/** What else a worker does for each million pixels: count the colours of a picture, and write a file. */
export const COUNTING = 60;
export const WRITING = { best: 330, fast: 80, display: 30 };

export const sumOf = (times) => Object.values(times).reduce((sum, time) => sum + time, 0);

/** Where each step begins and ends, if all of them together go from 0 to 1. */
export function sharesOf(times) {
  const all = sumOf(times) || 1;
  let at = 0;
  return Object.fromEntries(Object.entries(times).map(([step, time]) => {
    const from = at;
    at += time;
    return [step, [from / all, Math.min(1, at / all)]];
  }));
}
