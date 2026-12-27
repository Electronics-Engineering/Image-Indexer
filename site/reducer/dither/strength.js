/**
 * Where dithering helps. It hides steps in gradual changes, such as a sky or a shadow. On an even area it is only dirt,
 * and thin lines and letters lose their edges. So every pixel gets a strength of its own.
 */

/** A step to the next colour of at most this size (of 255) belongs to a gradual change. */
const GRADUAL = 8;
/** Up to this step to a neighbour a pixel is dithered fully, and from SHARP on not at all. */
const SOFT = 32;
const SHARP = 128;

/** What comes first when one walks from a pixel into one direction, past all pixels of the same colour. */
const HARD_STEP = 0;
const SOFT_STEP = 1;
const BORDER = 2;
const SAME = 3; // not known yet, the neighbour has the same colour

/**
 * @param {import('../picture.js').Picture} picture
 * @returns {Generator<number, Uint8Array>} for every pixel from 0 (leave it alone) to 255 (dither it fully)
 */
export function* strengthOf({ width, height, ids, shown }) {
  const total = width * height;
  const looks = shown instanceof Uint8Array ? shown : Uint8Array.from(shown, Math.round);
  const ends = new Uint8Array(total); // two bits for each direction: left, up, right, down
  const steps = new Uint8Array(total); // largest step to one of the four neighbours

  // Each pixel is compared with its left and its upper neighbour, and both learn the result.
  const compareRow = (y) => {
    for (let x = 0, p = y * width; x < width; x++, p++) {
      let left = BORDER, up = BORDER;
      if (x > 0) {
        if (ids[p - 1] === ids[p]) {
          left = ends[p - 1] & 3;
          ends[p - 1] |= SAME << 4;
        } else {
          const step = stepBetween(looks, ids[p - 1] * 4, ids[p] * 4);
          if (step > steps[p]) steps[p] = step;
          if (step > steps[p - 1]) steps[p - 1] = step;
          left = step <= GRADUAL ? SOFT_STEP : HARD_STEP;
          ends[p - 1] |= left << 4;
        }
      }
      if (y > 0) {
        if (ids[p - width] === ids[p]) {
          up = (ends[p - width] >> 2) & 3;
          ends[p - width] |= SAME << 6;
        } else {
          const step = stepBetween(looks, ids[p - width] * 4, ids[p] * 4);
          if (step > steps[p]) steps[p] = step;
          if (step > steps[p - width]) steps[p - width] = step;
          up = step <= GRADUAL ? SOFT_STEP : HARD_STEP;
          ends[p - width] |= up << 6;
        }
      }
      ends[p] = left | (up << 2);
    }
    ends[y * width + width - 1] |= BORDER << 4;
    if (y === height - 1) for (let p = y * width; p < total; p++) ends[p] |= BORDER << 6;
  };

  // From the last pixel back to the first one, the ends at the right and below become known as well.
  const strength = steps; // a step isn't needed any more once the strength is in its place
  const decideRow = (y) => {
    for (let p = (y + 1) * width - 1; p >= y * width; p--) {
      const left = ends[p] & 3, up = (ends[p] >> 2) & 3;
      let right = (ends[p] >> 4) & 3, down = ends[p] >> 6;
      let even = false;
      if (right === SAME) { right = (ends[p + 1] >> 4) & 3; even = true; }
      if (down === SAME) { down = ends[p + width] >> 6; even = true; }
      ends[p] = left | (up << 2) | (right << 4) | (down << 6);
      if (!even) even = (p % width > 0 && ids[p - 1] === ids[p]) || (p >= width && ids[p - width] === ids[p]);
      // An even area is part of a gradual change if it goes on softly at both ends, sideways or downwards.
      if (even && !(goesOn(left, right) || goesOn(up, down))) strength[p] = 0;
      else {
        const step = steps[p];
        strength[p] = step <= SOFT ? 255 : step >= SHARP ? 0 : 255 * (SHARP - step) / (SHARP - SOFT);
      }
    }
  };

  for (let y = 0; y < height; y++) {
    compareRow(y);
    if ((y & 63) === 63) yield y / height / 2;
  }
  for (let y = height - 1; y >= 0; y--) {
    decideRow(y);
    if ((y & 63) === 0) yield 1 - y / height / 2;
  }
  return strength;
}

/** The largest difference in one of the four channels. */
function stepBetween(looks, i, j) {
  let step = looks[i] - looks[j];
  if (step < 0) step = -step;
  let other = looks[i + 1] - looks[j + 1];
  if (other < 0) other = -other;
  if (other > step) step = other;
  other = looks[i + 2] - looks[j + 2];
  if (other < 0) other = -other;
  if (other > step) step = other;
  other = looks[i + 3] - looks[j + 3];
  if (other < 0) other = -other;
  return other > step ? other : step;
}

function goesOn(one, other) {
  return one !== HARD_STEP && other !== HARD_STEP && (one === SOFT_STEP || other === SOFT_STEP);
}
