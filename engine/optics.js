// The microscope. "slab" adds up what every organism puts in the light path at a point: optical
// density (or emission) in RGB, thickness in A. "develop" images that slab the way a real
// instrument would.
//
//   brightfield   stains absorb white light: I = I0 * exp(-density)      (Beer-Lambert)
//   fluorescence  dyes emit against a dark field
//   nomarski      differential interference contrast: slope becomes light and shadow
//   polarised     birefringence between crossed polars: thickness becomes interference colour
//   contour       thickness drawn as survey lines
//   electron      scanning electron microscope: edges shine, hollows are dark
//
// Most of them need only the slab under one pixel and its slope across the 2 x 2 block the GPU
// shades together, so both steps run in a single pass to the screen. Nomarski and electron are all
// slope, so they store the slab first and take exact differences. Light that spreads (the glow,
// and the shading of hollows) comes from a copy of the slab at a quarter of the size.

import { PRELUDE, FINE } from './gpu.js';

export const OPTICS = ['brightfield', 'fluorescence', 'nomarski', 'polarised', 'contour', 'electron'];
export const DARK_OPTICS = new Set(['fluorescence', 'polarised', 'electron']);
const TWO_STEP = new Set(['nomarski', 'electron']);
const ORDER = ['lenia', 'physarum', 'reaction', 'boids', 'particles', 'automata'];

// Compiled either for any dish, or for one cast of organisms (CAST): the second kind is faster, and
// takes over as soon as the driver has built it in the background.
const CASTING = `
#ifdef CAST
#define HAS(k) (((CAST >> k) & 1) == 1)
#define GROUNDED HAS(6)
#else
#define HAS(k) (uMix[k] > 0.0)
#define GROUNDED uGround
#endif
`;

const LENS = `
uniform vec4 uLens;      // centre in pixels, radius (0 = put away), magnification
#ifdef CAST
#define inLens(px) false
#else
bool inLens(vec2 px) { return uLens.z > 0.0 && distance(px, uLens.xy) < uLens.z; }
#endif
`;

// Cubic B-spline from four bilinear taps, so a 512-cell grid never looks like pixels.
const CUBIC = `
vec4 cubic(sampler2D t, vec2 uv) {
  vec2 sz = vec2(textureSize(t, 0));
  vec2 p = uv * sz - 0.5, i = floor(p), f = p - i, f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 g0 = w0 + w1, g1 = 1.0 - g0;
  vec2 a = (i - 0.5 + w1 / g0) / sz, b = (i + 1.5 + w3 / g1) / sz;
  return g0.y * (g0.x * textureLod(t, vec2(a.x, a.y), 0.0) + g1.x * textureLod(t, vec2(b.x, a.y), 0.0))
       + g1.y * (g0.x * textureLod(t, vec2(a.x, b.y), 0.0) + g1.x * textureLod(t, vec2(b.x, b.y), 0.0));
}
`;

// A coarse grid drawn smoothly at twice its size, once: cheaper than smoothing at every pixel.
const DOUBLE = `${PRELUDE}${FINE}${CUBIC}
uniform sampler2D uView;
uniform vec2 uSize;
out vec4 o;
void main() { o = vec4(fine(cubic(uView, gl_FragCoord.xy / uSize).rgb), 1.0); }`;

