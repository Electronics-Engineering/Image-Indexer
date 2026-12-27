/** Pictures to try the page with. They are drawn here, so that nobody has to download them. */

/** The same random numbers every time. */
function chance(seed) {
  let state = seed;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

/** Sunrise over green hills: soft changes, haze and a little grain, as in a photo. */
function landscape(paint, width, height) {
  const sky = paint.createLinearGradient(0, 0, 0, height * 0.72);
  [[0, '#0d4a4a'], [0.35, '#3f8274'], [0.62, '#a9b886'], [0.82, '#f2cd7c'], [1, '#f9dc9c']].forEach(([at, colour]) => sky.addColorStop(at, colour));
  paint.fillStyle = sky;
  paint.fillRect(0, 0, width, height);
  const [sunX, sunY] = [width * 0.64, height * 0.5];
  const glow = paint.createRadialGradient(sunX, sunY, 0, sunX, sunY, height * 0.62);
  [[0, 'rgb(255 236 170 / 1)'], [0.12, 'rgb(255 220 130 / .75)'], [0.4, 'rgb(250 200 100 / .28)'], [1, 'rgb(250 200 100 / 0)']].forEach(([at, colour]) => glow.addColorStop(at, colour));
  paint.fillStyle = glow;
  paint.fillRect(0, 0, width, height);
  paint.fillStyle = '#fff6d2';
  paint.beginPath();
  paint.arc(sunX, sunY, height * 0.055, 0, 7);
  paint.fill();

  const next = chance(11);
  const layers = [
    [0.60, 0.050, 1.6, '#a9b77c', '#dcc987'], [0.66, 0.060, 2.3, '#7da06a', '#bdbb7d'], [0.73, 0.062, 3.1, '#4c8359', '#8fa96c'],
    [0.81, 0.055, 4.3, '#236247', '#55885a'], [0.90, 0.045, 5.9, '#0b3f30', '#1d5a42'],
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
    for (let x = next() * 20; x < width; x += (layer === 3 ? 13 : 30) * (0.5 + next() * (next() < 0.2 ? 5 : 1))) { // firs
      const size = height * (layer === 3 ? 0.03 : 0.085) * (0.6 + next() * 0.7);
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
  });

  const picture = paint.getImageData(0, 0, width, height);
  const { data } = picture;
  for (let o = 0; o < data.length; o += 4) {
    const grain = (next() + next() - 1) * 5;
    for (let c = 0; c < 3; c++) data[o + c] += grain;
  }
  paint.putImageData(picture, 0, 0);
}

/** The screen of an instrument: even areas, thin lines and small letters. */
function oscilloscope(paint, width, height) {
  paint.fillStyle = '#0b1210';
  paint.fillRect(0, 0, width, height);
  const [left, top, right, bottom] = [16, 40, width - 150, height - 44];
  paint.strokeStyle = '#24473a';
  paint.lineWidth = 1;
  paint.beginPath();
  for (let i = 0; i <= 10; i++) {
    const x = Math.round(left + (right - left) * i / 10) + 0.5;
    paint.moveTo(x, top);
    paint.lineTo(x, bottom);
  }
  for (let i = 0; i <= 8; i++) {
    const y = Math.round(top + (bottom - top) * i / 8) + 0.5;
    paint.moveTo(left, y);
    paint.lineTo(right, y);
  }
  paint.stroke();
  const trace = (colour, at) => {
    paint.strokeStyle = colour;
    paint.lineWidth = 2;
    paint.beginPath();
    for (let x = left; x <= right; x++) paint.lineTo(x, top + (bottom - top) * at((x - left) / (right - left)));
    paint.stroke();
  };
  trace('#f6c445', (t) => 0.3 - 0.17 * Math.sin(t * Math.PI * 8));
  trace('#47c4e8', (t) => {
    const phase = (t * 5) % 1;
    return phase < 0.5 ? 0.62 + 0.2 * Math.exp(-phase * 26) * Math.cos(phase * 150) : 0.86 - 0.2 * Math.exp(-(phase - 0.5) * 26) * Math.cos((phase - 0.5) * 150);
  });
  const write = (text, x, y, colour, font = '500 15px') => {
    paint.fillStyle = colour;
    paint.font = `${font} Barlow, sans-serif`;
    paint.fillText(text, x, y);
  };
  write('Run', left, 26, '#7fe0a8', '600 17px');
  write('200 µs/div', left + 60, 26, '#e6e6e6');
  write('1.25 GSa/s', left + 160, 26, '#a8b3ae');
  const box = (y, colour, name, lines) => {
    paint.fillStyle = '#17211d';
    paint.fillRect(right + 14, y, 120, 92);
    paint.fillStyle = colour;
    paint.fillRect(right + 14, y, 120, 24);
    write(name, right + 22, y + 17, '#0b1210', '600 15px');
    lines.forEach((line, i) => write(line, right + 22, y + 46 + i * 20, '#e6e6e6'));
  };
  box(top, '#f6c445', 'CH1', ['500 mV/div', 'DC  50 Ω', '1.00 kHz']);
  box(top + 104, '#47c4e8', 'CH2', ['1.00 V/div', 'DC  1 MΩ', '1.25 kHz']);
  write('Vpp 1.36 V', left, height - 16, '#f6c445');
  write('Rise 1.8 µs', left + 130, height - 16, '#47c4e8');
  write('Trigger CH1 ↑ 0 V', left + 260, height - 16, '#a8b3ae');
}

/** Something with a soft shadow on nothing. */
function icon(paint, width) {
  const unit = width / 20;
  paint.translate(2 * unit, 1.5 * unit);
  paint.shadowColor = 'rgb(0 0 0 / .45)';
  paint.shadowBlur = 1.4 * unit;
  paint.shadowOffsetY = 0.5 * unit;
  const ground = paint.createLinearGradient(0, 0, 0, 16 * unit);
  ground.addColorStop(0, '#0b8a5c');
  ground.addColorStop(1, '#035236');
  paint.fillStyle = ground;
  paint.beginPath();
  paint.roundRect(0, 0, 16 * unit, 16 * unit, 3 * unit);
  paint.fill();
  paint.shadowColor = 'transparent';
  paint.fillStyle = '#f6c445';
  paint.beginPath();
  paint.arc(4.5 * unit, 4.5 * unit, 1.75 * unit, 0, 7);
  paint.fill();
  paint.fillStyle = '#fff';
  paint.beginPath();
  [[2, 13], [8.5, 4], [10.25, 4], [10.25, 7], [12.25, 7], [12.25, 10], [14.25, 10], [14.25, 13]].forEach(([x, y]) => paint.lineTo(x * unit, y * unit));
  paint.fill();
}

const EXAMPLES = { landscape: [landscape, 1440, 960], oscilloscope: [oscilloscope, 800, 480], icon: [icon, 256, 256] };
const FONTS = ['500 15px Barlow', '600 15px Barlow'];

/**
 * @param {string} name  landscape, oscilloscope or icon
 * @returns {Promise<File>} a PNG file as the browser writes it
 */
export async function example(name) {
  const [draw, width, height] = EXAMPLES[name];
  if (draw === oscilloscope) for (const font of FONTS) await document.fonts.load(font).catch(() => {}); // the others have no letters
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  draw(canvas.getContext('2d', { willReadFrequently: true }), width, height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  return new File([blob], `${name}.png`, { type: 'image/png' });
}
