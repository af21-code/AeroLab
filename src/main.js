// @ts-check
import { LBMSolver } from './lbm.js';
import { buildMask, carShapes, PRESETS, ROAD_CAR, WHEEL, rideHeight, PART, BUILD_ORDER } from './geometry.js';
import { aggregateForces, Telemetry } from './telemetry.js';
import { EXPLAIN, PART_NAMES, MODES } from './content.js';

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
let mode = 0;
/** step of the guided tour, -1 when not running */
let tourStep = -1;
/** road-car reference values, recorded once the road car has been measured */
/** @type {{cd: number, downforce: number, efficiency: number, frontShare: number} | null} */
let baseline = null;

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));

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
    for (const x of [0.87, 0.92]) {
      const [x1, y1] = toPx(x, h + 0.18);
      const [x2, y2] = toPx(x + 0.004, h + 0.288 + (x - 0.835) * Math.tan((config.wingAngle * Math.PI) / 180));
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
  telemetry?.markChange(solver.steps);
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
    input.addEventListener('change', () => {
      setConfig({ [c.key]: input.checked }, input.checked ? c.part : undefined);
      if (input.checked) explain(c.key);
    });
    list.appendChild(row);
  }
  const angle = /** @type {HTMLInputElement} */ (document.getElementById('wingAngle'));
  angle.addEventListener('input', () => setConfig({ wingAngle: Number(angle.value) }));
  for (const btn of document.querySelectorAll('[data-preset]')) {
    btn.addEventListener('click', () => {
      const name = /** @type {HTMLElement} */ (btn).dataset.preset ?? 'road';
      endTour();
      setConfig({ ...PRESETS[name] });
      explain(name === 'gt3' ? 'gt3' : name === 'road' ? 'intro' : 'ducktail');
    });
  }
  $('resetFlow').addEventListener('click', () => { solver.reset(); telemetry.reset(0); });

  const modes = $('modes');
  MODES.forEach((m, i) => {
    const b = document.createElement('button');
    b.textContent = m.name;
    b.addEventListener('click', () => setMode(i));
    modes.appendChild(b);
  });
  $('tour-start').addEventListener('click', startTour);
  $('tour-next').addEventListener('click', nextTourStep);
}

/** @param {number} i */
function setMode(i) {
  mode = i;
  document.querySelectorAll('#modes button').forEach((b, k) => b.classList.toggle('on', k === i));
  $('legend').textContent = MODES[i].legend;
}

/** Show the plain-language explanation of a part. @param {string} key */
function explain(key) {
  const e = EXPLAIN[key];
  if (!e) return;
  $('ex-title').textContent = e.title;
  $('ex-what').textContent = e.what;
  $('ex-look').textContent = e.look;
  if (e.mode !== undefined) setMode(e.mode);
}

// ------------------------------------------------------------ guided tour

function startTour() {
  tourStep = 0;
  setConfig({ ...PRESETS.road });
  explain('intro');
  setMode(0);
  $('tour').hidden = false;
  updateTourLabel();
}

function nextTourStep() {
  if (tourStep < 0) return;
  if (tourStep >= BUILD_ORDER.length) { endTour(); return; }
  const key = BUILD_ORDER[tourStep];
  const part = CONTROLS.find((c) => c.key === key)?.part;
  setConfig({ [key]: true }, part);
  tourStep += 1;
  if (tourStep >= BUILD_ORDER.length) {
    explain('rearWing');
  } else {
    explain(key);
  }
  updateTourLabel();
}

function updateTourLabel() {
  const done = tourStep >= BUILD_ORDER.length;
  $('tour-step').textContent = done
    ? 'Done: this is the GT3 configuration.'
    : `Step ${tourStep + 1} of ${BUILD_ORDER.length}: add ${CONTROLS.find((c) => c.key === BUILD_ORDER[tourStep])?.label.toLowerCase()}`;
  $('tour-next').textContent = done ? 'Finish' : 'Next part →';
  if (done) $('tour-next').onclick = () => { explain('gt3'); endTour(); };
}

function endTour() {
  tourStep = -1;
  $('tour').hidden = true;
  $('tour-next').onclick = null;
}

// ------------------------------------------------------------- telemetry

/** @type {Telemetry} */
let telemetry;

/** @param {number} v @param {number} [digits] */
const fmt = (v, digits = 2) => (Number.isFinite(v) ? v.toFixed(digits) : '–');

/**
 * Show the change against the road car.
 * @param {string} id @param {number} v @param {number} ref @param {boolean} higherIsBetter @param {'pct' | 'pts'} [kind]
 */
function delta(id, v, ref, higherIsBetter, kind = 'pct') {
  const el = $(id);
  if (!baseline || !Number.isFinite(v) || !Number.isFinite(ref) || isRoadCar()) { el.textContent = ''; el.className = 'delta'; return; }
  const d = kind === 'pts' ? (v - ref) * 100 : v - ref;
  if (id === 'd-df') {
    el.textContent = `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(2)} downforce vs road car`;
    el.className = 'delta ' + (d >= 0 ? 'up' : 'down');
    return;
  }
  const text = kind === 'pts' ? `${d >= 0 ? '+' : ''}${d.toFixed(0)} pts vs road car` : `${d >= 0 ? '+' : ''}${d.toFixed(2)} vs road car`;
  el.textContent = text;
  el.className = 'delta ' + ((d >= 0) === higherIsBetter ? 'up' : 'down');
}

