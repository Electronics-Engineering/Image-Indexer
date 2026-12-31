/**
 * What the user has chosen, and the controls for it. There is one choice for all pictures, and a picture can have its own
 * one instead. The controls show the one that counts for the picture on screen. What the values mean is in order.js.
 */

import { STENCILS } from '../reducer/stencil.js';
import { DEPTH_NAMES, WAYS, depthFor, rowsFor, stencilIn, wayOf } from './formats.js';
import { FILES, LIMITS, START, isFor16Bits, isForDisplay, orderOf } from './order.js';
import { size } from './words.js';

const STORE = 'image-indexer-settings';

/** Places of the slider for the colors. Small numbers are closer together, because each one makes a difference there. */
const STOPS = [2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256];

const SIZES = [
  ['At most', LIMITS.map((size) => size.split('x').map(Number))],
  ['For a display with', [
    [128, 64], [128, 128], [128, 160], [172, 320], [240, 240], [240, 320], [320, 240], [320, 480], [480, 272], [480, 320],
    [480, 480], [800, 480], [1024, 600],
  ]],
];

/** What the large buttons set. Two are for PNG files, and three for who draws the picture on a display. */
const PRESETS = {
  lossless: { kind: 'exact' },
  indexed: { kind: 'palette' },
  lvgl: { kind: 'display', made: 'lvgl' },
  touchgfx: { kind: 'display', made: 'touchgfx' },
  own: { kind: 'display', made: 'own' },
};

/** What can be stored for the settings that aren't in a list or a number on the page. */
const CHOICES = {
  kind: ['exact', 'palette', 'display'], colorDepth: DEPTH_NAMES, made: Object.keys(FILES), depth: ['16', '24'], way: Object.keys(WAYS), stencil: STENCILS,
  file: ['source', 'binary'], fit: ['inside', 'cover'],
};

/** Numbers that somebody can type. */
const TYPED = { 'colors-number': 'colors', width: 'width', height: 'height' };

/** So many milliseconds after its last step, a control counts as let go, even if nobody says so. */
const REST = 700;

const $ = (id) => document.getElementById(id);

export class Settings {
  /**
   * @param {Object} on
   * @param {() => void} on.changed   called after every change
   * @param {() => void} on.released  called when no more changes follow for now, see watchHands()
   * @param {(isOwn: boolean) => void} on.scoped  the settings shall count for the picture on screen only, or for all again
   */
  constructor({ changed, released, scoped }) {
    Object.assign(this, { changed, released, scoped });
    this.form = $('settings');
    /** For all pictures that have none of their own. */
    this.common = { ...START };
    /** What the controls show and change: these, or those of one picture. */
    this.now = this.common;
    /** What is known about the picture on screen, or null. */
    this.picture = null;
    this.prepare();
    this.restore();
    this.show();
    this.watchHands();
    this.form.addEventListener('input', (event) => this.read(event.target));
    this.form.addEventListener('submit', (event) => event.preventDefault());
  }

  prepare() {
    const list = $('size');
    list.append(new Option('Original', 'original'));
    for (const [label, sizes] of SIZES) {
      const group = document.createElement('optgroup');
      group.label = label;
      group.append(...sizes.map(([w, h]) => new Option(`${w} × ${h} pixels`, `${w}x${h}`)));
      list.append(group);
    }
    list.append(new Option('My own size', 'custom'));
    Object.assign($('colors'), { min: 0, max: STOPS.length - 1, step: 1 });
  }

  /**
   * Know whether more changes will follow at once. A control says "input" while it moves, and "change" when it is let
   * go. Only a key that is held gives both for every step, so there the end is when it comes up. And nobody says "change"
   * if a slider ends where it began, or if a number was pasted.
   */
  watchHands() {
    this.held = false;
    let key = false, rest = 0;
    const release = () => {
      clearTimeout(rest);
      if (!this.held) return;
      this.held = false;
      this.released();
    };
    this.form.addEventListener('input', () => {
      this.held = true;
      clearTimeout(rest);
      rest = setTimeout(release, REST);
    });
    this.form.addEventListener('change', () => {
      this.show(); // a number that isn't possible gives way to the one that is used
      if (!key) release();
    });
    this.form.addEventListener('keydown', () => { key = true; });
    for (const end of ['keyup', 'blur', 'pointerup', 'pointercancel']) {
      window.addEventListener(end, () => {
        key = false;
        release();
      }, true);
    }
  }

