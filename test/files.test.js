import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32 as referenceCrc, deflateSync, inflateRawSync, inflateSync } from 'node:zlib';

import { finish, pictureFrom } from '../site/reducer/picture.js';
import { pixelsOf, reduce } from '../site/reducer/reduce.js';
import { bitsFor, packed, pngFrom } from '../site/files/png-writer.js';
import { isPng, partsOf, pixelsFrom } from '../site/files/png-reader.js';
import { crc32 } from '../site/files/crc.js';
import { zipOf } from '../site/files/zip.js';
import { distinct, stemOf, variableFor, wordsOf } from '../site/files/names.js';
import { chance, logo, painted, photo, scopeScreen } from './pictures.js';

/** Reduced without looking for the best palette, which only matters where a test asks for it. */
const reduced = ({ rgba, width, height }, settings) => finish(reduce(finish(pictureFrom(rgba, width, height)), { isQuick: true, ...settings }));

/* ---- a second opinion on PNG files, which shares no code with the writer ---- */

function chunksOf(png) {
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'signature');
  const view = new DataView(png.buffer, png.byteOffset, png.length);
  const chunks = [];
  let at = 8;
  while (at < png.length) {
    const length = view.getUint32(at);
    const name = String.fromCharCode(...png.subarray(at + 4, at + 8));
    assert.equal(view.getUint32(at + 8 + length), referenceCrc(png.subarray(at + 4, at + 8 + length)), `checksum of ${name}`);
    chunks.push({ name, content: png.subarray(at + 8, at + 8 + length) });
    at += length + 12;
  }
  assert.equal(at, png.length, 'nothing is left at the end');
  return chunks;
}

/** Decodes files with 8 bits or a palette, the plain way. */
function decoded(png) {
  const chunks = chunksOf(png);
  const find = (name) => chunks.find((chunk) => chunk.name === name)?.content;
  const head = find('IHDR');
  const view = new DataView(head.buffer, head.byteOffset, 13);
  const width = view.getUint32(0), height = view.getUint32(4), depth = head[8], type = head[9];
  const samples = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  const raw = inflateSync(find('IDAT'));
  const length = Math.ceil(width * samples * depth / 8), whole = Math.max(1, samples * depth / 8);
  assert.equal(raw.length, (length + 1) * height, 'size of the unpacked data');
  const rows = [];
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (length + 1)];
    const row = [...raw.subarray(y * (length + 1) + 1, (y + 1) * (length + 1))];
    for (let i = 0; i < length; i++) {
      const a = i >= whole ? row[i - whole] : 0, b = y ? rows[y - 1][i] : 0, c = y && i >= whole ? rows[y - 1][i - whole] : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [a, b, c].map((v) => Math.abs(p - v));
      row[i] = (row[i] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]) & 255;
    }
    rows.push(row);
  }
  const palette = find('PLTE'), opacities = find('tRNS');
  const rgba = new Uint8Array(width * height * 4);
  rows.forEach((row, y) => {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4, s = row.slice(x * samples, (x + 1) * samples);
      if (type === 3) {
        const entry = (row[(x * depth) >> 3] >> (8 - depth - ((x * depth) & 7))) & ((1 << depth) - 1);
        rgba.set([...palette.subarray(entry * 3, entry * 3 + 3), opacities?.[entry] ?? 255], o);
      } else rgba.set([s[0], samples > 2 ? s[1] : s[0], samples > 2 ? s[2] : s[0], samples % 2 ? 255 : s[samples - 1]], o);
    }
  });
  return { width, height, depth, type, rgba, names: chunks.map(({ name }) => name), opacities };
}

/** Transparent pixels have no colour that could be compared. */
function assertSame(found, wanted) {
  assert.equal(found.length, wanted.length);
  for (let o = 0; o < wanted.length; o += 4) {
    if (found[o + 3] === 0 && wanted[o + 3] === 0) continue;
    if ([0, 1, 2, 3].some((c) => found[o + c] !== wanted[o + c])) {
      assert.fail(`pixel ${o / 4} is ${found.subarray(o, o + 4)} instead of ${wanted.subarray(o, o + 4)}`);
    }
  }
}

/* ---- PNG ---- */