const SLAB = `${CASTING}${LENS}
uniform sampler2D uL, uP, uR, uB, uC, uA, uBody, uLensBody, uTerrain;
uniform vec4 uCam;       // centre x, y, world units per pixel, split
uniform vec2 uRes, uLensAt, uPanes; // panes: columns and rows when split
uniform float uWho[6];              // which organism each pane shows, -1 for all of them together
uniform float uMix[6];   // layer strength, 0 when off
uniform vec4 uSmooth;    // 1 where the texels of a layer are larger than pixels
uniform vec4 uCell;      // automata: cells across and down the dish, how much to draw them as cells
uniform vec3 uDye[18];
uniform vec3 uInk, uFoodDye, uSaltDye;
uniform vec2 uWakeMix;
uniform bool uGround, uWhole;

${CUBIC}#if COARSE
vec4 look(sampler2D t, vec2 uv, float fine) { return textureLod(t, uv, 0.0); }
#else
vec4 look(sampler2D t, vec2 uv, float fine) { return fine > 0.5 ? cubic(t, uv) : textureLod(t, uv, 0.0); }
#endif
vec3 dye(int layer, vec3 c) { return uDye[layer * 3] * c.r + uDye[layer * 3 + 1] * c.g + uDye[layer * 3 + 2] * c.b; }

// px: a place on the screen, in pixels.
vec4 slab(vec2 at) {
  vec2 px = at, res = uRes;
  vec4 smoothly = uSmooth;
  float gutter = 1.0, unit = uCam.z, cells = uCell.z;
  int pane = -1;
#ifndef CAST
  if (uCam.w > 0.5) {
    unit *= uCam.w;
    res = floor(uRes / uPanes);
    ivec2 q = min(ivec2(px / res), ivec2(uPanes) - 1);
    px -= vec2(q) * res;
    vec2 e = min(vec2(q.x > 0 ? px.x : 9.0, q.y > 0 ? px.y : 9.0), vec2(q.x < int(uPanes.x) - 1 ? res.x - px.x : 9.0, q.y < int(uPanes.y) - 1 ? res.y - px.y : 9.0));
    gutter = smoothstep(0.5, 1.5, min(e.x, e.y));
    pane = int(uWho[q.x + (int(uPanes.y) - 1 - q.y) * int(uPanes.x)]);
  }
#endif
  vec2 w = uCam.xy + (px - res * 0.5) * unit;
  bool lens = inLens(at);
#ifndef CAST
  if (lens) { w = uLensAt + (at - uLens.xy) * uCam.z / uLens.w; smoothly = vec4(1.0); cells = uCell.w; }
  if (uWhole && (any(lessThan(w, vec2(0.0))) || any(greaterThan(w, WORLD)))) return vec4(0.0);
#endif
  vec2 uv = w / WORLD;
  vec3 d = vec3(0.0);
  float h = 0.0;
#define SHOWN(k) (HAS(k) && (pane < 0 || pane == k))
  if (SHOWN(0)) { vec4 c = look(uL, uv, smoothly.x); d += dye(0, c.rgb) * uMix[0]; h += (c.r + 0.25 * c.g + c.b) * uMix[0]; }
  if (SHOWN(1)) {
    vec3 c = look(uP, uv, smoothly.y).rgb;
    c = 2.2 * c / (1.2 + c);
    d += dye(1, c) * uMix[1]; h += 0.55 * dot(c, vec3(1.0)) * uMix[1];
  }
  if (SHOWN(2)) { vec4 c = look(uR, uv, smoothly.z); d += dye(2, c.rgb) * uMix[2]; h += (c.r + 0.35 * c.g + c.b) * uMix[2]; }
  if (SHOWN(5)) {
    vec3 c = look(uA, uv, smoothly.w).rgb;
#if !COARSE
    if (cells > 0.0) {
      // Close enough to count them: each cell is a rounded tile.
      vec2 g = uv * uCell.xy, q = abs(fract(g) - 0.5);
      float r = length(max(q - 0.26, 0.0)), one = unit * uCell.x / WORLD.x;
      c = mix(c, texelFetch(uA, ivec2(floor(g)) & (ivec2(uCell.xy) - 1), 0).rgb * (1.0 - smoothstep(0.17 - one, 0.17 + one, r)), cells);
    }
#endif
    d += dye(5, c) * uMix[5]; h += (c.r + 0.5 * c.g + 0.3 * c.b) * uMix[5];
  }
  if (SHOWN(3) || SHOWN(4)) {
    // Wakes are soft clouds. Bodies are drawn beforehand, already in their dyes.
    if (SHOWN(3)) {
      vec3 c = textureLod(uB, uv, 0.0).rgb * uWakeMix.x;
      c = 1.6 * c / (1.0 + c);
      d += dye(3, c) * uMix[3]; h += 0.5 * dot(c, vec3(1.0)) * uMix[3];
    }
    if (SHOWN(4)) {
      vec3 c = textureLod(uC, uv, 0.0).rgb * uWakeMix.y;
      c = 1.6 * c / (1.0 + c);
      d += dye(4, c) * uMix[4]; h += 0.5 * dot(c, vec3(1.0)) * uMix[4];
    }
#if COARSE
    vec2 t = 1.0 / uRes;
    vec4 b = 0.25 * (textureLod(uBody, (at + 1.0) * t, 0.0) + textureLod(uBody, (at - 1.0) * t, 0.0)
      + textureLod(uBody, (at + vec2(1.0, -1.0)) * t, 0.0) + textureLod(uBody, (at + vec2(-1.0, 1.0)) * t, 0.0));
#else
    vec4 b = lens ? texelFetch(uLensBody, ivec2(at - uLens.xy + uLens.z), 0) : texelFetch(uBody, ivec2(at), 0);
#endif
    d += b.rgb * 4.5;
    h += b.a * 1.5;
  }
  if (GROUNDED) {
    vec4 t = textureLod(uTerrain, uv, 0.0);
    float wall = smoothstep(0.42, 0.58, t.r);
#if COARSE
    d += uInk * wall * 0.21 + uFoodDye * 0.3 * t.g + uSaltDye * 0.15 * t.b;
    h = mix(h, 1.1, wall);
#else
    float hatch = smoothstep(0.25, 0.5, abs(fract((w.x + w.y) / 7.0) - 0.5) * 2.0);
    d += uInk * wall * (0.10 + 0.22 * hatch);
    h = mix(h, 1.1, wall);
    if (t.g > 0.01) {
      vec2 g = w / 4.5, i = floor(g);
      vec2 j = vec2(hash21(i + 11.0), hash21(i + 71.0)) * 0.5 + 0.25;
      float r = 0.46 * sqrt(t.g) * (0.6 + 0.5 * hash21(i + 5.0));
      d += uFoodDye * (1.0 - smoothstep(r * 0.75, r, length(g - i - j)));
    }
    if (t.b > 0.01) {
      vec2 g = w / 5.5, i = floor(g);
      float a = hash21(i + 31.0) * PI;
      vec2 q = g - i - 0.5;
      q = abs(vec2(cos(a) * q.x + sin(a) * q.y, cos(a) * q.y - sin(a) * q.x));
      float r = 0.32 * sqrt(t.b) * (0.6 + 0.6 * hash21(i + 9.0)), e = max(q.x, q.y);
      d += uSaltDye * (0.25 + 0.75 * smoothstep(r * 0.55, r * 0.8, e)) * (1.0 - smoothstep(r * 0.9, r, e));
    }
#endif
  }
  return vec4(d, h) * gutter;
}`;

