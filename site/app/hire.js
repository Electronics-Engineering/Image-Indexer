/** The version of this code. The tests compare it with the one of the page. */
export const VERSION = '1.0.0';

/**
 * What to say if a worker can't even begin. The browser keeps the page's own files only for a while and then asks the server
 * for them again, so this happens without a connection.
 */
export const LOST = 'A part of this page couldn’t be loaded. Is there a connection?';

/** What to say if there has been an update while the page was open. */
export const OUTDATED = 'There is a new version of this page. Please reload it.';

/**
 * A new worker. It inherits the rules of whoever starts it, so it can't connect to a server either. After an update it
 * already runs the new code, so it has to know which version it works for, see worker.js.
 */
export function hire() {
  const address = new URL('worker.js', import.meta.url).href;
  const code = `import ${JSON.stringify(address)}; self.wanted = ${JSON.stringify(VERSION)};`;
  return new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })), { type: 'module' });
}
