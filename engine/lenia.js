// Lenia: continuous cellular automata, up to 3 channels and 16 kernels, convolved by FFT.
//
// Two update laws share the same kernels:
//   growth  A += dt * G(K * A), clipped to 0..1 (Chan 2019). Creatures can die or run away.
//   flow    mass is carried up the gradient of G(K * A) by reintegration tracking
//           (Plantec et al. 2022). Nothing is created or lost, so random rules stay alive.

import { PRELUDE, SENSE, FLOW, STROKE, FINE, strokeValues } from './gpu.js';
import { FFT } from './fft.js';
import { ORBIUM } from './rules.js';

const CREATURES = { orbium: ORBIUM };

const KERNEL = `${PRELUDE}
uniform vec4 uShape[4];  // radius in cells, type, ring count, enabled
uniform vec3 uB[4];      // ring heights
uniform vec3 uA[4];      // gaussian ring centres
uniform vec3 uW[4];      // gaussian ring widths
uniform vec2 uSize;
out vec4 o;
float kern(int i, float d) {
  if (uShape[i].w < 0.5) return 0.0;
  float r = d / uShape[i].x;
  if (uShape[i].y < 0.5) {
    if (r >= 1.0) return 0.0;
    float br = r * uShape[i].z;
    int n = int(br);
    float x = br - float(n);
    float h = n == 0 ? uB[i].x : (n == 1 ? uB[i].y : uB[i].z);
    return h * exp(4.0 - 1.0 / max(x * (1.0 - x), 1e-3));
  }
  if (r > 1.6) return 0.0;
  vec3 z = (vec3(r) - uA[i]);
  return dot(uB[i], exp(-z * z / uW[i])) / (1.0 + exp(10.0 * (r - 1.0)));
}
void main() {
  vec2 p = floor(gl_FragCoord.xy);
  float d = length(min(p, uSize - p));
  o = vec4(kern(0, d), kern(1, d), kern(2, d), kern(3, d));
}`;

// Splits the packed spectrum back into per-channel spectra (Hermitian symmetry), multiplies by
// four real kernel spectra and re-packs, so the inverse transform yields four potentials at once.
// The spectrum comes folded along y (see fft.js), and so does the result.
const MULTIPLY = (L) => `${PRELUDE}
uniform highp sampler2DArray uF;
uniform sampler2D uK;
uniform ivec4 uFrom;
uniform ivec2 uMask, uFold;   // grid size - 1; rows per layer - 1 and its bit count
${Array.from({ length: L }, (_, i) => `layout(location = ${i}) out vec4 o${i};`).join('\n')}
vec4 one(ivec2 p) {
  ivec2 q = (-p) & uMask;
  vec4 a = texelFetch(uF, ivec3(p.x, p.y & uFold.x, p.y >> uFold.y), 0);
  vec4 b = texelFetch(uF, ivec3(q.x, q.y & uFold.x, q.y >> uFold.y), 0) * vec4(1.0, -1.0, 1.0, -1.0);
  vec4 even = 0.5 * (a + b), odd = 0.5 * (a - b);
  vec2 ch[4];
  ch[0] = even.xy; ch[1] = vec2(odd.y, -odd.x);
  ch[2] = even.zw; ch[3] = vec2(odd.w, -odd.z);
  vec4 k = texelFetch(uK, p, 0);
  vec2 s0 = ch[uFrom.x] * k.x, s1 = ch[uFrom.y] * k.y;
  vec2 s2 = ch[uFrom.z] * k.z, s3 = ch[uFrom.w] * k.w;
  return vec4(s0.x - s1.y, s0.y + s1.x, s2.x - s3.y, s2.y + s3.x);
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ${Array.from({ length: L }, (_, i) => `o${i} = one(p + ivec2(0, ${i} << uFold.y));`).join('\n  ')}
}`;

// The zero frequency is the kernel's sum, so dividing by it normalises the kernel. Unused slots
// must stay exactly zero: their rounding noise would leak into the kernel packed beside them.
const NORMALISE = `${PRELUDE}
uniform highp sampler2DArray uK;
uniform vec4 uUsed;
uniform ivec2 uFold;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 sum = texelFetch(uK, ivec3(0), 0);
  o = texelFetch(uK, ivec3(p.x, p.y & uFold.x, p.y >> uFold.y), 0) / max(sum, vec4(1e-6)) * uUsed;
}`;

