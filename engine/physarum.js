// Physarum: up to four million agents that smell a trail, turn towards it, and lay more of it
// (Jones 2010), with sensor reach and stride that can respond to trail strength.
//
// Agent state lives in a texture (x, y, heading, alive); its strain follows from its index. A
// fragment pass moves everyone, then each agent is drawn as one additive pixel to lay the trail.
//
// Smelling is the expensive part, so the pass that spreads the trail also writes a "scent"
// texture: for each strain, how attractive every place is, with rivals, food, salt, walls and the
// other organisms already added up. An agent then needs three reads instead of nine.

import { PRELUDE, SENSE, FLOW, STROKE, SCATTER, strokeValues } from './gpu.js';

const MOVE = `${PRELUDE}${FLOW}${STROKE}
uniform sampler2D uAgents, uTrail, uTerrain;
#if STRAINS > 1
uniform sampler2DArray uScent;
#else
uniform sampler2D uScent;
#endif
uniform vec4 uGait[PLOTS];   // reach, reach gain, sensor angle, turn
uniform vec4 uPace[PLOTS];   // stride, stride gain, jitter
uniform bool uWalled, uResponsive;
uniform int uFrame;
out vec4 o;
void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  vec4 a = texelFetch(uAgents, id, 0);
  uint s = pcg(uint(id.x + id.y * 4096) ^ pcg(uint(uFrame)));

  bool dead = a.w < 0.5;
  if (uStrokes > 0) {
    float m = dead ? 0.0 : strokeMask(a.xy);
    if (uBrush.z > 0.5) {
      if (m > 0.5) { o = vec4(a.xyz, 0.0); return; }
    } else if (rnd(s) < (dead ? 0.03 : 0.006)) {
      // Seeding revives the dead first, and recruits a few of the living.
      float r = sqrt(rnd(s)) * uBrush.x * 0.8, t = rnd(s) * TAU;
      vec4 line = uStroke[int(rnd(s) * float(uStrokes))];
      o = vec4(wrapPos(mix(line.xy, line.zw, rnd(s)) + r * vec2(cos(t), sin(t))), t, 1.0);
      return;
    }
  }
  if (dead) { o = a; return; }

#if STRAINS > 1
  int strain = (id.x + id.y * textureSize(uAgents, 0).x) % STRAINS;
  #define SMELL(at) textureLod(uScent, vec3((at) / WORLD, float(strain)), 0.0).r
#else
  #define SMELL(at) textureLod(uScent, (at) / WORLD, 0.0).r
#endif
  int plot = plotAt(a.xy);
  vec4 gait = uGait[plot], pace = uPace[plot];
  float reach = gait.x, stride = pace.x;
  if (uResponsive) {
    float here = min(dot(textureLod(uTrail, a.xy / WORLD, 0.0).rgb, vec3(1.0)), 6.0);
    reach = max(reach + gait.y * here, 0.5);
    stride = max(stride + pace.y * here, 0.02);
  }
  float h = a.z, c = cos(gait.z), n = sin(gait.z);
  vec2 dir = reach * vec2(cos(h), sin(h));
  float F = SMELL(a.xy + dir);
  float L = SMELL(a.xy + vec2(c * dir.x - n * dir.y, n * dir.x + c * dir.y));
  float R = SMELL(a.xy + vec2(c * dir.x + n * dir.y, c * dir.y - n * dir.x));
  float turn = gait.w * (0.7 + 0.6 * rnd(s));
  if (F < L && F < R) h += rnd(s) < 0.5 ? turn : -turn;
  else if (L > R && L > F) h += turn;
  else if (R > L && R > F) h -= turn;
  h += (rnd(s) - 0.5) * pace.z;

  vec2 p = wrapPos(a.xy + stride * vec2(cos(h), sin(h)) + flowAt(a.xy / WORLD));
  if (uWalled && textureLod(uTerrain, p / WORLD, 0.0).r > 0.5) {
    p = a.xy;
    h = rnd(s) * TAU;
    if (textureLod(uTerrain, p / WORLD, 0.0).r > 0.5) p = wrapPos(p + 6.0 * vec2(cos(h), sin(h)));
  }
  o = vec4(p, mod(h, TAU), a.w);
}`;

