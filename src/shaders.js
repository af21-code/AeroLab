// @ts-check
/**
 * GLSL sources for the GPU Lattice Boltzmann solver (D2Q9).
 *
 * Distribution functions f0..f8 are stored in three RGBA32F textures:
 *   F0 = (f0, f1, f2, f3), F1 = (f4, f5, f6, f7), F2 = (f8, -, -, -)
 * Lattice directions (index: cx, cy):
 *   0: ( 0, 0)  1: ( 1, 0)  2: ( 0, 1)  3: (-1, 0)  4: ( 0,-1)
 *   5: ( 1, 1)  6: (-1, 1)  7: (-1,-1)  8: ( 1,-1)
 *
 * The mask texture (R8) holds a cell id: 0 = fluid, 1..254 = a car part,
 * 255 = moving ground (rolling road).
 */

export const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const LATTICE = `
const ivec2 C[9] = ivec2[9](ivec2(0,0), ivec2(1,0), ivec2(0,1), ivec2(-1,0), ivec2(0,-1),
                            ivec2(1,1), ivec2(-1,1), ivec2(-1,-1), ivec2(1,-1));
const float W[9] = float[9](4.0/9.0, 1.0/9.0, 1.0/9.0, 1.0/9.0, 1.0/9.0,
                            1.0/36.0, 1.0/36.0, 1.0/36.0, 1.0/36.0);
const int OPP[9] = int[9](0, 3, 4, 1, 2, 7, 8, 5, 6);
const int MIRROR_Y[9] = int[9](0, 1, 4, 3, 2, 8, 7, 6, 5);

float feq(int i, float rho, vec2 u) {
  float cu = dot(vec2(C[i]), u);
  return W[i] * rho * (1.0 + 3.0 * cu + 4.5 * cu * cu - 1.5 * dot(u, u));
}
// absorbing layers (same constants as validation/lbm_reference.py)
float sponge(ivec2 p, ivec2 size) {
  float a = clamp((30.0 - float(p.x)) / 30.0, 0.0, 1.0);
  float b = clamp((float(p.x) - float(size.x - 1 - 80)) / 80.0, 0.0, 1.0);
  float c = clamp((float(p.y) - float(size.y - 1 - 40)) / 40.0, 0.0, 1.0);
  float m = max(max(a, b), c);
  return 0.04 * m * m;
}
float cellId(sampler2D mask, ivec2 p) {
  return floor(texelFetch(mask, p, 0).r * 255.0 + 0.5);
}
void loadF(sampler2D t0, sampler2D t1, sampler2D t2, ivec2 p, out float f[9]) {
  vec4 a = texelFetch(t0, p, 0);
  vec4 b = texelFetch(t1, p, 0);
  float c = texelFetch(t2, p, 0).r;
  f[0] = a.r; f[1] = a.g; f[2] = a.b; f[3] = a.a;
  f[4] = b.r; f[5] = b.g; f[6] = b.b; f[7] = b.a;
  f[8] = c;
}
float fetchF(sampler2D t0, sampler2D t1, sampler2D t2, ivec2 p, int i) {
  if (i < 4) return texelFetch(t0, p, 0)[i];
  if (i < 8) return texelFetch(t1, p, 0)[i - 4];
  return texelFetch(t2, p, 0).r;
}
`;

/** Fills the domain with the free-stream equilibrium. */
export const INIT_FRAG = `#version 300 es
precision highp float;
uniform vec2 uU0;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
${LATTICE}
void main() {
  float f[9];
  for (int i = 0; i < 9; i++) f[i] = feq(i, 1.0, uU0);
  o0 = vec4(f[0], f[1], f[2], f[3]);
  o1 = vec4(f[4], f[5], f[6], f[7]);
  o2 = vec4(f[8], 0.0, 0.0, 0.0);
}`;

/**
 * One time step: pull-streaming + boundary conditions + BGK collision with a
 * Smagorinsky subgrid model (large-eddy simulation), which keeps the solver
 * stable at the Reynolds numbers needed for a car-like flow.
 *
 * Boundaries:
 *  - left (inlet): free-stream equilibrium at velocity uU0
 *  - top: free-slip wall (specular reflection), like a wind tunnel ceiling
 *  - right (outlet): equilibrium at the reference density with the local
 *    velocity, which anchors the pressure and lets the wake leave the domain
 *  - solid car parts: half-way bounce-back (no-slip)
 *  - ground (id 255): equilibrium moving wall at the free-stream speed, like
 *    the rolling road of a real automotive wind tunnel
 */