test('a PNG file has exactly the pixels it was made from, with and without a palette', async () => {
  const grey = painted(31, 9, (x, y) => Array(3).fill((x * 37 + y * 101) & 255));
  const softGrey = painted(40, 40, (x, y) => [...Array(3).fill((x * 6) & 255), (y * 6) & 255]);
  const cases = [
    [scopeScreen(61, 43), {}, 3, 2], [scopeScreen(), { colours: 2 }, 3, 1], [photo(37, 29), { colours: 16 }, 3, 4],
    [photo(37, 29), { colours: 17 }, 3, 8], [logo(), { colours: 64 }, 3, 8], [photo(), { mode: 'exact' }, 2, 8],
    [logo(), { mode: 'rgb565' }, 6, 8], [photo(), { mode: 'rgb565' }, 2, 8], [grey, { mode: 'exact' }, 3, 8],
    [softGrey, { mode: 'exact' }, 4, 8], [painted(1, 1, () => [1, 2, 3]), {}, 3, 1],
  ];
  for (const [picture, settings, type, depth] of cases) {
    const result = reduced(picture, settings);
    const png = pngFrom(result);
    const second = decoded(png);
    const label = `${picture.width} x ${picture.height} ${JSON.stringify(settings)}`;
    assert.deepEqual([second.width, second.height, second.type, second.depth], [picture.width, picture.height, type, depth], label);
    assertSame(second.rgba, pixelsOf(result));
    assertSame(await pixelsFrom(partsOf(png)), pixelsOf(result));
    if (settings.mode === 'exact') assertSame(second.rgba, picture.rgba);
  }
});

test('transparent entries come first, so that the file lists no more opacities than necessary', () => {
  const result = reduced(logo(), { colours: 64 });
  const { opacities } = decoded(pngFrom(result));
  const clear = result.colours.filter((value, i) => i % 4 === 3 && value < 255).length;
  assert.equal(opacities.length, clear);
  assert.equal(opacities[0], 0);
  assert.ok(!decoded(pngFrom(reduced(photo(), {}))).names.includes('tRNS'), 'none at all if everything is opaque');
});

test('the resolution of a screenshot is kept', () => {
  const resolution = Uint8Array.from([0, 0, 22, 18, 0, 0, 22, 18, 1]);
  for (const settings of [{}, { mode: 'exact' }]) {
    const png = pngFrom(reduced(photo(40, 30), settings), { resolution });
    assert.deepEqual(partsOf(png).resolution, resolution);
  }
});

test('a small file is never larger than what zlib makes of the same rows', () => {
  for (const [picture, settings] of [[scopeScreen(), {}], [photo(), { colours: 64 }], [logo(200), { mode: 'exact' }]]) {
    const result = reduced(picture, settings);
    const { width, height, stored } = result;
    if (result.count > 256) continue;
    const rows = packed(stored, width, height, bitsFor(result.count));
    const stride = rows.length / height;
    const plain = Buffer.concat(Array.from({ length: height }, (_, y) => Buffer.from([0, ...rows.subarray(y * stride, (y + 1) * stride)])));
    const data = chunksOf(pngFrom(result)).find(({ name }) => name === 'IDAT').content;
    assert.ok(data.length <= deflateSync(plain, { level: 9 }).length);
  }
});

test('files are written and read without reading a stream in a "for await" loop, which older Safari versions lack', async () => {
  const { prototype } = ReadableStream;
  const loop = Object.getOwnPropertyDescriptor(prototype, Symbol.asyncIterator);
  const values = Object.getOwnPropertyDescriptor(prototype, 'values');
  delete prototype[Symbol.asyncIterator];
  delete prototype.values;
  try {
    const result = reduced(scopeScreen(), {});
    assertSame(await pixelsFrom(partsOf(pngFrom(result))), pixelsOf(result));
  } finally {
    Object.defineProperty(prototype, Symbol.asyncIterator, loop);
    Object.defineProperty(prototype, 'values', values);
  }
});

