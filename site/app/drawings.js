/**
 * SVG drawings. They have no pixels, and workers can't read them. So the page paints them, always in the size that is wanted:
 * a small icon gets sharp edges in any size that way, while enlarged pixels would only be blurred.
 */

/** Unless somebody wants more, no side gets longer than this. Some drawings say that they are 40,000 pixels wide. */
const LONGEST = 4096;

/** Some browsers refuse addresses that are much longer than this, in letters. */
const ADDRESS = 1e7;

/** How large a drawing is if it doesn't say anything about that, as everywhere on the web. */
const USUAL = { width: 300, height: 150 };

const SVG = 'http://www.w3.org/2000/svg';

/** Whether a file calls itself a drawing. */
export const isDrawing = ({ name, type }) => /svg/.test(type) || /\.svg$/i.test(name);

/** @typedef {{ width: number, height: number }} Size */

/** Width and height of a view box such as "0 0 24 24", or null. */
function boxIn(text) {
  const [, , width, height] = (text ?? '').trim().split(/[\s,]+/).map(Number);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** Pixels for each of a unit: there are 96 in an inch, and letters are 16 high. */
const UNITS = { '': 1, px: 1, pt: 96 / 72, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, em: 16, rem: 16, ex: 8, ch: 8 };

/** What a length such as "1.5em" is in pixels, or 0 if it doesn't tell, such as "100%". */
function pixelsIn(length) {
  const [, number = 0, unit = ''] = /^\s*\+?(\d*\.?\d+(?:e[+-]?\d+)?)\s*([a-z]*)\s*$/i.exec(length ?? '') ?? [];
  return Number(number) * (UNITS[unit.toLowerCase()] ?? 0);
}

/**
 * How large a drawing wants to be. If it only has a view box, one unit of that is one pixel, as in most programs.
 *
 * @param {(name: 'width' | 'height' | 'viewBox') => string | null} said  what its outermost element says
 * @returns {Size}
 */
export function ownSize(said) {
  const box = boxIn(said('viewBox'));
  const { width, height } = box ?? USUAL;
  const wide = pixelsIn(said('width')), high = pixelsIn(said('height'));
  if (wide && high) return { width: wide, height: high };
  if (wide) return { width: wide, height: box ? wide * height / width : height };
  if (high) return { width: box ? high * width / height : width, height: high };
  return { width, height };
}

/**
 * In which size a drawing has to be painted.
 *
 * @param {Size} own  how large it wants to be
 * @param {import('./order.js').Box | null} box  the wanted size
 * @returns {{ whole: Size, width: number, height: number, x: number, y: number }}
 *   all of it, and the part that is used: how large that is, and where it begins
 */
export function paintedSize(own, box) {
  const across = (box?.width ?? LONGEST) / own.width, down = (box?.height ?? LONGEST) / own.height;
  const isCut = box?.fit === 'cover';
  const scale = isCut ? Math.max(across, down) : Math.min(across, down, box?.grows ? Infinity : 1);
  const whole = { width: Math.max(1, Math.round(own.width * scale)), height: Math.max(1, Math.round(own.height * scale)) };
  if (!isCut) return { whole, ...whole, x: 0, y: 0 };
  const { width, height } = box;
  return { whole, width, height, x: Math.round((whole.width - width) / 2), y: Math.round((whole.height - height) / 2) };
}

/**
 * Paint a drawing.
 *
 * @param {Blob} file
 * @param {import('./order.js').Box | null} box  the wanted size
 * @returns {Promise<{ picture: Blob, own: Size } | null>}
 *   a PNG file, and how large the drawing wants to be. Nothing if it is no drawing after all, or can't be painted
 */
export async function paint(file, box) {
  try {
    const root = new DOMParser().parseFromString(await file.text(), 'image/svg+xml').documentElement;
    if (root.localName !== 'svg' || root.namespaceURI !== SVG) return null;
    const own = ownSize((name) => root.style.getPropertyValue(name) || root.getAttribute(name));
    const { whole, width, height, x, y } = paintedSize(own, box);
    giveSize(root, own, whole);
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', { willReadFrequently: true }); // so that no graphics card paints it, where edges are rougher
    context.drawImage(await imageOf(root), -x, -y);
    return { picture: await canvas.convertToBlob({ type: 'image/png' }), own: paintedSize(own, null).whole };
  } catch {
    return null;
  }
}

/** Browsers paint a drawing in the size that it says, and what is in it follows its view box. */
function giveSize(root, own, { width, height }) {
  const box = boxIn(root.getAttribute('viewBox'));
  if (!box) root.setAttribute('viewBox', `0 0 ${own.width} ${own.height}`);
  // Whole pixels may have a slightly different shape. Without this, there would be a gap at an edge.
  if (!box || Math.abs(own.width * box.height / (own.height * box.width) - 1) < 0.01) root.setAttribute('preserveAspectRatio', 'none');
  for (const side of ['width', 'height']) for (const name of [side, `min-${side}`, `max-${side}`]) root.style.removeProperty(name);
  root.setAttribute('width', width);
  root.setAttribute('height', height);
}

/** What a browser makes of a drawing. Nothing in it can reach a server then. */
async function imageOf(root) {
  const text = new XMLSerializer().serializeToString(root);
  // An address that holds all of the drawing is the fastest way. And if there is HTML in it, as for the texts in many
  // diagrams, browsers only let a page use the picture then.
  const address = text.length < ADDRESS ? `data:image/svg+xml,${encodeURIComponent(text)}` : URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(address);
  }
}