const DEVELOP = `
uniform sampler2D uHalo;
uniform vec3 uLamp, uRim;
uniform float uGain, uRelief, uGlow, uPx;
out vec4 o;
vec3 encode(vec3 c) { return mix(12.92 * c, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
// g: the slab here; grad: slope of the thickness per pixel.
void develop(vec4 g, vec2 grad) {
  vec2 uv = gl_FragCoord.xy / uRes, q = uv - 0.5;
  // Measured per world unit, so relief looks the same at every zoom.
  grad *= inLens(gl_FragCoord.xy) ? min(6.0, uPx * uLens.w) : uPx;
  float shade = dot(grad, vec2(0.7071, -0.7071));
  float fall = 1.0 - 0.28 * dot(q, q);
  uint s1 = pcg(uint(int(gl_FragCoord.x) + int(gl_FragCoord.y) * 8192));
  vec3 c;
#if MODE == 0
  c = uLamp * fall * exp(-g.rgb * uGain);
  c *= 1.0 + clamp(shade * uRelief * 2.2, -0.4, 0.5);
#elif MODE == 1
  vec3 e1 = g.rgb;
  if (uGlow > 0.0) e1 = e1 * (1.0 - 0.25 * uGlow) + uGlow * textureLod(uHalo, uv, 0.0).rgb;
  e1 *= 1.0 + clamp(shade * uRelief * 3.0, -0.7, 1.4);
  c = uLamp + (1.0 - exp(-e1 * uGain * 1.15));
#elif MODE == 2
  vec3 body = uLamp * exp(-g.rgb * uGain * 0.22);
  float k = shade * (1.6 + 5.0 * uRelief);
  c = body * fall * (0.82 + 0.75 * k / (1.0 + 0.55 * abs(k)));
#elif MODE == 3
  // Retardation in nanometres; each primary passes sin^2(pi * R / wavelength).
  float R = g.a / (1.0 + 0.3 * g.a) * uGain * 820.0;
  vec3 s = sin(PI * R / vec3(640.0, 545.0, 450.0));
  vec3 inter = s * s;
  float mag = length(grad);
  float cross2 = mag > 1e-5 ? grad.x * grad.y / (mag * mag) * 2.0 : 0.0;
  float orient = mix(0.55, cross2 * cross2, smoothstep(0.002, 0.03, mag) * clamp(0.35 + uRelief, 0.0, 1.0));
  c = uLamp + inter * inter * orient * 1.25 + inter * 0.10;
#elif MODE == 4
  float f = g.a * (5.0 + 9.0 * uRelief);
  float width = max(length(vec2(dFdx(f), dFdy(f))), 1e-4);
  float line = 1.0 - smoothstep(0.55, 1.45, abs(fract(f - 0.5) - 0.5) / width);
  float major = 1.0 - smoothstep(1.1, 2.0, abs(fract(f / 4.0 - 0.5) - 0.5) * 4.0 / width);
  line *= smoothstep(1.6, 0.5, width);
  float m = max(max(g.r, g.g), max(g.b, 1e-3));
  vec3 ink = exp(-g.rgb / m * 2.6 * uGain);
  c = uLamp * exp(-g.rgb * 0.10 * uGain);
  c = mix(c, uLamp * ink, clamp(max(line * 0.75, major) * smoothstep(0.02, 0.08, g.a), 0.0, 1.0));
#else
  // Tilted surfaces give off more electrons, and hollows trap them; the tint is false colour.
  float up = g.a / (0.7 + g.a), low = textureLod(uHalo, uv, 0.0).a;
  vec2 slope = grad * (4.0 + 11.0 * uRelief) / (0.5 + 0.8 * g.a);
  float nz = 1.0 / sqrt(1.0 + dot(slope, slope));
  float yield = 0.05 + 0.34 * up + 0.62 * pow(1.0 - nz, 1.3) + 0.24 * up * dot(vec3(-slope, 1.0) * nz, vec3(-0.6, 0.65, 0.46));
  yield *= 1.0 - 0.62 * clamp((low - g.a) * 1.3, 0.0, 1.0);
  vec3 tint = (g.rgb + 0.02) / (max(max(g.r, g.g), g.b) + 0.02);
  c = max(yield, 0.0) * uGain * mix(vec3(1.0), tint, 0.5 * smoothstep(0.02, 0.3, g.a)) + uLamp * 0.5;
  c *= 1.0 + 0.16 * (rnd(s1) - 0.5);
#endif
#ifndef CAST
  if (uLens.z > 0.0) {
    float e = distance(gl_FragCoord.xy, uLens.xy) - uLens.z;
    if (e < 0.0) c *= 1.0 - 0.22 * smoothstep(-0.16 * uLens.z, 0.0, e);
    c = mix(c, uRim, 1.0 - smoothstep(0.5, 2.0, abs(e)));
  }
#endif
  o = vec4(encode(max(c, 0.0)) + (rnd(s1) - 0.5) / 255.0, 1.0);
}`;