  /** Show the settings of a picture, or those for all of them. */
  use(own) {
    const now = own ?? this.common;
    if (this.now === now) return;
    this.now = now;
    this.show();
  }

  /** Whether there are several pictures, so that the settings can be for all of them or for one. */
  setSeveral(isSeveral) {
    if (isSeveral === this.isSeveral) return;
    this.isSeveral = isSeveral;
    this.showParts();
  }

  /* ---- between the controls and the values ---- */

  read(control) {
    const { now } = this;
    const { name, id, value } = control;
    if (name === 'scope') {
      this.scoped(value === 'one');
      return;
    }
    if (name === 'preset') Object.assign(now, PRESETS[value]);
    else if (id === 'colors') now.colors = STOPS[Number(value)];
    else if (id in TYPED) {
      const number = Math.min(Math.round(Number(value)), Number(control.max));
      if (!(number >= Number(control.min))) return; // still typing
      now[TYPED[id]] = number;
    } else if (id === 'strength') now.strength = Number(value);
    else if (control.type === 'checkbox') now[name] = control.checked;
    else if (name === 'ground') Object.assign(now, { ground: value, filled: now.filled || now.made !== 'own' });
    else if (name in START) now[name] = value;
    else return;
    this.show(control);
    this.store();
    this.changed();
  }

  /** Bring all controls in line with the values, except the one that is just being used. */
  show(used) {
    const { now, form } = this;
    const mark = (name, value) => { for (const radio of form.elements[name]) radio.checked = radio.value === value; };
    mark('scope', now === this.common ? 'all' : 'one');
    mark('preset', this.preset());
    for (const name of ['colorDepth', 'depth', 'file', 'fit']) mark(name, now[name]);
    for (const name of ['filled', 'swapped']) $(name).checked = now[name];
    const set = (id, value) => { if ($(id) !== used) $(id).value = value; };
    set('colors', STOPS.reduce((best, stop, i) => (Math.abs(stop - now.colors) < Math.abs(STOPS[best] - now.colors) ? i : best), 0));
    set('colors-number', now.colors);
    $('colors').setAttribute('aria-valuetext', `${now.colors} colors`);
    for (const id of ['strength', 'size', 'width', 'height', 'ground', 'dither', 'space', 'rounding', 'level']) set(id, now[id]);
    $('strength-shown').value = now.strength === 0 ? 'off' : `${now.strength}%`;
    this.showDepths();
    this.showWays();
    this.showStencil();
    this.showParts();
  }

  /** The formats for the colors of a PNG file. They have other names if the picture is transparent. */
  showDepths() {
    for (const label of $('depths').children) label.querySelector('span').textContent = depthFor(label.querySelector('input').value, this.picture).name;
    $('depth-text').textContent = depthFor(this.now.colorDepth, this.picture).text;
  }

  /** What a stencil is made of. There has to be something transparent, or its alpha channel is no choice. */
  showStencil() {
    const { now, picture } = this;
    for (const radio of this.form.elements.stencil) {
      radio.checked = radio.value === stencilIn(now, picture);
      radio.disabled = radio.value === 'alpha' && !radio.checked && stencilIn({ stencil: 'alpha' }, picture) !== 'alpha';
    }
  }

  /** The list of formats. A row is only made if there wasn't one, or the keyboard would lose its place in the list. */
  showWays() {
    const { now, picture } = this;
    const list = $('ways');
    const rows = rowsFor(now, picture);
    const chosen = wayOf(now);
    const known = new Map([...list.children].map((row) => [row.dataset.way, row]));
    const shown = rows.map((row) => {
      const label = known.get(row.way) ?? newRow(row.way);
      const [radio, name, holds, memory] = label.children;
      radio.checked = row.way === chosen;
      radio.disabled = !row.isPossible && !radio.checked;
      name.textContent = row.name;
      holds.textContent = row.holds;
      memory.textContent = row.memory ? `${row.isLess ? '< ' : ''}${size(row.memory)}` : '';
      return label;
    });
    if (shown.length !== list.children.length || shown.some((row, i) => row !== list.children[i])) list.replaceChildren(...shown);
    const { text, isPossible } = rows.find(({ way }) => way === chosen);
    $('way-text').textContent = text;
    $('way-text').classList.toggle('problem', !isPossible);
  }

