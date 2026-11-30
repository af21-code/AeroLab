// @ts-check
/**
 * NACA 4-digit airfoil generator.
 * @param {number} m maximum camber as a fraction of chord (e.g. 0.06 for NACA 6412)
 * @param {number} p position of maximum camber as a fraction of chord (e.g. 0.4)
 * @param {number} t maximum thickness as a fraction of chord (e.g. 0.12)
 * @param {number} [n] points per surface
 * @returns {Array<[number, number]>} closed outline (upper surface from trailing to leading edge,
 *   then lower surface back to the trailing edge), chord from x = 0 to x = 1
 */
export function naca4(m, p, t, n = 60) {
  /** @type {Array<[number, number]>} */
  const upper = [];
  /** @type {Array<[number, number]>} */
  const lower = [];
  for (let i = 0; i <= n; i++) {
    // cosine spacing clusters points at the leading and trailing edges
    const x = 0.5 * (1 - Math.cos((Math.PI * i) / n));
    const yt = 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x ** 2 + 0.2843 * x ** 3 - 0.1036 * x ** 4);
    let yc = 0;
    let dyc = 0;
    if (m > 0 && p > 0) {
      if (x < p) {
        yc = (m / p ** 2) * (2 * p * x - x ** 2);
        dyc = ((2 * m) / p ** 2) * (p - x);
      } else {
        yc = (m / (1 - p) ** 2) * (1 - 2 * p + 2 * p * x - x ** 2);
        dyc = ((2 * m) / (1 - p) ** 2) * (p - x);
      }
    }
    const th = Math.atan(dyc);
    upper.push([x - yt * Math.sin(th), yc + yt * Math.cos(th)]);
    lower.push([x + yt * Math.sin(th), yc - yt * Math.cos(th)]);
  }
  return [...upper.reverse(), ...lower.slice(1)];
}

/**
 * Place an airfoil in the plane.
 * @param {Array<[number, number]>} shape outline from naca4 (chord 0..1)
 * @param {{x: number, y: number, chord: number, angleDeg: number, inverted?: boolean}} pose
 *   leading-edge position, chord length, angle of attack (positive = nose up in the
 *   airfoil's own lifting direction; for an inverted wing, positive = more downforce)
 * @returns {Array<[number, number]>}
 */
export function placeAirfoil(shape, pose) {
  const s = pose.inverted ? -1 : 1;
  const a = (-s * pose.angleDeg * Math.PI) / 180;
  const ca = Math.cos(a), sa = Math.sin(a);
  return shape.map(([x, y]) => {
    // rotate about the quarter-chord point
    const dx = (x - 0.25) * pose.chord;
    const dy = s * y * pose.chord;
    return [pose.x + 0.25 * pose.chord + dx * ca - dy * sa, pose.y + dx * sa + dy * ca];
  });
}
