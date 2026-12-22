// Reaction-diffusion with five chemistries on one grid:
//   grayscott   two reagents, U + 2V -> 3V, feed F and kill k (Pearson 1993)
//   excitable   Baer-Eiswirth medium: pulses, spirals and spiral turbulence
//   cyclic      three species in a rock-paper-scissors loop (May-Leonard)
//   ginzburg    complex Ginzburg-Landau: every point is a clock coupled to its neighbours
//   separation  Cahn-Hilliard: two liquids that part like oil and water, conserving both
//
// Gray-Scott stores 1 - U rather than U, so the quiet background sits near zero where half floats
// are precise. The nine-point Laplacian is read with four bilinear taps and the centre.

import { PRELUDE, SENSE, FLOW, STROKE, FINE, strokeValues } from './gpu.js';

export const MODELS = ['grayscott', 'excitable', 'cyclic', 'ginzburg', 'separation'];

// Patterns only form near the fold where the reacting state appears, k = sqrt(F) / 2 - F. The map
// follows that curve, so feed runs left to right and distance from the fold runs bottom to top.
export function atlasAt(u, v) {
  const feed = 0.008 + 0.068 * u;
  const kill = Math.sqrt(feed) / 2 - feed - 0.0035 + v * (0.015 - 0.0085 * u);
  return { feed, kill };
}

const REACT = `${PRELUDE}${SENSE}
uniform sampler2D uState;
uniform vec3 uTap;       // bilinear offsets in cells and weight
uniform vec2 uSize;
uniform vec4 uRate[PLOTS];   // the two or three numbers of the chemistry, and diffusion
uniform bool uAtlas;
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  float s = sense(uv);
  if (s < WALL) { o = vec4(0.0); return; }
  vec4 c = texelFetch(uState, ivec2(gl_FragCoord.xy), 0), k = uRate[plotAt(uv * WORLD)];
  vec2 a0 = uTap.xy / uSize, b0 = vec2(a0.x, -a0.y);
  vec4 lap = uTap.z * (textureLod(uState, uv + a0, 0.0) + textureLod(uState, uv - a0, 0.0)
    + textureLod(uState, uv + b0, 0.0) + textureLod(uState, uv - b0, 0.0) - 4.0 * c);
  float fed = max(s, 0.0), starved = max(-s, 0.0);
#if MODEL == 0
  float F = k.x, K = k.y;
  if (uAtlas) {
    F = 0.008 + 0.068 * uv.x;
    K = 0.5 * sqrt(F) - F - 0.0035 + uv.y * (0.015 - 0.0085 * uv.x);
  }
  F += 0.014 * fed;
  K += 0.022 * starved;
  float r = (1.0 - c.x) * c.y * c.y;
  c.x += k.w * lap.x + r - F * c.x;
  c.y += 0.5 * k.w * lap.y + r - (F + K) * c.y + 0.0025 * fed;
  c = clamp(c, 0.0, 1.0);
#elif MODEL == 1
  float u = c.x, v = c.y;
  float th = (v + k.y + 0.12 * starved) / 0.84;
  float f = u < 0.3333 ? 0.0 : (u > 1.0 ? 1.0 : 1.0 - 6.75 * u * (u - 1.0) * (u - 1.0));
  const float dt = 0.028;
  c.x += dt / k.x * u * (1.0 - u) * (u - th) + 0.55 * k.w * lap.x + 0.004 * fed;
  c.y += dt * (f - v);
  c = clamp(c, 0.0, 1.2);
#elif MODEL == 2
  vec3 a = c.rgb;
  float rho = a.x + a.y + a.z;
  a += 0.12 * a * (1.0 - rho - k.x * a.gbr - starved) + 0.5 * k.w * lap.rgb + 0.0008 * fed;
  c = vec4(clamp(a, 1e-5, 1.2), 0.0);
#elif MODEL == 3
  // dA/dt = A + (1 + i b) lap A - (1 + i c) |A|^2 A
  vec2 a = c.xy, d = lap.xy;
  float m = dot(a, a);
  a += 0.1 * (a * (1.0 + 0.8 * fed - 0.9 * starved) - m * vec2(a.x - k.y * a.y, a.y + k.y * a.x)) + 0.25 * k.w * vec2(d.x - k.x * d.y, d.y + k.x * d.x);
  c = vec4(clamp(a, -1.5, 1.5), 0.0, 0.0);
#else
  // The chemical potential travels in y, one step behind, so both Laplacians share these taps.
  c.x = clamp(c.x + 0.22 * lap.y + 0.004 * s, -1.3, 1.3);
  c.y = c.x * c.x * c.x - c.x - k.w * lap.x;
#endif
  o = c;
}`;

