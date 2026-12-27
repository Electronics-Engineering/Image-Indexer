/**
 * The list of all pictures: a column on the left, or a strip below the picture where there is less room. It is there from the
 * second picture on.
 *
 * With the keyboard, the list is one stop: arrow keys go through the pictures, and Delete takes one away.
 */

import { write } from './words.js';

/** Which way a key goes. */
const KEYS = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, Home: -Infinity, End: Infinity };

export class PictureList {
  /**
   * @param {HTMLElement} list
   * @param {Object} on
   * @param {(item: Object) => void} on.pick
   * @param {(item: Object) => void} on.remove
   */
  constructor(list, { pick, remove }) {
    this.list = list;
    this.pick = pick;
    this.remove = remove;
    /** @type {Map<Object, Record<'row' | 'button' | 'fill' | 'folder' | 'text' | 'own', HTMLElement>>} */
    this.rows = new Map();
    this.current = null;
    list.addEventListener('keydown', (event) => this.press(event));
  }

  add(item) {
    const row = document.createElement('li');
    const make = (tag, more = {}) => Object.assign(document.createElement(tag), more);
    const button = make('button', { type: 'button', className: 'pick', tabIndex: -1 });
    button.setAttribute('aria-keyshortcuts', 'Delete');
    const fill = make('i'), folder = make('span'), name = make('b'), text = make('small');
    const own = make('em', { textContent: 'own', title: 'This picture has its own settings', hidden: true });
    name.append(folder, item.name);
    button.append(fill, make('canvas', { width: 1, height: 1 }), name, text, own);
    button.addEventListener('click', () => this.pick(item));
    const away = make('button', { type: 'button', className: 'remove', textContent: '×', title: 'Remove', tabIndex: -1 });
    away.setAttribute('aria-label', `Remove ${item.name}`);
    away.addEventListener('click', () => this.remove(item));
    row.append(button, away);
    this.rows.set(item, { row, button, fill, folder, text, own });
    this.list.append(row);
  }

  delete(item) {
    const { row } = this.rows.get(item);
    const hadFocus = row.contains(document.activeElement);
    row.remove();
    this.rows.delete(item);
    if (this.current === item) {
      this.current = null;
      this.wantsFocus = hadFocus; // the next one that is selected gets it
    } else if (hadFocus) this.rows.get(this.current)?.button.focus({ preventScroll: true });
  }

  /** Mark the picture that is on screen. */
  select(item) {
    if (this.current === item) return;
    const before = this.rows.get(this.current), now = this.rows.get(item);
    const hadFocus = this.wantsFocus || before?.button === document.activeElement;
    this.wantsFocus = false;
    this.current = item;
    for (const [one, isCurrent] of [[before, false], [now, true]]) {
      one?.button.setAttribute('aria-current', String(isCurrent));
      if (one) one.button.tabIndex = isCurrent ? 0 : -1;
    }
    now?.row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (hadFocus) now?.button.focus();
  }

  picture(item, canvas) {
    this.rows.get(item)?.button.querySelector('canvas').replaceWith(canvas);
  }

  /**
   * Say how it stands with a picture.
   * @param {Object} item
   * @param {{ folder: string, text: string, title: string, share: number | null, isOld: boolean, isProblem: boolean, isOwn: boolean }} about
   *   the folder only if that helps to tell pictures apart, and the share only while it is worked on
   */
  describe(item, { folder, text, title, share, isOld, isProblem, isOwn }) {
    const { row, button, folder: place, text: line, own } = this.rows.get(item);
    write(place, folder);
    write(line, text);
    if (button.title !== title) button.title = title;
    row.classList.toggle('old', isOld);
    row.classList.toggle('problem', isProblem);
    own.hidden = !isOwn;
    this.fill(item, share);
  }

  fill(item, share) {
    const { row, fill } = this.rows.get(item);
    row.classList.toggle('busy', share !== null);
    fill.style.transform = `scaleX(${share ?? 0})`;
  }

  press(event) {
    if (!this.current || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Delete' || event.key === 'Backspace') this.remove(this.current);
    else if (event.key in KEYS) {
      const items = [...this.rows.keys()];
      const to = Math.max(0, Math.min(items.length - 1, items.indexOf(this.current) + KEYS[event.key]));
      if (items[to] !== this.current) this.pick(items[to]);
    } else return;
    event.preventDefault();
  }
}
