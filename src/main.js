// @ts-check
import { LBMSolver } from './lbm.js';

const W = 800;
const H = 300;

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('tunnel'));
canvas.width = W * 2;
canvas.height = H * 2;
const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });

/** Temporary test obstacle: a cylinder above the rolling road. */
function testMask() {
  const mask = new Uint8Array(W * H);
  for (let x = 0; x < W; x++) mask[x] = 255; // ground row
  const cx = 220, cy = 120, r = 30;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) mask[y * W + x] = 1;
  }
  return mask;
}

const palette = new Float32Array(16 * 3).fill(0.75);

function start() {
  if (!gl) throw new Error('WebGL2 is not available in this browser.');
  const solver = new LBMSolver(gl, { width: W, height: H, u0: 0.08, viscosity: 0.002 });
  solver.setMask(testMask());
  const t0 = performance.now();
  const frame = () => {
    solver.step(20);
    solver.updateMacro();
    solver.advectDye(20, 10);
    solver.render({ mode: 0, palette, highlight: -1, time: (performance.now() - t0) / 1000 });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  // @ts-ignore expose for debugging
  window.aerolab = { solver };
}

try {
  start();
} catch (err) {
  const box = /** @type {HTMLElement} */ (document.getElementById('error'));
  box.hidden = false;
  box.textContent = String(err instanceof Error ? err.message : err);
}
