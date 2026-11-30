// @ts-check
import { naca4, placeAirfoil } from './naca.js';

/**
 * Side-view car model built from modular aero parts.
 *
 * Car coordinates: x from 0 (nose) to 1 (tail) in units of car length,
 * y upwards from the ground in the same units. A 4.5 m car is about 1.3 m
 * tall, so the roof sits near y = 0.29.
 */

/** Part ids stored in the obstacle mask (0 = air, 255 = ground). */
export const PART = Object.freeze({
  BODY: 1,
  SPLITTER: 2,
  CANARDS: 3,
  DUCKTAIL: 5,
  REAR_WING: 6,
  DIFFUSER: 7,
  FLOOR: 8,
});
export const GROUND = 255;

/**
 * @typedef {Object} CarConfig
 * @property {boolean} lowered    lower ride height (race suspension)
 * @property {boolean} flatFloor  smooth flat underbody instead of exposed mechanicals
 * @property {boolean} splitter   front splitter
 * @property {boolean} canards    dive planes on the front bumper
 * @property {boolean} ducts      cooling duct from the bumper to a hood vent
 * @property {boolean} ducktail   small spoiler lip on the boot lid
 * @property {boolean} diffuser   rear diffuser
 * @property {boolean} rearWing   rear wing
 * @property {number}  wingAngle  rear wing angle of attack in degrees (0..20)
 */

/** @type {CarConfig} */
export const ROAD_CAR = Object.freeze({
  lowered: false, flatFloor: false, splitter: false, canards: false,
  ducts: false, ducktail: false, diffuser: false, rearWing: false, wingAngle: 8,
});

/** @type {Record<string, CarConfig>} */
export const PRESETS = Object.freeze({
  road: { ...ROAD_CAR },
  sport: { ...ROAD_CAR, lowered: true, flatFloor: true, ducktail: true },
  gt3: {
    lowered: true, flatFloor: true, splitter: true, canards: true,
    ducts: true, ducktail: false, diffuser: true, rearWing: true, wingAngle: 12,
  },
});

/**
 * The order in which the guided tour turns a road car into a GT3 car.
 * @type {Array<keyof CarConfig>}
 */
export const BUILD_ORDER = ['lowered', 'flatFloor', 'splitter', 'canards', 'ducts', 'diffuser', 'rearWing'];

export const WHEEL = Object.freeze({ radius: 0.072, frontX: 0.17, rearX: 0.8 });

/** @param {CarConfig} c */
export function rideHeight(c) {
  return c.lowered ? 0.02 : 0.032;
}

/**
 * Car parts as polygons in car coordinates.
 * @param {CarConfig} c
 * @returns {{solids: Array<{id: number, poly: Array<[number, number]>}>, cuts: Array<Array<[number, number]>>, wing: Array<[number, number]> | null}}
 */
export function carShapes(c) {
  const h = rideHeight(c);
  /** @type {Array<[number, number]>} */
  const top = [
    [0.02, h + 0.01], [0.005, h + 0.03], [0.0, h + 0.06], [0.004, h + 0.085], [0.02, h + 0.105],
    [0.08, h + 0.125], [0.2, h + 0.145], [0.33, h + 0.16], [0.42, h + 0.215], [0.5, h + 0.25],
    [0.6, h + 0.258], [0.68, h + 0.25], [0.8, h + 0.2], [0.9, h + 0.18], [0.975, h + 0.172],
    [0.995, h + 0.15], [1.0, h + 0.1], [0.99, h + 0.05],
  ];
  /** @type {Array<[number, number]>} */
  const rear = /** @type {Array<[number, number]>} */ (c.diffuser
    ? [[0.995, h + 0.07], [0.72, h]]
    : [[0.96, h + 0.015], [0.9, h]]);
  /** @type {Array<[number, number]>} */
  const body = [...top, ...rear, [0.04, h]];

  /** @type {Array<{id: number, poly: Array<[number, number]>}>} */
  const solids = [{ id: PART.BODY, poly: body }];

  if (c.flatFloor) {
    const end = c.diffuser ? 0.72 : 0.92;
    solids.push({ id: PART.FLOOR, poly: rect(0.05, end, h - 0.003, h + 0.004) });
  } else {
    // exposed mechanicals: exhaust, fuel tank, suspension parts
    for (const [x0, x1] of [[0.3, 0.37], [0.5, 0.58], [0.68, 0.73]]) {
      solids.push({ id: PART.BODY, poly: rect(x0, x1, h - 0.01, h + 0.002) });
    }
  }
  if (c.diffuser) {
    solids.push({ id: PART.DIFFUSER, poly: [[0.72, h - 0.003], [0.995, h + 0.067], [0.995, h + 0.077], [0.72, h + 0.006]] });
  }
  if (c.splitter) {
    solids.push({ id: PART.SPLITTER, poly: rect(-0.035, 0.1, h - 0.004, h + 0.003) });
  }
  if (c.canards) {
    solids.push({ id: PART.CANARDS, poly: plate(-0.012, h + 0.072, 0.045, 0.007, 14) });
    solids.push({ id: PART.CANARDS, poly: plate(-0.006, h + 0.048, 0.038, 0.007, 12) });
  }
  if (c.ducktail) {
    solids.push({ id: PART.DUCKTAIL, poly: [[0.93, h + 0.175], [0.995, h + 0.168], [0.992, h + 0.2]] });
  }
  /** @type {Array<[number, number]> | null} */
  let wing = null;
  if (c.rearWing) {
    // two-element wing, as on GT3 cars: a main plane plus a steeper flap behind it
    wing = placeAirfoil(naca4(0.06, 0.4, 0.12), {
      x: 0.835, y: h + 0.292, chord: 0.12, angleDeg: c.wingAngle, inverted: true,
    });
    const a = (c.wingAngle * Math.PI) / 180;
    const flap = placeAirfoil(naca4(0.06, 0.4, 0.12), {
      x: 0.835 + 0.112 * Math.cos(a), y: h + 0.292 + 0.112 * Math.sin(a) + 0.012,
      chord: 0.06, angleDeg: c.wingAngle + 22, inverted: true,
    });
    solids.push({ id: PART.REAR_WING, poly: wing });
    solids.push({ id: PART.REAR_WING, poly: flap });
    wing = [...wing, ...flap];
  }

  /** @type {Array<Array<[number, number]>>} */
  const cuts = [];
  if (c.ducts) {
    cuts.push(thickLine([[-0.01, h + 0.064], [0.07, h + 0.072], [0.125, h + 0.1], [0.16, h + 0.16]], 0.022));
  }
  return { solids, cuts, wing };
}

