import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMask, PRESETS, PART, GROUND, BUILD_ORDER, ROAD_CAR } from '../src/geometry.js';
import { naca4 } from '../src/naca.js';

const PL = { width: 800, height: 300, x0: 150, length: 280, groundRows: 2 };

const count = (mask, id) => mask.reduce((n, v) => n + (v === id ? 1 : 0), 0);

test('road car has a body and no aero parts', () => {
  const m = buildMask(PRESETS.road, PL);
  assert.ok(count(m, PART.BODY) > 5000);
  for (const id of [PART.SPLITTER, PART.CANARDS, PART.REAR_WING, PART.DIFFUSER, PART.FLOOR]) {
    assert.equal(count(m, id), 0, `unexpected part ${id}`);
  }
});

test('GT3 preset contains every GT3 part', () => {
  const m = buildMask(PRESETS.gt3, PL);
  for (const id of [PART.BODY, PART.SPLITTER, PART.CANARDS, PART.REAR_WING, PART.DIFFUSER, PART.FLOOR]) {
    assert.ok(count(m, id) > 0, `missing part ${id}`);
  }
});

test('ground rows are the moving road', () => {
  const m = buildMask(PRESETS.gt3, PL);
  for (let x = 0; x < PL.width; x++) {
    assert.equal(m[x], GROUND);
    assert.equal(m[PL.width + x], GROUND);
  }
});

test('air can always flow under the car (no part touches the road)', () => {
  for (const name of Object.keys(PRESETS)) {
    const m = buildMask(PRESETS[name], PL);
    for (let x = 0; x < PL.width; x++) {
      for (let y = PL.groundRows; y < PL.groundRows + 2; y++) {
        assert.equal(m[y * PL.width + x], 0, `${name}: blocked at x=${x}, y=${y}`);
      }
    }
  }
});

test('cooling duct opens a channel through the body', () => {
  const closed = buildMask({ ...ROAD_CAR }, PL);
  const open = buildMask({ ...ROAD_CAR, ducts: true }, PL);
  assert.ok(count(open, PART.BODY) < count(closed, PART.BODY) - 50);
});

test('lowering the car brings the underbody closer to the road', () => {
  const firstSolidRow = (m, x) => {
    for (let y = PL.groundRows; y < PL.height; y++) if (m[y * PL.width + x] !== 0) return y;
    return -1;
  };
  const x = PL.x0 + Math.round(0.45 * PL.length);
  const stock = firstSolidRow(buildMask(ROAD_CAR, PL), x);
  const low = firstSolidRow(buildMask({ ...ROAD_CAR, lowered: true }, PL), x);
  assert.ok(low < stock, `lowered ${low} vs stock ${stock}`);
});

test('build order only uses existing config keys', () => {
  for (const key of BUILD_ORDER) assert.ok(key in ROAD_CAR);
});

test('NACA 0012 is symmetric with 12% thickness', () => {
  const pts = naca4(0, 0, 0.12, 80);
  const ys = pts.map((p) => p[1]);
  const thick = Math.max(...ys) - Math.min(...ys);
  assert.ok(Math.abs(thick - 0.12) < 0.004, `thickness ${thick}`);
  assert.ok(Math.abs(Math.max(...ys) + Math.min(...ys)) < 1e-9);
});

test('NACA 6412 has positive camber', () => {
  const pts = naca4(0.06, 0.4, 0.12, 80);
  const mean = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  assert.ok(mean > 0.02);
});
