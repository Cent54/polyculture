// Thin WebGL2 layer: float textures, ping-pong pairs, reflected uniforms, GPU timers.
// Everything the simulations do is expressed as "run this fragment program into that target".

export class EngineError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const FORMATS = {
  r8: ['R8', 'RED', 'UNSIGNED_BYTE'],
  rgba8: ['RGBA8', 'RGBA', 'UNSIGNED_BYTE'],
  r16f: ['R16F', 'RED', 'HALF_FLOAT'],
  rg16f: ['RG16F', 'RG', 'HALF_FLOAT'],
  r32f: ['R32F', 'RED', 'FLOAT'],
  r32ui: ['R32UI', 'RED_INTEGER', 'UNSIGNED_INT'],
  rg11b10f: ['R11F_G11F_B10F', 'RGB', 'HALF_FLOAT'],
  rgba16f: ['RGBA16F', 'RGBA', 'HALF_FLOAT'],
  rg32f: ['RG32F', 'RG', 'FLOAT'],
  rgba32f: ['RGBA32F', 'RGBA', 'FLOAT'],
};

const QUAD = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// Shared by every program. The world is a torus of 1024 x 512 units whatever the grid resolution.
export const PRELUDE = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
precision highp usampler2D;
const vec2 WORLD = vec2(1024.0, 512.0);
const float PI = 3.141592653589793;
const float TAU = 6.283185307179586;

vec2 wrapDelta(vec2 d) { return d - WORLD * floor(d / WORLD + 0.5); }
vec2 wrapPos(vec2 p) { return p - WORLD * floor(p / WORLD); }

// Breeding splits the dish into a 4 x 2 grid of plots, each with its own numbers in every rule.
#ifndef PLOTS
#define PLOTS 1
#endif
#if PLOTS > 1
int plotAt(vec2 p) {
  ivec2 q = ivec2(p / WORLD * vec2(4.0, 2.0)) & ivec2(3, 1);
  return q.x + 4 * (1 - q.y);
}
#else
#define plotAt(p) 0
#endif

uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
float rnd(inout uint s) { s = pcg(s); return float(s >> 8u) * (1.0 / 16777216.0); }

