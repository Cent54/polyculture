// 2D Fourier transform on the GPU (Stockham, radix 8 and 16).
//
// Each RGBA texel carries two complex numbers, so one transform handles four real channels.
// A pass would normally read a whole butterfly to write one point of it. Here every fragment
// computes the butterfly once and writes all its points at the same time, to the layers of an
// array texture. A 512 x 256 transform is 5 passes that read each texel once or twice, where
// radix 4 into one target took 9 passes that read each texel four times.
//
// Layout: along the transformed axis, point k lives in layer floor(k / (N / LAYERS)) at
// k mod (N / LAYERS). Between passes the order is scrambled, but only this file has to know.
//
// Every pass is scaled so the transform is unitary. That keeps values small enough for
// half-float textures, which halve the bandwidth.

import { PRELUDE } from './gpu.js';

const TABLE = 1024; // longest side supported

const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));

const PASS = (L, R) => `${PRELUDE}
#if SOURCE == 0
uniform sampler2D uSrc;
#else
uniform highp sampler2DArray uSrc;
#endif
uniform sampler2D uTwiddle;
// All sizes are powers of two and arrive as exponents, because integer division is slow.
uniform int uN, uNs;          // length, and how much of it earlier passes have finished
uniform int uWasNs, uWasR;    // the pass before this one along the same axis
uniform int uAcross;          // length of the other axis divided by the layer count
uniform float uSign, uScale;
${list(L, (i) => `layout(location = ${i}) out vec4 o${i};`).join('\n')}
const int R = ${R}, PARTS = ${R / L};
int other;

vec4 at(int k) {
#if SOURCE == 0
  return texelFetch(uSrc, AXIS == 0 ? ivec2(k, other) : ivec2(other, k), 0);
#elif SOURCE == 1
  // First pass along this axis: the other axis is the folded one.
  ivec2 q = ivec2(other & ((1 << uAcross) - 1), k);
  return texelFetch(uSrc, ivec3(AXIS == 0 ? q.yx : q, other >> uAcross), 0);
#else
  int parts = uWasR - ${Math.log2(L)}, r = (k >> uWasNs) & ((1 << uWasR) - 1);
  int x = ((k >> (uWasNs + uWasR)) << uWasNs) + (k & ((1 << uWasNs) - 1)) + ((r & ((1 << parts) - 1)) << (uN - uWasR));
  return texelFetch(uSrc, ivec3(AXIS == 0 ? ivec2(x, other) : ivec2(other, x), r >> parts), 0);
#endif
}
vec4 cmul(vec4 a, vec2 w) { return a * w.x + vec4(-a.y, a.x, -a.w, a.z) * w.y; }
vec2 cmul(vec2 a, vec2 w) { return a * w.x + vec2(-a.y, a.x) * w.y; }
vec4 turn(vec4 a) { return uSign * vec4(-a.y, a.x, -a.w, a.z); }
void dft4(inout vec4 a, inout vec4 b, inout vec4 c, inout vec4 d) {
  vec4 s = a + c, t = a - c, u = b + d, v = turn(b - d);
  a = s + u; b = t + v; c = s - u; d = t - v;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int x = AXIS == 0 ? p.x : p.y, bits = uN - ${Math.log2(R)}, q = 1 << bits;
  other = AXIS == 0 ? p.y : p.x;
  int j = x & (q - 1), part = x >> bits, rem = j & ((1 << uNs) - 1);
  vec4 v[R];
#if FIRST
  ${list(R, (m) => `v[${m}] = at(j + ${m} * q);`).join(' ')}
#else
  // Looked up, because sin and cos are only good to about 3e-4 on some GPUs.
  vec2 w1 = texelFetch(uTwiddle, ivec2(rem << (${Math.log2(TABLE / R)} - uNs), 0), 0).rg * vec2(1.0, uSign), w = w1;
  v[0] = at(j);
  ${list(R - 1, (m) => `v[${m + 1}] = cmul(at(j + ${m + 1} * q), w);${m < R - 2 ? ' w = cmul(w, w1);' : ''}`).join('\n  ')}
#endif
  const float h = 0.7071067811865476;
${R === 8 ? `
  dft4(v[0], v[2], v[4], v[6]);
  dft4(v[1], v[3], v[5], v[7]);
  v[3] = h * (v[3] + turn(v[3]));
  v[5] = turn(v[5]);
  v[7] = h * (turn(v[7]) - v[7]);
  vec4 e[R];
  ${list(4, (k) => `e[${k}] = v[${2 * k}] + v[${2 * k + 1}]; e[${k + 4}] = v[${2 * k}] - v[${2 * k + 1}];`).join('\n  ')}
