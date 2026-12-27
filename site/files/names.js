/** Names for files, and for what is in them. */

/** The name of a file without its ending. */
export function stemOf(name) {
  return name.replace(/\.[^.\\/]{1,5}$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim() || 'picture';
}

/** A name in lower case with underscores: "My logo (2).png" becomes my_logo_2. */
export function wordsOf(name) {
  const plain = stemOf(name).normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); // é becomes e
  return plain.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().replace(/[^a-z\d]+/g, '_').replace(/^_+|_+$/g, '') || 'picture';
}

/**
 * A name for a variable in C: "My logo (2).png" becomes img_my_logo_2. Without the first word, a picture called "time.png"
 * would take the place of the function time(), and the program would crash as soon as somebody asks for the time.
 */
export function variableFor(name) {
  const words = wordsOf(name);
  return words.startsWith('img_') ? words : `img_${words}`;
}

/** Names that Windows keeps for itself, with any ending. */
const DEVICES = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

/**
 * A path that every system can store, and that browsers let a page write. They refuse signs that nobody can see, such as
 * those for the direction of a text, and names that begin or end in an odd way, such as the folder "Icons etc.".
 */
export function safe(path) {
  return path.split('/').map((name) => {
    const plain = name.replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/["*:<>?\\|]+/g, '-').replace(/^[\s~]+|[\s.]+$/g, '');
    return DEVICES.test(plain) ? `_${plain}` : plain || '_';
  }).join('/');
}

/** Make every name in a list different from the ones before it: a.png, a-2.png. Upper and lower case count as equal. */
export function distinct(names, separator = '-') {
  const taken = new Set();
  const next = new Map(); // the number to try for a name, or a thousand equal ones would take a million attempts
  return names.map((name) => {
    const [, stem, ending = ''] = name.match(/^(.*?)(\.[^./]*)?$/s);
    const plain = name.toLowerCase();
    let result = name;
    let i = next.get(plain) ?? 2;
    while (taken.has(result.toLowerCase())) result = `${stem}${separator}${i++}${ending}`;
    next.set(plain, i);
    taken.add(result.toLowerCase());
    return result;
  });
}
