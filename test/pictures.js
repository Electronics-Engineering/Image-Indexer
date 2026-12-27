/** Pictures for the tests. All of them are made up, and every run gets the same ones. */

/** Random numbers that repeat with the same seed (mulberry32). */
export function chance(seed = 1) {
  let state = seed | 0;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const whole = (least, most) => least + Math.floor(next() * (most - least + 1));
  return { next, whole, pick: (list) => list[whole(0, list.length - 1)] };
}

/** A picture from a function that gives the colour of each pixel, with or without opacity. */
export function painted(width, height, colourAt) {
  const rgba = new Uint8Array(width * height * 4).fill(255);
  for (let y = 0, o = 0; y < height; y++) for (let x = 0; x < width; x++, o += 4) rgba.set(colourAt(x, y), o);
  return { rgba, width, height };
}

/** From black on the left to white on the right. */
export const greyRamp = (width = 256, height = 64) => painted(width, height, (x) => {
  const value = Math.round(x * 255 / (width - 1));
  return [value, value, value];
});

/** An oscilloscope screen: an even background, a grid, and two thin bright traces. Four colours in all. */
export const scopeScreen = (width = 400, height = 240) => painted(width, height, (x, y) => {
  const first = height / 2 - height * 0.3 * Math.sin(x / width * Math.PI * 6);
  const second = height / 2 + height * 0.2 * Math.sin(x / width * Math.PI * 3 + 1);
  if (Math.abs(y - first) < 1) return [255, 224, 0];
  if (Math.abs(y - second) < 1) return [0, 208, 255];
  return x % 40 === 0 || y % 30 === 0 ? [18, 61, 31] : [8, 17, 12];
});

/** A bright sun with a little grain in a sky that changes slowly. Its own colour is far from all others. */
export function sun(width = 300, height = 200, seed = 11) {
  const { next } = chance(seed);
  const centre = [width * 0.64, height * 0.5], radius = height * 0.16;
  const inside = (x, y) => Math.hypot(x - centre[0], y - centre[1]) < radius;
  const picture = painted(width, height, (x, y) => {
    const grain = (next() + next() - 1) * 5;
    if (inside(x, y)) return [255, 246, 210].map((value) => Math.max(0, Math.min(255, Math.round(value + grain))));
    const down = y / height, glow = Math.max(0, 1 - Math.hypot(x - centre[0], y - centre[1]) / height);
    return [[20, 235], [90, 200], [80, 120]].map(([top, bottom]) => Math.min(255, Math.round(top + (bottom - top) * down + 45 * glow + grain)));
  });
  return { ...picture, inside };
}

/** A button with a gradual change, a white sign, soft edges, and a shadow on nothing: what icons are made of. */
export function button(size = 64) {
  const at = (value) => value * size / 64;
  const outside = (x, y, side, radius) => { // distance from a square with round corners in the middle
    const dx = Math.max(0, Math.abs(x - size / 2) - at(side - radius)), dy = Math.max(0, Math.abs(y - size / 2) - at(side - radius));
    return Math.hypot(dx, dy) - at(radius);
  };
  const cover = (distance) => Math.max(0, Math.min(1, 0.5 - distance));
  return painted(size, size, (x, y) => {
    const shape = cover(outside(x + 0.5, y + 0.5 + at(2), 22, 10));
    const sign = Math.max(cover(Math.abs(x - y - at(-2)) - at(3)), cover(Math.abs(x + y - size + at(4)) - at(3)))
      * cover(outside(x + 0.5, y + 0.5 + at(2), 12, 4));
    const shadow = 0.5 * Math.max(0, 1 - Math.max(0, outside(x + 0.5, y + 0.5 - at(3), 22, 10) + at(4)) / at(9)) ** 2;
    const opacity = shape + (1 - shape) * shadow;
    if (opacity < 1 / 512) return [0, 0, 0, 0];
    const down = y / size;
    return [90 - 72 * down, 175 - 90 * down, 255 - 60 * down].map((value) => Math.round((value + (255 - value) * sign) * shape / opacity))
      .concat(Math.round(opacity * 255));
  });
}

/** A round logo with a soft edge on nothing. */
export const logo = (size = 96) => painted(size, size, (x, y) => {
  const distance = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2);
  const opacity = Math.max(0, Math.min(1, (size * 0.42 - distance) / (size * 0.08)));
  return [230, 60 + Math.round(y / size * 80), 40, Math.round(opacity * 255)];
});

/** Something like a photo: soft shapes with a little noise. */
export function photo(width = 160, height = 120, seed = 1) {
  const { next } = chance(seed);
  return painted(width, height, (x, y) => [
    90 + 80 * Math.sin(x / 30) + next() * 14,
    100 + 70 * Math.cos(y / 26 + x / 90) + next() * 14,
    120 + 60 * Math.sin((x + y) / 50) + next() * 14,
  ].map(Math.floor));
}

/** Any small picture at all: noise, ramps, few colours, colours that are close together, with and without opacity. */
export function anything({ next, whole, pick }) {
  const width = whole(1, 40), height = whole(1, 40);
  const byte = () => whole(0, 255);
  const colours = Array.from({ length: whole(1, 40) }, () => [byte(), byte(), byte()]);
  const near = (colour, by) => colour.map((value) => Math.max(0, Math.min(255, value + whole(-by, by))));
  const kinds = [
    () => [byte(), byte(), byte()],
    (x, y) => Array(3).fill(Math.round((x + y) * 255 / Math.max(1, width + height - 2))),
    () => pick(colours),
    () => near(pick(colours), 6),
    () => near(colours[0], 2),
    (x) => colours[(x >> 3) % colours.length],
  ];
  const kind = pick(kinds);
  const clear = pick([0, 0, 0.3, 1]); // share of pixels that aren't opaque
  return painted(width, height, (x, y) => [...kind(x, y), next() < clear ? pick([0, 0, byte()]) : 255]);
}
