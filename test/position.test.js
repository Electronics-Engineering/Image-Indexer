import test from 'node:test';
import assert from 'node:assert/strict';

import { Position } from '../site/app/position.js';
import { chance } from './pictures.js';

const STAGES = [[1060, 840], [390, 420], [2560, 1300]];
const LARGE = { photo: [4000, 2800], wide: [6000, 420], tall: [420, 5000], line: [9000, 3] };
const SMALL = { strip: [180, 40], icon: [16, 16], pixel: [1, 1], logo: [150, 170] };

const shown = ([width, height], [w, h]) => {
  const position = new Position();
  position.resize(width, height);
  position.show(w, h);
  return position;
};
const closest = (value, from, length) => Math.max(from, Math.min(from + length, value));

/** Zoom, and tell how far the point under the pointer has moved. Beside the picture, its closest point counts. */
function slip(position, zoom, at) {
  const x = closest(at.x, position.left, position.width * position.zoom);
  const y = closest(at.y, position.top, position.height * position.zoom);
  const u = (x - position.left) / position.zoom, v = (y - position.top) / position.zoom;
  position.zoomTo(zoom, at);
  return Math.hypot(position.left + u * position.zoom - x, position.top + v * position.zoom - y);
}

/** Call something for every stage and picture, with a way to get places and to do what people do. */
function everywhere(pictures, check) {
  const { next } = chance(5);
  for (const stage of STAGES) {
    for (const [name, picture] of Object.entries(pictures)) {
      for (let round = 0; round < 40; round++) {
        const position = shown(stage, picture);
        const place = () => ({ x: next() * position.room.width, y: next() * position.room.height });
        const wander = (steps) => {
          for (let i = 0; i < steps; i++) {
            if (next() < 0.4) position.move((next() - 0.5) * 900, (next() - 0.5) * 900);
            else position.zoomTo(position.zoom * Math.exp((next() - 0.4) * 1.5), place());
          }
        };
        check(position, { place, wander, about: `${name} on ${stage.join(' × ')}` });
      }
    }
  }
}

test('zooming in keeps the point under the pointer, wherever the picture is', () => {
  everywhere({ ...LARGE, ...SMALL }, (position, { place, wander, about }) => {
    for (let i = 0; i < 12; i++) {
      wander(3);
      const off = slip(position, position.zoom * 1.3, place());
      assert.ok(off < 1e-6, `${about}: moved by ${off.toFixed(1)} pixels`);
    }
  });
});

test('zooming out again at the same place keeps it too, and leads back', () => {
  everywhere({ ...LARGE, ...SMALL }, (position, { place, about }) => {
    const { zoom, left, top } = position;
    const at = place();
    // On the picture. Beside it, another point is the closest one on the way back.
    at.x = closest(at.x, left, position.width * zoom);
    at.y = closest(at.y, top, position.height * zoom);
    for (const step of [1.3, 1.3, 1.3, 1.3, 1 / 1.3, 1 / 1.3, 1 / 1.3, 1 / 1.3]) {
      if (step > 1 && position.zoom * step > 32) return; // as close as it gets
      const off = slip(position, position.zoom * step, at);
      assert.ok(off < 1e-6, `${about}: moved by ${off.toFixed(1)} pixels`);
    }
    assert.ok(Math.hypot(position.left - left, position.top - top) < 1e-6, `${about}: isn't back`);
  });
});

test('a large picture is in the middle again when all of it is visible', () => {
  everywhere(LARGE, (position, { place, wander, about }) => {
    wander(12);
    for (let i = 0; i < 60; i++) position.zoomTo(position.zoom / 1.3, place());
    assert.ok(position.fits, about);
    assert.ok(!position.isCut, about);
  });
});

test('a small picture can be anywhere on the stage, but not outside', () => {
  everywhere(SMALL, (position, { place, wander, about }) => {
    const on = (from, length, room) => Math.min(room, from + length) - Math.max(0, from);
    for (let i = 0; i < 8; i++) {
      wander(4);
      const { left, top, zoom, width, height, room } = position;
      assert.ok(on(left, width * zoom, room.width) > width - 1e-6, `${about}: nearly gone`);
      assert.ok(on(top, height * zoom, room.height) > height - 1e-6, `${about}: nearly gone`);
    }
    for (let i = 0; i < 30; i++) position.zoomTo(position.zoom / 1.3, place());
    assert.equal(position.zoom, 1);
    assert.ok(!position.isCut, `${about}: a part is outside in its real size`);
  });
});

