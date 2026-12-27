/** Shows a picture before and after, one beside the other with a boundary that can be moved, and closer if wanted. */

import { Position } from './position.js';

const STEP = 1.25; // of the zoom buttons

const $ = (id) => document.getElementById(id);

export class Viewer {
  constructor() {
    this.stage = $('stage');
    this.divider = $('divider');
    this.layers = ['before', 'after'].map((id) => ({ canvas: $(id), context: $(id).getContext('2d'), bitmap: null }));
    this.position = new Position();
    this.split = 0.5; // share of the stage
    this.pointers = new Map();
    new ResizeObserver(() => this.resize()).observe(this.stage);
    this.watchScreen();
    this.listen();
  }

  /* ---- what is shown ---- */

  /**
   * @param {0 | 1} layer  before or after
   * @param {ImageBitmap} bitmap  the viewer closes it when the next one comes
   * @param {boolean} transparent  whether something can be seen through it
   * @param {string} [name]  what the worker calls it
   * @param {number} [picture]  which one it is. What is there of another one goes away
   */
  set(layer, bitmap, transparent, name = '', picture = this.picture) {
    const { width, height } = bitmap;
    const hasOtherSize = width !== this.position.width || height !== this.position.height;
    if (hasOtherSize || picture !== this.picture) {
      const other = this.layers[1 - layer];
      other.bitmap?.close();
      other.bitmap = null;
    }
    if (hasOtherSize) this.position.show(width, height);
    this.picture = picture;
    this.layers[layer].bitmap?.close();
    Object.assign(this.layers[layer], { bitmap, transparent, name });
    this.draw();
  }

  /** What the worker calls the original that is shown, or nothing. */
  get original() {
    const [{ bitmap, name }] = this.layers;
    return bitmap ? name : '';
  }

  clear() {
    for (const layer of this.layers) {
      layer.bitmap?.close();
      layer.bitmap = null;
    }
    this.position.show(0, 0);
    this.draw();
  }

  /* ---- place and size ---- */

  resize() {
    const scale = window.devicePixelRatio || 1;
    const { clientWidth, clientHeight } = this.stage;
    for (const { canvas } of this.layers) {
      canvas.width = Math.max(1, Math.round(clientWidth * scale));
      canvas.height = Math.max(1, Math.round(clientHeight * scale));
    }
    if (scale !== this.scale) this.pattern = null;
    this.scale = scale;
    this.position.resize(this.layers[0].canvas.width, this.layers[0].canvas.height);
    this.paint(); // at once: another size has emptied the canvas, and one frame later the picture would flicker
  }

  /** Follow the window to a screen with finer or coarser pixels, where the stage may keep its size. */
  watchScreen() {
    const same = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    same.addEventListener('change', () => {
      this.resize();
      this.watchScreen();
    }, { once: true });
  }

  fit() {
    this.position.fit();
    this.draw();
  }

  /** Zoom to a place of the stage, or to its middle. */
  zoomTo(zoom, from = { x: this.position.room.width / 2, y: this.position.room.height / 2 }, to = from) {
    this.position.zoomTo(zoom, from, to);
    this.draw();
  }

  move(dx, dy) {
    this.position.move(dx, dy);
    this.draw();
  }

  setSplit(share) {
    this.split = Math.max(0, Math.min(1, share));
    this.stage.style.setProperty('--split', `${this.split * 100}%`);
    this.divider.setAttribute('aria-valuenow', Math.round(this.split * 100));
  }

  /* ---- drawing ---- */

  draw() {
    if (this.waiting) return;
    this.waiting = requestAnimationFrame(() => {
      this.waiting = 0;
      this.paint();
    });
  }

  paint() {
    const { position } = this;
    const { zoom, room: { width, height } } = position;
    const w = position.width * zoom, h = position.height * zoom;
    const left = Math.round(position.left), top = Math.round(position.top);
    for (const { context, ...own } of this.layers) {
      context.clearRect(0, 0, width, height);
      const { bitmap, transparent } = own.bitmap ? own : this.layers[0]; // the original until there is a result
      if (!bitmap) continue;
      if (transparent) this.paintGround(context, left, top, Math.floor(w), Math.floor(h));
      context.imageSmoothingEnabled = zoom < 1;
      context.imageSmoothingQuality = 'high';
      // Only the visible part, or a large zoom would be slow
      const from = { x: Math.max(0, Math.floor(-left / zoom)), y: Math.max(0, Math.floor(-top / zoom)) };
      const to = { x: Math.min(position.width, Math.ceil((width - left) / zoom)), y: Math.min(position.height, Math.ceil((height - top) / zoom)) };
      if (to.x <= from.x || to.y <= from.y) continue;
      context.drawImage(bitmap, from.x, from.y, to.x - from.x, to.y - from.y,
        left + from.x * zoom, top + from.y * zoom, (to.x - from.x) * zoom, (to.y - from.y) * zoom);
    }
    this.stage.classList.toggle('moves', position.isCut);
    const percent = zoom * 100;
    $('zoom-real').textContent = position.width ? `${percent < 10 ? percent.toFixed(1) : Math.round(percent)}%` : '100%';
  }