/**
 * @typedef {Object} Placement
 * @property {number} width   grid width in cells
 * @property {number} height  grid height in cells
 * @property {number} x0      grid x of the car nose
 * @property {number} length  car length in cells
 * @property {number} groundRows rows of moving ground at the bottom
 */

/**
 * Rasterise the car into an obstacle mask (row 0 = bottom).
 * @param {CarConfig} c
 * @param {Placement} pl
 * @returns {Uint8Array}
 */
export function buildMask(c, pl) {
  const { width: W, height: H } = pl;
  const mask = new Uint8Array(W * H);
  const toGrid = (/** @type {Array<[number, number]>} */ poly) =>
    poly.map(([x, y]) => /** @type {[number, number]} */ ([pl.x0 + x * pl.length, pl.groundRows + y * pl.length]));

  const { solids, cuts } = carShapes(c);
  for (const s of solids) fillPolygon(mask, W, H, toGrid(s.poly), s.id, () => true);
  for (const cut of cuts) fillPolygon(mask, W, H, toGrid(cut), 0, (v) => v === PART.BODY);
  for (let y = 0; y < pl.groundRows; y++) mask.fill(GROUND, y * W, (y + 1) * W);
  return mask;
}

/**
 * Even-odd scanline fill, sampling at cell centres.
 * @param {Uint8Array} mask
 * @param {number} W
 * @param {number} H
 * @param {Array<[number, number]>} poly polygon in grid coordinates
 * @param {number} value
 * @param {(current: number) => boolean} canWrite
 */
export function fillPolygon(mask, W, H, poly, value, canWrite) {
  const ys = poly.map((p) => p[1]);
  const yMin = Math.max(0, Math.floor(Math.min(...ys)));
  const yMax = Math.min(H - 1, Math.ceil(Math.max(...ys)));
  for (let row = yMin; row <= yMax; row++) {
    const yc = row + 0.5;
    /** @type {number[]} */
    const xs = [];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if ((yi > yc) !== (yj > yc)) xs.push(xi + ((yc - yi) * (xj - xi)) / (yj - yi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil(xs[k] - 0.5));
      const b = Math.min(W - 1, Math.floor(xs[k + 1] - 0.5));
      for (let col = a; col <= b; col++) {
        const idx = row * W + col;
        if (canWrite(mask[idx])) mask[idx] = value;
      }
    }
  }
}

/**
 * @param {number} x0 @param {number} x1 @param {number} y0 @param {number} y1
 * @returns {Array<[number, number]>}
 */
function rect(x0, x1, y0, y1) {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}

/**
 * Thin flat plate centred at (cx, cy), trailing edge raised by angleDeg.
 * @param {number} cx @param {number} cy @param {number} len @param {number} thick @param {number} angleDeg
 * @returns {Array<[number, number]>}
 */
function plate(cx, cy, len, thick, angleDeg) {
  const a = (angleDeg * Math.PI) / 180;
  const ux = Math.cos(a), uy = Math.sin(a);
  const nx = -uy, ny = ux;
  const hl = len / 2, ht = thick / 2;
  return [
    [cx - ux * hl - nx * ht, cy - uy * hl - ny * ht],
    [cx + ux * hl - nx * ht, cy + uy * hl - ny * ht],
    [cx + ux * hl + nx * ht, cy + uy * hl + ny * ht],
    [cx - ux * hl + nx * ht, cy - uy * hl + ny * ht],
  ];
}

/**
 * Polygon around a polyline, used to carve ducts.
 * @param {Array<[number, number]>} pts @param {number} width
 * @returns {Array<[number, number]>}
 */
function thickLine(pts, width) {
  /** @type {Array<[number, number]>} */
  const left = [];
  /** @type {Array<[number, number]>} */
  const right = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const n = Math.hypot(dx, dy) || 1;
    const nx = (-dy / n) * (width / 2), ny = (dx / n) * (width / 2);
    left.push([pts[i][0] + nx, pts[i][1] + ny]);
    right.push([pts[i][0] - nx, pts[i][1] - ny]);
  }
  return [...left, ...right.reverse()];
}