// Potentials arrive folded along x.
const FOLDED = `
uniform ivec2 uFoldX;   // columns per layer - 1, and its bit count
vec4 unfold(highp sampler2DArray t, ivec2 p) { return texelFetch(t, ivec3(p.x & uFoldX.x, p.y, p.x >> uFoldX.y), 0); }
`;
const GROWTH_FN = `${FOLDED}
uniform highp sampler2DArray uU0, uU1, uU2, uU3;
uniform vec4 uMu[GROUPS * PLOTS];
uniform vec4 uSig[GROUPS * PLOTS];
uniform vec4 uInto[KERNELS * PLOTS];   // weight of each kernel into each channel
vec4 bell(vec4 u, vec4 m, vec4 s) { vec4 z = (u - m) / s; return 2.0 * exp(-0.5 * z * z) - 1.0; }
vec4 growth(ivec2 p, int plot) {
  vec4 G = vec4(0.0), g;
  int a = plot * GROUPS, b = plot * KERNELS;
  g = bell(unfold(uU0, p), uMu[a], uSig[a]);
  G += uInto[b] * g.x + uInto[b + 1] * g.y + uInto[b + 2] * g.z + uInto[b + 3] * g.w;
${[1, 2, 3].map((n) => `#if GROUPS > ${n}
  g = bell(unfold(uU${n}, p), uMu[a + ${n}], uSig[a + ${n}]);
  G += uInto[b + ${4 * n}] * g.x + uInto[b + ${4 * n + 1}] * g.y + uInto[b + ${4 * n + 2}] * g.z + uInto[b + ${4 * n + 3}] * g.w;
#endif`).join('\n')}
  return G;
}
`;

const BILERP = `
vec4 bilerp(sampler2D t, vec2 cell) {
  ivec2 s = textureSize(t, 0) - 1;
  vec2 q = cell - 0.5, i = floor(q), f = q - i;
  ivec2 a = ivec2(i);
  return mix(mix(texelFetch(t, a & s, 0), texelFetch(t, (a + ivec2(1, 0)) & s, 0), f.x),
             mix(texelFetch(t, (a + ivec2(0, 1)) & s, 0), texelFetch(t, (a + 1) & s, 0), f.x), f.y);
}
`;

const GROW = `${PRELUDE}${FLOW}${SENSE}${GROWTH_FN}${BILERP}
uniform sampler2D uState;
uniform vec2 uSize;
uniform float uDt;
uniform vec4 uChan;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec2 uv = gl_FragCoord.xy / uSize, f = flowAt(uv);
  vec4 A = dot(f, f) > 1e-6 ? bilerp(uState, gl_FragCoord.xy - f * uSize / WORLD) : texelFetch(uState, p, 0);
  float s = sense(uv);
  o = s < WALL ? vec4(0.0) : clamp(A + uDt * (growth(p, plotAt(uv * WORLD)) + s), 0.0, 1.0) * uChan;
}`;

// Channel 3 (or 1, for single-channel rules) carries total mass so the next pass reads one texture.
const AFFINITY = `${PRELUDE}${SENSE}${GROWTH_FN}
uniform sampler2D uState;
uniform vec2 uSize;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec2 uv = gl_FragCoord.xy / uSize;
  vec4 a = texelFetch(uState, p, 0);
  vec4 u = growth(p, plotAt(uv * WORLD)) + max(1.5 * sense(uv), -8.0);
#if CHANNELS > 1
  o = vec4(u.rgb, a.r + a.g + a.b);
#else
  o = vec4(u.r, a.r, 0.0, 0.0);
