/** Pictures to try the page with. They are drawn here, so that nobody has to download them. */

/** The same random numbers every time. */
function chance(seed) {
  let state = seed;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

/** Colors at places from 0 to 1. */
function blend(gradient, stops) {
  for (const [at, color] of stops) gradient.addColorStop(at, color);
  return gradient;
}

/** Firs along a ridge, in the color that is set. */
function firs(paint, width, ridge, next, gap, tall) {
  for (let x = next() * 20; x < width; x += gap * (0.5 + next() * (next() < 0.2 ? 5 : 1))) {
    const size = tall * (0.6 + next() * 0.7);
    const foot = ridge(x) + size * 0.12;
    paint.beginPath();
    for (let part = 0; part < 3; part++) {
      const tip = foot - size * (1 - part * 0.24), half = size * (0.11 + part * 0.065);
      paint.moveTo(x, tip);
      paint.lineTo(x + half, tip + size * 0.44);
      paint.lineTo(x - half, tip + size * 0.44);
    }
    paint.fill();
  }
}

/** A little noise, as every camera has it. */
function grain(paint, width, height, next, amount) {
  const picture = paint.getImageData(0, 0, width, height);
  const { data } = picture;
  for (let o = 0; o < data.length; o += 4) {
    const more = (next() + next() - 1) * amount;
    for (let c = 0; c < 3; c++) data[o + c] += more;
  }
  paint.putImageData(picture, 0, 0);
}

/** Dawn over blue hills: soft changes, haze and a little grain, as in a photo. */
function landscape(paint, width, height) {
  const sky = paint.createLinearGradient(0, 0, 0, height * 0.72);
  [[0, '#0a2447'], [0.35, '#2a659f'], [0.62, '#86b4d6'], [0.82, '#dbe6e8'], [1, '#f1ecdc']].forEach(([at, color]) => sky.addColorStop(at, color));
  paint.fillStyle = sky;
  paint.fillRect(0, 0, width, height);
  const [sunX, sunY] = [width * 0.64, height * 0.5];
  const glow = paint.createRadialGradient(sunX, sunY, 0, sunX, sunY, height * 0.62);
  [[0, 'rgb(255 251 232 / 1)'], [0.12, 'rgb(255 247 214 / .75)'], [0.4, 'rgb(250 238 200 / .3)'], [1, 'rgb(250 238 200 / 0)']].forEach(([at, color]) => glow.addColorStop(at, color));
  paint.fillStyle = glow;
  paint.fillRect(0, 0, width, height);
  paint.fillStyle = '#fffdf2';
  paint.beginPath();
  paint.arc(sunX, sunY, height * 0.055, 0, 7);
  paint.fill();

  const next = chance(11);
  const layers = [
    [0.60, 0.050, 1.6, '#93b7d0', '#cfdee4'], [0.66, 0.060, 2.3, '#6496bd', '#a9c8da'], [0.73, 0.062, 3.1, '#3a72a3', '#7aa9cb'],
    [0.81, 0.055, 4.3, '#1c4d7d', '#437cab'], [0.90, 0.045, 5.9, '#0a2648', '#1a4471'],
  ];
  layers.forEach(([base, rise, turns, top, bottom], layer) => {
    const phases = [next() * 7, next() * 7, next() * 7, next() * 7];
    const ridge = (x) => height * (base - rise * (Math.sin(x / width * turns * 3.1 + phases[0]) * 0.55
      + Math.sin(x / width * turns * 7.3 + phases[1]) * 0.28 + Math.sin(x / width * turns * 17 + phases[2]) * 0.1
      + Math.sin(x / width * turns * 41 + phases[3]) * 0.04));
    const fill = paint.createLinearGradient(0, height * (base - rise), 0, height * (base + 0.13));
    fill.addColorStop(0, top);
    fill.addColorStop(1, bottom);
    paint.fillStyle = fill;
    paint.beginPath();
    paint.moveTo(0, height);
    for (let x = 0; x <= width; x += 2) paint.lineTo(x, ridge(x));
    paint.lineTo(width, height);
    paint.fill();
    if (layer < 3) return;
    firs(paint, width, ridge, next, layer === 3 ? 13 : 30, height * (layer === 3 ? 0.03 : 0.085));
  });
  grain(paint, width, height, next, 5);
}

/** A leaf from close up with drops of dew: many greens, fine veins and soft light. */
function leaf(paint, width, height) {
  const next = chance(41);
  const long = Math.hypot(width, height) * 0.62, reach = height * 1.15, step = 88;
  paint.fillStyle = '#2f7d2c';
  paint.fillRect(0, 0, width, height);
  paint.save();
  paint.translate(width * 0.5, height * 0.56);
  paint.rotate(-0.46);

  // Everything hangs on the rib in the middle. The side veins leave it on both sides and bend towards the tip.
  const rib = (x) => 22 * Math.sin(x / long * 1.7 + 0.3);
  const veins = [-1, 1].map((side) => Array.from({ length: Math.ceil(long * 2.7 / step) }, (_, i) => {
    const x = -long * 1.6 + i * step + (side > 0 ? step * 0.45 : 0) + (next() - 0.5) * 12, bend = 0.9 + next() * 0.16;
    return [[x, rib(x)], [x + reach * 0.16, side * reach * 0.5 * bend], [x + reach * 0.62, side * reach]];
  }));
  const along = ([a, b, c], t) => [0, 1].map((k) => (1 - t) ** 2 * a[k] + 2 * t * (1 - t) * b[k] + t * t * c[k]);
  const curve = ([a, b, c]) => {
    paint.beginPath();
    paint.moveTo(...a);
    paint.quadraticCurveTo(...b, ...c);
  };
  const stroke = (color, thick) => {
    Object.assign(paint, { strokeStyle: color, lineWidth: thick, lineCap: 'round' });
    paint.stroke();
  };
  for (const [side, row] of veins.entries()) {
    for (let i = 0; i + 1 < row.length; i++) { // the leaf swells between two veins
      const [here, there] = [row[i], row[i + 1]], shade = (side ? -7 : 4) + (next() - 0.5) * 5;
      for (let t = 0; t < 1; t += 0.05) { // in short pieces, because the way across turns with the veins
        const [from, to, on] = [along(here, t + 0.025), along(there, t + 0.025), along(here, t + 0.03)];
        const [dx, dy] = [on[0] - from[0], on[1] - from[1]]; // along the vein. The light changes straight across it
        const way = ((to[1] - from[1]) * dx - (to[0] - from[0]) * dy) / (dx * dx + dy * dy);
        paint.fillStyle = blend(paint.createLinearGradient(...from, from[0] - dy * way, from[1] + dx * way), [
          [0, `hsl(114 54% ${20 + shade * 0.6}%)`], [0.2, `hsl(107 50% ${30 + shade}%)`], [0.6, `hsl(98 50% ${41 + shade}%)`], [0.85, `hsl(103 50% ${34 + shade}%)`], [1, `hsl(111 53% ${24 + shade * 0.6}%)`]]);
        paint.beginPath();
        for (const [vein, at] of [[here, t], [here, t + 0.054], [there, t + 0.054], [there, t]]) paint.lineTo(...along(vein, at));
        paint.fill();
      }
      for (let t = 0.03; t < 1; t += 0.021 + next() * 0.012) { // fine veins from one to the other, and a few between them
        const [a, b] = [along(here, t), along(there, Math.min(1, t * 0.97 + next() * 0.02))];
        const middle = [(a[0] + b[0]) / 2 + (next() - 0.5) * 9, (a[1] + b[1]) / 2 + (next() - 0.5) * 9];
        curve([a, middle, b]);
        stroke(`rgb(205 235 150 / ${0.10 + next() * 0.12})`, 1 + next());
        const twig = along([a, middle, b], 0.25 + next() * 0.5);
        curve([twig, [twig[0] + 7, twig[1]], [twig[0] + 6 + next() * 10, twig[1] + (side ? 1 : -1) * (8 + next() * 10)]]);
        stroke('rgb(205 235 150 / .10)', 1);
      }
    }
    for (const vein of row) {
      const [a, b, c] = vein;
      curve([[a[0] + 5, a[1]], [b[0] + 6, b[1]], [c[0] + 4, c[1]]]);
      stroke('rgb(8 45 14 / .38)', 7);
      curve(vein);
      stroke(blend(paint.createLinearGradient(...a, ...c), [[0, '#cfeb9c'], [0.5, '#a5d06c'], [1, '#86b956']]), 4.5);
    }
  }
  for (const [y, thick, color] of [[7, 24, 'rgb(6 40 12 / .45)'], [0, 19, '#93c45c'], [-3, 12, '#bfe088'], [-5, 4, '#e2f5b8']]) {
    paint.beginPath();
    for (let x = -long * 1.2; x <= long * 1.2; x += 20) paint.lineTo(x, rib(x) + y);
    stroke(color, thick);
  }
  paint.restore();

  for (const [mode, x, y, size, stops] of [
    ['soft-light', 0.3, 0.12, 0.85, [[0, 'rgb(255 255 225 / .75)'], [1, 'rgb(255 255 225 / 0)']]],
    ['multiply', 0.42, 0.4, 0.95, [[0.45, 'rgb(255 255 255 / 1)'], [1, 'rgb(38 84 46 / 1)']]]]) {
    paint.globalCompositeOperation = mode;
    paint.fillStyle = blend(paint.createRadialGradient(width * x, height * y, 0, width * x, height * y, width * size), stops);
    paint.fillRect(0, 0, width, height);
  }
  paint.globalCompositeOperation = 'source-over';

  const drops = [];
  for (let i = 0; i < 400 && drops.length < 34; i++) {
    const size = 5 + next() ** 3 * 44, [x, y] = [next() * width, next() * height];
    if (drops.some((drop) => Math.hypot(drop.x - x, drop.y - y) < (drop.size + size) * 1.35)) continue;
    drops.push({ x, y, size });
  }
  const oval = (x, y, across, down, turn, color) => {
    paint.fillStyle = color;
    paint.beginPath();
    paint.ellipse(x, y, across, down, turn, 0, 7);
    paint.fill();
  };
  for (const { x, y, size } of drops) {
    const round = (cx, cy, radius, stops) => blend(paint.createRadialGradient(cx, cy, 0, cx, cy, radius), stops);
    oval(x + size * 0.22, y + size * 0.3, size * 1.12, size * 1.05, 0, round(x + size * 0.22, y + size * 0.3, size * 1.12, [[0.6, 'rgb(4 34 10 / .6)'], [1, 'rgb(4 34 10 / 0)']]));
    oval(x, y, size, size * 0.94, 0, round(x + size * 0.34, y + size * 0.42, size * 1.5, [[0, 'rgb(222 250 160 / .95)'], [0.35, 'rgb(140 205 86 / .8)'], [0.75, 'rgb(38 104 38 / .75)'], [1, 'rgb(12 60 22 / .85)']]));
    oval(x - size * 0.36, y - size * 0.4, size * 0.26, size * 0.17, -0.7, 'rgb(255 255 255 / .95)');
    oval(x - size * 0.05, y - size * 0.62, size * 0.07, size * 0.05, 0, 'rgb(255 255 255 / .8)');
    paint.beginPath();
    paint.ellipse(x, y, size * 0.86, size * 0.8, 0, 0.35, 1.35);
    stroke('rgb(255 255 255 / .38)', Math.max(1, size * 0.07));
  }
  grain(paint, width, height, next, 5);
}

/** A map of all colors: every hue from left to right, from white at the top to black, and the grays below. The hardest one for a small palette. */
function colorMap(paint, width, height) {
  const tall = Math.round(height * 0.9);
  const across = () => paint.createLinearGradient(0, 0, width, 0);
  const layers = [
    [blend(across(), Array.from({ length: 7 }, (_, i) => [i / 6, `hsl(${i * 60} 100% 50%)`])), 0, tall],
    [blend(paint.createLinearGradient(0, 0, 0, tall), [[0, '#fff'], [0.5, 'rgb(255 255 255 / 0)'], [0.5, 'rgb(0 0 0 / 0)'], [1, '#000']]), 0, tall],
    [blend(across(), [[0, '#000'], [1, '#fff']]), tall, height - tall],
  ];
  for (const [color, y, high] of layers) {
    paint.fillStyle = color;
    paint.fillRect(0, y, width, high);
  }
}

/** A thermostat on a round display: a smooth ring, large numbers, and nothing around it. */
function thermostat(paint, width) {
  const middle = width / 2, from = Math.PI * 0.75, to = (share) => from + Math.PI * 1.5 * share; // open at the bottom
  const disc = (x, y, radius, color) => {
    paint.fillStyle = color;
    paint.beginPath();
    paint.arc(x, y, radius, 0, 7);
    paint.fill();
  };
  const ring = (share, color, radius, thick) => {
    Object.assign(paint, { strokeStyle: color, lineWidth: thick, lineCap: 'round' });
    paint.beginPath();
    paint.arc(middle, middle, radius, from, to(share));
    paint.stroke();
  };
  disc(middle, middle, middle, blend(paint.createRadialGradient(middle, middle * 0.7, 0, middle, middle, middle), [[0, '#26282b'], [1, '#0d0e0f']]));
  for (let i = 0; i <= 30; i++) {
    const angle = to(i / 30), long = i % 5 === 0 ? 16 : 9;
    Object.assign(paint, { strokeStyle: i % 5 === 0 ? '#8c8c8c' : '#4a4b4c', lineWidth: 2.5 });
    paint.beginPath();
    paint.moveTo(middle + Math.cos(angle) * 166, middle + Math.sin(angle) * 166);
    paint.lineTo(middle + Math.cos(angle) * (166 - long), middle + Math.sin(angle) * (166 - long));
    paint.stroke();
  }
  const share = 0.64;
  ring(1, '#2a2b2c', 198, 26);
  ring(share, blend(paint.createConicGradient(from, middle, middle), [[0, '#2f7fff'], [0.25, '#2fc5c9'], [0.45, '#e6c94f'], [0.75, '#f0484a'], [1, '#2f7fff']]), 198, 26);
  disc(middle + Math.cos(to(share)) * 198, middle + Math.sin(to(share)) * 198, 18, '#fff');
  paint.textAlign = 'center';
  for (const [text, y, font, color] of [['Living room', 172, '500 22px Inter', '#a8a8a8'], ['21.5°', 281, '700 112px Barlow', '#fff'], ['Target 22.0°', 335, '500 24px Inter', '#dcdcdc'], ['Heating', 420, '600 20px Inter', '#f0705f']]) {
    Object.assign(paint, { font: `${font}, sans-serif`, fillStyle: color });
    paint.fillText(text, middle + (text === '21.5°' ? 12 : 0), y);
  }
}

/** Something with a soft shadow on nothing. */
function icon(paint, width) {
  const unit = width / 20;
  paint.translate(2 * unit, 1.5 * unit);
  paint.shadowColor = 'rgb(0 0 0 / .45)';
  paint.shadowBlur = 1.4 * unit;
  paint.shadowOffsetY = 0.5 * unit;
  const ground = paint.createLinearGradient(0, 0, 0, 16 * unit);
  ground.addColorStop(0, '#4d555e');
  ground.addColorStop(1, '#2c3137');
  paint.fillStyle = ground;
  paint.beginPath();
  paint.roundRect(0, 0, 16 * unit, 16 * unit, 3 * unit);
  paint.fill();
  paint.shadowColor = 'transparent';
  paint.fillStyle = '#4daafc';
  paint.beginPath();
  paint.arc(4.5 * unit, 4.5 * unit, 1.75 * unit, 0, 7);
  paint.fill();
  paint.fillStyle = '#fff';
  paint.beginPath();
  [[2, 13], [8.5, 4], [10.25, 4], [10.25, 7], [12.25, 7], [12.25, 10], [14.25, 10], [14.25, 13]].forEach(([x, y]) => paint.lineTo(x * unit, y * unit));
  paint.fill();
}

/** Three even colors, and nothing in between. */
function logo(paint, width) {
  paint.scale(width / 16, width / 16);
  for (const [color, path] of [['#3b4148', 'M0 0H16V16H0Z'], ['#d97757', 'M8 2H2V4H5V7H2V9H5V12H2V14H8Z'], ['#fff', 'M8 2H14V4H11V7H14V9H11V12H14V14H8Z']]) {
    paint.fillStyle = color;
    paint.fill(new Path2D(path));
  }
}

const EXAMPLES = {
  landscape: [landscape, 1440, 960], leaf: [leaf, 1280, 800], 'color-map': [colorMap, 1080, 720],
  thermostat: [thermostat, 480, 480], icon: [icon, 256, 256], logo: [logo, 256, 256],
};
const FONTS = ['500 14px Inter', '600 14px Inter', '700 14px Barlow']; // of the thermostat, the others have no letters

/**
 * @param {string} name  one of those above
 * @returns {Promise<File>} a PNG file as the browser writes it
 */
export async function example(name) {
  const [draw, width, height] = EXAMPLES[name];
  if (draw === thermostat) for (const font of FONTS) await document.fonts.load(font).catch(() => {});
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  draw(canvas.getContext('2d', { willReadFrequently: true }), width, height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  return new File([blob], `${name}.png`, { type: 'image/png' });
}
