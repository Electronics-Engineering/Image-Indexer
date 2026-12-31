import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const site = join(root, 'site');
const read = (...path) => readFileSync(join(root, ...path), 'utf8');

test('every place names the same version', () => {
  const { version } = JSON.parse(read('package.json'));
  assert.equal(read('site', 'index.html').match(/id="version">([^<]*)</)[1], version, 'site/index.html');
  assert.equal(read('CHANGELOG.md').match(/^## (\S+)$/m)[1], version, 'the first entry of CHANGELOG.md');
  assert.equal(read('site', 'app', 'hire.js').match(/VERSION = '([^']*)'/)[1], version, 'site/app/hire.js');
});

test('the folder "site" is complete: everything that a file in it refers to is there', () => {
  const missing = [];
  for (const file of readdirSync(site, { recursive: true }).filter((name) => /\.(js|mjs|css|html)$/.test(name))) {
    const text = readFileSync(join(site, file), 'utf8');
    const references = [
      ...text.matchAll(/(?:\bfrom |\bimport |\bimport\()['"](\.[^'"]+)['"]/g), // modules
      ...text.matchAll(/new URL\('([^']+)', import\.meta\.url\)/g), // workers
      ...text.matchAll(/url\((?!["']?(?:data:|#))["']?([^"')]+)/g), // fonts
      ...(file.endsWith('.html') ? text.matchAll(/(?:src|href)="(?!https?:|data:|#|mailto:)([^"#]+)/g) : []),
    ];
    for (const [, path] of references) if (!existsSync(join(site, dirname(file), path))) missing.push(`${file}: ${path}`);
  }
  assert.deepEqual(missing, []);
});

test('links show the preview picture', () => {
  const text = read('site', 'index.html');
  const [, address] = text.match(/property="og:image" content="([^"]*)"/);
  const [, page] = text.match(/rel="canonical" href="([^"]*)"/);
  assert.ok(address.startsWith(page), 'it is beside the page');
  const bytes = readFileSync(join(site, address.slice(page.length)));
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], ['width', 'height'].map((side) => Number(text.match(new RegExp(`og:image:${side}" content="(\\d+)"`))[1])));
});

test('the page has no way to any server', () => {
  for (const page of ['index.html', 'licenses.html']) {
    const text = read('site', page);
    const rules = text.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1] ?? '';
    assert.match(rules, /default-src 'none'/, page);
    assert.ok(!/https?:|\*/.test(rules), `${page}: no rule names another place`);
    assert.ok(!/<(?:script|link|img|iframe)\b[^>]*(?:src|href)="https?:(?![^>]*rel="canonical")/.test(text.replace(/<link rel="canonical"[^>]*>/, '')), `${page}: nothing is loaded from somewhere else`);
  }
  assert.match(read('site', 'index.html'), /connect-src 'none'/);
});