test('damaged files are refused, and what a file says about itself is known', async () => {
  const png = pngFrom(reduced(photo(40, 30), {}));
  assert.equal(isPng(png), true);
  assert.equal(isPng(new TextEncoder().encode('this is not a picture')), false);
  assert.throws(() => partsOf(new Uint8Array(100)), /not a PNG file/);
  const wrong = Uint8Array.from(png);
  wrong[60] ^= 1;
  assert.throws(() => partsOf(wrong), /damaged/);
  await assert.rejects(async () => pixelsFrom(partsOf(png.subarray(0, png.length - 200))), /damaged/);
  assert.throws(() => partsOf(png.subarray(0, 20)), /damaged|too early|no header/);

  const withChunk = (name, content) => {
    const chunk = Buffer.alloc(content.length + 12);
    chunk.writeUInt32BE(content.length);
    chunk.write(name, 4, 'latin1');
    Buffer.from(content).copy(chunk, 8);
    chunk.writeUInt32BE(referenceCrc(chunk.subarray(4, content.length + 8)), content.length + 8);
    return Uint8Array.from(Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)]));
  };
  const text = (value) => [...new TextEncoder().encode(value)];
  assert.equal(partsOf(png).managed, false);
  assert.equal(partsOf(withChunk('gAMA', [0, 0, 177, 143])).managed, false, 'the gamma value of sRGB');
  assert.equal(partsOf(withChunk('gAMA', [0, 1, 134, 160])).managed, true, 'a gamma value of 1');
  assert.equal(partsOf(withChunk('iCCP', [...text('Display P3'), 0, 0, 1])).managed, true);
  assert.equal(partsOf(withChunk('iCCP', [...text('sRGB IEC61966-2.1'), 0, 0, 1])).managed, false);
  assert.equal(partsOf(withChunk('acTL', [0, 0, 0, 2, 0, 0, 0, 0])).animated, true);

  const chunk = (name, content) => withChunk(name, content).subarray(33, 45 + content.length);
  const join = (...chunks) => Uint8Array.from(Buffer.concat([png.subarray(0, 33), ...chunks, png.subarray(33)]));
  const numbers = (...list) => { const bytes = Buffer.alloc(list.length * 4); list.forEach((value, i) => bytes.writeUInt32BE(value, i * 4)); return [...bytes]; };
  const gamma = chunk('gAMA', numbers(45455));
  const usual = chunk('cHRM', numbers(31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000)), wide = chunk('cHRM', numbers(31270, 32900, 68000, 32000, 26500, 69000, 15000, 6000));
  assert.equal(partsOf(join(gamma, usual)).managed, false, 'the colours of sRGB');
  assert.equal(partsOf(join(gamma, wide)).managed, true, 'those of Display P3');
  assert.equal(partsOf(join(gamma, wide, chunk('sRGB', [0]))).managed, false, 'sRGB counts more');
  assert.equal(partsOf(join(wide)).managed, false, 'browsers ignore them without a gamma value');
  const size = chunk('pHYs', [0, 0, 11, 19, 0, 0, 11, 19, 1]);
  assert.deepEqual([...partsOf(join(size)).resolution], [0, 0, 11, 19, 0, 0, 11, 19, 1]);
  size[12] ^= 1;
  assert.equal(partsOf(join(size)).resolution, null, 'a chunk with a wrong checksum isn’t copied');
  assert.equal(partsOf(join(chunk('pHYs', [0, 0, 11]))).resolution, null);
});

test('one colour of a file can be transparent, and only the bits that belong to it count', async () => {
  const fileWith = (depth, type, width, hidden, rows) => {
    const chunk = (name, content) => {
      const bytes = Buffer.alloc(content.length + 12);
      bytes.writeUInt32BE(content.length);
      bytes.write(name, 4, 'latin1');
      Buffer.from(content).copy(bytes, 8);
      bytes.writeUInt32BE(referenceCrc(bytes.subarray(4, content.length + 8)), content.length + 8);
      return bytes;
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width);
    header.writeUInt32BE(1, 4);
    header.set([depth, type], 8);
    return Uint8Array.from(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('tRNS', hidden), chunk('IDAT', deflateSync(Buffer.from([0, ...rows]))), chunk('IEND', [])]));
  };
  const opacities = async (...file) => [...await pixelsFrom(partsOf(fileWith(...file)))].filter((_, i) => i % 4 === 3);
  assert.deepEqual(await opacities(8, 2, 2, [0, 10, 0, 20, 0, 30], [10, 20, 30, 10, 20, 31]), [0, 255]);
  assert.deepEqual(await opacities(8, 2, 2, [0x11, 10, 0x22, 20, 0x33, 30], [10, 20, 30, 10, 20, 31]), [0, 255], 'the upper bits have no meaning');
  assert.deepEqual(await opacities(2, 0, 4, [0, 0b1110], [0b00011011]), [255, 255, 0, 255]);
  assert.deepEqual(await opacities(16, 0, 2, [0x12, 0x34], [0x12, 0x34, 0x12, 0x35]), [0, 255], 'all 16 bits count if they are there');
});

test('the filter for a very wide picture is chosen from all of its rows', () => {
  // Soft changes in the upper half, where a filter helps, and dots in the lower one, where it doesn't
  const { whole } = chance(2);
  const lengths = [16, 40].map((height) => {
    const wide = painted(24000, height, (x, y) => {
      if (y < height / 2) return [(x + y * 3) & 255, (x * 2) & 255, (x * 3 + y) & 255];
      const value = whole(0, 3) * 60;
      return [value, 255 - value, value];
    });
    return pngFrom(reduced(wide, { mode: 'exact' })).length / height;
  });
  assert.ok(lengths[0] < lengths[1] * 1.05, `${lengths} bytes for each row`);
});

test('the checksum is the one of zlib', () => {
  const bytes = Uint8Array.from({ length: 5000 }, (_, i) => (i * i) >> 3);
  assert.equal(crc32(bytes), referenceCrc(bytes));
  assert.equal(crc32(bytes.subarray(0, 99), bytes.subarray(99)), referenceCrc(bytes));
  assert.equal(crc32(new Uint8Array(0)), 0);
});

