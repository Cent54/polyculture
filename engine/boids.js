// Boids (Reynolds 1987) with real pairwise neighbours for tens of thousands of birds.
//
// Neighbour search without compute shaders or sorting: every step each bird draws itself as one
// point into a table with 16 slots per grid cell, choosing its slot by hashing (id, step). Birds
// that collide in a slot hide each other for that step only, so the sampling is unbiased over
// time, and the cost per bird is fixed at 9 cells x 16 slots however dense the flock gets.
//
// A slot holds the position inside its cell plus velocity in half floats. Positions are stored
// as 1 + offset, so zero means empty and the two signs are free to carry the flock number.

import { PRELUDE, SENSE, FLOW, STROKE, SCATTER, strokeValues } from './gpu.js';

const SLOTS = 4;

const BIN_VS = `${PRELUDE}${SCATTER}
uniform sampler2D uBirds;
uniform int uBits, uFrame, uFlocks, uHawks;
uniform ivec2 uCells;
uniform vec2 uTable;
flat out vec4 vBird;
void main() {
  int id = AGENT;
  vec4 b = texelFetch(uBirds, ivec2(id & ((1 << uBits) - 1), id >> uBits), 0);
  uint h = pcg(uint(id) ^ pcg(uint(uFrame)));
  ivec2 cell = min(ivec2(b.xy / WORLD * vec2(uCells)), uCells - 1);
  ivec2 slot = ivec2(int(h & 3u), int((h >> 2u) & 3u));
  int flock = id < uHawks ? 3 : id % uFlocks;
  vec2 inside = 1.0 + b.xy - vec2(cell) * WORLD / vec2(uCells);
  vBird = vec4(inside * vec2((flock & 1) == 1 ? -1.0 : 1.0, (flock & 2) == 2 ? -1.0 : 1.0), b.zw);
  put(vec2(cell * ${SLOTS} + slot), uTable);
}`;
const FLAT_FS = `#version 300 es
precision highp float;
flat in vec4 vBird;
out vec4 o;
void main() { o = vBird; }`;