const MOVE = `${PRELUDE}${FLOW}
uniform sampler2D uState;
uniform vec2 uSize;
out vec4 o;
void main() {
  ivec2 m = ivec2(uSize) - 1;
  vec2 q = gl_FragCoord.xy - 0.5 - flowAt(gl_FragCoord.xy / uSize) * uSize / WORLD;
  vec2 i = floor(q), f = q - i;
  ivec2 a = ivec2(i);
  o = mix(mix(texelFetch(uState, a & m, 0), texelFetch(uState, (a + ivec2(1, 0)) & m, 0), f.x),
          mix(texelFetch(uState, (a + ivec2(0, 1)) & m, 0), texelFetch(uState, (a + 1) & m, 0), f.x), f.y);
}`;

const PAINT = `${PRELUDE}${STROKE}
uniform sampler2D uState;
uniform vec2 uSize;
out vec4 o;
void main() {
  vec4 c = texelFetch(uState, ivec2(gl_FragCoord.xy), 0);
  vec2 w = gl_FragCoord.xy / uSize * WORLD;
  float m = strokeMask(w);
  float n = vnoise(w / 6.0, vec2(171.0, 86.0), uBrush.w);
#if MODEL == 0
  vec4 on = vec4(0.5, 0.25 + 0.35 * n, 0.0, 0.0);
  m *= uBrush.z > 0.5 ? 1.0 : step(0.35, n);
  vec4 off = vec4(0.0);
#elif MODEL == 1
  vec4 on = vec4(1.0, c.y * 0.2, 0.0, 0.0);
  vec4 off = vec4(0.0);
#elif MODEL == 2
  float k = floor(mod(uBrush.w * 7.0, 3.0));
  vec4 on = vec4(k == 0.0 ? 1.0 : 0.02, k == 1.0 ? 1.0 : 0.02, k == 2.0 ? 1.0 : 0.02, 0.0);
  vec4 off = vec4(0.0);
#elif MODEL == 3
  vec4 on = vec4(cos(TAU * n), sin(TAU * n), 0.0, 0.0);
  vec4 off = vec4(0.0);
#else
  vec4 on = vec4(1.0, 0.0, 0.0, 0.0), off = vec4(-1.0, 0.0, 0.0, 0.0);
#endif
  o = mix(c, uBrush.z > 0.5 ? off : on, m);
}`;

const INIT = `${PRELUDE}
uniform vec2 uSize;
uniform float uSeed, uDensity;
out vec4 o;
void main() {
  vec2 w = gl_FragCoord.xy / uSize * WORLD;
#if MODEL == 0
  vec2 g = w / 32.0, c = floor(g);
  float on = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 k = mod(c + vec2(float(i), float(j)), vec2(32.0, 16.0));
    uint h = pcg(uint(int(k.x) + int(k.y) * 64) + uint(uSeed) * 313u);
    if (rnd(h) > uDensity) continue;
    vec2 d = wrapDelta(w - (k + vec2(rnd(h), rnd(h))) * 32.0);
    if (length(d) < 5.0 + 9.0 * rnd(h)) on = 1.0;
  }
  float n = vnoise(w / 5.0, vec2(205.0, 102.0), uSeed);
  on *= step(0.3, n);
  o = vec4(0.5 * on, 0.28 * on, 0.0, 0.0);
#elif MODEL == 1
  float a = vnoise(w / 64.0, vec2(16.0, 8.0), uSeed), b = vnoise(w / 64.0, vec2(16.0, 8.0), uSeed + 3.0);
  o = vec4(step(1.0 - 0.6 * uDensity - 0.2, a), 0.6 * step(0.5, b), 0.0, 0.0);
#elif MODEL == 3
  vec2 per = vec2(64.0, 32.0);
  o = vec4(vnoise(w / 16.0, per, uSeed) - 0.5, vnoise(w / 16.0, per, uSeed + 1.0) - 0.5, 0.0, 0.0) * 1.5;
#elif MODEL == 4
  uint h = pcg(uint(int(gl_FragCoord.x) + int(gl_FragCoord.y) * 4096) + uint(uSeed) * 91u);
  o = vec4(clamp((2.0 * uDensity - 1.0) * 0.8 + 0.25 * (rnd(h) - 0.5) + 0.3 * (vnoise(w / 8.0, vec2(128.0, 64.0), uSeed) - 0.5), -1.0, 1.0), 0.0, 0.0, 0.0);
#else
  vec2 per = vec2(32.0, 16.0);
  vec3 n = vec3(vnoise(w / 32.0, per, uSeed), vnoise(w / 32.0, per, uSeed + 1.0), vnoise(w / 32.0, per, uSeed + 2.0));
  float m = max(n.x, max(n.y, n.z));
  o = vec4(step(m, n.x), step(m, n.y), step(m, n.z), 0.0) * 0.8 + 0.01;
#endif
}`;