export const STEP_FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uF0;
uniform sampler2D uF1;
uniform sampler2D uF2;
uniform sampler2D uMask;
uniform vec2 uU0;
uniform float uTau0;
uniform float uCs2;
uniform ivec2 uSize;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
${LATTICE}
void writeF(float f[9]) {
  o0 = vec4(f[0], f[1], f[2], f[3]);
  o1 = vec4(f[4], f[5], f[6], f[7]);
  o2 = vec4(f[8], 0.0, 0.0, 0.0);
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float f[9];
  float id = cellId(uMask, p);
  if (id > 0.5 || p.x == 0) {
    // Solid cells keep a rest state; the inlet column is pinned to the free stream.
    vec2 u = id > 0.5 ? vec2(0.0) : uU0;
    for (int i = 0; i < 9; i++) f[i] = feq(i, 1.0, u);
    writeF(f);
    return;
  }
  float own[9];
  loadF(uF0, uF1, uF2, p, own);
  float rhoOwn = 0.0;
  for (int i = 0; i < 9; i++) rhoOwn += own[i];
  for (int i = 0; i < 9; i++) {
    ivec2 q = p - C[i];
    if (q.x < 0) { f[i] = feq(i, 1.0, uU0); continue; }
    if (q.y >= uSize.y) {
      // free-slip ceiling: the mirrored population from the neighbour column
      int m = MIRROR_Y[i];
      ivec2 r = ivec2(p.x - C[i].x, p.y);
      if (r.x < 0) f[i] = feq(i, 1.0, uU0);
      else if (r.x >= uSize.x) f[i] = own[m];
      else f[i] = fetchF(uF0, uF1, uF2, r, m);
      continue;
    }
    if (q.x >= uSize.x) { f[i] = own[i]; continue; }
    if (q.y < 0) { f[i] = own[OPP[i]]; continue; }
    float qid = cellId(uMask, q);
    if (qid > 254.5) {
      f[i] = feq(i, rhoOwn, uU0);
    } else if (qid > 0.5) {
      f[i] = own[OPP[i]];
    } else {
      f[i] = fetchF(uF0, uF1, uF2, q, i);
    }
  }
  float rho = 0.0;
  vec2 m = vec2(0.0);
  for (int i = 0; i < 9; i++) { rho += f[i]; m += f[i] * vec2(C[i]); }
  if (!(rho > 0.3 && rho < 3.0)) {
    for (int i = 0; i < 9; i++) f[i] = feq(i, 1.0, uU0);
    writeF(f);
    return;
  }
  vec2 u = m / rho;
  float un = length(u);
  if (un > 0.35) u *= 0.35 / un;
  float fe[9];
  float pxx = 0.0, pyy = 0.0, pxy = 0.0;
  for (int i = 0; i < 9; i++) {
    fe[i] = feq(i, rho, u);
    float d = f[i] - fe[i];
    vec2 c = vec2(C[i]);
    pxx += c.x * c.x * d; pyy += c.y * c.y * d; pxy += c.x * c.y * d;
  }
  float q = sqrt(2.0 * (pxx * pxx + pyy * pyy + 2.0 * pxy * pxy));
  float tau = 0.5 * (uTau0 + sqrt(uTau0 * uTau0 + 18.0 * uCs2 * q / rho));
  if (p.x == uSize.x - 1) {
    for (int i = 0; i < 9; i++) f[i] = feq(i, 1.0, u);
  } else {
    for (int i = 0; i < 9; i++) f[i] -= (f[i] - fe[i]) / tau;
    // absorbing layers near inlet, outlet and ceiling: relax the density towards the
    // reference value so pressure waves leave the tunnel instead of bouncing around
    float sp = sponge(p, uSize);
    if (sp > 0.0) {
      for (int i = 0; i < 9; i++) f[i] += sp * (feq(i, 1.0, u) - f[i]);
    }
  }
  writeF(f);
}`;

/**
 * Macroscopic fields for display and smoke advection:
 * (ux, uy, rho - 1, vorticity).
 */
export const MACRO_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uF0;
uniform sampler2D uF1;
uniform sampler2D uF2;
uniform sampler2D uMask;
uniform ivec2 uSize;
out vec4 outColor;
${LATTICE}
vec3 macro(ivec2 p) {
  p = clamp(p, ivec2(0), uSize - 1);
  if (cellId(uMask, p) > 0.5) return vec3(0.0, 0.0, 1.0);
  float f[9];
  loadF(uF0, uF1, uF2, p, f);
  float rho = 0.0; vec2 m = vec2(0.0);
  for (int i = 0; i < 9; i++) { rho += f[i]; m += f[i] * vec2(C[i]); }
  return vec3(m / rho, rho);
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 c = macro(p);
  vec3 r = macro(p + ivec2(1, 0)), l = macro(p - ivec2(1, 0));
  vec3 t = macro(p + ivec2(0, 1)), b = macro(p - ivec2(0, 1));
  float vort = 0.5 * ((r.y - l.y) - (t.x - b.x));
  outColor = vec4(c.xy, c.z - 1.0, vort);
}`;

/**
 * Momentum-exchange force on the solid parts: every link from a fluid cell
 * into a solid part transfers 2 * c_i * f_i of momentum. Output per fluid
 * cell: (Fx, Fy, part id, 1).
 */
