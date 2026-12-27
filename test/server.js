/**
 * Shows the page on this computer. It needs nothing but Node.
 *
 * Usage: npm start, or npm start -- --port 9000 --host 0.0.0.0
 */

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

/** Exactly the folder that GitHub Pages serves. */
const ROOT = fileURLToPath(new URL('../site', import.meta.url));

/** Ports that are tried one after the other if the first one is taken. */
const PORTS = 10;

/** Browsers refuse scripts and workers of a wrong type, and offer unknown types as a download. */
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

const { host, port } = parseArgs({
  options: {
    host: { type: 'string', default: '127.0.0.1' }, // only this computer, not the whole network
    port: { type: 'string', default: process.env.PORT ?? '8565' },
  },
}).values;

const server = createServer(async ({ url, method }, response) => {
  const answer = (status, headers, body) => {
    response.writeHead(status, headers);
    response.end(method === 'HEAD' ? undefined : body);
  };
  try {
    const { pathname } = new URL(url, 'http://localhost');
    let file = join(ROOT, decodeURIComponent(pathname));
    if (file !== ROOT && !file.startsWith(ROOT + sep)) throw new Error('Not a part of the page');
    if ((await stat(file)).isDirectory()) {
      if (!pathname.endsWith('/')) {
        answer(302, { Location: `${pathname}/` });
        return;
      }
      file = join(file, 'index.html');
    }
    const body = await readFile(file);
    answer(200, {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-store', // a change must be visible at once
    }, body);
  } catch {
    answer(404, { 'Content-Type': TYPES['.txt'] }, 'There is nothing here.');
  }
});

let tried = 0;
server.on('error', (error) => {
  tried += 1;
  if (error.code !== 'EADDRINUSE' || tried >= PORTS) throw error;
  server.listen(Number(port) + tried, host);
});
server.on('listening', () => console.log(`Image Reducer: http://${host}:${server.address().port}/`));
server.listen(Number(port), host);
