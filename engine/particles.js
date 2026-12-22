// Particles that come alive through one blind rule about their neighbours. Two laws:
//
//   forces      Particle Life (after Ventrella's Clusters): each kind is drawn to or pushed from
//               each other kind, and nothing makes the feeling mutual, so pairs chase and cells
//               crawl.
//   primordial  the Primordial Particle System (Schmickl et al. 2016): every particle turns by a
//               fixed angle plus a little for each neighbour, towards the more crowded side.
//               Spores grow into cells, cells divide, and nobody told them to.
//
// Neighbours are found the way the birds find theirs (see boids.js), with 64 slots per cell and
// everything about a neighbour packed into one 32-bit number. Particles that collide in a slot hide
// each other for that step; how full the slots are says how many went missing, and the sum over a
// cell is scaled up to match.

import { PRELUDE, SENSE, FLOW, STROKE, SCATTER, strokeValues } from './gpu.js';

export const MAX_KINDS = 6;
export const LAWS = ['forces', 'primordial'];
const SLOTS = 8;

const TABLE = [1024, 512];

// Six kinds, three dyes: the last three kinds are mixtures.
export const TINT = `
vec3 tint(int kind) {
  if (kind < 3) return vec3(kind == 0, kind == 1, kind == 2);
  return kind == 3 ? vec3(0.55, 0.5, 0.0) : (kind == 4 ? vec3(0.0, 0.5, 0.55) : vec3(0.5, 0.0, 0.55));
}
`;

const BIN_VS = `${PRELUDE}${SCATTER}
uniform sampler2D uState;
uniform int uBits, uFrame, uKinds;
uniform ivec2 uCells;
uniform vec2 uTable;
flat out uint vWho;
void main() {
  int id = AGENT;
  vec4 b = texelFetch(uState, ivec2(id & ((1 << uBits) - 1), id >> uBits), 0);
  uint h = pcg(uint(id) ^ pcg(uint(uFrame)));
  vec2 at = b.xy / WORLD * vec2(uCells);
  ivec2 cell = min(ivec2(at), uCells - 1);
  uvec2 inside = uvec2(clamp((at - vec2(cell)) * 4096.0, 0.0, 4095.0));
  vWho = inside.x | (inside.y << 12u) | (uint(id % uKinds + 1) << 24u);
  put(vec2(cell * ${SLOTS} + ivec2(int(h & 7u), int((h >> 3u) & 7u))), uTable);
}`;
const BIN_FS = `#version 300 es
precision highp float;
precision highp int;
flat in uint vWho;
out uint o;
void main() { o = vWho; }`;