const DIRECT = `${PRELUDE}
#define COARSE 0
${SLAB}${DEVELOP}
void main() { vec4 g = slab(gl_FragCoord.xy); develop(g, vec2(dFdx(g.a), dFdy(g.a))); }`;

const GATHER = `${PRELUDE}${SLAB}
uniform float uStep;     // screen pixels per pixel here
out vec4 o;
void main() { o = slab(gl_FragCoord.xy * uStep); }`;

const IMAGE = `${PRELUDE}${LENS}
uniform vec2 uRes;
uniform sampler2D uG;
${DEVELOP}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), hi = ivec2(uRes) - 1;
  int e = max(1, int(uPx + 0.5));
  float hr = texelFetch(uG, min(p + ivec2(e, 0), hi), 0).a, hl = texelFetch(uG, max(p - ivec2(e, 0), ivec2(0)), 0).a;
  float hu = texelFetch(uG, min(p + ivec2(0, e), hi), 0).a, hd = texelFetch(uG, max(p - ivec2(0, e), ivec2(0)), 0).a;
  develop(texelFetch(uG, p, 0), vec2(hr - hl, hu - hd) / float(2 * e));
}`;

const HALO = `${PRELUDE}
uniform sampler2D uG;
uniform vec2 uSize;
out vec4 o;
// Cubic lookup into one mip level, so the glow has no visible blocks.
vec4 soft(vec2 uv, int lod) {
  vec2 sz = vec2(textureSize(uG, lod));
  vec2 p = uv * sz - 0.5, i = floor(p), f = p - i, f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, w3 = f3 / 6.0;
  vec2 g0 = w0 + w1, g1 = 1.0 - g0;
  vec2 a = clamp((i - 0.5 + w1 / g0) / sz, 0.5 / sz, 1.0 - 0.5 / sz), b = clamp((i + 1.5 + w3 / g1) / sz, 0.5 / sz, 1.0 - 0.5 / sz);
  float l = float(lod);
  return g0.y * (g0.x * textureLod(uG, a, l) + g1.x * textureLod(uG, vec2(b.x, a.y), l))
       + g1.y * (g0.x * textureLod(uG, vec2(a.x, b.y), l) + g1.x * textureLod(uG, b, l));
}
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec4 a = soft(uv, 0), b = soft(uv, 2), c = soft(uv, 4);
  o = vec4(0.30 * a.rgb + 0.26 * b.rgb + 0.22 * c.rgb, 0.45 * a.a + 0.55 * b.a);
}`;

