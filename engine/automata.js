// Cellular automata on a grid of cells that all follow one small table. Four families:
//
//   life     counts its eight neighbours: born with these, survives with those (Conway's is
//            B3/S23). With more than two states, cells that fail to survive fade through the rest
//            and block the space meanwhile (Generations).
//   bugs     Larger than Life (Evans): the same idea with a neighbourhood many cells wide and
//            ranges instead of tables, so gliders become animals.
//   cyclic   each state is eaten by the next, the last by the first (Griffeath): noise turns to
//            droplets, droplets to spirals.
//   neural   one tiny convolution and an activation, over and over, like a neural network with a
//            single weight table. Values are continuous.
//
// Generations are slower than frames, so the picture fades from each to the next.

import { PRELUDE, SENSE, FLOW, STROKE, FINE, strokeValues } from './gpu.js';

export const FAMILIES = ['life', 'bugs', 'cyclic', 'neural'];
export const ACTIVATIONS = ['wave', 'bell', 'well', 'slime', 'rise', 'sine'];

// State: x is the cell (0 dead, 1 alive, 2 and up fading; or a value), y a memory of recent life.
const STEP = `${PRELUDE}${SENSE}${FLOW}
uniform sampler2D uState, uSum;
uniform vec2 uSize;
uniform vec4 uTable[PLOTS];    // life: born, survives (bit masks), states | bugs: born from-to, survives from-to | cyclic: states, needed | neural: corner, edge, centre, activation
uniform vec4 uMore[PLOTS];     // neural: gain and offset of the activation | bugs: reach | life and bugs: chance of a spark
uniform int uFrame;
uniform float uSpan;           // steps in this generation
out vec4 o;
ivec2 mask;
float at(ivec2 q) { return texelFetch(uState, q & mask, 0).x; }
// Life from nothing: now and then a small block of cells fills with a random pattern.
bool spark(ivec2 p, int bits, float chance) {
  if (chance <= 0.0) return false;
  ivec2 b = p >> bits;
  uint k = pcg(uint(b.x + b.y * 4096) ^ pcg(uint(uFrame) + 31u));
  if (rnd(k) >= chance) return false;
  k = pcg(uint(p.x + p.y * 4096) ^ pcg(uint(uFrame) + 57u));
  return rnd(k) < 0.6;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  mask = ivec2(uSize) - 1;
  vec2 uv = gl_FragCoord.xy / uSize;
  float s = sense(uv);
  if (s < WALL) { o = vec4(0.0); return; }
  uint h = pcg(uint(p.x + p.y * 4096) ^ pcg(uint(uFrame)));
  if (uMoving) {
    // Cells cannot move by fractions, so blocks of them move by whole cells, now and then.
    uint b = pcg(uint((p.x >> 3) + (p.y >> 3) * 512) ^ pcg(uint(uFrame) + 7u));
    vec2 f = flowAt((vec2(p >> 3) * 8.0 + 4.0) / uSize) * uSize / WORLD * uSpan;
    p -= ivec2(floor(clamp(f, -8.0, 8.0) + vec2(rnd(b), rnd(b))));
  }
  int plot = plotAt(uv * WORLD);
  vec4 t = uTable[plot];
  vec2 me = texelFetch(uState, p & mask, 0).xy;
  float c = me.x, next = c, warm = me.y;
#if FAMILY == 0
  int n = 0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) if (i != 0 || j != 0) n += at(p + ivec2(i, j)) == 1.0 ? 1 : 0;
  if (c == 0.0) next = float((int(t.x) >> n) & 1);
  else if (c > 1.0) next = c + 1.0 >= t.z ? 0.0 : c + 1.0;
  else next = ((int(t.y) >> n) & 1) == 1 ? 1.0 : (t.z > 2.0 ? 2.0 : 0.0);
  if (s > 0.0 && next == 0.0 && rnd(h) < 0.05 * s) next = 1.0;
  if (s < 0.0 && next == 1.0 && rnd(h) < -0.3 * s) next = 0.0;
  if (next == 0.0 && spark(p, 2, uMore[plot].y)) next = 1.0;
  warm = max(warm * 0.92 - 0.004, next == 1.0 ? 1.0 : 0.0);
#elif FAMILY == 1
  int R = int(uMore[plot].x);
  float n = 0.0;
  for (int j = -R; j <= R; j++) n += texelFetch(uSum, (p + ivec2(0, j)) & mask, 0).x;
  n = n + 6.0 * s;
  next = c > 0.5 ? step(t.z, n) * step(n, t.w) : step(t.x, n) * step(n, t.y);
  if (spark(p, 4, uMore[plot].y * 4.0)) next = 1.0;
  warm = max(warm * 0.93 - 0.004, next);
#elif FAMILY == 2
  float want = c + 1.0 >= t.x ? 0.0 : c + 1.0;
  int n = 0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) n += at(p + ivec2(i, j)) == want ? 1 : 0;
  if (float(n) >= t.y || (s > 0.0 && rnd(h) < 0.1 * s)) next = want;
  if (s < 0.0 && rnd(h) < -s) next = c;
  warm = 1.0;
#else
  float x = t.x * (at(p + ivec2(-1, -1)) + at(p + ivec2(1, -1)) + at(p + ivec2(-1, 1)) + at(p + 1))
          + t.y * (at(p + ivec2(-1, 0)) + at(p + ivec2(1, 0)) + at(p + ivec2(0, -1)) + at(p + ivec2(0, 1))) + t.z * c;
  float a = uMore[plot].x, k = uMore[plot].y;
  int f = int(t.w);
  if (f == 0) next = abs(a * x);
  else if (f == 1) next = exp2(-a * (x - k) * (x - k));
  else if (f == 2) next = 1.0 - 1.0 / exp2(a * x * x);
  else if (f == 3) next = 1.0 - 1.0 / (a * x * x + 1.0);
  else if (f == 4) next = tanh(a * x) * 0.5 + 0.5;
  else next = 0.5 + 0.5 * sin(a * x);
  next = clamp(next + 0.08 * s, 0.0, 1.0);
  warm = mix(warm, abs(next - c), 0.25);
#endif
  o = vec4(next, warm, 0.0, 0.0);
}`;