export const FORCE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uF0;
uniform sampler2D uF1;
uniform sampler2D uF2;
uniform sampler2D uMask;
uniform ivec2 uSize;
out vec4 outColor;
${LATTICE}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  if (cellId(uMask, p) > 0.5) { outColor = vec4(0.0); return; }
  float f[9];
  loadF(uF0, uF1, uF2, p, f);
  vec2 F = vec2(0.0);
  float part = 0.0;
  for (int i = 1; i < 9; i++) {
    ivec2 q = p + C[i];
    if (q.x < 0 || q.y < 0 || q.x >= uSize.x || q.y >= uSize.y) continue;
    float qid = cellId(uMask, q);
    if (qid > 0.5 && qid < 254.5) {
      // gauge pressure: subtract the rest equilibrium so each part's force is meaningful
      F += 2.0 * vec2(C[i]) * (f[i] - W[i]);
      part = max(part, qid);
    }
  }
  outColor = vec4(F, part, 1.0);
}`;

/** Semi-Lagrangian advection of smoke streaks injected at the inlet. */
export const DYE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uDye;
uniform sampler2D uMacro;
uniform sampler2D uMask;
uniform ivec2 uSize;
uniform float uSteps;
uniform float uSpacing;
out vec4 outColor;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec2 size = vec2(uSize);
  if (texelFetch(uMask, p, 0).r > 0.001) { outColor = vec4(0.0); return; }
  if (p.x < 3) {
    float lane = mod(float(p.y), uSpacing);
    outColor = vec4(lane < 2.0 ? 1.0 : 0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec2 u = texelFetch(uMacro, p, 0).xy;
  vec2 src = (vec2(p) + 0.5 - u * uSteps) / size;
  float d = texture(uDye, src).r;
  outColor = vec4(d * 0.9995, 0.0, 0.0, 1.0);
}`;

/**
 * Final image. Modes: 0 smoke, 1 speed, 2 pressure, 3 vorticity.
 * Solid cells are coloured by part id; the moving ground is drawn as a road.
 */
export const DISPLAY_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uMacro;
uniform sampler2D uDye;
uniform sampler2D uMask;
uniform ivec2 uSize;
uniform int uMode;
uniform float uU0;
uniform vec3 uPalette[16];
uniform float uHighlight;
uniform float uTime;
uniform vec4 uView; // visible window in cells: x0, y0, x1, y1
out vec4 outColor;

vec3 turbo(float x) {
  x = clamp(x, 0.0, 1.0);
  const vec4 kr = vec4(0.13572138, 4.61539260, -42.66032258, 132.13108234);
  const vec4 kg = vec4(0.09140261, 2.19418839, 4.84296658, -14.18503333);
  const vec4 kb = vec4(0.10667330, 12.64194608, -60.58204836, 110.36276771);
  const vec2 kr2 = vec2(-152.94239396, 59.28637943);
  const vec2 kg2 = vec2(4.27729857, 2.82956604);
  const vec2 kb2 = vec2(-89.90310912, 27.34824973);
  vec4 v4 = vec4(1.0, x, x * x, x * x * x);
  vec2 v2 = v4.zw * v4.z;
  return vec3(dot(v4, kr) + dot(v2, kr2), dot(v4, kg) + dot(v2, kg2), dot(v4, kb) + dot(v2, kb2));
}
vec3 diverge(float x) {
  x = clamp(x, -1.0, 1.0);
  vec3 neg = vec3(0.16, 0.42, 0.85), mid = vec3(0.96, 0.96, 0.94), pos = vec3(0.86, 0.22, 0.18);
  return x < 0.0 ? mix(mid, neg, -x) : mix(mid, pos, x);
}
void main() {
  vec2 cell = mix(uView.xy, uView.zw, vUv);
  ivec2 p = ivec2(cell);
  vec2 uv = cell / vec2(uSize);
  float id = floor(texelFetch(uMask, p, 0).r * 255.0 + 0.5);
  if (id > 254.5) {
    float stripe = step(0.5, fract((cell.x + uTime * uU0 * 60.0) / 24.0));
    outColor = vec4(mix(vec3(0.17, 0.18, 0.2), vec3(0.24, 0.25, 0.27), stripe), 1.0);
    return;
  }
  if (id > 0.5) {
    vec3 c = uPalette[int(id) % 16];
    float glow = (abs(id - uHighlight) < 0.5) ? 0.25 + 0.2 * sin(uTime * 5.0) : 0.0;
    outColor = vec4(mix(c, vec3(1.0, 0.85, 0.3), glow), 1.0);
    return;
  }
  vec4 m = texture(uMacro, uv);
  vec3 col;
  if (uMode == 0) {
    float d = texture(uDye, uv).r;
    float speed = length(m.xy) / uU0;
    vec3 bg = mix(vec3(0.05, 0.08, 0.13), vec3(0.08, 0.14, 0.22), clamp(speed - 0.4, 0.0, 1.0));
    col = mix(bg, vec3(0.92, 0.96, 1.0), clamp(d * 1.1, 0.0, 1.0));
  } else if (uMode == 1) {
    col = turbo(length(m.xy) / (1.6 * uU0));
  } else if (uMode == 2) {
    // pressure coefficient: Cp = (p - p0) / (0.5 rho U^2), with p = rho / 3
    float cp = (m.z / 3.0) / (0.5 * uU0 * uU0);
    col = diverge(cp / 1.2);
  } else {
    col = diverge(-m.w / (0.25 * uU0));
  }
  outColor = vec4(col, 1.0);
}`;