float hash21(vec2 p) {
  uint h = pcg(uint(int(p.x)) + pcg(uint(int(p.y)) + 7919u));
  return float(h >> 8u) * (1.0 / 16777216.0);
}
// Value noise that tiles over "period" lattice cells.
float vnoise(vec2 p, vec2 period, float seed) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  vec2 a = mod(i, period), b = mod(i + 1.0, period);
  vec2 s = vec2(seed * 131.0, seed * 57.0);
  return mix(mix(hash21(a + s), hash21(vec2(b.x, a.y) + s), f.x),
             mix(hash21(vec2(a.x, b.y) + s), hash21(b + s), f.x), f.y);
}
`;

// What each organism is told about its surroundings: one number per place, from World.sense().
// Walls are far below anything else the number can reach.
export const SENSE = `
uniform sampler2D uSense;
uniform bool uAware;
const float WALL = -8.0;
float sense(vec2 uv) { return uAware ? textureLod(uSense, uv, 0.0).r : 0.0; }
`;

// Movement of the medium, in world units per step: hands, currents and fixtures together.
export const FLOW = `
uniform sampler2D uFlow;
uniform bool uMoving;
vec2 flowAt(vec2 uv) { return uMoving ? textureLod(uFlow, uv, 0.0).xy : vec2(0.0); }
`;

// The brush strokes of this frame: capsules on the torus, up to eight at once when mirrored.
export const STROKES = 8;
export const STROKE = `
uniform vec4 uStroke[${STROKES}];   // ax, ay, bx, by
uniform int uStrokes;
uniform vec4 uBrush;    // radius, amount, erase, seed
float strokeMask(vec2 p) {
  float m = 0.0;
  for (int i = 0; i < uStrokes; i++) {
    vec2 pa = wrapDelta(p - uStroke[i].xy), ba = wrapDelta(uStroke[i].zw - uStroke[i].xy);
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0);
    m = max(m, 1.0 - smoothstep(0.72, 1.0, length(pa - ba * h) / uBrush.x));
  }
  return m;
}
`;
const NO_STROKE = { uStroke: new Float32Array(4 * STROKES), uStrokes: 0, uBrush: [0, 0, 0, 0] };
export const strokeValues = (batch) => (batch
  ? { uStroke: batch.lines, uStrokes: batch.count, uBrush: [batch.radius, 1, batch.erase ? 1 : 0, batch.id % 997] }
  : NO_STROKE);

// For three-channel pictures in 32 bits per pixel: noise as wide as one step of the 11-bit floats,
// so smooth shading never turns into steps. Direct3D cuts bits off, others round.
export const FINE = `
uniform float uRound;
vec3 fine(vec3 v) {
  uint s = pcg(uint(int(gl_FragCoord.x) + int(gl_FragCoord.y) * 4096));
  vec3 n = vec3(rnd(s), rnd(s), rnd(s)) - uRound;
  return max(v + n * exp2(floor(log2(max(v, vec3(1e-6))))) * vec3(1.0 / 64.0, 1.0 / 64.0, 1.0 / 32.0), 0.0);
}
`;

// Puts exactly one pixel per agent. Direct3D has no sized points, so browsers imitate them with a
// geometry shader; on chips where that is slow, a triangle that covers one pixel centre is faster.
export const SCATTER = `
#if TRIANGLES
#define AGENT (gl_VertexID / 3)
void put(vec2 at, vec2 size) {
  int k = gl_VertexID % 3;
  gl_Position = vec4((floor(at) + vec2(k == 1 ? 1.5 : 0.0, k == 2 ? 1.5 : 0.0)) / size * 2.0 - 1.0, 0.0, 1.0);
}
#else
#define AGENT gl_VertexID
void put(vec2 at, vec2 size) { gl_Position = vec4((floor(at) + 0.5) / size * 2.0 - 1.0, 0.0, 1.0); gl_PointSize = 1.0; }
#endif
void hide() { gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
#if !TRIANGLES
  gl_PointSize = 1.0;
#endif
}
`;

export class GPU {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false,
      powerPreference: 'high-performance', preserveDrawingBuffer: false,
    });
    if (!gl) throw new EngineError('webgl2', 'This browser did not provide a WebGL2 context.');
    if (!gl.getExtension('EXT_color_buffer_float')) {
      throw new EngineError('float', 'This GPU cannot render to floating-point textures.');
    }
    this.gl = gl;
    this.floatLinear = !!gl.getExtension('OES_texture_float_linear');
    gl.getExtension('EXT_float_blend');
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    this.timerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    // What is bound right now, so nothing is set twice: a frame is hundreds of calls otherwise.
    this.units = { [gl.TEXTURE_2D]: [], [gl.TEXTURE_2D_ARRAY]: [] };
    this.unit = this.current = this.bound = null;
    this.port = [0, 0];
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.screen = { fbo: null, w: canvas.width, h: canvas.height };
    this.outputs = Math.min(gl.getParameter(gl.MAX_DRAW_BUFFERS), gl.getParameter(gl.MAX_COLOR_ATTACHMENTS));
    this.truncates = this.probeRounding();
    this.timers = new Map();
    this.timing = false;
    this.passes = 0;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    this.renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    this.triangles = /Direct3D/.test(this.renderer) && !/NVIDIA/.test(this.renderer) ? 1 : 0;
  }

  // Direct3D cuts the extra bits off when writing half floats; other drivers round to nearest.
  // Long chains of passes lose a little brightness every time, so callers can compensate.
  probeRounding() {
    const gl = this.gl;
    const t = this.target(1, 1, 'r16f', { data: new Uint16Array([0]) });
    const p = this.program(`#version 300 es
      precision highp float; uniform float uV; out vec4 o; void main() { o = vec4(uV); }`);
    this.pass(p, t, { uV: 1 + 0.9 / 1024 });
    const px = new Float32Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, px);
    this.free(t);
    return px[0] < 1.0005;
  }

  // ---- programs -----------------------------------------------------------

  program(fragment, { vertex = QUAD, defines = {} } = {}) {
    const gl = this.gl;
    if (vertex.includes('TRIANGLES')) defines = { ...defines, TRIANGLES: this.triangles };
    const head = Object.entries(defines).map(([k, v]) => `#define ${k} ${v}\n`).join('');
    const inject = (src) => src.replace(/^(#version[^\n]*\n)/, `$1${head}`);
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const p = gl.createProgram();
    const vs = compile(gl.VERTEX_SHADER, inject(vertex));
    const fs = compile(gl.FRAGMENT_SHADER, inject(fragment));
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    // Status is only checked on first use, so the driver can compile everything in parallel.
    return { p, vs, fs, uniforms: null, source: fragment };
  }

  // Has the driver finished building it? Where it cannot say, assume not.
  built(prog) {
    return !!prog.uniforms || (!!this.parallel && this.gl.getProgramParameter(prog.p, this.parallel.COMPLETION_STATUS_KHR));
  }

  finish(prog) {
    const gl = this.gl;
    if (!gl.getProgramParameter(prog.p, gl.LINK_STATUS)) {
      const log = gl.getShaderInfoLog(prog.vs) || gl.getShaderInfoLog(prog.fs) || gl.getProgramInfoLog(prog.p);
      if (gl.isContextLost()) throw new EngineError('lost', 'The graphics context was lost.');
      throw new EngineError('shader', `Shader failed to build: ${log}`);
    }
    const map = new Map();
    const n = gl.getProgramParameter(prog.p, gl.ACTIVE_UNIFORMS);
    let unit = 0;
    gl.useProgram(prog.p);
    this.current = prog.p;
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(prog.p, i);
      const name = info.name.replace(/\[0\]$/, '');
      const loc = gl.getUniformLocation(prog.p, info.name);
      const u = { loc, type: info.type, size: info.size, unit: -1, was: null };
      if ([gl.SAMPLER_2D, gl.SAMPLER_2D_ARRAY, gl.UNSIGNED_INT_SAMPLER_2D].includes(info.type)) {
        u.unit = unit++;
        gl.uniform1i(loc, u.unit);
      }
      map.set(name, u);
    }
    prog.uniforms = map;
    gl.detachShader(prog.p, prog.vs);
    gl.detachShader(prog.p, prog.fs);
    gl.deleteShader(prog.vs);
    gl.deleteShader(prog.fs);
  }

  // Is this the value the uniform already holds? Remembers it if not.
  held(u, v) {
    if (typeof v !== 'object') {
      if (u.was === v) return true;
      u.was = v;
      return false;
    }
    const n = v.length, was = u.was;
    if (!was || was.length !== n) { u.was = Float64Array.from(v); return false; }
    let i = 0;
    while (i < n && was[i] === v[i]) i++;
    if (i === n) return true;
    for (; i < n; i++) was[i] = v[i];
    return false;
  }

  texture(kind, unit, tex) {
    const gl = this.gl;
    if (this.units[kind][unit] === tex) return;
    if (this.unit !== unit) { gl.activeTexture(gl.TEXTURE0 + unit); this.unit = unit; }
    gl.bindTexture(kind, tex);
    this.units[kind][unit] = tex;
  }

  // Bind to unit 0 for a call that works on "the bound texture".
  hold(kind, tex) {
    const gl = this.gl;
    if (this.unit !== 0) { gl.activeTexture(gl.TEXTURE0); this.unit = 0; }
    gl.bindTexture(kind, tex);
    this.units[kind][0] = tex;
  }

  frame(fbo) {
    if (this.bound === fbo) return;
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, fbo);
    this.bound = fbo;
  }

  use(prog, values) {
    const gl = this.gl;
    if (!prog.uniforms) this.finish(prog);
    if (this.current !== prog.p) { gl.useProgram(prog.p); this.current = prog.p; }
    for (const name in values) {
      const u = prog.uniforms.get(name);
      if (!u) continue; // optimised out by the compiler
      const v = values[name];
      if (u.unit >= 0) { this.texture(u.type === gl.SAMPLER_2D_ARRAY ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, u.unit, v.tex); continue; }
      if (this.held(u, v)) continue;
      switch (u.type) {
        case gl.FLOAT: u.size > 1 ? gl.uniform1fv(u.loc, v) : gl.uniform1f(u.loc, v); break;
        case gl.INT: gl.uniform1i(u.loc, v); break;
        case gl.UNSIGNED_INT: gl.uniform1ui(u.loc, v); break;
        case gl.BOOL: gl.uniform1i(u.loc, v ? 1 : 0); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
        case gl.INT_VEC2: gl.uniform2iv(u.loc, v); break;
        case gl.INT_VEC4: gl.uniform4iv(u.loc, v); break;
        case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, v); break;
        default: throw new EngineError('uniform', `Unhandled uniform type for ${name}`);
      }
    }
  }

  // ---- textures -----------------------------------------------------------

  target(w, h, format, { linear = false, mips = false, data = null, blank = true } = {}) {
    const gl = this.gl;
    const [internal, fmt, type] = FORMATS[format];
    const tex = gl.createTexture();
    this.hold(gl.TEXTURE_2D, tex);
    const levels = mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
    gl.texStorage2D(gl.TEXTURE_2D, levels, gl[internal], w, h);
    if (data) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl[fmt], gl[type], data);
    const f = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    const fbo = gl.createFramebuffer();
    this.frame(fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const t = { tex, fbo, w, h, levels, format, fmt: gl[fmt], type: gl[type] };
    if (!data && blank) this.clear(t, 0, 0, 0, 0);
    return t;
  }

  pair(w, h, format, options) {
    const pair = {
      read: this.target(w, h, format, options),
      write: this.target(w, h, format, options),
      w, h,
      swap() { const t = pair.read; pair.read = pair.write; pair.write = t; },
    };
    return pair;
  }

  // An array texture whose layers are all written by one pass, one shader output each.
  stack(w, h, layers, format, { linear = false } = {}) {
    const gl = this.gl;
    const tex = gl.createTexture();
    this.hold(gl.TEXTURE_2D_ARRAY, tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl[FORMATS[format][0]], w, h, layers);
    const f = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
    const fbo = gl.createFramebuffer(), slots = [];
    this.frame(fbo);
    for (let i = 0; i < layers; i++) {
      slots.push(gl.COLOR_ATTACHMENT0 + i);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, tex, 0, i);
    }
    gl.drawBuffers(slots);
    const t = { tex, fbo, w, h, layers };
    this.clear(t);
    return t;
  }

  // One pass into several existing targets of the same size, whatever their formats. A stack
  // stands for all of its layers.
  multi(...targets) {
    const gl = this.gl;
    const fbo = gl.createFramebuffer();
    this.frame(fbo);
    const slots = [];
    for (const t of targets) {
      for (let layer = 0; layer < (t.layers || 1); layer++) {
        const at = gl.COLOR_ATTACHMENT0 + slots.length;
        if (t.layers) gl.framebufferTextureLayer(gl.FRAMEBUFFER, at, t.tex, 0, layer);
        else gl.framebufferTexture2D(gl.FRAMEBUFFER, at, gl.TEXTURE_2D, t.tex, 0);
        slots.push(at);
      }
    }
    gl.drawBuffers(slots);
    return { fbo, w: targets[0].w, h: targets[0].h };
  }

  // Exact copy between targets of one size and format.
  copy(from, to) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.fbo);
    gl.blitFramebuffer(0, 0, from.w, from.h, 0, 0, to.w, to.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    this.bound = undefined;
  }

  upload(t, data, w = t.w, h = t.h) {
    const gl = this.gl;
    this.hold(gl.TEXTURE_2D, t.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, t.fmt, t.type, data);
  }

  mips(t) {
    const gl = this.gl;
    this.hold(gl.TEXTURE_2D, t.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  free(...items) {
    const gl = this.gl;
    for (const t of items) {
      if (!t) continue;
      if (t.read) { this.free(t.read, t.write); continue; }
      if (t.fbo) gl.deleteFramebuffer(t.fbo);
      if (t.tex) gl.deleteTexture(t.tex);
      for (const set of Object.values(this.units)) set.forEach((tex, i) => { if (tex === t.tex) set[i] = null; });
    }
    this.bound = undefined;
  }

  // ---- drawing ------------------------------------------------------------

  bind(target, w = target.w, h = target.h) {
    this.frame(target.fbo);
    if (this.port[0] !== w || this.port[1] !== h) { this.gl.viewport(0, 0, w, h); this.port = [w, h]; }
  }

  clear(target, r = 0, g = 0, b = 0, a = 0) {
    const gl = this.gl;
    this.frame(target.fbo);
    if (target.format === 'r32ui') { gl.clearBufferuiv(gl.COLOR, 0, [0, 0, 0, 0]); return; }
    gl.clearColor(r, g, b, a);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  pass(prog, target, values, w, h) {
    const gl = this.gl;
    this.use(prog, values);
    this.bind(target, w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.passes++;
  }

  // Runs into pair.write, then swaps so the result is pair.read.
  step(prog, pair, values) {
    this.pass(prog, pair.write, values);
    pair.swap();
  }

  // One pixel per agent. The vertex shader includes SCATTER.
  scatter(prog, target, count, values, { additive = false } = {}) {
    const gl = this.gl;
    this.use(prog, values);
    this.bind(target);
    if (additive) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); }
    if (this.triangles) gl.drawArrays(gl.TRIANGLES, 0, count * 3); else gl.drawArrays(gl.POINTS, 0, count);
    if (additive) gl.disable(gl.BLEND);
    this.passes++;
  }

  // One triangle per agent, keeping the larger value where they overlap.
  shapes(prog, target, count, values) {
    const gl = this.gl;
    this.use(prog, values);
    this.bind(target);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.drawArrays(gl.TRIANGLES, 0, count * 3);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    this.passes++;
  }

  // ---- timing: results arrive a few frames late and never stall the pipeline ----

  time(name, fn) {
    const ext = this.timerExt, gl = this.gl;
    if (!ext || !this.timing) return fn();
    let t = this.timers.get(name);
    if (!t) this.timers.set(name, (t = { ms: 0, pending: [], seen: false }));
    if (t.pending.length > 2) return fn();
    const q = gl.createQuery();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    try { return fn(); } finally {
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      t.pending.push(q);
    }
  }

  pollTimers() {
    const ext = this.timerExt, gl = this.gl;
    if (!ext) return;
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
    for (const t of this.timers.values()) {
      while (t.pending.length && gl.getQueryParameter(t.pending[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = t.pending.shift();
        const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
        gl.deleteQuery(q);
        if (disjoint) continue;
        t.ms = t.seen ? t.ms * 0.7 + ms * 0.3 : ms;
        t.seen = true;
      }
    }
  }
}
