/**
 * Between stored values and light.
 *
 * A stored value isn't an amount of light: 128 of 255 gives only a fifth of the light of 255. Where pixels mix, in a
 * smaller picture or in the eye, their light adds up. So every average here is one of light, from 0 for none to 1 for
 * the most that a screen can give.
 */

/** sRGB's own curve. */
function decode(value) {
  const share = value / 255;
  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
}

/** And back. */
function encode(light) {
  return 255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055);
}

const FINE = 16; // steps between two whole values
const LIGHTS = Float64Array.from({ length: 255 * FINE + 2 }, (_, i) => decode(i / FINE));
const STEPS = 1 << 14; // more than there are values, even where it is dark
const VALUES = Float64Array.from({ length: STEPS + 2 }, (_, i) => encode(i / STEPS));

/** The light of a value from 0 to 255, which doesn't have to be a whole number. Exact for whole ones. */
export function toLight(value) {
  const place = value * FINE;
  const step = place | 0;
  return LIGHTS[step] + (LIGHTS[step + 1] - LIGHTS[step]) * (place - step);
}

/** The value for an amount of light, from 0 to 255 and not rounded yet. Off by less than a thousandth. */
export function toValue(light) {
  if (!(light > 0)) return 0; // also without a number
  if (light >= 1) return 255;
  const place = light * STEPS;
  const step = place | 0;
  return VALUES[step] + (VALUES[step + 1] - VALUES[step]) * (place - step);
}