` : `
  ${list(4, (b) => `dft4(v[${b}], v[${b + 4}], v[${b + 8}], v[${b + 12}]);`).join('\n  ')}
  const vec2 c1 = vec2(0.9238795325112867, 0.3826834323650898), c3 = c1.yx;
  vec2 s = vec2(1.0, uSign);
  v[5] = cmul(v[5], c1 * s); v[6] = h * (v[6] + turn(v[6])); v[7] = cmul(v[7], c3 * s);
  v[9] = h * (v[9] + turn(v[9])); v[10] = turn(v[10]); v[11] = h * (turn(v[11]) - v[11]);
  v[13] = cmul(v[13], c3 * s); v[14] = h * (turn(v[14]) - v[14]); v[15] = -cmul(v[15], c1 * s);
  ${list(4, (k) => `dft4(v[${4 * k}], v[${4 * k + 1}], v[${4 * k + 2}], v[${4 * k + 3}]);`).join('\n  ')}
  vec4 e[R];
  ${list(16, (n) => `e[${(n >> 2) + 4 * (n & 3)}] = v[${n}];`).join(' ')}
`}
  ${list(L, (l) => {
    const parts = R / L;
    if (parts === 1) return `o${l} = e[${l}] * uScale;`;
    const pick = (n) => (n === parts - 1 ? `e[${l * parts + n}]` : `(part == ${n} ? e[${l * parts + n}] : ${pick(n + 1)})`);
    return `o${l} = ${pick(0)} * uScale;`;
  }).join('\n  ')}
}`;

const PLANS = { 256: [16, 16], 512: [8, 8, 8], 1024: [16, 8, 8] };

export class FFT {
  constructor(gpu) {
    this.gpu = gpu;
    this.layers = gpu.outputs >= 8 ? 8 : 4;
    this.programs = new Map();
    this.w = this.h = 0;
    this.scratch = {};
    const data = new Float32Array(TABLE * 2);
    for (let i = 0; i < TABLE; i++) {
      data[i * 2] = Math.cos((2 * Math.PI * i) / TABLE);
      data[i * 2 + 1] = Math.sin((2 * Math.PI * i) / TABLE);
    }
    this.twiddle = gpu.target(TABLE, 1, 'rg32f', { data });
  }

  program(R, axis, source, first) {
    const key = `${R},${axis},${source},${first}`;
    let p = this.programs.get(key);
    if (!p) this.programs.set(key, (p = this.gpu.program(PASS(this.layers, R), { defines: { AXIS: axis, SOURCE: source, FIRST: first ? 1 : 0 } })));
    return p;
  }

  resize(w, h) {
    if (w === this.w && h === this.h) return;
    this.dispose();
    this.w = w; this.h = h;
    // Forward goes rows then columns, inverse columns then rows, so both ends of a round trip
    // are folded the same way.
    this.forward = this.stages([[0, w, h], [1, h, w]], true);
    this.inverse = this.stages([[1, h, w], [0, w, h]], false);
  }

  stages(axes, fromPlain) {
    const out = [], L = this.layers;
    axes.forEach(([axis, n, across], a) => {
      // The inverse starts on what the forward transform left folded along this same axis.
      let ns = 1, was = a || fromPlain ? null : { ns: n / L, R: L };
      PLANS[n].forEach((R, i) => {
        const source = was ? 2 : a === 0 && fromPlain ? 0 : 1;
        out.push({
          axis, scale: 1 / Math.sqrt(R), program: this.program(R, axis, source, i === 0),
          sizes: { uN: Math.log2(n), uNs: Math.log2(ns), uAcross: Math.log2(across / L), uWasNs: Math.log2(was?.ns ?? 1), uWasR: Math.log2(was?.R ?? L) },
        });
        was = { ns, R };
        ns *= R;
      });
    });
    return out;
  }

  // A transform folded along x (kind 0) or y (kind 1).
  folded(kind, format) {
    const L = this.layers;
    return this.gpu.stack(kind ? this.w : this.w / L, kind ? this.h / L : this.h, L, format);
  }

  // Transforms src into dst, working in the given texture format. Forward reads a plain texture
  // and leaves dst folded along y; inverse reads that and leaves dst folded along x.
  run(src, dst, inverse, format) {
    const s = (this.scratch[format] ||= [0, 0, 1, 1].map((kind) => this.folded(kind, format)));
    // Average loss per pass when half floats are truncated instead of rounded.
    const lift = this.gpu.truncates && format !== 'rgba32f' ? 1 + 0.36 / 1024 : 1;
    const stages = inverse ? this.inverse : this.forward;
    let from = src;
    for (let i = 0; i < stages.length; i++) {
      const t = stages[i], kind = t.axis * 2;
      const to = i === stages.length - 1 ? dst : from === s[kind] ? s[kind + 1] : s[kind];
      this.gpu.pass(t.program, to, {
        ...t.sizes, uSrc: from, uTwiddle: this.twiddle, uSign: inverse ? 1 : -1, uScale: lift * t.scale,
      });
      from = to;
    }
  }

  dispose() {
    for (const set of Object.values(this.scratch)) this.gpu.free(...set);
    this.scratch = {};
  }
}
