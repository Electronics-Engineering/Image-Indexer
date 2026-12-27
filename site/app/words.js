/** Numbers as people read them, and how they get onto the page. */

const whole = new Intl.NumberFormat('en');
const short = new Intl.NumberFormat('en', { maximumSignificantDigits: 3 });

/** 48,211 */
export const count = (value) => whole.format(value);

/** 1,009 B, 14.9 KB, 212 KB, 3.21 MB. A kilobyte has 1024 bytes, as in most file managers. */
export function size(bytes) {
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes, unit = 0;
  while (value >= 1023.5 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${(value < 1000 ? short : whole).format(value)} ${units[unit]}`;
}

/** 85% smaller, 31% larger, 4.7× as large. Empty if there is hardly a difference. */
export function change(before, after) {
  const share = 1 - after / before;
  if (Math.abs(share) < 0.005) return '';
  if (share > 0) return `${share > 0.99 && after > 0 ? (share * 100).toFixed(1) : Math.round(share * 100)}% smaller`;
  return after / before < 2 ? `${Math.round(-share * 100)}% larger` : `${short.format(after / before)}× as large`;
}

/** 0.4 s, 85 ms */
export const time = (milliseconds) => (milliseconds < 100 ? `${Math.round(milliseconds)} ms` : `${(milliseconds / 1000).toFixed(1)} s`);

/**
 * What somebody has to wait for.
 * @param {{ share: number, left: number | null, isWriting: boolean }} work  `left` in milliseconds, or null if nobody knows yet
 * @param {string} [what]  is done
 */
export function working({ share, left, isWriting }, what = 'Optimizing ') {
  const seconds = left === null ? 0 : Math.round(left / 1000);
  const wait = seconds < 2 ? '' : seconds < 100 ? `, about ${seconds} s left` : `, about ${Math.round(seconds / 60)} min left`;
  return isWriting ? `Writing the file${wait}` : `${what}${Math.floor(share * 100)}%${wait}`;
}

/** The first names of a list: a.png, b.png and 3 more. */
export const some = (names) => (names.length > 6 ? `${names.slice(0, 5).join(', ')} and ${count(names.length - 5)} more` : names.join(', '));

/** #046A45, or with the opacity as well: #046A4580 */
export const hex = (colour) => `#${[...colour].map((value) => value.toString(16).toUpperCase().padStart(2, '0')).join('')}`;

/** Write a text if it is another one than before. Writing the same one again would end a selection in it. */
export function write(element, text) {
  if (element.textContent !== text) element.textContent = text;
}