const DEPOSIT_VS = `${PRELUDE}${SCATTER}
uniform sampler2D uAgents;
uniform int uBits, uFrom;
uniform vec2 uSize;
uniform vec4 uDrop[PLOTS];
flat out vec4 vInk;
void main() {
  int id = AGENT + uFrom;
  vec4 a = texelFetch(uAgents, ivec2(id & ((1 << uBits) - 1), id >> uBits), 0);
  if (a.w < 0.5) { vInk = vec4(0.0); hide(); return; }
  int k = id % STRAINS;
  vInk = vec4(k == 0, k == 1, k == 2, 0.0) * uDrop[plotAt(a.xy)].x * 2.0;
  put(a.xy / WORLD * uSize, uSize);
}`;
const DEPOSIT_FS = `#version 300 es
precision mediump float;
flat in highp vec4 vInk;
out vec4 o;
void main() { o = vInk; }`;

// Smell saturates. Above the limit every direction seems equal, so crowds spill outward.
const SCENT = `
uniform mat3 uLove;   // column s: how strain s feels about each strain's trail
layout(location = LAST) out vec4 s0;
#if STRAINS > 1
layout(location = LAST1) out vec4 s1;
#endif
#if STRAINS > 2
layout(location = LAST2) out vec4 s2;
#endif
void scent(vec3 trail, float limit, float told) {
  vec3 s = min(trail, vec3(limit)) * uLove + told;
  s0 = vec4(s.x);
#if STRAINS > 1
  s1 = vec4(s.y);
#endif
#if STRAINS > 2
  s2 = vec4(s.z);
#endif
}
`;

// Four bilinear taps cover the 3 x 3 neighbourhood.
const SPREAD = `${PRELUDE}
#define LAST 1
#define LAST1 2
#define LAST2 3
${STROKE}${SENSE}${SCENT}
uniform sampler2D uTrail, uTerrain;
uniform vec2 uSize;
uniform vec4 uFade[PLOTS];   // decay, spread, leak, limit
uniform bool uGround;
layout(location = 0) out vec4 o0;
void main() {
  vec2 px = 1.0 / uSize, uv = gl_FragCoord.xy * px, h = 0.5 * px;
  vec4 fade = uFade[plotAt(uv * WORLD)];
  vec4 c = texelFetch(uTrail, ivec2(gl_FragCoord.xy), 0);
  vec4 b = 0.25 * (textureLod(uTrail, uv + h, 0.0) + textureLod(uTrail, uv - h, 0.0)
    + textureLod(uTrail, uv + vec2(h.x, -h.y), 0.0) + textureLod(uTrail, uv + vec2(-h.x, h.y), 0.0));
  vec4 t = mix(c, b, fade.y) * fade.x;
  if (uGround) {
    // Food leaks attractant into the trail, so it can be smelled from further off than it is wide.
    vec4 ground = textureLod(uTerrain, uv, 0.0);
    t.rgb += fade.z * ground.g;
    t *= (1.0 - step(0.5, ground.r)) * (1.0 - 0.5 * min(ground.b, 1.0));
  }
  if (uStrokes > 0 && uBrush.z > 0.5) t *= 1.0 - strokeMask(uv * WORLD);
  t = max(t - 1e-5, 0.0);
  o0 = t;
  scent(t.rgb, fade.w, sense(uv));
}`;

const SNIFF = `${PRELUDE}
#define LAST 0
#define LAST1 1
#define LAST2 2
${SENSE}${SCENT}
uniform sampler2D uTrail;
uniform vec2 uSize;
uniform vec4 uFade[PLOTS];
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  scent(texelFetch(uTrail, ivec2(gl_FragCoord.xy), 0).rgb, uFade[plotAt(uv * WORLD)].w, sense(uv));
}`;

