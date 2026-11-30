import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregateForces, coefficient, Telemetry } from '../src/telemetry.js';

/** Build a force buffer with forces at given cells. */
function field(width, height, entries) {
  const buf = new Float32Array(width * height * 4);
  for (const { x, y, fx, fy, id } of entries) {
    const k = (y * width + x) * 4;
    buf[k] = fx; buf[k + 1] = fy; buf[k + 2] = id; buf[k + 3] = 1;
  }
  return buf;
}

const car = { frontAxleX: 10.5, rearAxleX: 30.5, groundRows: 0 };

test('downforce at the front axle loads only the front', () => {
  const buf = field(40, 10, [{ x: 10, y: 0, fx: 0, fy: -2, id: 1 }]);
  const s = aggregateForces(buf, 40, 10, car);
  assert.equal(s.fy, -2);
  assert.ok(Math.abs(s.frontLoad - 2) < 1e-9);
});

test('downforce midway between the axles is shared 50/50', () => {
  const buf = field(40, 10, [{ x: 20, y: 0, fx: 0, fy: -4, id: 6 }]);
  const s = aggregateForces(buf, 40, 10, car);
  assert.ok(Math.abs(s.frontLoad - 2) < 1e-9);
});

test('drag acting above the ground unloads the front axle', () => {
  const buf = field(40, 10, [{ x: 20, y: 5, fx: 1, fy: -4, id: 1 }]);
  const s = aggregateForces(buf, 40, 10, car);
  assert.ok(s.frontLoad < 2);
});

test('forces are split by part id', () => {
  const buf = field(40, 10, [
    { x: 5, y: 1, fx: 0.1, fy: -1, id: 2 },
    { x: 35, y: 3, fx: 0.2, fy: -3, id: 6 },
  ]);
  const s = aggregateForces(buf, 40, 10, car);
  assert.equal(s.byPart.get(2).fy, -1);
  assert.equal(s.byPart.get(6).fy, -3);
});

test('coefficient normalises by dynamic pressure and length', () => {
  assert.ok(Math.abs(coefficient(0.5 * 0.08 * 0.08 * 100, 0.08, 100) - 1) < 1e-12);
});

test('telemetry converges to a steady value', () => {
  const t = new Telemetry({ u0: 0.1, length: 100, tauSteps: 100, settleSteps: 0 });
  const q = 0.5 * 0.1 * 0.1 * 100;
  const sample = { fx: 0.4 * q, fy: -0.8 * q, frontLoad: 0.32 * q, byPart: new Map() };
  for (let step = 50; step <= 5000; step += 50) t.update(sample, step);
  assert.ok(Math.abs(t.cd - 0.4) < 1e-6);
  assert.ok(Math.abs(t.downforce - 0.8) < 1e-6);
  assert.ok(Math.abs(t.efficiency - 2) < 1e-6);
  assert.ok(Math.abs(t.frontShare - 0.4) < 1e-6);
});
