import test from 'node:test';
import assert from 'node:assert/strict';

import { chosen, dropped } from '../site/app/folders.js';
import { START, orderOf } from '../site/app/order.js';
import { fileName, filesOf, saveInto, variablesOf } from '../site/app/save.js';

/* ---- folders come in ---- */

const picture = (name, type = 'image/png') => new File(['x'], name, { type });

/** A folder as browsers hand it out when it is dropped: only a few names at a time, and in no order. */
function folder(name, ...content) {
  return {
    name, isDirectory: true, isFile: false,
    createReader() {
      const rest = content.map((one) => (one instanceof File ? { name: one.name, isDirectory: false, isFile: true, file: (give) => give(one) } : one));
      return { readEntries: (give) => setTimeout(() => give(rest.splice(0, 2)), 0) };
    },
  };
}
const item = (one) => ({ kind: 'file', webkitGetAsEntry: () => (one instanceof File ? { isDirectory: false } : one), getAsFile: () => (one instanceof File ? one : null) });
const paths = (found) => found.map(({ file, folder: place }) => place + file.name);

test('a dropped folder gives all its pictures, sorted, with the folders they are in', async () => {
  const icons = folder('icons', picture('b10.png'), picture('b2.png'), picture('notes.txt', 'text/plain'), folder('status', picture('ok.svg', ''), folder('empty')), picture('a.JPG', ''), picture('.DS_Store', ''));
  assert.deepEqual(paths(await dropped([item(picture('one.png')), item(icons), { kind: 'string' }, item(picture('letter.pdf', 'application/pdf'))])),
    ['one.png', 'icons/a.JPG', 'icons/b2.png', 'icons/b10.png', 'icons/status/ok.svg', 'letter.pdf'], 'what was dropped on its own is always taken');
});

test('what can’t be opened in a folder doesn’t keep back the rest', async () => {
  const locked = (name) => ({ name, isDirectory: false, isFile: true, file: (_, fail) => setTimeout(() => fail(new Error('locked')), 0) });
  const shut = { name: 'private', isDirectory: true, isFile: false, createReader: () => ({ readEntries: (_, fail) => setTimeout(() => fail(new Error('locked')), 0) }) };
  const closed = [];
  const found = await dropped([item(folder('icons', picture('a.png'), locked('b.png'), locked('notes.txt'), shut, folder('status', picture('ok.png'))))], closed);
  assert.deepEqual(paths(found), ['icons/a.png', 'icons/status/ok.png']);
  assert.deepEqual(closed, ['icons/b.png', 'icons/private/'], 'nobody misses a text file');
});

test('a chosen folder gives the same', () => {
  const file = (path, type) => Object.defineProperty(picture(path.split('/').at(-1), type), 'webkitRelativePath', { value: path });
  assert.deepEqual(paths(chosen([file('set/z/1.png'), file('set/b10.png'), file('set/readme.md', ''), file('set/b2.png')])), ['set/b2.png', 'set/b10.png', 'set/z/1.png']);
  assert.deepEqual(paths(chosen([picture('alone.png')])), ['alone.png']);
});

/* ---- files go out ---- */

const listOf = (...pictures) => {
  for (const [one, variable] of variablesOf(pictures)) one.variable = variable;
  return pictures.map((one) => ({ picture: one, content: new Blob([one.name]), format: one.format ?? 'png', about: '8 x 8 pixels, I4' }));
};
const made = (name, place = '', format = undefined) => ({ name, folder: place, format });
const names = (files) => files.map(({ name }) => name);

test('every file goes back to its folder, and no two have the same name', () => {
  assert.deepEqual(names(filesOf(listOf(made('a.png', 'x/'), made('a.jpg', 'x/'), made('a.png', 'y/'), made('A.webp', 'y/')))), ['x/a.png', 'x/a-2.png', 'y/a.png', 'y/A-2.png']);
  const [one, other] = listOf(made('My icon.png', '24/'), made('My icon.png', '48/')).map(({ picture: one }) => one);
  assert.deepEqual(['header', 'lvgl-binary', 'png'].map((format) => fileName(other, format)), ['img_my_icon_48.h', 'my_icon.bin', 'My icon.png'], 'only what is in the file has to be different everywhere');
  assert.equal(fileName(one, 'lvgl-source'), 'img_my_icon_24.c');
});