#endif
}`;

const PUSH = `${PRELUDE}${FLOW}
uniform sampler2D uAff;
uniform vec2 uSize;
uniform float uDt, uCrowd, uReach;
#if CHANNELS > 1
#define MASS a
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
#else
#define MASS g
out vec4 o0;
#endif
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), s = ivec2(uSize) - 1;
  vec4 gx = vec4(0.0), gy = vec4(0.0);
  float mx = 0.0, my = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    if (i == 0 && j == 0) continue;
    ivec2 q = (p + ivec2(i, j)) & s;
    vec4 u = texelFetch(uAff, q, 0);
    float m = u.MASS;
    float wx = float(i) * (j == 0 ? 2.0 : 1.0), wy = float(j) * (i == 0 ? 2.0 : 1.0);
    gx += u * wx; gy += u * wy;
    mx += m * wx; my += m * wy;
  }
  float mass = texelFetch(uAff, p, 0).MASS;
  // Nothing here to carry: a flow this large lands nowhere, so nobody asks.
  if (mass < 1e-7) {
    o0 = vec4(99.0);
#if CHANNELS > 1
    o1 = vec4(99.0);
#endif
    return;
  }
  float al = clamp(mass / uCrowd, 0.0, 1.0);
  al *= al;
  vec2 crowd = vec2(mx, my) * al;
  vec2 hand = flowAt(gl_FragCoord.xy / uSize) * uSize / WORLD;
  vec2 f0 = (vec2(gx.r, gy.r) * (1.0 - al) - crowd) * uDt + hand;
#if CHANNELS > 1
  vec2 f1 = (vec2(gx.g, gy.g) * (1.0 - al) - crowd) * uDt + hand;
  vec2 f2 = (vec2(gx.b, gy.b) * (1.0 - al) - crowd) * uDt + hand;
  o0 = clamp(vec4(f0, f1), -uReach, uReach);
  o1 = clamp(vec4(f2, 0.0, 0.0), -uReach, uReach);
#else
  o0 = vec4(clamp(f0, -uReach, uReach), 0.0, 0.0);
#endif
}`;

// Reintegration tracking: every neighbour is a small square of mass that has moved by its own
// flow; this cell collects the part of each square that lands on it.
const CARRY = `${PRELUDE}
uniform sampler2D uState, uF0, uF1;
uniform vec2 uSize;
uniform vec4 uChan;
uniform float uSpread;
out vec4 o;
float area(vec2 d) {
  vec2 a = clamp(0.5 - abs(d) + uSpread, 0.0, min(1.0, 2.0 * uSpread));
  return a.x * a.y;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), s = ivec2(uSize) - 1;
  vec4 sum = vec4(0.0);
  for (int j = -DD; j <= DD; j++) for (int i = -DD; i <= DD; i++) {
    ivec2 q = (p + ivec2(i, j)) & s;
    vec2 off = vec2(float(i), float(j));
    vec4 f = texelFetch(uF0, q, 0);
    // The state is the costliest read, and most of the outer ring sends nothing here.
#if CHANNELS > 1
    vec3 w = vec3(area(off + f.xy), area(off + f.zw), area(off + texelFetch(uF1, q, 0).xy));
    if (w.x + w.y + w.z == 0.0) continue;
    sum.rgb += w * texelFetch(uState, q, 0).rgb;
#else
    float w = area(off + f.xy);
    if (w == 0.0) continue;
    sum.r += w * texelFetch(uState, q, 0).r;
#endif
  }
  o = max(sum / (4.0 * uSpread * uSpread), 0.0) * uChan;
}`;

const SEED = `${PRELUDE}${STROKE}
uniform sampler2D uState;
uniform vec2 uSize;
uniform vec4 uChan;
uniform float uPeak;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 A = texelFetch(uState, p, 0);
  float m = strokeMask(gl_FragCoord.xy / uSize * WORLD);
  if (uBrush.z > 0.5) { o = A * (1.0 - m * uBrush.y); return; }
  uint s = pcg(uint(p.x + p.y * 4096) + uint(uBrush.w) * 9781u);
  vec4 n = vec4(rnd(s), rnd(s), rnd(s), 0.0);
  o = mix(A, max(A, n * uPeak * uChan), step(0.01, m) * uBrush.y);
}`;

const INIT = `${PRELUDE}
uniform vec2 uSize;
uniform vec4 uChan;
uniform float uSeed, uDensity, uPatch, uPeak;
out vec4 o;
void main() {
  vec2 p = gl_FragCoord.xy;
  uint s = pcg(uint(int(p.x) + int(p.y) * 4096) + uint(uSeed) * 7717u);
  vec4 n = vec4(rnd(s), rnd(s), rnd(s), 0.0);
  float keep = 0.0;
  vec2 cells = max(floor(uSize / (uPatch * 2.4)), vec2(1.0));
  vec2 cs = uSize / cells, c = floor(p / cs);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 k = mod(c + vec2(float(i), float(j)), cells);
    uint h = pcg(uint(int(k.x) + int(k.y) * 512) + uint(uSeed) * 1013u);
    if (rnd(h) > uDensity) continue;
    vec2 at = (k + 0.25 + 0.5 * vec2(rnd(h), rnd(h))) * cs;
    vec2 d = p - at;
    d -= uSize * floor(d / uSize + 0.5);
    float r = uPatch * (0.6 + 0.6 * rnd(h));
    if (length(d) < r) keep = 1.0;
  }
  o = n * keep * uPeak * uChan;
}`;

const STAMP = `${PRELUDE}
uniform sampler2D uState, uStamp;
uniform vec2 uSize;
uniform vec4 uAt;  // world x, y, angle, scale (stamp cells per world unit)
out vec4 o;
void main() {
  vec4 A = texelFetch(uState, ivec2(gl_FragCoord.xy), 0);
  vec2 d = wrapDelta(gl_FragCoord.xy / uSize * WORLD - uAt.xy) * uAt.w;
  float c = cos(uAt.z), s = sin(uAt.z);
  d = vec2(c * d.x + s * d.y, -s * d.x + c * d.y);
  vec2 q = d + 16.0;
  float v = 0.0;
  if (all(greaterThan(q, vec2(0.5))) && all(lessThan(q, vec2(31.5)))) v = textureLod(uStamp, q / 32.0, 0.0).r;
  float r = length(d);
  o = vec4(mix(A.r, v, step(r, 13.0) * step(0.004, v)), A.gb, 0.0);
}`;

const VIEW = `${PRELUDE}${FINE}
uniform sampler2D uState;
uniform vec2 uSize;
uniform float uGain;
#if FLOWS
uniform sampler2D uAff;
#else
${FOLDED}
uniform highp sampler2DArray uU0;
uniform vec2 uBell[PLOTS];
#endif
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 a = texelFetch(uState, p, 0).rgb * uGain;
#if CHANNELS == 1
  // Second dye marks where the rule is asking for growth: the leading edge of a moving creature.