/* ---- ZIP ---- */

test('a ZIP file gives back every file, with its name and time', async () => {
  const png = pngFrom(reduced(photo(), {}));
  const files = [
    { name: 'a.png', bytes: png },
    { name: 'icons/Größe φ.h', bytes: new TextEncoder().encode('static const uint8_t x[] = { 0x00, };\n'.repeat(500)) },
    { name: 'empty.bin', bytes: new Uint8Array(0) },
  ];
  const shares = [];
  const archive = await zipOf(files.map(({ name, bytes }) => ({ name, content: new Blob([bytes], { type: name.endsWith('.png') ? 'image/png' : '' }) })), { time: new Date(2026, 11, 24, 18, 30, 44), heard: (share) => shares.push(share) });
  assert.deepEqual(shares, [1 / 3, 2 / 3, 1]);
  const zip = new Uint8Array(await archive.arrayBuffer());
  const view = new DataView(zip.buffer);
  const end = zip.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  assert.equal(view.getUint16(end + 10, true), files.length);
  let at = view.getUint32(end + 16, true);
  for (const { name, bytes } of files) {
    assert.equal(view.getUint32(at, true), 0x02014b50);
    const [method, clock, date] = [10, 12, 14].map((o) => view.getUint16(at + o, true));
    const [sum, small, large] = [16, 20, 24].map((o) => view.getUint32(at + o, true));
    const length = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true);
    assert.equal(new TextDecoder().decode(zip.subarray(at + 46, at + 46 + length)), name);
    assert.deepEqual([clock >> 11, (clock >> 5) & 63, (clock & 31) * 2], [18, 30, 44]);
    assert.deepEqual([(date >> 9) + 1980, (date >> 5) & 15, date & 31], [2026, 12, 24]);
    assert.equal(view.getUint32(local, true), 0x04034b50);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const content = zip.subarray(start, start + small);
    const unpacked = method === 8 ? new Uint8Array(inflateRawSync(content)) : content;
    assert.equal(large, bytes.length);
    assert.deepEqual(Uint8Array.from(unpacked), Uint8Array.from(bytes));
    assert.equal(sum, referenceCrc(bytes));
    at += 46 + length;
  }
  assert.ok(zip.length < files.reduce((size, { bytes }) => size + bytes.length, 0));
});

test('a ZIP file can hold as many files as the format allows', async () => {
  const content = new Blob([]);
  const file = (_, i) => ({ name: String(i), content });
  const zip = await zipOf(Array.from({ length: 65535 }, file));
  const end = new DataView(await zip.slice(-22).arrayBuffer());
  assert.equal(end.getUint16(10, true), 65535);
  assert.equal(end.getUint32(12, true) + end.getUint32(16, true) + 22, zip.size);
  await assert.rejects(zipOf(Array.from({ length: 65536 }, file)), /65535 files/);
});

/* ---- names ---- */

test('names for files and for C come from the original name', () => {
  assert.equal(stemOf('My logo.final.png'), 'My logo.final');
  assert.equal(stemOf('a/b\\c:d.jpeg'), 'a-b-c-d');
  assert.equal(stemOf('.png'), 'picture');
  const variables = {
    'My Logo (2).png': 'img_my_logo_2', 'ledRed.png': 'img_led_red', '3D-view.jpeg': 'img_3d_view', 'switch.png': 'img_switch', 'time.png': 'img_time',
    'Übersicht é.png': 'img_ubersicht_e', 'φάσμα.png': 'img_picture', '__x__.gif': 'img_x', 'USB.png': 'img_usb', 'img_home.png': 'img_home', 'img.png': 'img_img',
  };
  assert.equal(wordsOf('My Logo (2).png'), 'my_logo_2', 'without the first word where there is no C');
  for (const [name, variable] of Object.entries(variables)) assert.equal(variableFor(name), variable);
  assert.deepEqual(distinct(['a.png', 'A.png', 'a.png', 'a-2.png', 'b', 'b']), ['a.png', 'A-2.png', 'a-3.png', 'a-2-2.png', 'b', 'b-2']);
  assert.deepEqual(distinct(['picture', 'picture'], '_'), ['picture', 'picture_2']);
  assert.deepEqual(distinct(['v1.0/a', 'v1.0/a']), ['v1.0/a', 'v1.0/a-2'], 'a dot in the name of a folder is no ending');
  const many = distinct(Array(20000).fill('icon.png'));
  assert.equal(new Set(many).size, 20000);
  assert.equal(many.at(-1), 'icon-20000.png');
});
