/** Light and dark: as the system has it, until somebody chooses. */

const STORE = 'image-indexer-theme';

const button = document.getElementById('theme');
const frame = document.querySelector('meta[name="theme-color"]'); // the browser's own bar, on phones
const wish = matchMedia('(prefers-color-scheme: dark)');

function set(theme) {
  document.documentElement.dataset.theme = theme;
  button.title = theme === 'dark' ? 'Light colors' : 'Dark colors';
  button.setAttribute('aria-label', button.title);
  frame.content = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
}

let own = null;
try {
  own = localStorage.getItem(STORE) ?? localStorage.getItem('image-reducer-theme'); // the name of 1.0.0
} catch { /* then the system decides */ }
set(['light', 'dark'].includes(own) ? own : wish.matches ? 'dark' : 'light');
wish.addEventListener('change', () => { if (!own) set(wish.matches ? 'dark' : 'light'); });
button.addEventListener('click', () => {
  own = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  set(own);
  try {
    localStorage.setItem(STORE, own);
  } catch { /* it lasts until the page is closed */ }
});