const INIT = `${PRELUDE}
uniform int uKind, uStrains, uWidth;
uniform float uSeed, uAlive, uR;
uniform vec2 uAt;
out vec4 o;
void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  uint s = pcg(uint(id.x + id.y * 4096) + uint(uSeed) * 977u);
  int strain = (id.x + id.y * uWidth) % uStrains;
  vec2 p = vec2(rnd(s), rnd(s)) * WORLD;
  float h = rnd(s) * TAU;
  if (uKind == 1) { p = wrapPos(uAt + sqrt(rnd(s)) * uR * vec2(cos(h), sin(h))); h += PI * step(60.0, uR); }
  if (uKind == 2) { float r = uR * (1.0 + 0.08 * rnd(s)); p = uAt + r * vec2(cos(h), sin(h)); h += PI + 0.6; }
  if (uKind == 3) {
    int n = int(rnd(s) * 6.0) * uStrains + strain;  // each colony holds one strain
    uint k = pcg(uint(n) + uint(uSeed) * 31u);
    vec2 c = vec2(rnd(k), rnd(k)) * WORLD;
    p = wrapPos(c + sqrt(rnd(s)) * 26.0 * vec2(cos(h), sin(h)));
  }
  o = vec4(p, h, uAlive);
}`;

export const STARTS = ['scatter', 'disc', 'ring', 'colonies'];
const FORMATS = [, 'r16f', 'rg16f', 'rgba16f'];
const DEG = Math.PI / 180;

export class Physarum {
  constructor(gpu) {
    this.gpu = gpu;
    this.cache = new Map();
    this.init = gpu.program(INIT);
    this.plots = null;
    this.tick = 0;
    this.resize(1024);
    this.populate(1 << 18);
  }

  // One strain needs one channel: a quarter of the memory traffic of three.
  resize(w, strains = this.strains || 1) {
    if (this.w === w && this.strains === strains) return false;
    const g = this.gpu;
    if (this.trail) {
      for (const t of [this.trail.read, this.trail.write]) g.gl.deleteFramebuffer(t.both.fbo);
      g.free(this.trail, this.scent);
    }
    this.strains = strains;
    this.w = w; this.h = w / 2;
    this.size = [this.w, this.h];
    this.trail = g.pair(this.w, this.h, FORMATS[strains], { linear: true });
    // Each agent smells only for its own strain, so the strains are kept apart.
    this.scent = strains > 1 ? g.stack(this.w, this.h, strains, 'r16f', { linear: true }) : g.target(this.w, this.h, 'r16f', { linear: true });
    for (const t of [this.trail.read, this.trail.write]) t.both = g.multi(t, this.scent);
    return true;
  }

  // count must be a power of two.
  populate(count) {
    if (this.count === count) return false;
    this.gpu.free(this.agents);
    const bits = Math.round(Math.log2(count));
    this.count = 1 << bits;
    this.bits = Math.ceil(bits / 2);
    this.aw = 1 << this.bits;
    this.agents = this.gpu.pair(this.aw, this.count / this.aw, 'rgba32f');
    return true;
  }

  get view() { return this.trail.read; }

  *ahead() { for (let s = 1; s <= 3; s++) for (const [name, src, vertex] of [['move', MOVE], ['deposit', DEPOSIT_FS, DEPOSIT_VS], ['spread', SPREAD], ['sniff', SNIFF]]) yield () => this.prog(name, src, vertex && { vertex }, s); }

  prog(name, src, options, strains = this.strains) {
    const defines = { STRAINS: strains, ...(this.plots ? { PLOTS: this.plots.length } : {}) };
    const key = name + strains + (this.plots ? 'p' : '');
    let v = this.cache.get(key);
    if (!v) this.cache.set(key, (v = this.gpu.program(src, { ...options, defines })));
    return v;
  }

