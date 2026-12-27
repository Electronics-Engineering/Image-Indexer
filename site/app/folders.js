/** Pictures out of files and folders that were dropped or chosen. */

const ENDING = /\.(a?png|jpe?g|jfif|gif|webp|avif|bmp|svg|ico|tiff?|heic|heif|jxl)$/i;

/** Folders also hold other things. Something that was dropped on its own is always taken, and the page says if it can't read it. */
const isPicture = ({ name, type }) => type.startsWith('image/') || ENDING.test(name);

/** As people sort: 2.png comes before 10.png. */
const { compare } = new Intl.Collator('en', { numeric: true });

/**
 * @typedef {Object} Found
 * @property {File} file
 * @property {string} folder  where it was, such as "icons/status/", or nothing
 */

/**
 * What was dropped, with everything in folders and in the folders inside them.
 *
 * @param {DataTransferItemList} items
 * @param {string[]} [closed]  receives the names of what can't be opened. The rest is found all the same
 * @returns {Promise<Found[]>}
 */
export async function dropped(items, closed = []) {
  // After the event the browser forgets it all, so everything has to be asked for now.
  const all = [...items].filter(({ kind }) => kind === 'file').map((item) => ({ entry: item.webkitGetAsEntry?.(), file: item.getAsFile() }));
  const found = [];
  for (const { entry, file } of all) {
    if (entry?.isDirectory) found.push(...await inside(entry, '', closed));
    else if (file) found.push({ file, folder: '' });
  }
  return found;
}

/** What a folder holds, also when a browser only tells a hundred names at a time. */
async function inside(directory, above, closed) {
  const folder = `${above}${directory.name}/`;
  const reader = directory.createReader();
  const entries = [];
  for (;;) {
    const more = await new Promise((resolve) => { reader.readEntries(resolve, () => resolve(null)); });
    if (!more) closed.push(folder);
    if (!more?.length) break;
    entries.push(...more);
  }
  entries.sort((a, b) => a.isDirectory - b.isDirectory || compare(a.name, b.name));
  const found = [];
  for (const entry of entries) {
    if (entry.isDirectory) found.push(...await inside(entry, folder, closed));
    else {
      const file = await new Promise((resolve) => { entry.file(resolve, () => resolve(null)); });
      if (file && isPicture(file)) found.push({ file, folder });
      else if (!file && ENDING.test(entry.name)) closed.push(folder + entry.name);
    }
  }
  return found;
}

/**
 * The pictures of a folder that was chosen in a window of the system.
 *
 * @param {Iterable<File>} files
 * @returns {Found[]}
 */
export function chosen(files) {
  const folderOf = ({ webkitRelativePath: path = '' }) => path.slice(0, path.lastIndexOf('/') + 1);
  return [...files].filter(isPicture).map((file) => ({ file, folder: folderOf(file) }))
    .sort((a, b) => compare(a.folder, b.folder) || compare(a.file.name, b.file.name));
}