const FLY = `${PRELUDE}${SENSE}${FLOW}${STROKE}
uniform sampler2D uBirds, uSlots, uTerrain;
uniform ivec2 uCells;
uniform vec4 uLook[PLOTS];    // sight, space, cosine of the blind angle, top speed
uniform vec4 uUrge[PLOTS];    // separation, alignment, cohesion, wander
uniform vec4 uNerve[PLOTS];   // agility
uniform float uMin;
uniform int uFrame, uFlocks, uHawks, uBits;
uniform bool uWalled;
out vec4 o;
vec2 limit(vec2 v, float m) { float l = length(v); return l > m ? v * (m / l) : v; }
void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  int me = id.x + (id.y << uBits);
  vec4 b = texelFetch(uBirds, id, 0);
  uint s = pcg(uint(me) ^ pcg(uint(uFrame) + 77u));
  vec2 p = b.xy, v = b.zw;
  bool hawk = me < uHawks;
  int flock = hawk ? 3 : me % uFlocks, plot = plotAt(p);
  vec4 look = uLook[plot], urge = uUrge[plot];
  float uSight = look.x, uSpace = look.y, uBlind = look.z, uMax = look.w, uForce = uNerve[plot].x;
  float uSep = urge.x, uAli = urge.y, uCoh = urge.z, uWander = urge.w;

  if (uStrokes > 0 && !hawk) {
    float m = strokeMask(p);
    bool call = uBrush.z < 0.5 && rnd(s) < 0.02, banish = uBrush.z > 0.5 && m > 0.5;
    if (call || banish) {
      float t = rnd(s) * TAU, r = sqrt(rnd(s)) * uBrush.x;
      vec2 at = call ? uStroke[int(rnd(s) * float(uStrokes))].zw + r * vec2(cos(t), sin(t)) : p + (uBrush.x * 1.5 + 60.0 * rnd(s)) * vec2(cos(t), sin(t));
      o = vec4(wrapPos(at), uMax * 0.7 * vec2(cos(t), sin(t)));
      return;
    }
  }

  vec2 dir = v / max(length(v), 1e-4);
  vec2 sep = vec2(0.0), mean = vec2(0.0), centre = vec2(0.0), prey = vec2(0.0);
  float n = 0.0, seen = 0.0, near = 1e9;
  ivec2 cell = min(ivec2(p / WORLD * vec2(uCells)), uCells - 1);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 c = cell + ivec2(i, j);
    vec2 corner = vec2(c) * WORLD / vec2(uCells) - 1.0 - p;
    c = c - uCells * ivec2(floor(vec2(c) / vec2(uCells)));
    for (int k = 0; k < ${SLOTS * SLOTS}; k++) {
      vec4 q = texelFetch(uSlots, c * ${SLOTS} + ivec2(k & 3, k >> 2), 0);
      if (q.x == 0.0) continue;
      int f = (q.x < 0.0 ? 1 : 0) + (q.y < 0.0 ? 2 : 0);
      vec2 d = corner + abs(q.xy);
      float l2 = dot(d, d);
      if (l2 < 1e-3 || l2 > uSight * uSight) continue;
#if PLOTS > 1
      if (plotAt(p + d) != plot) continue; // neighbours over the fence do not count
#endif
      float l = sqrt(l2);
      if (hawk) { if (f < 3 && l < near) { near = l; prey = d + q.zw * 6.0; } continue; }
      if (dot(d, dir) < uBlind * l) continue;
      if (f == 3) continue;
      if (l < uSpace) sep -= d / l * (1.0 - l / uSpace);
      if (f == flock) { mean += q.zw; centre += d; n += 1.0; }
    }
  }

  vec2 a = vec2(0.0);
  if (hawk) {
    if (near < 1e8) a += normalize(prey) * uMax * 1.15 - v;
    else a += 0.15 * uMax * vec2(-dir.y, dir.x) * sin(float(uFrame) * 0.01 + float(me));
  } else {
    a += sep * uSep * uMax;
    if (n > 0.0) {
      a += uAli * (mean / n - v);
      a += uCoh * (centre / n) / uSight * uMax;
    }
    for (int k = 0; k < uHawks; k++) {
      vec4 h = texelFetch(uBirds, ivec2(k, 0), 0);
      vec2 d = wrapDelta(p - h.xy);
      float l = length(d);
      if (l < 70.0) a += d / max(l, 0.1) * (1.0 - l / 70.0) * uMax * 3.0;
    }
  }
  if (uAware) {
    // Turn along the gradient of whatever this flock has been told to like.
    const float e = 9.0;
    vec2 side = vec2(-dir.y, dir.x);
    float ahead = sense((p + dir * e * 1.6) / WORLD), left = sense((p + dir * e + side * e) / WORLD), right = sense((p + dir * e - side * e) / WORLD);
    a += uMax * (side * (left - right) * 2.2 + dir * (ahead - sense(p / WORLD)) * 0.8);
  }
  float t = (rnd(s) - 0.5) * PI;
  a += uWander * uMax * vec2(dir.x * cos(t) - dir.y * sin(t), dir.x * sin(t) + dir.y * cos(t)) * (rnd(s));
  a = limit(a, uForce * uMax);
  vec2 hand = flowAt(p / WORLD);
  v = v + a + hand * 0.35;
  float sp = length(v), top = uMax * (hawk ? 1.25 : 1.0);
  v = v / max(sp, 1e-4) * clamp(sp, uMin * uMax, top + length(hand));
  vec2 to = wrapPos(p + v);
  if (uWalled && textureLod(uTerrain, to / WORLD, 0.0).r > 0.5) {
    v = -v;
    to = wrapPos(p + v);
  }
  o = vec4(to, v);
}`;

const INIT = `${PRELUDE}
uniform float uSeed, uMax;
out vec4 o;
void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  uint s = pcg(uint(id.x + id.y * 4096) + uint(uSeed) * 577u);
  float t = rnd(s) * TAU;
  o = vec4(vec2(rnd(s), rnd(s)) * WORLD, uMax * 0.8 * vec2(cos(t), sin(t)));
}`;

