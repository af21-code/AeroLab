// @ts-check
import { LBMSolver } from './lbm.js';
import { buildMask, carShapes, PRESETS, ROAD_CAR, WHEEL, rideHeight, PART } from './geometry.js';

/** Grid and car placement. 800 x 300 cells; the car is 280 cells long. */
const PLACE = { width: 800, height: 300, x0: 150, length: 280, groundRows: 2 };
const FLOW = { u0: 0.08, viscosity: 0.002 };
/** Part of the tunnel shown on screen (cells): x0, y0, x1, y1. The air above is simulated but not drawn. */
const VIEW = /** @type {[number, number, number, number]} */ ([70, 0, 740, 190]);
const PX_PER_CELL = 2;

/** Display colours per part id (RGB 0..1). */
const PART_COLORS = {
  [PART.BODY]: [0.78, 0.82, 0.88],
  [PART.SPLITTER]: [0.24, 0.78, 0.75],
  [PART.CANARDS]: [0.24, 0.78, 0.75],
  [PART.DUCKTAIL]: [0.95, 0.6, 0.29],
  [PART.REAR_WING]: [0.24, 0.78, 0.75],
  [PART.DIFFUSER]: [0.24, 0.78, 0.75],
  [PART.FLOOR]: [0.45, 0.55, 0.68],
};
const palette = new Float32Array(16 * 3);
for (const [id, rgb] of Object.entries(PART_COLORS)) palette.set(rgb, Number(id) * 3);

/** @type {import('./geometry.js').CarConfig} */
let config = { ...ROAD_CAR };
let highlight = -1;
let highlightUntil = 0;

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('tunnel'));
const overlay = /** @type {HTMLCanvasElement} */ (document.getElementById('overlay'));
canvas.width = (VIEW[2] - VIEW[0]) * PX_PER_CELL;
canvas.height = (VIEW[3] - VIEW[1]) * PX_PER_CELL;
overlay.width = canvas.width;
overlay.height = canvas.height;
const gl = canvas.getContext('webgl2', { antialias: false });
const ctx = /** @type {CanvasRenderingContext2D} */ (overlay.getContext('2d'));

/** @type {LBMSolver} */
let solver;

/** Map car coordinates to overlay pixels. @param {number} x @param {number} y */
function toPx(x, y) {
  const gx = PLACE.x0 + x * PLACE.length;
  const gy = PLACE.groundRows + y * PLACE.length;
  return [(gx - VIEW[0]) * PX_PER_CELL, overlay.height - (gy - VIEW[1]) * PX_PER_CELL];
}

/** Colours used to draw the car on top of the flow. */
const BODY_FILL = '#c9d3df';
const PART_FILL = '#3cc6c0';
const DUCKTAIL_FILL = '#f2994a';
const FLOOR_FILL = '#6f8199';