  /** Only what matters for the chosen kind can be seen. */
  showParts() {
    const { now, picture } = this;
    const { settings, format } = orderOf(now);
    const isDisplay = isForDisplay(now), isOwn = isDisplay && now.made === 'own';
    const is = {
      several: Boolean(this.isSeveral),
      display: isDisplay,
      deep: isDisplay && !isOwn,
      stencil: isDisplay && WAYS[wayOf(now)].mode === 'opacity',
      file: isDisplay && now.made !== 'touchgfx',
      ground: isDisplay && Boolean(picture?.hasGround),
      swappable: isDisplay && this.canSwap(),
      palette: now.kind === 'palette',
      dithered: 'dither' in settings,
      compared: 'space' in settings,
      rounded: isDisplay && isFor16Bits(now) && 'rounding' in settings,
      custom: now.size === 'custom',
      resized: now.size !== 'original',
      png: !isDisplay && format === 'png',
    };
    is.saved = is.file || is.swappable || is.ground;
    is.expert = is.dithered || is.compared || is.rounded || is.png;
    for (const part of this.form.querySelectorAll('[data-when]')) part.hidden = !is[part.dataset.when];
    $('source-name').textContent = isOwn ? 'C header (.h)' : 'C file (.c)';
    $('filled').hidden = isOwn; // it has no other choice
    $('ground-text').textContent = isOwn ? 'This format knows no transparency.' : 'Without transparency, a picture needs less memory.';
  }

  /** Which of the large buttons this is. */
  preset() {
    const { kind, made } = this.now;
    return kind === 'display' ? made : kind === 'exact' ? 'lossless' : 'indexed';
  }

  /** What to try if the result is larger than the original. */
  advice() {
    return `The original file is smaller. ${this.now.kind === 'exact' ? '“Indexed”' : '“Lossless” or fewer colors'} may do better.`;
  }

  /** LVGL has a swapped format only for pixels with their own color, and only without opacity. */
  canSwap() {
    const { now, picture } = this;
    return now.made === 'own' || (now.made === 'lvgl' && WAYS[wayOf(now)].mode === 'rgb565' && !picture?.transparent);
  }

  /** Another picture is on screen, or more is known about it. */
  setPicture(picture) {
    if (JSON.stringify(picture) === JSON.stringify(this.picture)) return;
    this.picture = picture;
    this.showDepths();
    this.showWays();
    this.showStencil();
    this.showParts();
  }

  /* ---- from one visit to the next ---- */

  store() {
    try {
      localStorage.setItem(STORE, JSON.stringify(this.common));
    } catch { /* private windows may not allow it; then the next visit starts afresh */ }
  }

  restore() {
    let old = null;
    try {
      old = JSON.parse(localStorage.getItem(STORE) ?? localStorage.getItem('image-reducer-settings')); // the name of 1.0.0
    } catch { /* nothing usable is stored */ }
    if (!old || typeof old !== 'object') return;
    for (const [before, now] of [['colours', 'colors'], ['colourDepth', 'colorDepth']]) old[now] ??= old[before]; // their names in 1.0.0
    const allowed = (key, value) => {
      if (typeof value !== typeof START[key]) return false;
      if (key in CHOICES) return CHOICES[key].includes(value);
      if (key === 'ground') return /^#[\da-f]{6}$/i.test(value);
      if (typeof value === 'boolean') return true;
      const control = $(key === 'colors' ? 'colors-number' : key);
      if (typeof value === 'string') return [...control.options].some((option) => option.value === value);
      return Number.isInteger(value) && value >= Number(control.min) && value <= Number(control.max);
    };
    for (const key of Object.keys(START)) if (allowed(key, old[key])) this.common[key] = old[key];
  }
}

/** An empty row of the list of formats: the name, what it can hold, and the memory. */
function newRow(way) {
  const label = document.createElement('label');
  label.dataset.way = way;
  const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'way', value: way });
  label.append(radio, ...['b', 'span', 'small'].map((tag) => document.createElement(tag)));
  return label;
}