const WAKE_VS = `${PRELUDE}${SCATTER}
uniform sampler2D uBirds;
uniform int uBits, uFlocks, uHawks;
uniform vec2 uSize;
uniform float uAmount;
flat out vec4 vBird;
void main() {
  int id = AGENT;
  vec4 b = texelFetch(uBirds, ivec2(id & ((1 << uBits) - 1), id >> uBits), 0);
  int k = id < uHawks ? 3 : id % uFlocks;
  vBird = vec4(k == 0, k == 1, k == 2, 0.0) * uAmount;
  put(b.xy / WORLD * uSize, uSize);
}`;

const FADE = `${PRELUDE}
uniform sampler2D uWake;
uniform vec2 uSize;
uniform float uFade;
out vec4 o;
void main() {
  vec2 px = 1.0 / uSize, uv = gl_FragCoord.xy * px, h = 0.5 * px;
  vec4 b = 0.25 * (textureLod(uWake, uv + h, 0.0) + textureLod(uWake, uv - h, 0.0)
    + textureLod(uWake, uv + vec2(h.x, -h.y), 0.0) + textureLod(uWake, uv + vec2(-h.x, h.y), 0.0));
  o = max(mix(texelFetch(uWake, ivec2(gl_FragCoord.xy), 0), b, 0.5) * uFade - 1e-5, 0.0);
}`;

// Bodies are drawn at screen resolution so they stay sharp at any zoom.
const BODY_VS = `${PRELUDE}
uniform sampler2D uBirds;
uniform int uBits, uFlocks, uHawks;
uniform vec3 uInk[4];   // three dyes, and the ink of hawks
uniform float uThick;
uniform vec4 uView;     // centre x, y, pixels per unit, body length
uniform vec2 uMiddle;   // each body is drawn once, in the copy of the dish around the middle
uniform vec4 uPort;     // viewport offset and size in clip space of the full target
uniform vec2 uRes;      // viewport size in pixels
flat out vec4 vInk;
out vec2 vAt;
void main() {
  int id = gl_VertexID / 3, corner = gl_VertexID % 3;
  vec4 b = texelFetch(uBirds, ivec2(id & ((1 << uBits) - 1), id >> uBits), 0);
  bool hawk = id < uHawks;
  int k = id % uFlocks;
  vInk = vec4(hawk ? uInk[3] : uInk[k], uThick);
  vec2 q = corner == 0 ? vec2(1.0, 0.0) : (corner == 1 ? vec2(-1.0, 0.62) : vec2(-1.0, -0.62));
  float size = uView.w * (hawk ? 3.0 : 1.0);
  size = max(size, 1.6 / uView.z);
  vec2 d = normalize(b.zw + vec2(1e-5, 0.0));
  vec2 w = wrapDelta(b.xy - uMiddle) + uMiddle - uView.xy + size * (d * q.x + vec2(-d.y, d.x) * q.y);
  vAt = q;
  vec2 clip = w * uView.z / uRes * 2.0;
  gl_Position = vec4(uPort.xy + clip * uPort.zw, 0.0, 1.0);
}`;
const BODY_FS = `#version 300 es
precision highp float;
flat in vec4 vInk;
in vec2 vAt;
out vec4 o;
void main() {
  // A notched dart: full at the nose, open at the tail.
  float notch = -0.45 - 0.55 * abs(vAt.y) / 0.62;
  float a = smoothstep(notch - 0.12, notch + 0.12, vAt.x);
  o = vInk * a;
}`;

