/** Light and dark: as the system has it, until somebody chooses. */

const STORE = 'image-reducer-theme';

const button = document.getElementById('theme');
const wish = matchMedia('(prefers-color-scheme: dark)');

function set(theme) {
  document.documentElement.dataset.theme = theme;
  button.textContent = theme === 'dark' ? 'Light' : 'Dark';
}

let own = null;
try {
  own = localStorage.getItem(STORE);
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