#if FLOWS
  a.g = 0.55 * clamp(texelFetch(uAff, p, 0).r * 0.35, 0.0, 1.0) * smoothstep(0.0, 0.25, a.r);
#else
  vec2 bell = uBell[plotAt(gl_FragCoord.xy / uSize * WORLD)];
  float z = (unfold(uU0, p).r - bell.x) / bell.y;
  a.g = 0.55 * exp(-0.5 * z * z);
#endif
#endif
#if CHANNELS > 1
  a = fine(a);
#endif
  o = vec4(a, 1.0);
}`;

export const MAX_KERNELS = 16;
const REACH = 1; // whole cells mass may cross per step; the window that collects it is one wider

export function kernelProfile(k, r) {
  if (k.rings) {
    let v = 0;
    for (let i = 0; i < 3; i++) v += k.b[i] * Math.exp(-((r - k.rings[i]) ** 2) / k.w[i]);
    return v / (1 + Math.exp(10 * (r - 1)));
  }
  if (r >= 1) return 0;
  const br = r * k.b.length, n = Math.floor(br), x = br - n;
  return k.b[n] * Math.exp(4 - 1 / Math.max(x * (1 - x), 1e-3));
}
export const growthCurve = (k, u) => 2 * Math.exp(-0.5 * ((u - k.mu) / k.sigma) ** 2) - 1;

export class Lenia {
  constructor(gpu) {
    this.gpu = gpu;
    this.fft = new FFT(gpu);
    this.p = {
      kernel: gpu.program(KERNEL), multiply: gpu.program(MULTIPLY(this.fft.layers)),
      normalise: gpu.program(NORMALISE), seed: gpu.program(SEED), init: gpu.program(INIT), stamp: gpu.program(STAMP),
    };
    this.variants = new Map();
    this.rule = null;
    this.tick = 0;
    this.stamps = [];
    this.plots = null;
    this.resize(512);
  }

  *ahead() {
    for (const CHANNELS of [1, 3]) {
      const law = { GROUPS: 2, KERNELS: 8 };
      yield () => this.variant('affinity', AFFINITY, { ...law, CHANNELS });
      yield () => this.variant('push', PUSH, { CHANNELS });
      yield () => this.variant('carry', CARRY, { DD: REACH + 1, CHANNELS });
      yield () => this.variant('view', VIEW, { FLOWS: 1, CHANNELS });
    }
    yield () => this.variant('grow', GROW, { GROUPS: 1, KERNELS: 4 });
    yield () => this.variant('view', VIEW, { FLOWS: 0, CHANNELS: 1 });
  }

  variant(name, src, defines) {
    const key = name + JSON.stringify(defines);
    let v = this.variants.get(key);
    if (!v) this.variants.set(key, (v = this.gpu.program(src, { defines })));
    return v;
  }

  resize(w) {
    if (this.w === w) return false;
    const g = this.gpu, h = w / 2;
    this.release();
    g.free(this.kspace, this.kwave);
    this.w = w; this.h = h;
    this.size = [w, h];
    this.kspace = g.target(w, h, 'rgba32f');
    this.fft.resize(w, h);
    this.kwave = this.fft.folded(1, 'rgba32f');
    const L = this.fft.layers;
    this.foldX = [w / L - 1, Math.log2(w / L)];
    this.foldY = [h / L - 1, Math.log2(h / L)];
    this.shape = this.kernelKey = null;
    if (this.rule) this.setRule(this.rule);
    return true;
  }

  release() {
    if (!this.state) return;
    const g = this.gpu;
    g.free(this.state, this.view, this.spectrum, this.aff, this.f0, this.f1, ...this.kernels, ...this.products, ...this.potentials);
    if (this.flows) g.gl.deleteFramebuffer(this.flows.fbo);
    this.state = this.flows = null;
  }

  // Texture formats depend on the rule: one channel needs half or a quarter of the bandwidth of
  // three. Mass-conserving rules keep 32-bit state, because rounding would slowly leak mass.
  allocate(rule, groups, lastGroup) {
    const wide = rule.channels === 3, flow = rule.law === 'flow';
    const shape = [wide, flow, groups, lastGroup].join();
    if (this.shape === shape) return;
    this.release();
    this.shape = shape;
    this.kernelKey = null;
    const g = this.gpu, { w, h } = this;
    this.state = g.pair(w, h, flow ? (wide ? 'rgba32f' : 'r32f') : (wide ? 'rgba16f' : 'r16f'));
    this.view = g.target(w, h, wide ? 'rg11b10f' : 'rg16f', { linear: true });
    this.forward = wide ? 'rgba16f' : 'rg16f';
    this.spectrum = this.fft.folded(1, this.forward);
    this.inverse = Array.from({ length: groups }, (_, i) => (i === groups - 1 && lastGroup <= 2 ? 'rg16f' : 'rgba16f'));
    this.products = this.inverse.map((f) => this.fft.folded(1, f));
    this.potentials = this.inverse.map((f) => this.fft.folded(0, f));
    this.kernels = this.inverse.map((f) => g.target(w, h, f));
    this.aff = this.f0 = this.f1 = null;
    if (flow) {
      this.aff = g.target(w, h, wide ? 'rgba16f' : 'rg16f');
      this.f0 = g.target(w, h, wide ? 'rgba16f' : 'rg16f');
      if (wide) { this.f1 = g.target(w, h, 'rg16f'); this.flows = g.multi(this.f0, this.f1); }
    }
  }

  // rule: { law, R, T, channels, kernels: [{ b, rings?, w?, mu, sigma, h, r, from, to }], creature? }
  setRule(rule) {
    const g = this.gpu;
    this.rule = rule;
    const ks = rule.kernels.slice(0, MAX_KERNELS);
    this.groups = Math.max(1, Math.ceil(ks.length / 4));
    this.scale = this.w / 512;
    this.allocate(rule, this.groups, ks.length - (this.groups - 1) * 4);
    // The bells and weights of every plot; without plots that is just this rule.
    const rules = this.plots || [rule], slots = this.groups * 4;
    this.mu = new Float32Array(slots * rules.length).fill(0.5);
    this.sig = new Float32Array(slots * rules.length).fill(0.1);
    this.into = new Float32Array(slots * 4 * rules.length);
    this.bell = new Float32Array(2 * rules.length);
    rules.forEach(({ kernels }, p) => {
      const total = [0, 0, 0];
      kernels.forEach((k) => { total[k.to || 0] += k.h; });
      kernels.slice(0, MAX_KERNELS).forEach((k, i) => {
        const n = p * slots + i, to = k.to || 0;
        this.mu[n] = k.mu;
        this.sig[n] = Math.max(k.sigma, 1e-3);
        // Growth is an average over the kernels feeding a channel; flow sums them, as published.
        this.into[n * 4 + to] = rule.law === 'flow' ? k.h : k.h / Math.max(total[to], 1e-6);
      });
      this.bell.set([this.mu[p * slots], this.sig[p * slots]], p * 2);
    });
    // Moving a bell is only a new uniform; the kernels are transformed again when their shape changes.
    const key = JSON.stringify([rule.R, ks.map((k) => [k.b, k.rings, k.w, k.r, k.from])]);
    if (key !== this.kernelKey) { this.kernelKey = key; this.shapeKernels(ks); }
    this.chan = rule.channels === 3 ? [1, 1, 1, 0] : [1, 0, 0, 0];
    if (rule.creature && this.creature !== rule.creature) {
      this.creature = rule.creature;
      const cells = CREATURES[rule.creature];
      const n = cells.length, off = Math.floor((32 - n) / 2);
      const data = new Uint8Array(32 * 32);
      cells.forEach((row, y) => row.forEach((v, x) => { data[(y + off) * 32 + x + off] = Math.round(v * 255); }));
      g.free(this.stampTex);
      this.stampTex = g.target(32, 32, 'r8', { linear: true, data });
    }
  }

  shapeKernels(ks) {
    const g = this.gpu, rule = this.rule;
    this.from = [];
    for (let i = 0; i < this.groups; i++) {
      const shape = new Float32Array(16), b = new Float32Array(12), a = new Float32Array(12), w = new Float32Array(12).fill(1);
      const from = [0, 0, 0, 0], used = [0, 0, 0, 0];
      for (let j = 0; j < 4; j++) {
        const k = ks[i * 4 + j];
        if (!k) continue;
        shape.set([Math.max(2, rule.R * this.scale * (k.r ?? 1)), k.rings ? 1 : 0, k.b.length, 1], j * 4);
        b.set(k.b.slice(0, 3), j * 3);
        if (k.rings) { a.set(k.rings, j * 3); w.set(k.w, j * 3); }
        from[j] = k.from || 0;
        used[j] = 1;
      }
      this.from.push(from);
      g.pass(this.p.kernel, this.kspace, { uShape: shape, uB: b, uA: a, uW: w, uSize: this.size });
      // A real, even kernel has a real spectrum, so four kernels fit one RGBA transform.
      this.fft.run(this.kspace, this.kwave, false, 'rgba32f');
      g.pass(this.p.normalise, this.kernels[i], { uK: this.kwave, uUsed: used, uFold: this.foldY });
    }
  }

  // rules: one per plot, differing only in their bells and weights. null goes back to one rule.
  setPlots(rules) { this.plots = rules; this.setRule(rules ? rules[0] : this.rule); }

  growthValues(env) {
    const u = this.potentials;
    return {
      uSize: this.size, uChan: this.chan, uSense: env.senses[0], uAware: env.aware.lenia, uFlow: env.flow, uMoving: env.moving,
      uU0: u[0], uU1: u[1] || u[0], uU2: u[2] || u[0], uU3: u[3] || u[0], uFoldX: this.foldX,
      uMu: this.mu, uSig: this.sig, uInto: this.into,
    };
  }

  get defines() { return { GROUPS: this.groups, KERNELS: this.groups * 4, ...(this.plots ? { PLOTS: this.plots.length } : {}) }; }

  convolve() {
    const g = this.gpu;
    this.fft.run(this.state.read, this.spectrum, false, this.forward);
    for (let i = 0; i < this.groups; i++) {
      g.pass(this.p.multiply, this.products[i], {
        uF: this.spectrum, uK: this.kernels[i], uFrom: this.from[i],
        uMask: [this.w - 1, this.h - 1], uFold: this.foldY,
      });
      this.fft.run(this.products[i], this.potentials[i], true, this.inverse[i]);
    }
  }

  want(env) {
    this.gpu.pass(this.variant('affinity', AFFINITY, { ...this.defines, CHANNELS: this.rule.channels }), this.aff, {
      ...this.growthValues(env), uState: this.state.read,
    });
  }

  step(env) {
    const g = this.gpu, rule = this.rule;
    this.convolve();
    if (rule.law === 'flow') {
      const CHANNELS = rule.channels, spread = rule.spread ?? 0.65;
      this.want(env);
      g.pass(this.variant('push', PUSH, { CHANNELS }), this.flows || this.f0, {
        uAff: this.aff, uSize: this.size, uDt: 1 / rule.T, uCrowd: rule.crowd ?? 2, uReach: REACH + 1 - spread,
        uFlow: env.flow, uMoving: env.moving,
      });
      g.step(this.variant('carry', CARRY, { DD: REACH + 1, CHANNELS }), this.state, {
        uState: this.state.read, uF0: this.f0, uF1: this.f1 || this.f0, uSize: this.size, uChan: this.chan, uSpread: spread,
      });
    } else {
      g.step(this.variant('grow', GROW, this.defines), this.state, { ...this.growthValues(env), uState: this.state.read, uDt: 1 / rule.T });
    }
    this.tick++;
  }

  resolve() {
    const flow = this.rule.law === 'flow';
    this.gpu.pass(this.variant('view', VIEW, { FLOWS: flow ? 1 : 0, CHANNELS: this.rule.channels, ...(this.plots ? { PLOTS: this.plots.length } : {}) }), this.view, {
      uState: this.state.read, uAff: this.aff, uU0: this.potentials[0], uFoldX: this.foldX, uSize: this.size,
      uGain: flow ? 0.75 : 1, uBell: this.bell, uRound: this.gpu.truncates ? 0 : 0.5,
    });
  }

  // What has to be saved to come back to this moment, and what to redo after putting it back.
  get moment() { return [this.state.read]; }
  recall(env) {
    this.convolve();
    if (this.aff) this.want(env);
  }

  brush(batch) {
    const r = this.rule;
    if (!batch.erase && r.creature && r.law === 'growth') {
      // Creatures are placed whole, facing along the drag, with room between them.
      for (const { a, b, copy } of batch.strokes) {
        const last = this.stamps[copy];
        if (last && !batch.start && Math.hypot(b[0] - last[0], b[1] - last[1]) < r.R * 4.4) continue;
        const dx = b[0] - a[0], dy = b[1] - a[1];
        this.stamp(b[0], b[1], Math.hypot(dx, dy) > 0.5 ? Math.atan2(dy, dx) + Math.PI * 0.75 : Math.random() * 6.283);
        this.stamps[copy] = b.slice();
      }
      return;
    }
    this.gpu.step(this.p.seed, this.state, {
      ...strokeValues(batch), uState: this.state.read, uSize: this.size, uChan: this.chan, uPeak: r.peak ?? 1,
      uBrush: [batch.radius, 1, batch.erase ? 1 : 0, this.tick % 65536],
    });
  }

  stamp(x, y, angle) {
    this.gpu.step(this.p.stamp, this.state, {
      uState: this.state.read, uStamp: this.stampTex, uSize: this.size,
      uAt: [x, y, angle, 13 / (2 * this.rule.R)],
    });
  }

  reset(random) {
    const g = this.gpu, r = this.rule, init = r.init || {};
    this.stamps = [];
    if (r.creature && r.law === 'growth') {
      g.clear(this.state.read);
      const placed = [];
      const gap = r.R * 4.6;
      // They all set off the same way: a head-on collision can seed growth that never stops.
      const heading = random() * 6.283;
      if (this.plots) {
        this.plots.forEach((_, i) => { for (const d of [-60, 60]) this.stamp(128 + 256 * (i % 4) + d, 128 + 256 * Math.floor(i / 4) - d, heading); });
        placed.length = init.count = 0;
      }
      for (let tries = 0; tries < 400 && placed.length < (init.count ?? 12); tries++) {
        const x = random() * 1024, y = random() * 512;
        const clash = placed.some(([a, b]) => {
          const dx = Math.abs(a - x), dy = Math.abs(b - y);
          return Math.hypot(Math.min(dx, 1024 - dx), Math.min(dy, 512 - dy)) < gap;
        });
        if (clash) continue;
        placed.push([x, y]);
        this.stamp(x, y, heading);
      }
    } else {
      g.pass(this.p.init, this.state.read, {
        uSize: this.size, uChan: this.chan, uSeed: Math.floor(random() * 60000),
        uDensity: init.density ?? 0.5, uPatch: (init.patch ?? 1.4) * r.R * this.scale, uPeak: r.peak ?? 1,
      });
    }
    this.convolve();
    if (this.aff) g.clear(this.aff);
  }

  clear() { [this.state.read, this.aff, ...this.potentials].forEach((t) => t && this.gpu.clear(t)); }
}
