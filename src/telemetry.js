// @ts-check
/**
 * Aerodynamic telemetry from the momentum-exchange force field.
 *
 * Coefficients use the car length as reference length (2D, per unit width):
 *   Cd = Fx / (0.5 rho U^2 L),  Cl = Fy / (0.5 rho U^2 L)
 * Downforce is reported as -Cl, so a positive number pushes the car down.
 */

/**
 * @typedef {Object} ForceSample
 * @property {number} fx           total drag force (lattice units)
 * @property {number} fy           total vertical force (positive = lift)
 * @property {number} frontLoad    aero load on the front axle (positive = pushes down)
 * @property {Map<number, {fx: number, fy: number}>} byPart
 */

/**
 * Sum the per-cell forces and split them between the two axles.
 * @param {Float32Array} buf  per cell (Fx, Fy, partId, 1), row-major from the bottom row
 * @param {number} width
 * @param {number} height
 * @param {{frontAxleX: number, rearAxleX: number, groundRows: number}} car axle positions in cells
 * @returns {ForceSample}
 */
export function aggregateForces(buf, width, height, car) {
  let fx = 0, fy = 0, moment = 0;
  /** @type {Map<number, {fx: number, fy: number}>} */
  const byPart = new Map();
  for (let y = 0; y < height; y++) {
    const yArm = y + 0.5 - car.groundRows;
    for (let x = 0; x < width; x++) {
      const k = (y * width + x) * 4;
      const cx = buf[k], cy = buf[k + 1];
      if (cx === 0 && cy === 0) continue;
      fx += cx; fy += cy;
      // moment about the rear contact patch: r x F (z component)
      moment += (x + 0.5 - car.rearAxleX) * cy - yArm * cx;
      const id = Math.round(buf[k + 2]);
      const part = byPart.get(id) ?? { fx: 0, fy: 0 };
      part.fx += cx; part.fy += cy;
      byPart.set(id, part);
    }
  }
  // the front reaction balances the aero moment about the rear contact patch
  const frontLoad = moment / (car.rearAxleX - car.frontAxleX);
  return { fx, fy, frontLoad, byPart };
}

/**
 * @param {number} force
 * @param {number} u0
 * @param {number} length
 */
export function coefficient(force, u0, length) {
  return force / (0.5 * u0 * u0 * length);
}

/**
 * Time-averaged telemetry. The flow behind a car is unsteady (vortex shedding),
 * so the numbers are smoothed with an exponential moving average over a few
 * thousand time steps, and flagged as "settling" right after a change.
 */
export class Telemetry {
  /**
   * @param {{u0: number, length: number, tauSteps?: number, settleSteps?: number, history?: number}} opts
   */
  constructor(opts) {
    this.u0 = opts.u0;
    this.length = opts.length;
    this.tauSteps = opts.tauSteps ?? 2500;
    this.settleSteps = opts.settleSteps ?? 6000;
    this.historyLength = opts.history ?? 240;
    /** @type {{cd: number, downforce: number, balance: number}[]} */
    this.history = [];
    this.cd = NaN;
    this.downforce = NaN;
    this.frontShare = NaN;
    /** aero load coefficient on the front axle (positive = pushes down) */
    this.frontLoad = NaN;
    /** @type {Map<number, number>} downforce coefficient by part */
    this.partDownforce = new Map();
    this.lastStep = 0;
    this.changedAt = 0;
    this.reset(0);
  }

  /** @param {number} step current solver step */
  reset(step) {
    this.cd = NaN;
    this.downforce = NaN;
    this.frontShare = NaN;
    this.frontLoad = NaN;
    this.partDownforce = new Map();
    this.history = [];
    this.lastStep = step;
    this.changedAt = step;
  }

  /** Mark a geometry change: averages restart from the new flow. @param {number} step */
  markChange(step) {
    this.changedAt = step;
  }

  /** @param {number} step */
  isSettling(step) {
    return step - this.changedAt < this.settleSteps;
  }

  /**
   * @param {ForceSample} sample
   * @param {number} step
   */
  update(sample, step) {
    const cd = coefficient(sample.fx, this.u0, this.length);
    const df = -coefficient(sample.fy, this.u0, this.length);
    const totalLoad = -sample.fy;
    const share = Math.abs(totalLoad) > 1e-9 ? sample.frontLoad / totalLoad : NaN;
    const dSteps = Math.max(1, step - this.lastStep);
    this.lastStep = step;
    // react faster right after a change, then average over a longer window
    const tau = this.isSettling(step) ? this.tauSteps * 0.4 : this.tauSteps;
    const a = 1 - Math.exp(-dSteps / tau);
    const mix = (/** @type {number} */ old, /** @type {number} */ v) => (Number.isFinite(old) ? old + a * (v - old) : v);
    this.cd = mix(this.cd, cd);
    this.downforce = mix(this.downforce, df);
    if (Number.isFinite(share)) this.frontShare = mix(this.frontShare, share);
    this.frontLoad = mix(this.frontLoad, coefficient(sample.frontLoad, this.u0, this.length));
    for (const [id, f] of sample.byPart) {
      this.partDownforce.set(id, mix(this.partDownforce.get(id) ?? NaN, -coefficient(f.fy, this.u0, this.length)));
    }
    this.history.push({ cd: this.cd, downforce: this.downforce, balance: this.frontShare });
    if (this.history.length > this.historyLength) this.history.shift();
  }

  /** Downforce-to-drag ratio. */
  get efficiency() {
    return this.downforce / this.cd;
  }
}