// ---- colour ----------------------------------------------------------------

const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export function hexToLinear(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => toLinear(v / 255));
}
export const absorbance = (hex) => hexToLinear(hex).map((v) => -Math.log(Math.min(0.985, Math.max(0.012, v))));

export class Optics {
  constructor(gpu) {
    this.gpu = gpu;
    this.gather = gpu.program(GATHER, { defines: { COARSE: 0 } });
    this.coarse = gpu.program(GATHER, { defines: { COARSE: 1 } });
    this.halo = gpu.program(HALO);
    this.double = gpu.program(DOUBLE);
    this.casts = new Map();
    this.image = OPTICS.map((name, i) => gpu.program(TWO_STEP.has(name) ? IMAGE : DIRECT, { defines: { MODE: i } }));
    this.buffers = {};
    this.lens = [0, 0, 0, 1];
  }

  // A buffer by name, made when first needed and again when the size changes.
  buffer(name, w, h, format, options) {
    const b = this.buffers[name];
    if (b && b.w === w && b.h === h) return b;
    this.gpu.free(b);
    return (this.buffers[name] = this.gpu.target(w, h, format, options));
  }

  setDyes(sets, dark) {
    const conv = dark ? hexToLinear : absorbance;
    const flat = [];
    for (const layer of ORDER) for (const hex of sets[layer]) flat.push(...conv(hex));
    this.dyes = new Float32Array(flat);
    this.dark = dark;
    this.ink = dark ? [0.75, 0.8, 0.9] : [2.6, 2.7, 2.2];
    this.food = dark ? [0.9, 0.62, 0.2] : absorbance('#c9862b');
    this.salt = dark ? [0.45, 0.6, 0.75] : absorbance('#7d94a8');
    this.rim = dark ? [0.42, 0.45, 0.5] : [0.05, 0.05, 0.06];
  }