test('names that a system or a browser refuses are changed', () => {
  // Chrome refuses all of these. The signs that nobody can see are for the direction of a text, and for joining letters.
  assert.deepEqual(names(filesOf(listOf(
    made('a.png', 'Icons etc./'), made('~b.png', ' set /'), made('\u200ec\u202e.png'), made('CON.png'), made('aux.b.png', 'nul/'), made('d\u200de\u00ad.png', 'what?/x:y/'),
  ))), ['Icons etc/a.png', 'set/b.png', 'c.png', '_CON.png', '_nul/_aux.b.png', 'what-/x-y/de.png']);
  assert.deepEqual(names(filesOf(listOf(made('.hidden.png', '.cache/'), made('Ära 100% #1 – é.png', 'Bilder (neu)/'), made('console.png', 'common/')))), ['.cache/.hidden.png', 'Bilder (neu)/Ära 100% #1 – é.png', 'common/console.png'], 'all others stay');
  assert.deepEqual(names(filesOf(listOf(made('a.png', 'x/'), made('\u200fa.png', 'x/'), made('~.png'), made('\u200e.png', '\u200e/')))), ['x/a.png', 'x/a-2.png', '.png', '_/.png'], 'and they are still different');
});

test('names in C say which folder a picture is from, if they would be equal otherwise', () => {
  const variables = (...paths) => [...variablesOf(paths.map((path) => ({ name: path.split('/').at(-1), folder: path.replace(/[^/]*$/, '') }))).values()];
  assert.deepEqual(variables('icons/24/ok.png', 'icons/48/ok.png', 'icons/48/Error.png'), ['img_ok_24', 'img_ok_48', 'img_error']);
  assert.deepEqual(variables('ok.png', 'Dark mode/ok.png', 'ok.jpg'), ['img_ok', 'img_ok_dark_mode', 'img_ok_2']);
  assert.deepEqual(variables('v1.2/ok.png', 'v1.3/ok.png'), ['img_ok_v1_2', 'img_ok_v1_3'], 'a dot in the name of a folder is no ending');
  assert.deepEqual(variables('a/x/ok.png', 'b/x/ok.png', 'ok_x.png'), ['img_ok_x', 'img_ok_x_2', 'img_ok_x_3'], 'and there are still no two equal ones');
});