const SUM = `${PRELUDE}
uniform sampler2D uState;
uniform int uReach;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), m = textureSize(uState, 0) - 1;
  float n = 0.0;
  for (int i = -uReach; i <= uReach; i++) n += texelFetch(uState, (p + ivec2(i, 0)) & m, 0).x;
  o = vec4(n);
}`;

const FILL = `
float fresh(uint h, float states) {
#if FAMILY == 0 || FAMILY == 1
  return rnd(h) < uDensity ? 1.0 : 0.0;
#elif FAMILY == 2
  return floor(rnd(h) * states);
#else
  return rnd(h);
#endif
}
`;
const PAINT = `${PRELUDE}${STROKE}
uniform sampler2D uState;
uniform vec2 uSize;
uniform float uDensity, uStates;
uniform int uFrame;
out vec4 o;
${FILL}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 c = texelFetch(uState, p, 0);
  if (strokeMask(gl_FragCoord.xy / uSize * WORLD) > 0.35) {
    uint h = pcg(uint(p.x + p.y * 4096) ^ pcg(uint(uFrame) + 3u));
    float v = uBrush.z > 0.5 ? 0.0 : fresh(h, uStates);
    c = vec4(v, min(v, 1.0), 0.0, 0.0);
  }
  o = c;
}`;

const INIT = `${PRELUDE}
uniform vec2 uSize;
uniform float uSeed, uDensity, uStates, uPatch;
out vec4 o;
${FILL}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  uint h = pcg(uint(p.x + p.y * 4096) + uint(uSeed) * 389u);
  float v = fresh(h, uStates);
  // Patches rather than an even spread, for rules that only live at an edge.
  if (uPatch > 0.0) v *= step(1.0 - uPatch, vnoise(gl_FragCoord.xy / uSize * vec2(16.0, 8.0), vec2(16.0, 8.0), uSeed));
  o = vec4(v, min(v, 1.0), 0.0, 0.0);
}`;

// Three dyes from two generations. For life: the living, the fading, and where life has been.
const VIEW = `${PRELUDE}${FINE}
uniform sampler2D uState, uLast;
uniform vec4 uTable[PLOTS];
uniform vec2 uSize;
uniform float uPhase;
out vec4 o;
vec3 dyes(vec2 c, float states) {
#if FAMILY == 0
  float fading = c.x > 1.0 ? 1.0 - (c.x - 1.0) / max(states - 1.0, 1.0) : 0.0;
  return vec3(c.x == 1.0 ? 1.0 : 0.0, 0.9 * fading, c.x == 0.0 ? 0.4 * c.y : 0.0);
#elif FAMILY == 1
  return vec3(c.x, c.x * 0.35 * c.y, 0.55 * (1.0 - c.x) * c.y);
#elif FAMILY == 2
  float a = TAU * c.x / max(states, 1.0);
  return max(vec3(cos(a), cos(a - TAU / 3.0), cos(a + TAU / 3.0)), 0.0) * vec3(1.0, 0.9, 0.9);
#else
  return vec3(c.x * c.x * 1.1, 0.9 * min(c.y * 1.6, 1.0), 0.35 * c.x * (1.0 - c.x));
#endif
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float states = 2.0;
#if FAMILY == 0
  states = uTable[plotAt(gl_FragCoord.xy / uSize * WORLD)].z;
#elif FAMILY == 2
  states = uTable[plotAt(gl_FragCoord.xy / uSize * WORLD)].x;
#endif
  vec3 a = dyes(texelFetch(uLast, p, 0).xy, states), b = dyes(texelFetch(uState, p, 0).xy, states);
  o = vec4(fine(mix(a, b, uPhase)), 1.0);
}`;

