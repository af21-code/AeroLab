// @ts-check
import { VERT, INIT_FRAG, STEP_FRAG, MACRO_FRAG, FORCE_FRAG, DYE_FRAG, DISPLAY_FRAG } from './shaders.js';

/**
 * @typedef {Object} SolverOptions
 * @property {number} width        grid cells along the flow
 * @property {number} height       grid cells vertically
 * @property {number} u0           free-stream speed in lattice units (keep below ~0.1)
 * @property {number} viscosity    kinematic viscosity in lattice units
 * @property {number} [smagorinsky] Smagorinsky constant Cs (default 0.17)
 */

/**
 * GPU Lattice Boltzmann wind tunnel (D2Q9, BGK + Smagorinsky LES) on WebGL2.
 * All the flow lives on the GPU; the CPU only uploads the obstacle mask and
 * reads back the force field a few times per second.
 */
export class LBMSolver {
  /**
   * @param {WebGL2RenderingContext} gl
   * @param {SolverOptions} opts
   */
  constructor(gl, opts) {
    this.gl = gl;
    this.w = opts.width;
    this.h = opts.height;
    this.u0 = opts.u0;
    this.viscosity = opts.viscosity;
    this.tau0 = 3 * opts.viscosity + 0.5;
    const cs = opts.smagorinsky ?? 0.17;
    this.cs2 = cs * cs;
    this.steps = 0;

    if (!gl.getExtension('EXT_color_buffer_float')) {
      throw new Error('This browser cannot render to float textures (EXT_color_buffer_float is missing).');
    }

    this.quad = this.#makeQuad();
    this.prog = {
      init: this.#program(INIT_FRAG),
      step: this.#program(STEP_FRAG),
      macro: this.#program(MACRO_FRAG),
      force: this.#program(FORCE_FRAG),
      dye: this.#program(DYE_FRAG),
      display: this.#program(DISPLAY_FRAG),
    };

    const RGBA32F = gl.RGBA32F, RGBA16F = gl.RGBA16F;
    /** two ping-pong sets of three distribution textures */
    this.fTex = [0, 1].map(() => [0, 1, 2].map(() => this.#texture(RGBA32F, gl.FLOAT, gl.NEAREST)));
    this.fFbo = this.fTex.map((set) => this.#fbo(set));
    this.cur = 0;

    this.macroTex = this.#texture(RGBA16F, gl.HALF_FLOAT, gl.LINEAR);
    this.macroFbo = this.#fbo([this.macroTex]);
    this.forceTex = this.#texture(RGBA32F, gl.FLOAT, gl.NEAREST);
    this.forceFbo = this.#fbo([this.forceTex]);
    this.dyeTex = [0, 1].map(() => this.#texture(RGBA16F, gl.HALF_FLOAT, gl.LINEAR));
    this.dyeFbo = this.dyeTex.map((t) => this.#fbo([t]));
    this.dyeCur = 0;

    this.maskTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    /** @type {Uint8Array} */
    this.mask = new Uint8Array(this.w * this.h);
    this.setMask(this.mask);

    this.forceBuf = new Float32Array(this.w * this.h * 4);
    this.reset();
  }

  /** Restart the flow from a uniform free stream. */
  reset() {
    const gl = this.gl;
    for (const fbo of this.fFbo) {
      this.#use(this.prog.init, fbo, 3);
      gl.uniform2f(this.#loc(this.prog.init, 'uU0'), this.u0, 0);
      this.#draw();
    }
    for (const fbo of this.dyeFbo) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, this.w, this.h);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    this.steps = 0;
  }

  /**
   * Upload the obstacle mask (row 0 = bottom). Values: 0 fluid, 1..254 part ids, 255 ground.
   * @param {Uint8Array} mask
   */
  setMask(mask) {
    const gl = this.gl;
    this.mask = mask;
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, this.w, this.h, 0, gl.RED, gl.UNSIGNED_BYTE, mask);
  }

  /**
   * Advance the flow by n time steps.
   * @param {number} n
   */
  step(n) {
    const gl = this.gl;
    const p = this.prog.step;
    for (let k = 0; k < n; k++) {
      const src = this.fTex[this.cur];
      const dst = 1 - this.cur;
      this.#use(p, this.fFbo[dst], 3);
      this.#bindTex(p, 'uF0', src[0], 0);
      this.#bindTex(p, 'uF1', src[1], 1);
      this.#bindTex(p, 'uF2', src[2], 2);
      this.#bindTex(p, 'uMask', this.maskTex, 3);
      gl.uniform2f(this.#loc(p, 'uU0'), this.u0, 0);
      gl.uniform1f(this.#loc(p, 'uTau0'), this.tau0);
      gl.uniform1f(this.#loc(p, 'uCs2'), this.cs2);
      gl.uniform2i(this.#loc(p, 'uSize'), this.w, this.h);
      this.#draw();
      this.cur = dst;
    }
    this.steps += n;
  }

  /** Recompute the macroscopic fields (velocity, pressure, vorticity). */
  updateMacro() {
    const p = this.prog.macro;
    this.#use(p, this.macroFbo, 1);
    this.#bindF(p);
    this.#bindTex(p, 'uMask', this.maskTex, 3);
    this.gl.uniform2i(this.#loc(p, 'uSize'), this.w, this.h);
    this.#draw();
  }

  /**
   * Advect the smoke by the displacement of `steps` lattice steps.
   * @param {number} steps
   * @param {number} spacing distance between smoke streaks, in cells
   */
  advectDye(steps, spacing) {
    const gl = this.gl;
    const p = this.prog.dye;
    const dst = 1 - this.dyeCur;
    this.#use(p, this.dyeFbo[dst], 1);
    this.#bindTex(p, 'uDye', this.dyeTex[this.dyeCur], 0);
    this.#bindTex(p, 'uMacro', this.macroTex, 1);
    this.#bindTex(p, 'uMask', this.maskTex, 2);
    gl.uniform2i(this.#loc(p, 'uSize'), this.w, this.h);
    gl.uniform1f(this.#loc(p, 'uSteps'), steps);
    gl.uniform1f(this.#loc(p, 'uSpacing'), spacing);
    this.#draw();
    this.dyeCur = dst;
  }

  /**
   * Compute the momentum-exchange force field and read it back.
   * @returns {Float32Array} per-cell (Fx, Fy, partId, 1), row-major from the bottom row
   */
  readForces() {
    const gl = this.gl;
    const p = this.prog.force;
    this.#use(p, this.forceFbo, 1);
    this.#bindF(p);
    this.#bindTex(p, 'uMask', this.maskTex, 3);
    gl.uniform2i(this.#loc(p, 'uSize'), this.w, this.h);
    this.#draw();
    gl.readPixels(0, 0, this.w, this.h, gl.RGBA, gl.FLOAT, this.forceBuf);
    return this.forceBuf;
  }

  /**
   * Draw the current state on the canvas.
   * @param {{mode: number, palette: Float32Array, highlight: number, time: number, window: [number, number, number, number]}} view
   */
  render(view) {
    const gl = this.gl;
    const p = this.prog.display;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.useProgram(p);
    this.#bindTex(p, 'uMacro', this.macroTex, 0);
    this.#bindTex(p, 'uDye', this.dyeTex[this.dyeCur], 1);
    this.#bindTex(p, 'uMask', this.maskTex, 2);
    gl.uniform2i(this.#loc(p, 'uSize'), this.w, this.h);
    gl.uniform1i(this.#loc(p, 'uMode'), view.mode);
    gl.uniform1f(this.#loc(p, 'uU0'), this.u0);
    gl.uniform3fv(this.#loc(p, 'uPalette'), view.palette);
    gl.uniform1f(this.#loc(p, 'uHighlight'), view.highlight);
    gl.uniform1f(this.#loc(p, 'uTime'), view.time);
    gl.uniform4fv(this.#loc(p, 'uView'), view.window);
    this.#draw();
  }

  // ---------------------------------------------------------------- helpers

  /** @param {WebGLProgram} p */
  #bindF(p) {
    const src = this.fTex[this.cur];
    this.#bindTex(p, 'uF0', src[0], 0);
    this.#bindTex(p, 'uF1', src[1], 1);
    this.#bindTex(p, 'uF2', src[2], 2);
  }

  /**
   * @param {WebGLProgram} p
   * @param {WebGLFramebuffer} fbo
   * @param {number} targets
   */
  #use(p, fbo, targets) {
    const gl = this.gl;
    gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, this.w, this.h);
    const bufs = [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2].slice(0, targets);
    gl.drawBuffers(bufs);
  }

  /**
   * @param {WebGLProgram} p
   * @param {string} name
   * @param {WebGLTexture} tex
   * @param {number} unit
   */
  #bindTex(p, name, tex, unit) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(this.#loc(p, name), unit);
  }

  /** @type {Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>} */
  #locs = new Map();
  /**
   * @param {WebGLProgram} p
   * @param {string} name
   */
  #loc(p, name) {
    let m = this.#locs.get(p);
    if (!m) { m = new Map(); this.#locs.set(p, m); }
    if (!m.has(name)) m.set(name, this.gl.getUniformLocation(p, name));
    return /** @type {WebGLUniformLocation | null} */ (m.get(name));
  }

  #draw() {
    const gl = this.gl;
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  #makeQuad() {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    // one oversized triangle covering the whole viewport
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    return vao;
  }

  /** @param {string} fragSrc */
  #program(fragSrc) {
    const gl = this.gl;
    const compile = (/** @type {number} */ type, /** @type {string} */ src) => {
      const s = /** @type {WebGLShader} */ (gl.createShader(type));
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        throw new Error('Shader compile error: ' + gl.getShaderInfoLog(s));
      }
      return s;
    };
    const p = /** @type {WebGLProgram} */ (gl.createProgram());
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fragSrc));
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error('Program link error: ' + gl.getProgramInfoLog(p));
    }
    return p;
  }

  /**
   * @param {number} internal
   * @param {number} type
   * @param {number} filter
   */
  #texture(internal, type, filter) {
    const gl = this.gl;
    const t = /** @type {WebGLTexture} */ (gl.createTexture());
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, this.w, this.h, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** @param {WebGLTexture[]} textures */
  #fbo(textures) {
    const gl = this.gl;
    const fbo = /** @type {WebGLFramebuffer} */ (gl.createFramebuffer());
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    textures.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Framebuffer incomplete: ' + status);
    return fbo;
  }

  /** Reynolds number based on a reference length in cells. @param {number} lengthCells */
  reynolds(lengthCells) {
    return (this.u0 * lengthCells) / this.viscosity;
  }
}
