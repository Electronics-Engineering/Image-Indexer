/** The ways in which pictures come to the page: chosen, dropped or pasted, and whole folders. */

import { tell } from './dialog.js';
import { chosen, dropped } from './folders.js';
import { some } from './words.js';

const $ = (id) => document.getElementById(id);

/** @param {(found: import('./folders.js').Found[]) => void} add */
export function takeIn(add) {
  /** @param {(closed: string[]) => Promise<import('./folders.js').Found[]>} find */
  const take = async (find) => {
    const closed = [];
    try {
      const found = await find(closed);
      if (found.length > 0) add(found);
      if (closed.length > 0) await tell(`Your browser can’t open ${some(closed)}.`);
      else if (found.length === 0) await tell('There are no pictures in this folder.');
    } catch (error) {
      await tell(`That didn’t work. ${error.message}`);
    }
  };

  /* ---- chosen ---- */

  for (const id of ['add', 'batch-add', 'choose']) $(id).addEventListener('click', () => $('files').click());
  $('files').addEventListener('change', () => {
    add([...$('files').files].map((file) => ({ file, folder: '' })));
    $('files').value = ''; // so that the same file can be chosen again
  });

  // Phones can't choose folders
  $('add-folder').hidden = !('webkitdirectory' in $('folder')) || matchMedia('(pointer: coarse)').matches;
  $('add-folder').addEventListener('click', () => $('folder').click());
  $('folder').addEventListener('change', () => {
    const files = [...$('folder').files];
    $('folder').value = '';
    take(async () => chosen(files));
  });

  /* ---- dropped ---- */

  const hasFiles = (event) => [...event.dataTransfer?.types ?? []].includes('Files');
  let depth = 0; // entering a child counts as well
  addEventListener('dragenter', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depth += 1;
    $('drop').hidden = false;
  });
  addEventListener('dragover', (event) => {
    if (hasFiles(event)) event.preventDefault();
  });
  addEventListener('dragleave', (event) => {
    if (!hasFiles(event)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) $('drop').hidden = true;
  });
  addEventListener('drop', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depth = 0;
    $('drop').hidden = true;
    take((closed) => dropped(event.dataTransfer.items, closed));
  });

  /* ---- pasted ---- */

  addEventListener('paste', (event) => {
    const files = [...event.clipboardData?.files ?? []].filter(({ type }) => type.startsWith('image/'));
    if (files.length === 0) return;
    event.preventDefault();
    add(files.map((file) => ({ file, folder: '' })));
  });
}