export class Automata {
  constructor(gpu) {
    this.gpu = gpu;
    this.cache = new Map();
    this.sum = gpu.program(SUM);
    this.plots = this.rule = null;
    this.tick = 0;
    this.phase = 1; // how far the picture has faded from the last generation to this one
    this.resize(512);
  }

  resize(w) {
    if (this.w === w) return false;
    this.w = w; this.h = w / 2;
    this.size = [this.w, this.h];
    this.gpu.free(this.state, this.view, this.row);
    this.state = this.gpu.pair(this.w, this.h, 'rg16f');
    this.view = this.gpu.target(this.w, this.h, 'rg11b10f', { linear: true });
    this.row = null;
    return true;
  }

  // Shaders that some other rule will want, for building in quiet moments.
  *ahead() { for (let f = 0; f < FAMILIES.length; f++) for (const [name, src] of [['step', STEP], ['view', VIEW], ['init', INIT]]) yield () => this.prog(name, src, f); }

  prog(name, src, family = this.family) {
    const plots = this.plots && (name === 'step' || name === 'view'), key = `${name}${family}${plots ? 'p' : ''}`;
    let v = this.cache.get(key);
    if (!v) this.cache.set(key, (v = this.gpu.program(src, { defines: { FAMILY: family, ...(plots ? { PLOTS: this.plots.length } : {}) } })));
    return v;
  }

  // Returns true when the old cells mean nothing under the new rule.
  setRule(rule) {
    const family = Math.max(0, FAMILIES.indexOf(rule.family)), old = this.rule;
    const restart = this.family !== undefined && (this.family !== family || (rule.family === 'cyclic' && old.states !== rule.states));
    this.rule = rule;
    this.family = family;
    if (rule.family === 'bugs' && !this.row) this.row = this.gpu.target(this.w, this.h, 'r16f');
    this.gather();
    return restart;
  }

  // rules: one per plot, all of the same family.
  setPlots(rules) { this.plots = rules; this.gather(); }

  gather() {
    const rules = this.plots || [this.rule];
    const mask = (list) => list.reduce((m, n) => m | (1 << n), 0);
    this.table = new Float32Array(rules.flatMap((r) => ({
      life: () => [mask(r.born), mask(r.survive), r.states, 0],
      bugs: () => [...r.birth, ...r.stay],
      cyclic: () => [r.states, r.need, 0, 0],
      neural: () => [...r.weights, Math.max(0, ACTIVATIONS.indexOf(r.activation))],
    }[r.family]())));
    this.more = new Float32Array(rules.flatMap((r) => (r.family === 'neural' ? [r.gain, r.offset, 0, 0] : [r.reach || 1, (r.spark || 0) * 1e-3, 0, 0])));
  }

  step(env) {
    this.waited = (this.waited || 0) + 1;
    this.phase += this.rule.pace;
    if (this.phase < 1 - 1e-6) return;
    this.phase = Math.min(this.phase - 1, 0.999);
    const g = this.gpu;
    if (this.row) g.pass(this.sum, this.row, { uState: this.state.read, uReach: this.rule.reach || 1 });
    g.step(this.prog('step', STEP), this.state, {
      uState: this.state.read, uSum: this.row || this.state.read, uSize: this.size, uTable: this.table, uMore: this.more, uSpan: this.waited,
      uFrame: env.seed + this.tick, uSense: env.senses[5], uAware: env.aware.automata, uFlow: env.flow, uMoving: env.moving,
    });
    this.waited = 0;
    this.tick++;
  }

  resolve() {
    this.gpu.pass(this.prog('view', VIEW), this.view, {
      uState: this.state.read, uLast: this.state.write, uTable: this.table, uSize: this.size,
      uPhase: this.rule.pace >= 1 ? 0.5 : Math.min(1, this.phase + this.rule.pace), uRound: this.gpu.truncates ? 0 : 0.5,
    });
  }

  brush(batch) {
    this.gpu.step(this.prog('paint', PAINT), this.state, {
      ...strokeValues(batch), uState: this.state.read, uSize: this.size, uDensity: this.rule.density ?? 0.35,
      uStates: this.rule.states || 2, uFrame: this.tick + batch.id,
    });
  }

  get moment() { return [this.state.read, this.state.write]; }
  recall() { this.phase = 0; }

  reset(random) {
    const values = {
      uSize: this.size, uSeed: Math.floor(random() * 60000), uDensity: this.rule.density ?? 0.35,
      uStates: this.rule.states || 2, uPatch: this.rule.patch ?? 0,
    };
    this.gpu.pass(this.prog('init', INIT), this.state.read, values);
    this.gpu.pass(this.prog('init', INIT), this.state.write, values);
    this.phase = 0;
  }

  clear() { this.gpu.clear(this.state.read); this.gpu.clear(this.state.write); }
}