const VIEW = `${PRELUDE}${FINE}
uniform sampler2D uState;
out vec4 o;
void main() {
  vec4 c = texelFetch(uState, ivec2(gl_FragCoord.xy), 0);
#if MODEL == 0
  // Second dye: where the reaction outruns decay, which is where the pattern is growing.
  float live = clamp(((1.0 - c.x) * c.y - 0.085) * 9.0, 0.0, 1.0);
  vec3 v = vec3(c.y * 2.5, live * 0.8, 0.0);
#elif MODEL == 1
  vec3 v = vec3(c.x * 1.05, c.y * 0.42, 0.0);
#elif MODEL == 2
  vec3 v = c.rgb * 0.95;
#elif MODEL == 3
  // One dye for each third of the cycle.
  vec3 v = max(vec3(c.x, -0.5 * c.x + 0.866 * c.y, -0.5 * c.x - 0.866 * c.y), 0.0) * vec3(1.05, 0.8, 0.8);
#else
  vec3 v = vec3(smoothstep(-0.7, 0.7, c.x), 0.6 * smoothstep(0.55, 0.0, abs(c.x)), 0.0);
#endif
#if MODEL == 2 || MODEL == 3
  v = fine(v);
#endif
  o = vec4(v, 1.0);
}`;

export class Reaction {
  constructor(gpu) {
    this.gpu = gpu;
    this.cache = new Map();
    this.move = gpu.program(MOVE);
    this.rule = this.plots = null;
    this.tick = 0;
    this.resize(1024);
  }

  *ahead() { for (let m = 0; m < MODELS.length; m++) for (const [name, src] of [['react', REACT], ['view', VIEW], ['init', INIT]]) yield () => this.prog(name, src, m); }

  prog(name, src, model = this.model) {
    const key = name + model;
    let v = this.cache.get(key);
    if (!v) this.cache.set(key, (v = this.gpu.program(src, { defines: { MODEL: model, ...(name === 'plots' ? { PLOTS: this.plots.length } : {}) } })));
    return v;
  }

  resize(w) {
    if (this.w === w) return false;
    this.w = w; this.h = w / 2;
    this.size = [this.w, this.h];
    this.gpu.free(this.state, this.view);
    this.state = this.view = null;
    if (this.rule) this.setRule(this.rule);
    return true;
  }

  // Returns true when the chemistry changed and the old field no longer means anything.
  setRule(rule) {
    this.rule = rule;
    const model = MODELS.indexOf(rule.model);
    if (model === this.model && this.state) return false;
    this.model = model;
    this.gpu.free(this.state, this.view);
    this.view = this.gpu.target(this.w, this.h, model === 2 || model === 3 ? 'rg11b10f' : 'rg16f', { linear: true });
    // The two liquids need exact bookkeeping, or one of them slowly rounds away.
    const format = model === 2 ? 'rgba16f' : model === 4 && this.gpu.floatLinear ? 'rg32f' : 'rg16f';
    this.state = this.gpu.pair(this.w, this.h, format, { linear: true });
    return true;
  }

  // rules: one per plot, all with the same chemistry.
  setPlots(rules) { this.plots = rules; }

  // The chemistry's own numbers and diffusion, as the shader wants them.
  rates(r) {
    return { grayscott: [r.feed, r.kill, 0], excitable: [r.epsilon, r.threshold, 0], cyclic: [r.dominance, 0, 0], ginzburg: [r.disperse, r.twist, 0], separation: [0, 0, 0] }[r.model].concat(r.scale);
  }

  step(env) {
    const r = this.rule, g = this.gpu;
    if (env.moving) g.step(this.move, this.state, { uState: this.state.read, uSize: this.size, uFlow: env.flow, uMoving: true });
    // Tap offsets that reproduce the 0.2 / 0.05 stencil, stretched along x or y by the grain.
    const gx = 0.15 + 0.1 * r.grain, gy = 0.15 - 0.1 * r.grain, weight = (gx * gy) / 0.05;
    const vals = {
      uState: this.state.read, uTap: [gx / weight, gy / weight, weight], uSize: this.size,
      uSense: env.senses[2], uAware: env.aware.reaction, uRate: (this.plots || [r]).flatMap((p) => this.rates(p)), uAtlas: !!r.atlas,
    };
    const prog = this.prog(this.plots ? 'plots' : 'react', REACT);
    g.step(prog, this.state, vals);
    // From here on only the source changes.
    for (let i = 1; i < env.iterations; i++) g.step(prog, this.state, { uState: this.state.read });
    this.tick++;
  }

  get moment() { return [this.state.read]; }
  recall() {}

  resolve() { this.gpu.pass(this.prog('view', VIEW), this.view, { uState: this.state.read, uRound: this.gpu.truncates ? 0 : 0.5 }); }

  brush(batch) {
    this.gpu.step(this.prog('paint', PAINT), this.state, { uState: this.state.read, uSize: this.size, ...strokeValues(batch) });
  }

  reset(random) {
    this.gpu.pass(this.prog('init', INIT), this.state.read, {
      uSize: this.size, uSeed: Math.floor(random() * 60000), uDensity: this.rule.cover ?? 0.3,
    });
  }

  clear() { this.gpu.clear(this.state.read); }
}