export class Boids {
  constructor(gpu) {
    this.gpu = gpu;
    this.p = {
      bin: gpu.program(FLAT_FS, { vertex: BIN_VS }), fly: gpu.program(FLY), init: gpu.program(INIT),
      wake: gpu.program(FLAT_FS, { vertex: WAKE_VS }), fade: gpu.program(FADE),
      body: gpu.program(BODY_FS, { vertex: BODY_VS }),
    };
    this.plots = null;
    this.tick = 0;
    this.size = [512, 256];
    this.wake = gpu.pair(512, 256, 'rgba16f', { linear: true });
    // Large enough for the shortest sight distance the controls allow (8 units).
    this.slots = gpu.target(128 * SLOTS, 64 * SLOTS, 'rgba16f');
    this.populate(8192);
  }

  populate(count) {
    if (this.count === count) return false;
    this.gpu.free(this.birds);
    const bits = Math.round(Math.log2(count));
    this.count = 1 << bits;
    this.bits = Math.ceil(bits / 2);
    this.bw = 1 << this.bits;
    this.birds = this.gpu.pair(this.bw, this.count / this.bw, 'rgba32f');
    return true;
  }

  get view() { return this.wake.read; }

  setRule(rule) { this.rule = rule; this.gather(); }

  // rules: one per plot, all with the same flocks and hawks.
  setPlots(rules) { this.plots = rules; this.gather(); }

  // The numbers of every plot, as the shaders want them.
  gather() {
    const rules = this.plots || [this.rule], flat = (f) => new Float32Array(rules.flatMap(f));
    const sight = Math.max(...rules.map((r) => r.sight));
    this.cells = [Math.max(3, Math.floor(1024 / sight)), Math.max(3, Math.floor(512 / sight))];
    this.look = flat((r) => [r.sight, r.space, Math.cos(((360 - r.blind) / 2) * Math.PI / 180), r.speed]);
    this.urge = flat((r) => [r.separation, r.alignment, r.cohesion, r.wander]);
    this.nerve = flat((r) => [r.agility, 0, 0, 0]);
  }

  step(env, batch) {
    const g = this.gpu, r = this.rule;
    const frame = env.seed + this.tick;
    const ids = { uBirds: this.birds.read, uBits: this.bits, uFlocks: r.flocks, uHawks: r.hawks };
    if (this.plots) this.p.plots ||= g.program(FLY, { defines: { PLOTS: this.plots.length } });
    g.clear(this.slots);
    g.scatter(this.p.bin, this.slots, this.count, {
      ...ids, uFrame: frame, uCells: this.cells, uTable: [this.slots.w, this.slots.h],
    });
    g.step(this.plots ? this.p.plots : this.p.fly, this.birds, {
      ...ids, uSlots: this.slots, uTerrain: env.terrain, uWalled: env.walled, uCells: this.cells,
      uSense: env.senses[3], uAware: env.aware.boids, uFlow: env.flow, uMoving: env.moving,
      uLook: this.look, uUrge: this.urge, uNerve: this.nerve, uMin: 0.45, uFrame: frame, ...strokeValues(batch),
    });
    g.step(this.p.fade, this.wake, { uWake: this.wake.read, uSize: this.size, uFade: r.wake });
    g.scatter(this.p.wake, this.wake.read, this.count, {
      ...ids, uBirds: this.birds.read, uSize: this.size, uAmount: 1.6 * (1 - r.wake),
    }, { additive: true });
    this.tick++;
  }

  // view: { x, y, scale } with scale in pixels per world unit; port: where in clip space it goes.
  drawBodies(target, view, port, res, ink, thick) {
    const r = this.rule;
    this.gpu.shapes(this.p.body, target, this.count, {
      uBirds: this.birds.read, uBits: this.bits, uFlocks: r.flocks, uHawks: r.hawks,
      uView: [view.x, view.y, view.scale, r.body], uPort: port, uRes: res, uMiddle: view.middle || [view.x, view.y], uInk: ink, uThick: thick,
    });
  }

  get moment() { return [this.birds.read, this.wake.read]; }
  recall() {}

  reset(random) {
    this.gpu.pass(this.p.init, this.birds.read, { uSeed: Math.floor(random() * 60000), uMax: this.rule.speed });
    this.gpu.clear(this.wake.read);
  }

  clear() { this.reset(Math.random); }
}