const MOVE = `${PRELUDE}${SENSE}${FLOW}${STROKE}
uniform sampler2D uState, uTerrain;
uniform highp usampler2D uSlots;
uniform ivec2 uCells;
uniform vec4 uLaw[PLOTS];      // radius, core, push per step, drag       | radius, turn, turn per neighbour, stride
uniform vec4 uFeel[PLOTS * 9]; // how kind i feels about kind j, at i * 6 + j
uniform float uNoise;
uniform int uFrame, uKinds, uBits;
uniform bool uWalled;
out vec4 o;
void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  int me = id.x + (id.y << uBits);
  vec4 b = texelFetch(uState, id, 0);
  uint s = pcg(uint(me) ^ pcg(uint(uFrame) + 91u));
  vec2 p = b.xy;
  int kind = me % uKinds, plot = plotAt(p);
  vec4 law = uLaw[plot];

  if (uStrokes > 0) {
    bool call = uBrush.z < 0.5 && rnd(s) < 0.03, banish = uBrush.z > 0.5 && strokeMask(p) > 0.5;
    if (call || banish) {
      float t = rnd(s) * TAU, r = sqrt(rnd(s)) * uBrush.x;
      vec4 line = uStroke[int(rnd(s) * float(uStrokes))];
      vec2 at = call ? mix(line.xy, line.zw, rnd(s)) + r * vec2(cos(t), sin(t)) : p + (uBrush.x * 1.5 + 60.0 * rnd(s)) * vec2(cos(t), sin(t));
#if LAW == 0
      o = vec4(wrapPos(at), 0.0, 0.0);
#else
      o = vec4(wrapPos(at), t, 0.0);
#endif
      return;
    }
  }

  vec2 size = WORLD / vec2(uCells), sum = vec2(0.0), dir = vec2(0.0);
#if LAW == 1
  dir = vec2(cos(b.z), sin(b.z));
#endif
  float R = law.x, R2 = R * R;
  ivec2 cell = min(ivec2(p / size), uCells - 1);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 c = cell + ivec2(i, j);
    vec2 corner = vec2(c) * size - p, part = vec2(0.0);
    c = (c - uCells * ivec2(floor(vec2(c) / vec2(uCells)))) * ${SLOTS};
    float full = 0.0;
    for (int k = 0; k < ${SLOTS * SLOTS}; k++) {
      uint q = texelFetch(uSlots, c + ivec2(k & 7, k >> 3), 0).r;
      if (q == 0u) continue;
      full += 1.0;
      vec2 d = corner + vec2(uvec2(q & 4095u, (q >> 12u) & 4095u)) / 4096.0 * size;
      float l2 = dot(d, d);
      if (l2 > R2 || l2 < 2e-3) continue;
#if PLOTS > 1
      if (plotAt(p + d) != plot) continue; // neighbours over the fence do not count
#endif
#if LAW == 0
      float l = sqrt(l2), r = l / R;
      int at = kind * 6 + int(q >> 24u) - 1;
      float f = r < law.y ? r / law.y - 1.0 : uFeel[plot * 9 + (at >> 2)][at & 3] * (1.0 - abs(2.0 * r - 1.0 - law.y) / (1.0 - law.y));
      part += d / l * f;
#else
      part += dir.x * d.y - dir.y * d.x > 0.0 ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
#endif
    }
    // n particles thrown at 64 slots fill 64 (1 - (63/64)^n) of them.
    if (full > 0.0) sum += part * (log(1.0 - min(full, 63.0) / 64.0) / log(63.0 / 64.0) / full);
  }

  vec2 pull = vec2(0.0);
  if (uAware) {
    const float e = 8.0;
    pull = vec2(sense((p + vec2(e, 0.0)) / WORLD) - sense((p - vec2(e, 0.0)) / WORLD),
                sense((p + vec2(0.0, e)) / WORLD) - sense((p - vec2(0.0, e)) / WORLD));
    pull *= min(1.0, 3.0 / max(length(pull), 1e-3));
  }
#if LAW == 0
  vec2 v = b.zw * law.w + sum * law.z + 0.5 * pull;
  v += uNoise * (vec2(rnd(s), rnd(s)) - 0.5);
  float speed = length(v);
  if (speed > 6.0) v *= 6.0 / speed;
  vec4 next = vec4(0.0, 0.0, v);
#else
  float N = sum.x + sum.y;
  float h = b.z + law.y + law.z * floor(N + 0.5) * sign(sum.x - sum.y) + uNoise * (rnd(s) - 0.5);
  vec2 v = law.w * vec2(cos(h), sin(h)) + 0.8 * pull;
  vec4 next = vec4(0.0, 0.0, mod(h, TAU), N);
#endif
  next.xy = wrapPos(p + v + flowAt(p / WORLD));
  if (uWalled && textureLod(uTerrain, next.xy / WORLD, 0.0).r > 0.5) {
    next.xy = p;
#if LAW == 0
    next.zw = -0.5 * v;
#else
    next.z = rnd(s) * TAU;
#endif
    if (textureLod(uTerrain, p / WORLD, 0.0).r > 0.5) next.xy = wrapPos(p + 8.0 * (vec2(rnd(s), rnd(s)) - 0.5));
  }
  o = next;
}`;

const INIT = `${PRELUDE}
uniform float uSeed;
out vec4 o;
void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  uint s = pcg(uint(id.x + id.y * 4096) + uint(uSeed) * 733u);
  o = vec4(vec2(rnd(s), rnd(s)) * WORLD, 0.0, 0.0);
#if LAW == 1
  o.z = rnd(s) * TAU;
#endif
}`;