/** @param {Array<[number, number]>} poly */
function tracePoly(poly) {
  ctx.beginPath();
  poly.forEach(([x, y], i) => {
    const [px, py] = toPx(x, y);
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.closePath();
}

/**
 * The car is drawn as smooth vector shapes over the simulated (cell-based) car.
 * Wheels and wing supports are drawn but not simulated: in reality air passes
 * between the wheels and around the thin wing pylons, which a 2D side view
 * cannot represent, so treating them as solid walls would block the flow.
 */
function drawOverlay() {
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  const { solids, cuts, wing } = carShapes(config);
  const h = rideHeight(config);
  const glow = performance.now() < highlightUntil;

  // body first, then carve the duct, then the add-on parts
  ctx.globalCompositeOperation = 'source-over';
  for (const s of solids.filter((s) => s.id === PART.BODY)) {
    tracePoly(s.poly);
    ctx.fillStyle = BODY_FILL;
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'destination-out';
  for (const c of cuts) { tracePoly(c); ctx.fill(); }
  ctx.globalCompositeOperation = 'source-over';
  for (const s of solids.filter((s) => s.id !== PART.BODY)) {
    tracePoly(s.poly);
    ctx.fillStyle = s.id === PART.DUCKTAIL ? DUCKTAIL_FILL : s.id === PART.FLOOR ? FLOOR_FILL : PART_FILL;
    if (glow && s.id === highlight) {
      ctx.shadowColor = 'rgba(255, 214, 90, 0.95)';
      ctx.shadowBlur = 18;
    }
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  // windows
  tracePoly([[0.345, h + 0.165], [0.425, h + 0.212], [0.5, h + 0.243], [0.6, h + 0.25], [0.66, h + 0.243], [0.76, h + 0.205], [0.56, h + 0.2]]);
  ctx.fillStyle = 'rgba(30, 45, 65, 0.85)';
  ctx.fill();

  if (wing) {
    ctx.strokeStyle = PART_FILL;
    ctx.lineWidth = 5;
    for (const x of [0.875, 0.93]) {
      const [x1, y1] = toPx(x, h + 0.178);
      const [x2, y2] = toPx(x + 0.005, h + 0.262);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
  }
  const scale = PLACE.length * PX_PER_CELL;
  for (const wx of [WHEEL.frontX, WHEEL.rearX]) {
    const [cx, cy] = toPx(wx, WHEEL.radius);
    const r = WHEEL.radius * scale;
    ctx.fillStyle = '#0a0e14';
    ctx.beginPath(); ctx.arc(cx, cy, r * 1.08, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#141b26';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8d9bb0';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2a3546';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.22, 0, Math.PI * 2); ctx.fill();
  }
}

/** Apply a new car configuration to the solver. @param {Partial<import('./geometry.js').CarConfig>} patch @param {number} [flashPart] */
function setConfig(patch, flashPart) {
  config = { ...config, ...patch };
  solver.setMask(buildMask(config, PLACE));
  drawOverlay();
  syncControls();
  if (flashPart !== undefined) {
    highlight = flashPart;
    highlightUntil = performance.now() + 2500;
  }
}

/** Parts shown in the side panel. */
const CONTROLS = /** @type {const} */ ([
  { key: 'lowered', label: 'Lower ride height', part: PART.BODY },
  { key: 'flatFloor', label: 'Flat floor', part: PART.FLOOR },
  { key: 'splitter', label: 'Front splitter', part: PART.SPLITTER },
  { key: 'canards', label: 'Canards (dive planes)', part: PART.CANARDS },
  { key: 'ducts', label: 'Cooling duct + hood vent', part: PART.BODY },
  { key: 'ducktail', label: 'Ducktail spoiler', part: PART.DUCKTAIL },
  { key: 'diffuser', label: 'Rear diffuser', part: PART.DIFFUSER },
  { key: 'rearWing', label: 'Rear wing', part: PART.REAR_WING },
]);

function buildControls() {
  const list = /** @type {HTMLElement} */ (document.getElementById('parts'));
  for (const c of CONTROLS) {
    const row = document.createElement('label');
    row.className = 'part';
    row.innerHTML = `<input type="checkbox" data-key="${c.key}"><span>${c.label}</span>`;
    const input = /** @type {HTMLInputElement} */ (row.querySelector('input'));
    input.addEventListener('change', () => setConfig({ [c.key]: input.checked }, input.checked ? c.part : undefined));
    list.appendChild(row);
  }
  const angle = /** @type {HTMLInputElement} */ (document.getElementById('wingAngle'));
  angle.addEventListener('input', () => setConfig({ wingAngle: Number(angle.value) }));
  for (const btn of document.querySelectorAll('[data-preset]')) {
    btn.addEventListener('click', () => setConfig({ ...PRESETS[/** @type {HTMLElement} */ (btn).dataset.preset ?? 'road'] }));
  }
  /** @type {HTMLElement} */ (document.getElementById('resetFlow')).addEventListener('click', () => solver.reset());
}

function syncControls() {
  for (const input of document.querySelectorAll('#parts input')) {
    const el = /** @type {HTMLInputElement} */ (input);
    el.checked = Boolean(config[/** @type {keyof typeof config} */ (el.dataset.key)]);
  }
  const angle = /** @type {HTMLInputElement} */ (document.getElementById('wingAngle'));
  angle.value = String(config.wingAngle);
  angle.disabled = !config.rearWing;
  /** @type {HTMLElement} */ (document.getElementById('wingAngleValue')).textContent = `${config.wingAngle}°`;
}

function start() {
  if (!gl) throw new Error('WebGL2 is not available in this browser.');
  solver = new LBMSolver(gl, { width: PLACE.width, height: PLACE.height, ...FLOW });
  buildControls();
  const preset = new URLSearchParams(location.search).get('preset');
  setConfig(preset && preset in PRESETS ? { ...PRESETS[preset] } : {});
  const t0 = performance.now();
  let stepsPerFrame = 20;
  let last = performance.now();
  const frame = () => {
    const now = performance.now();
    const dt = now - last;
    last = now;
    // keep the animation smooth on slower GPUs
    if (dt > 24 && stepsPerFrame > 6) stepsPerFrame -= 2;
    else if (dt < 15 && stepsPerFrame < 60) stepsPerFrame += 1;
    solver.step(stepsPerFrame);
    solver.updateMacro();
    solver.advectDye(stepsPerFrame, 10);
    if (highlight !== -1) {
      drawOverlay();
      if (now > highlightUntil) { highlight = -1; drawOverlay(); }
    }
    solver.render({ mode: 0, palette, highlight: -1, time: (now - t0) / 1000, window: VIEW });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  // @ts-ignore expose for debugging
  window.aerolab = { solver, setConfig, get config() { return config; } };
}

try {
  start();
} catch (err) {
  const box = /** @type {HTMLElement} */ (document.getElementById('error'));
  box.hidden = false;
  box.textContent = String(err instanceof Error ? err.message : err);
}