  /** The pattern that everybody knows for "nothing here". */
  paintGround(context, x, y, w, h) {
    this.pattern ??= (() => {
      const side = 8 * this.scale;
      const tile = new OffscreenCanvas(side * 2, side * 2);
      const paint = tile.getContext('2d');
      paint.fillStyle = '#fff';
      paint.fillRect(0, 0, side * 2, side * 2);
      paint.fillStyle = '#ccc';
      paint.fillRect(0, 0, side, side);
      paint.fillRect(side, side, side, side);
      return context.createPattern(tile, 'repeat');
    })();
    context.fillStyle = this.pattern;
    context.fillRect(x, y, w, h);
  }

  /* ---- mouse, fingers and keys ---- */

  place(event) {
    const box = this.stage.getBoundingClientRect();
    return { x: (event.clientX - box.left) * this.scale, y: (event.clientY - box.top) * this.scale };
  }

  listen() {
    const { stage, divider, pointers } = this;
    stage.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || event.target.closest('button') || !this.position.width) return;
      pointers.set(event.pointerId, this.place(event));
      stage.setPointerCapture(event.pointerId);
      if (pointers.size > 1) {
        // Two fingers zoom. The first one has moved the boundary, but it wasn't meant.
        if (this.drags === 'divider') this.setSplit(this.lastSplit);
        this.drags = 'picture';
        return;
      }
      // If a part of the picture is outside, a drag moves the picture. Otherwise, and always on the boundary itself, it
      // moves the boundary.
      this.drags = !this.position.isCut || event.target.closest('#divider') ? 'divider' : 'picture';
      this.lastSplit = this.split;
      if (this.drags === 'divider') this.setSplit(this.place(event).x / this.position.room.width);
      stage.classList.toggle('moving', this.drags === 'picture');
    });
    stage.addEventListener('pointermove', (event) => {
      const last = pointers.get(event.pointerId);
      if (!last) return;
      const now = this.place(event);
      if (pointers.size > 1) {
        const [, other] = [...pointers].find(([id]) => id !== event.pointerId);
        const distance = (p) => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
        const middle = (p) => ({ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 });
        this.zoomTo(this.position.zoom * distance(now) / distance(last), middle(last), middle(now));
      } else if (this.drags === 'divider') this.setSplit(now.x / this.position.room.width);
      else this.move(now.x - last.x, now.y - last.y);
      pointers.set(event.pointerId, now);
    });
    const end = (event) => {
      pointers.delete(event.pointerId);
      stage.classList.remove('moving');
    };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
    stage.addEventListener('wheel', (event) => {
      const { scrollHeight, clientHeight } = document.documentElement;
      if (!this.position.width || (scrollHeight > clientHeight && !event.ctrlKey)) return; // the wheel belongs to the page then
      event.preventDefault();
      const lines = event.deltaMode === 1 ? 16 : 1;
      this.zoomTo(this.position.zoom * Math.exp(-event.deltaY * lines * 0.0022), this.place(event));
    }, { passive: false });
    stage.addEventListener('dblclick', (event) => {
      if (event.target.closest('button')) return;
      if (this.position.fits) this.zoomTo(Math.max(1, this.position.zoom * 2), this.place(event));
      else this.fit();
    });
    divider.addEventListener('keydown', (event) => {
      const step = event.shiftKey ? 0.1 : 0.02;
      const to = { ArrowLeft: this.split - step, ArrowDown: this.split - step, ArrowRight: this.split + step, ArrowUp: this.split + step, Home: 0, End: 1 }[event.key];
      if (to === undefined) return;
      event.preventDefault();
      this.setSplit(to);
    });
    $('zoom-in').addEventListener('click', () => this.zoomTo(this.position.zoom * STEP));
    $('zoom-out').addEventListener('click', () => this.zoomTo(this.position.zoom / STEP));
    $('zoom-real').addEventListener('click', () => this.zoomTo(1));
    $('zoom-fit').addEventListener('click', () => this.fit());
  }
}