// Which dye a particle takes. Under the primordial law there is one kind, and it shows how crowded
// it is: drifters, the walls of cells, and their packed middles.
const COLOUR = `${TINT}
#if LAW == 0
vec3 colour(int id, float crowd) { return tint(id % uKinds); }
#else
vec3 colour(int id, float crowd) {
  float wall = smoothstep(11.0, 16.0, crowd), core = smoothstep(30.0, 38.0, crowd);
  return vec3(1.0 - wall, wall * (1.0 - core), core);
}
#endif
`;

const WAKE_VS = `${PRELUDE}${SCATTER}
uniform sampler2D uState;
uniform int uBits, uKinds;
uniform vec2 uSize;
uniform float uAmount;
flat out vec4 vInk;
${COLOUR}
void main() {
  int id = AGENT;
  vec4 b = texelFetch(uState, ivec2(id & ((1 << uBits) - 1), id >> uBits), 0);
  vInk = vec4(colour(id, b.w) * uAmount, 0.0);
  put(b.xy / WORLD * uSize, uSize);
}`;
const FLAT_FS = `#version 300 es
precision highp float;
flat in vec4 vInk;
out vec4 o;
void main() { o = vInk; }`;

const FADE = `${PRELUDE}
uniform sampler2D uWake;
uniform vec2 uSize;
uniform float uFade;
out vec4 o;
void main() {
  vec2 px = 1.0 / uSize, uv = gl_FragCoord.xy * px, h = 0.5 * px;
  vec4 b = 0.25 * (textureLod(uWake, uv + h, 0.0) + textureLod(uWake, uv - h, 0.0)
    + textureLod(uWake, uv + vec2(h.x, -h.y), 0.0) + textureLod(uWake, uv + vec2(-h.x, h.y), 0.0));
  o = max(mix(texelFetch(uWake, ivec2(gl_FragCoord.xy), 0), b, 0.7) * uFade - 1e-5, 0.0);
}`;

// A triangle around each disc, at screen resolution, in the colour the optics give it.
const BODY_VS = `${PRELUDE}
uniform sampler2D uState;
uniform int uBits, uKinds;
uniform vec4 uView;     // centre x, y, pixels per unit, radius
uniform vec4 uPort;     // viewport offset and size in clip space of the full target
uniform vec2 uRes, uMiddle;  // each body is drawn once, in the copy of the dish around the middle
uniform vec3 uInk[4];   // three dyes, and the ink of hawks
uniform float uThick;
flat out vec4 vInk;
out vec2 vAt;
${COLOUR}
void main() {
  int id = gl_VertexID / 3, corner = gl_VertexID % 3;
  vec4 b = texelFetch(uState, ivec2(id & ((1 << uBits) - 1), id >> uBits), 0);
  vec3 c = colour(id, b.w);
  vInk = vec4(uInk[0] * c.r + uInk[1] * c.g + uInk[2] * c.b, uThick);
  vAt = corner == 0 ? vec2(0.0, 2.0) : (corner == 1 ? vec2(-1.7321, -1.0) : vec2(1.7321, -1.0));
  vec2 w = wrapDelta(b.xy - uMiddle) + uMiddle - uView.xy + max(uView.w, 1.1 / uView.z) * vAt;
  gl_Position = vec4(uPort.xy + w * uView.z / uRes * 2.0 * uPort.zw, 0.0, 1.0);
}`;
const BODY_FS = `#version 300 es
precision highp float;
flat in vec4 vInk;
in vec2 vAt;
out vec4 o;
void main() {
  float l = length(vAt), w = fwidth(l);
  // A little darker at the rim, like a cell wall.
  o = vInk * (1.0 - smoothstep(1.0 - w, 1.0 + 0.4 * w, l)) * (0.72 + 0.28 * smoothstep(0.35, 0.95, l));
}`;

const DEG = Math.PI / 180;

export class Particles {
  constructor(gpu) {
    this.gpu = gpu;
    this.cache = new Map();
    this.fade = gpu.program(FADE);
    this.bin = gpu.program(BIN_FS, { vertex: BIN_VS });
    this.plots = this.rule = null;
    this.tick = 0;
    this.size = [512, 256];
    this.wake = gpu.pair(512, 256, 'rgba16f', { linear: true });
    this.slots = gpu.target(...TABLE, 'r32ui');
    this.populate(8192);
  }