test('a picture can be moved even if all of it is visible, and a part always stays', () => {
  everywhere(LARGE, (position, { about }) => {
    const { left, top, zoom, width, height, room } = position;
    position.move(9, -7);
    assert.ok(Math.abs(position.left - left - 9) < 1e-6 && Math.abs(position.top - top + 7) < 1e-6, `${about}: it doesn't follow`);
    assert.equal(position.zoom, zoom);
    const on = (from, length, space) => Math.min(space, from + length) - Math.max(0, from);
    for (const [dx, dy] of [[1e5, 0], [-1e5, 0], [0, 1e5], [0, -1e5]]) {
      position.move(dx, dy);
      assert.ok(on(position.left, width * zoom, room.width) > width * zoom * 0.25 - 1e-6, `${about}: nearly gone`);
      assert.ok(on(position.top, height * zoom, room.height) > height * zoom * 0.25 - 1e-6, `${about}: nearly gone`);
    }
    position.fit();
    assert.ok(position.fits, about);
  });
});

test('zooming out leads a picture back to the middle without a jump', () => {
  const { photo } = LARGE;
  everywhere({ photo }, (position, { place, about }) => {
    const { width: across, height: down } = position.room;
    position.zoomTo(position.zoom * 8, { x: across / 2, y: down / 2 });
    position.move((place().x - across / 2) * 20, (place().y - down / 2) * 20);
    const middle = { x: across / 2, y: down / 2 };
    for (let i = 0; i < 300 && !position.fits; i++) {
      const { left, top, zoom } = position;
      position.zoomTo(zoom / 1.02, middle);
      const scale = position.zoom / zoom; // where it would be if it only got smaller
      const jump = Math.hypot(position.left - (middle.x - (middle.x - left) * scale), position.top - (middle.y - (middle.y - top) * scale));
      assert.ok(jump < across * 0.08, `${about}: jumps by ${jump.toFixed(0)} pixels at step ${i}`);
    }
    assert.ok(position.fits, `${about}: isn't in the middle`);
  });
});

test('two fingers keep their point between them', () => {
  const { photo, wide, tall } = LARGE;
  everywhere({ photo, wide, tall }, (position, { about }) => {
    const { width, height } = position.room;
    position.zoomTo(position.zoom * 6, { x: width / 2, y: height / 2 });
    const from = { x: width * 0.45, y: height / 2 }, to = { x: width * 0.52, y: height / 2 + 1 };
    const u = (from.x - position.left) / position.zoom, v = (from.y - position.top) / position.zoom;
    position.zoomTo(position.zoom * 1.2, from, to);
    assert.ok(Math.abs(position.left + u * position.zoom - to.x) < 1e-6, about);
    assert.ok(Math.abs(position.top + v * position.zoom - to.y) < 1e-6, about);
  });
});

test('the picture follows the stage if all of it is shown, and keeps its middle if not', () => {
  const position = shown([1000, 800], [4000, 2000]);
  position.resize(500, 800);
  assert.equal(position.zoom, 500 / 4000 * 0.96);
  assert.ok(position.fits);
  position.zoomTo(1, { x: 250, y: 400 });
  position.resize(700, 600);
  assert.equal(position.zoom, 1);
  assert.deepEqual([(350 - position.left), (300 - position.top)], [2000, 1000]);
  position.zoomTo(0.2, { x: 0, y: 0 });
  position.resize(3000, 3000);
  assert.ok(position.fits, 'the zoom would be smaller than the smallest one');
});

test('without a picture nothing happens', () => {
  const position = new Position();
  position.resize(800, 600);
  position.zoomTo(3, { x: 1, y: 1 });
  position.fit();
  position.show(200, 100);
  assert.ok(position.fits);
  assert.ok([position.zoom, position.left, position.top].every(Number.isFinite));
  position.show(0, 0);
  position.resize(700, 600);
  assert.equal(position.width, 0);
});