test('several C files for LVGL get a header that declares them', async () => {
  const files = filesOf(listOf(made('Wi-Fi.png', 'x/', 'lvgl-source'), made('wi fi.png', 'y/', 'lvgl-source'), made('photo.png')));
  assert.deepEqual(names(files), ['x/img_wi_fi_x.c', 'y/img_wi_fi_y.c', 'photo.png', 'images.h'], 'names in C are different everywhere, not only in one folder');
  const header = await files.at(-1).content.text();
  assert.match(header, /LV_IMAGE_DECLARE\(img_wi_fi_x\); \/\* 8 x 8 pixels, I4 \*\/\nLV_IMAGE_DECLARE\(img_wi_fi_y\); \/\*/);
  assert.match(header, /#ifndef IMAGES_H\n/);
  assert.deepEqual(names(filesOf(listOf(made('one.png', '', 'lvgl-source')))), ['img_one.c'], 'a single one needs none');
  const taken = filesOf(listOf(made('a.png', '', 'lvgl-source'), made('b.png', '', 'lvgl-source'), made('images.png', '', 'header')));
  assert.deepEqual(names(taken), ['img_a.c', 'img_b.c', 'img_images.h', 'images.h'], 'no picture can have the name of the header');
});

/** A folder on the computer, as far as it is needed here. */
class Folder {
  constructor(content = {}) { this.content = content; this.writes = 0; }

  async getDirectoryHandle(name, { create } = {}) {
    if (!(name in this.content)) {
      if (!create) throw Object.assign(new Error(name), { name: 'NotFoundError' });
      this.content[name] = new Folder();
    }
    return this.content[name];
  }

  async getFileHandle(name, { create } = {}) {
    if (!(name in this.content) && !create) throw Object.assign(new Error(name), { name: 'NotFoundError' });
    return {
      getFile: async () => new File([this.content[name]], name),
      createWritable: async () => {
        if (this.content[name] === 'locked') throw new Error('Another program uses it.');
        let all;
        return { write: async (blob) => { all = await blob.text(); }, close: async () => { this.content[name] = all; } };
      },
    };
  }
}

test('files are saved into a folder, and nothing is replaced without asking', async () => {
  const files = [['icons/a.png', 'new a'], ['icons/status/b.png', 'new b'], ['c.png', 'new c']].map(([name, text]) => ({ name, content: new Blob([text]) }));
  const place = new Folder({ icons: new Folder({ 'a.png': 'the original' }), 'c.png': 'another original' });
  const asked = [], shares = [], kept = [];
  const on = (answer) => ({ ask: async (there) => { asked.push(there); return answer; }, keep: async (old) => { kept.push(`${old.name}: ${await old.text()}`); }, heard: (share) => shares.push(share) });
  assert.deepEqual(await saveInto(place, files, on(false)), []);
  assert.deepEqual(asked, [['icons/a.png', 'c.png']]);
  assert.deepEqual([place.content.icons.content['a.png'], place.content['c.png'], 'status' in place.content.icons.content], ['the original', 'another original', false], 'nothing has changed');
  assert.deepEqual([kept, shares], [[], []]);
  assert.deepEqual(await saveInto(place, files, on(true)), []);
  assert.deepEqual([place.content.icons.content['a.png'], place.content.icons.content.status.content['b.png'], place.content['c.png']], ['new a', 'new b', 'new c']);
  assert.deepEqual(shares, [1 / 3, 2 / 3, 1]);
  assert.deepEqual(kept, ['a.png: the original', 'c.png: another original'], 'the page gets the old ones just before they are lost');
  await saveInto(new Folder(), files, { ask: () => assert.fail('nothing is there'), heard: () => {} });
});

test('a file that can’t be saved doesn’t stop the others', async () => {
  const files = ['a.png', 'icons/b.png', 'c.png'].map((name) => ({ name, content: new Blob([`new ${name}`]) }));
  const place = new Folder({ 'a.png': 'locked' });
  const shares = [];
  assert.deepEqual(await saveInto(place, files, { ask: async () => true, keep: async () => {}, heard: (share) => shares.push(share) }), [{ name: 'a.png', reason: 'Another program uses it.' }]);
  assert.deepEqual([place.content['a.png'], place.content.icons.content['b.png'], place.content['c.png']], ['locked', 'new icons/b.png', 'new c.png']);
  assert.equal(shares.at(-1), 1);

  // If nobody can tell whether a file is there, it must not be written: nobody has been asked about it.
  const strange = new Folder({ 'c.png': 'precious' });
  const real = strange.getFileHandle;
  strange.getFileHandle = async function getFileHandle(name, options) {
    if (name === 'c.png' && !options.create) throw new Error('The disk doesn’t answer.');
    return real.call(this, name, options);
  };
  assert.deepEqual(await saveInto(strange, files, { ask: () => assert.fail('nothing is known to be there'), keep: async () => {}, heard: () => {} }), [{ name: 'c.png', reason: 'The disk doesn’t answer.' }]);
  assert.deepEqual([strange.content['a.png'], strange.content['c.png']], ['new a.png', 'precious']);
});

/* ---- what the settings mean ---- */

test('an order only holds what matters for it', () => {
  const change = (...changes) => JSON.stringify(orderOf(Object.assign({}, START, ...changes)));
  assert.equal(change({ made: 'own', ground: '#ff0000', way: 'l8' }), change(), 'nothing for displays matters for a PNG file');
  assert.notEqual(change({ colours: 16 }), change());
  assert.equal(change({ kind: 'exact', colours: 16 }), change({ kind: 'exact' }));
  const lvgl = { kind: 'display', made: 'lvgl' };
  assert.equal(change(lvgl, { colours: 16, level: 'fast' }), change(lvgl));
  assert.notEqual(change(lvgl, { file: 'binary' }), change(lvgl));
  const { settings, box, format, ground, options } = orderOf({ ...START, ...lvgl, way: 'a8', stencil: 'dark', size: '240x320', filled: true, ground: '#102030' });
  assert.deepEqual([settings.mode, settings.stencil, box, format, ground, options.bits], ['opacity', 'dark', { width: 240, height: 320, fit: 'inside', grows: true }, 'lvgl-source', [16, 32, 48], undefined]);
});