  populate(count) {
    if (this.count === count) return false;
    this.gpu.free(this.state);
    const bits = Math.round(Math.log2(count));
    this.count = 1 << bits;
    this.bits = Math.ceil(bits / 2);
    this.state = this.gpu.pair(1 << this.bits, this.count >> this.bits, 'rgba32f');
    return true;
  }

  get view() { return this.wake.read; }

  *ahead() { for (let l = 0; l < LAWS.length; l++) for (const [name, src, vertex] of [['move', MOVE], ['wake', FLAT_FS, WAKE_VS], ['body', BODY_FS, BODY_VS], ['init', INIT]]) yield () => this.prog(name, src, vertex && { vertex }, l); }

  prog(name, src, options, law = this.law) {
    const plots = this.plots && name === 'move', key = `${name}${law}${plots ? 'p' : ''}`;
    let v = this.cache.get(key);
    if (!v) this.cache.set(key, (v = this.gpu.program(src, { ...options, defines: { LAW: law, ...(plots ? { PLOTS: this.plots.length } : {}) } })));
    return v;
  }

  // Returns true when the old state means nothing under the new law.
  setRule(rule) {
    const law = Math.max(0, LAWS.indexOf(rule.law)), restart = this.law !== undefined && this.law !== law;
    this.rule = rule;
    this.law = law;
    this.gather();
    return restart;
  }

  // rules: one per plot, all with the same law and kinds.
  setPlots(rules) { this.plots = rules; this.gather(); }

  gather() {
    const rules = this.plots || [this.rule];
    const reach = Math.max(8, ...rules.map((r) => r.radius));
    this.cells = [Math.max(3, Math.floor(1024 / reach)), Math.max(3, Math.floor(512 / reach))];
    this.laws = new Float32Array(rules.flatMap((r) => (this.law === 0
      ? [r.radius, r.core, 0.004 * r.radius * r.strength, 1 - r.drag]
      : [r.radius, r.turn * DEG, r.crowdTurn * DEG, r.pace * r.radius])));
    this.feel = new Float32Array(36 * rules.length);
    rules.forEach((r, n) => (r.matrix || []).forEach((row, i) => row.forEach((v, j) => { this.feel[n * 36 + i * 6 + j] = v; })));
    this.kinds = this.law === 0 ? this.rule.kinds : 1;
  }

  step(env, batch) {
    const g = this.gpu, r = this.rule, frame = env.seed + this.tick;
    const ids = { uState: this.state.read, uBits: this.bits, uKinds: this.kinds };
    g.clear(this.slots);
    g.scatter(this.bin, this.slots, this.count, { ...ids, uFrame: frame, uCells: this.cells, uTable: TABLE });
    g.step(this.prog('move', MOVE), this.state, {
      ...ids, uSlots: this.slots, uTerrain: env.terrain, uWalled: env.walled, uCells: this.cells, uFrame: frame,
      uSense: env.senses[4], uAware: env.aware.particles, uFlow: env.flow, uMoving: env.moving,
      uLaw: this.laws, uFeel: this.feel, uNoise: r.noise * (this.law ? DEG : 1), ...strokeValues(batch),
    });
    g.step(this.fade, this.wake, { uWake: this.wake.read, uSize: this.size, uFade: r.wake });
    g.scatter(this.prog('wake', FLAT_FS, { vertex: WAKE_VS }), this.wake.read, this.count, {
      ...ids, uState: this.state.read, uSize: this.size, uAmount: 1.2 * (1 - r.wake),
    }, { additive: true });
    this.tick++;
  }

  drawBodies(target, view, port, res, ink, thick) {
    this.gpu.shapes(this.prog('body', BODY_FS, { vertex: BODY_VS }), target, this.count, {
      uState: this.state.read, uBits: this.bits, uKinds: this.kinds,
      uView: [view.x, view.y, view.scale, this.rule.size], uPort: port, uRes: res, uMiddle: view.middle || [view.x, view.y], uInk: ink, uThick: thick,
    });
  }

  get moment() { return [this.state.read, this.wake.read]; }
  recall() {}

  reset(random) {
    this.gpu.pass(this.prog('init', INIT), this.state.read, { uSeed: Math.floor(random() * 60000) });
    this.gpu.clear(this.wake.read);
  }

  clear() { this.reset(Math.random); }
}