function isRoadCar() {
  return Object.entries(ROAD_CAR).every(([k, v]) => k === 'wingAngle' || config[/** @type {keyof typeof config} */ (k)] === v);
}

function renderTelemetry() {
  const t = telemetry;
  const settling = t.isSettling(solver.steps);
  const status = $('status');
  status.textContent = settling ? 'measuring…' : 'stable';
  status.className = 'status' + (settling ? '' : ' ok');
  if (!settling && isRoadCar()) {
    baseline = { cd: t.cd, downforce: t.downforce, efficiency: t.efficiency, frontShare: t.frontLoad };
  }
  const lift = t.downforce < 0;
  $('l-df').textContent = lift ? 'Lift' : 'Downforce';
  $('l-df').className = 'label' + (lift ? ' lift' : '');
  $('v-df').textContent = fmt(Math.abs(t.downforce));
  $('v-cd').textContent = fmt(t.cd);
  $('v-eff').textContent = t.downforce > 0.05 ? fmt(t.efficiency, 1) : '–';
  const front = t.frontLoad, rear = t.downforce - t.frontLoad;
  const sgn = (/** @type {number} */ v) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2);
  $('v-bal').innerHTML = Number.isFinite(front) ? `F ${sgn(front)}<br>R ${sgn(rear)}` : '–';
  if (baseline) {
    delta('d-df', t.downforce, baseline.downforce, true);
    delta('d-cd', t.cd, baseline.cd, false);
    $('d-eff').textContent = '';
  }
  drawChart();
  drawBreakdown();
}

function drawChart() {
  const c = /** @type {HTMLCanvasElement} */ ($('chart'));
  const w = (c.width = c.clientWidth * devicePixelRatio);
  const h = (c.height = 120 * devicePixelRatio);
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  g.clearRect(0, 0, w, h);
  const hist = telemetry.history;
  if (hist.length < 2) return;
  const vals = hist.flatMap((p) => [p.cd, p.downforce]).filter(Number.isFinite);
  const lo = Math.min(0, ...vals), hi = Math.max(0.1, ...vals);
  const Y = (/** @type {number} */ v) => h - 8 * devicePixelRatio - ((v - lo) / (hi - lo)) * (h - 16 * devicePixelRatio);
  const X = (/** @type {number} */ i) => (i / (telemetry.historyLength - 1)) * w;
  g.strokeStyle = '#22324a';
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(0, Y(0)); g.lineTo(w, Y(0)); g.stroke();
  for (const [key, color] of /** @type {const} */ ([['downforce', '#3cc6c0'], ['cd', '#f2994a']])) {
    g.strokeStyle = color;
    g.lineWidth = 2 * devicePixelRatio;
    g.beginPath();
    hist.forEach((p, i) => { const v = p[key]; if (i === 0) g.moveTo(X(i), Y(v)); else g.lineTo(X(i), Y(v)); });
    g.stroke();
  }
}

function drawBreakdown() {
  const box = $('breakdown');
  const rows = [...telemetry.partDownforce.entries()]
    .filter(([id]) => id in PART_NAMES)
    .sort((a, b) => b[1] - a[1]);
  const max = Math.max(0.05, ...rows.map(([, v]) => Math.abs(v)));
  box.innerHTML = rows.map(([id, v]) => {
    const width = (Math.abs(v) / max) * 50;
    const left = v >= 0 ? 50 : 50 - width;
    const color = v >= 0 ? 'var(--accent)' : 'var(--warn)';
    return `<div class="bar"><span>${PART_NAMES[/** @type {keyof typeof PART_NAMES} */ (id)]}</span>`
      + `<span class="track"><span class="fill" style="left:${left}%;width:${width}%;background:${color}"></span></span>`
      + `<span class="num">${v.toFixed(2)}</span></div>`;
  }).join('');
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
  telemetry = new Telemetry({ u0: FLOW.u0, length: PLACE.length });
  $('re').textContent = (Math.round(solver.reynolds(PLACE.length) / 100) * 100).toLocaleString('en-US');
  buildControls();
  setMode(0);
  explain('intro');
  const preset = new URLSearchParams(location.search).get('preset');
  setConfig(preset && preset in PRESETS ? { ...PRESETS[preset] } : {});
  const t0 = performance.now();
  let stepsPerFrame = 20;
  let last = performance.now();
  let frames = 0;
  let perfT = performance.now();
  let perfSteps = 0;
  const axles = {
    frontAxleX: PLACE.x0 + WHEEL.frontX * PLACE.length,
    rearAxleX: PLACE.x0 + WHEEL.rearX * PLACE.length,
    groundRows: PLACE.groundRows,
  };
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
    solver.render({ mode, palette, highlight: -1, time: (now - t0) / 1000, window: VIEW });
    frames += 1;
    perfSteps += stepsPerFrame;
    if (frames % 8 === 0) {
      telemetry.update(aggregateForces(solver.readForces(), PLACE.width, PLACE.height, axles), solver.steps);
      renderTelemetry();
    }
    if (now - perfT > 1000) {
      $('perf').textContent = `${Math.round((perfSteps * 1000) / (now - perfT))} time steps per second`;
      perfT = now; perfSteps = 0;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  // @ts-ignore expose for debugging
  window.aerolab = { solver, setConfig, telemetry, setMode, get config() { return config; } };
}

try {
  start();
} catch (err) {
  const box = /** @type {HTMLElement} */ (document.getElementById('error'));
  box.hidden = false;
  box.textContent = String(err instanceof Error ? err.message : err);
}