  setRule(rule) {
    this.rule = rule;
    const restart = this.resize(this.w, rule.strains);
    const like = 1, c = rule.rivalry ?? -0.5;
    // Rivalry spreads evenly; "chase" makes strain 1 follow 2, 2 follow 3, 3 follow 1.
    const m = new Float32Array(9);
    for (let s = 0; s < 3; s++) {
      for (let t = 0; t < 3; t++) {
        let v = s === t ? like : c;
        if (rule.chase && s !== t) v = (s + 1) % 3 === t ? 0.8 : -0.9;
        m[s * 3 + t] = v;
      }
    }
    this.love = m;
    this.gather();
    return restart;
  }

  // rules: one per plot, all with the same number of strains.
  setPlots(rules) { this.plots = rules; this.gather(); }

  // The numbers of every plot, as the shaders want them.
  gather() {
    const rules = this.plots || [this.rule], flat = (f) => new Float32Array(rules.flatMap(f));
    // Equilibrium trail = deposit / (1 - decay), so scale by both to keep "1.0" meaning "average".
    const perPixel = this.count / (this.w * this.h);
    this.gait = flat((r) => [r.reach, r.reachGain, r.angle * DEG, r.turn * DEG]);
    this.pace = flat((r) => [r.stride, r.strideGain, r.jitter * DEG, 0]);
    this.fade = flat((r) => [r.decay, r.spread, 1.6 * (r.appetite ?? 1) * (1 - r.decay), r.limit ?? 12]);
    this.drop = flat((r) => [(r.deposit * (1 - r.decay)) / perPixel * 0.5, 0, 0, 0]);
    this.responsive = rules.some((r) => r.reachGain || r.strideGain);
  }

  step(env, batch) {
    const g = this.gpu, stroke = strokeValues(batch);
    g.step(this.prog('move', MOVE), this.agents, {
      uAgents: this.agents.read, uScent: this.scent, uTrail: this.trail.read, uTerrain: env.terrain,
      uWalled: env.walled, uResponsive: this.responsive, uFlow: env.flow, uMoving: env.moving,
      uGait: this.gait, uPace: this.pace, uFrame: env.seed + this.tick, ...stroke,
    });
    // Half of them lay a double trail at each step, and the other half at the next. It fades slowly enough
    // for the trail to be the same, and this is the dearest part of the step.
    const half = this.count >> 1;
    g.scatter(this.prog('deposit', DEPOSIT_FS, { vertex: DEPOSIT_VS }), this.trail.read, half, {
      uAgents: this.agents.read, uBits: this.bits, uFrom: this.tick & 1 ? half : 0, uSize: this.size, uDrop: this.drop,
    }, { additive: true });
    g.pass(this.prog('spread', SPREAD), this.trail.write.both, {
      uTrail: this.trail.read, uTerrain: env.terrain, uGround: env.touched, uSize: this.size, uFade: this.fade,
      uSense: env.senses[1], uAware: env.aware.physarum, uLove: this.love, ...stroke,
    });
    this.trail.swap();
    this.tick++;
  }

  get moment() { return [this.agents.read, this.trail.read]; }
  recall(env) {
    this.gpu.pass(this.prog('sniff', SNIFF), this.scent, {
      uTrail: this.trail.read, uSize: this.size, uFade: this.fade, uLove: this.love, uSense: env.senses[1], uAware: env.aware.physarum,
    });
  }

  reset(random) {
    const r = this.rule;
    this.gpu.pass(this.init, this.agents.read, {
      uKind: Math.max(0, STARTS.indexOf(r.start)), uStrains: r.strains, uWidth: this.aw, uSeed: Math.floor(random() * 60000), uAlive: 1,
      uAt: r.at || [512, 256], uR: r.startR || 150,
    });
    this.gpu.clear(this.trail.read);
    this.gpu.clear(this.scent);
  }

  clear() {
    this.gpu.pass(this.init, this.agents.read, { uKind: 0, uStrains: this.rule.strains, uWidth: this.aw, uSeed: 1, uAlive: 0 });
    this.gpu.clear(this.trail.read);
    this.gpu.clear(this.scent);
  }
}
