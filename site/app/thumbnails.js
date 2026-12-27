/** Small versions of the pictures for the list. They are made one after the other, long before most pictures are worked on. */

/** Pixels of the longer side: twice as many as the list shows, for fine screens. */
const SIDE = 96;

export class Thumbnails {
  /**
   * @param {(item: Object) => Promise<Blob>} pictureOf  gives what the browser can open
   * @param {(item: Object, canvas: HTMLCanvasElement, size: { width: number, height: number }) => void} give  gets each of them, and how large the picture is
   */
  constructor(pictureOf, give) {
    Object.assign(this, { pictureOf, give });
    this.waiting = new Set();
  }

  /** @param {Object[]} items */
  async add(items) {
    for (const item of items) this.waiting.add(item);
    if (this.isBusy) return;
    this.isBusy = true;
    for (const item of this.waiting) { // also gives those that are added meanwhile
      this.waiting.delete(item);
      try {
        const bitmap = await createImageBitmap(await this.pictureOf(item));
        const { width, height } = bitmap;
        const scale = Math.min(1, SIDE / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const context = canvas.getContext('2d');
        context.imageSmoothingQuality = 'high';
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        this.give(item, canvas, { width, height });
      } catch { /* the worker will say that it can't be read */ }
    }
    this.isBusy = false;
  }

  /** The picture is gone. */
  delete(item) {
    this.waiting.delete(item);
  }
}