  // Birds and particles, in their dyes, as dense as they should look. Eight bits hold up to 4.5.
  swarm(target, sims, mix, view, port, res, only) {
    for (const [k, sim] of [[3, sims.boids], [4, sims.particles]]) {
      if (!(mix[k] > 0) || (only !== undefined && only !== k)) continue;
      const s = mix[k] / 4.5, ink = new Float32Array(12);
      for (let i = 0; i < 9; i++) ink[i] = this.dyes[k * 9 + i] * 1.15 * s;
      this.ink.forEach((v, i) => { ink[9 + i] = v * s; });
      sim.drawBodies(target, view, port, res, ink, Math.min(1, mix[k] / 1.5));
    }
  }

  // lens: { x, y, radius, power } in pixels of this picture, y up. whole: show the dish once, not
  // repeated. split: { cols, rows, who } to give each organism a pane of its own.
  render({ w, h, view, split, mix, sims, world, look, lamp, lens, whole }) {
    const g = this.gpu, shrink = split ? Math.min(split.cols, split.rows) : 1, scale = view.scale / shrink;
    const swarming = mix[3] > 0 || mix[4] > 0;
    const body = this.buffer('body', swarming ? w : 1, swarming ? h : 1, 'rgba8', { linear: true });
    let lensBody = body, at = [0, 0], glass = [0, 0, 0, 1];
    if (lens && !split) {
      at = [view.x + (lens.x - w / 2) / view.scale, view.y + (lens.y - h / 2) / view.scale];
      glass = [lens.x, lens.y, lens.radius, lens.power];
    }
    if (swarming) {
      g.clear(body);
      if (split) {
        const gl = g.gl, { cols, rows, who } = split, pane = [Math.floor(w / cols), Math.floor(h / rows)];
        gl.enable(gl.SCISSOR_TEST);
        for (const [i, k] of who.entries()) {
          if (k >= 0 && k !== 3 && k !== 4) continue;
          const x = (i % cols) * pane[0], y = (rows - 1 - Math.floor(i / cols)) * pane[1];
          gl.scissor(x, y, ...pane);
          this.swarm(body, sims, mix, { ...view, scale }, [(2 * x + pane[0]) / w - 1, (2 * y + pane[1]) / h - 1, pane[0] / w, pane[1] / h], pane, k < 0 ? undefined : k);
        }
        gl.disable(gl.SCISSOR_TEST);
      } else {
        this.swarm(body, sims, mix, whole ? { ...view, middle: [512, 256] } : view, [0, 0, 1, 1], [w, h]);
      }
      if (glass[2]) {
        const d = Math.ceil(lens.radius * 2) + 1;
        lensBody = this.buffer('lens', d, d, 'rgba8');
        g.clear(lensBody);
        this.swarm(lensBody, sims, mix, { x: at[0], y: at[1], scale: view.scale * lens.power }, [2 * lens.radius / d - 1, 2 * lens.radius / d - 1, 1, 1], [d, d]);
      }
    }
    // Up to about two pixels per cell, plain interpolation is smooth enough. Past that a grid is
    // smoothed: at every pixel, or beforehand at twice the size if that will do.
    const power = (sim) => scale * 1024 / sim.view.w, NEAR = 2.2;
    const ramp = (v) => Math.min(1, Math.max(0, (v - 3.2) / 2.2));
    let lenia = sims.lenia.view, tissue = power(sims.lenia) > NEAR;
    if (mix[0] > 0 && tissue && power(sims.lenia) <= 2 * NEAR && !glass[2]) {
      const size = [lenia.w * 2, lenia.h * 2], double = this.buffer('double', ...size, 'rg11b10f', { linear: true });
      g.pass(this.double, double, { uView: lenia, uSize: size, uRound: g.truncates ? 0 : 0.5 });
      lenia = double;
      tissue = false;
    }
    const slab = {
      uL: lenia, uP: sims.physarum.view, uR: sims.reaction.view, uB: sims.boids.view, uC: sims.particles.view, uA: sims.automata.view,
      uBody: body, uLensBody: lensBody, uTerrain: world.terrain.read, uLens: glass, uLensAt: at,
      uCam: [view.x, view.y, 1 / view.scale, split ? shrink : 0], uPanes: split ? [split.cols, split.rows] : [1, 1], uWho: new Float32Array(6).map((_, i) => split?.who[i] ?? -1), uRes: [w, h], uMix: mix, uDye: this.dyes,
      uSmooth: [tissue ? 1 : 0, power(sims.physarum) > NEAR ? 1 : 0, power(sims.reaction) > NEAR ? 1 : 0, power(sims.automata) > NEAR ? 1 : 0],
      uCell: [sims.automata.w, sims.automata.h, ramp(power(sims.automata)), ramp(power(sims.automata) * glass[3])],
      uInk: this.ink, uFoodDye: this.food, uSaltDye: this.salt, uWakeMix: [sims.boids.rule.wakeMix ?? 0.8, sims.particles.rule.wakeMix ?? 0.6],
      uGround: world.touched, uWhole: !!whole,
    };
    const mode = OPTICS.indexOf(look.mode);
    let halo = body;
    if (look.mode === 'electron' || (look.mode === 'fluorescence' && look.glow > 0)) {
      const qw = Math.max(16, Math.ceil(w / 4)), qh = Math.max(16, Math.ceil(h / 4));
      const small = this.buffer('small', qw, qh, 'rgba16f', { linear: true, mips: true });
      halo = this.buffer('halo', qw, qh, 'rgba16f', { linear: true });
      g.pass(this.coarse, small, { ...slab, uStep: 4 });
      g.mips(small);
      g.pass(this.halo, halo, { uG: small, uSize: [qw, qh] });
    }
    g.screen.w = w; g.screen.h = h;
    const develop = {
      uHalo: halo, uLamp: lamp, uRim: this.rim, uGain: look.gain, uRelief: look.relief, uGlow: look.glow,
      uPx: Math.min(6, Math.max(1, scale)),
    };
    if (TWO_STEP.has(look.mode)) {
      const full = this.buffer('full', w, h, 'rgba16f');
      g.pass(this.gather, full, { ...slab, uStep: 1 });
      g.pass(this.image[mode], g.screen, { uG: full, uRes: [w, h], uLens: glass, ...develop });
    } else {
      const plain = !split && !glass[2] && !whole;
      g.pass((plain && this.cast(mode, mix, world.touched)) || this.image[mode], g.screen, { ...slab, ...develop });
    }
  }

  // The shader made for exactly these organisms, once it is ready. A change of cast has to last a
  // moment before it is worth building one.
  cast(mode, mix, ground) {
    const cast = mix.reduce((s, v, i) => s + (v > 0 ? 1 << i : 0), ground ? 64 : 0), key = mode * 128 + cast;
    if (key !== this.casting) { this.casting = key; this.lasted = 0; }
    let p = this.casts.get(key);
    if (!p) {
      if (!this.gpu.parallel || ++this.lasted < 45) return null;
      this.casts.set(key, (p = this.gpu.program(DIRECT, { defines: { MODE: mode, CAST: cast } })));
    }
    return this.gpu.built(p) ? p : null;
  }
}
