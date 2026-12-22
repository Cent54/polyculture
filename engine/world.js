// What the simulations share.
//
// terrain  what people paint. R = wall, G = food, B = salt.
// commons  two textures: how much of each of the six organisms is at each point (0..1), with
//          mipmaps. A small mip is the population of the dish by region, read back without stalling.
// senses   one number per place for each organism: how it feels about everything there, from its
//          row of the food web and the terrain. Up to four are written by one pass, so a simulation
//          reads one texel where it would otherwise read the commons and the terrain.
// flow     how the medium moves: currents and fixtures, plus the hands while they press.

import { PRELUDE, STROKE, strokeValues } from './gpu.js';

const COMMONS = `${PRELUDE}
uniform sampler2D uL, uP, uR, uB;
uniform vec4 uOn;
uniform vec2 uSize;
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec4 v = vec4(0.0);
  if (uOn.x > 0.0) { vec4 c = textureLod(uL, uv, 0.0); v.x = c.r + c.b; }
  if (uOn.y > 0.0) v.y = dot(textureLod(uP, uv, 0.0).rgb, vec3(0.55));
  if (uOn.z > 0.0) { vec4 c = textureLod(uR, uv, 0.0); v.z = uOn.z > 1.5 ? 0.6 * (c.r + c.g + c.b) : c.r; }
  if (uOn.w > 0.0) v.w = dot(textureLod(uB, uv, 0.0).rgb, vec3(3.0));
  o = 1.0 - exp(-1.3 * v);
}`;

// Particles and automata, in a texture of their own.
const COMMONS2 = `${PRELUDE}
uniform sampler2D uC, uA;
uniform vec4 uOn;
uniform vec2 uSize;
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize, v = vec2(0.0);
  if (uOn.x > 0.0) v.x = dot(textureLod(uC, uv, 0.0).rgb, vec3(3.0));
  if (uOn.y > 0.0) v.y = dot(textureLod(uA, uv, 0.0).rgb, vec3(1.0, 0.6, 0.0));
  o = vec4(1.0 - exp(-1.3 * v), 0.0, 1.0);
}`;

// How each organism takes food, salt and walls, how strongly it feels others, and from how far off.
const NATURE = [
  [0.7, 1.6, 24, 1, 0],   // lenia
  [0, 5, 24, 2.2, 0],     // physarum: its appetite is part of the rule
  [0.8, 1.5, 24, 1, 0],   // reaction
  [0.9, 1.6, 5, 1, 1],    // boids
  [1.2, 2, 6, 1.4, 1],    // particles
  [0.8, 1.5, 24, 1, 0],   // automata
];
const SENSES = `${PRELUDE}
uniform sampler2D uCommons, uCommons2, uTerrain;
uniform vec4 uCouple[4], uGround[4];   // feelings about the first four; food, salt, walls
uniform vec4 uCouple2[4];              // feelings about the last two, from afar, gain
uniform vec2 uSize;
uniform bool uTouched;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
layout(location = 3) out vec4 o3;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec4 c = textureLod(uCommons, uv, 1.0), far = textureLod(uCommons, uv, 3.0);
  vec2 c2 = textureLod(uCommons2, uv, 1.0).xy, far2 = textureLod(uCommons2, uv, 3.0).xy;
  vec4 g = uTouched ? textureLod(uTerrain, uv, 0.0) : vec4(0.0);
#define FEEL(k) vec4(uCouple2[k].w * (dot(mix(c, far, uCouple2[k].z), uCouple[k]) + dot(mix(c2, far2, uCouple2[k].z), uCouple2[k].xy)) + dot(g.gbr, uGround[k].xyz))
  o0 = FEEL(0);
  o1 = FEEL(1);
  o2 = FEEL(2);
  o3 = FEEL(3);
}`;

const PAINT = `${PRELUDE}${STROKE}
uniform sampler2D uTerrain;
uniform vec2 uSize;
uniform vec4 uChannel;
out vec4 o;
void main() {
  vec4 t = texelFetch(uTerrain, ivec2(gl_FragCoord.xy), 0);
  float m = strokeMask(gl_FragCoord.xy / uSize * WORLD);
  if (uBrush.z > 0.5) o = t * (1.0 - m);
  else o = clamp(max(t, uChannel * m), 0.0, 1.0);
}`;

// Food is eaten by whatever stands on it, and grows back in meadows that slowly move.
const WEAR = `${PRELUDE}
uniform sampler2D uTerrain, uCommons, uCommons2;
uniform vec2 uSize;
uniform float uFade, uEaten, uRegrow, uTime;
out vec4 o;
float meadow(vec2 p, float seed) { return vnoise(p / 64.0, vec2(16.0, 8.0), seed) * 0.7 + vnoise(p / 32.0, vec2(32.0, 16.0), seed + 5.0) * 0.3; }
void main() {
  vec4 t = texelFetch(uTerrain, ivec2(gl_FragCoord.xy), 0);
  vec2 uv = gl_FragCoord.xy / uSize;
  if (uFade < 1.0) t.gb = max(t.gb * uFade - 0.0002, 0.0);
  if (uEaten > 0.0) t.g = max(t.g - uEaten * (dot(textureLod(uCommons, uv, 0.0), vec4(1.0, 1.0, 0.6, 1.4)) + dot(textureLod(uCommons2, uv, 0.0).xy, vec2(1.2, 1.0))), 0.0);
  if (uRegrow > 0.0) {
    float k = floor(uTime), f = uTime - k;
    float m = mix(meadow(uv * WORLD, k), meadow(uv * WORLD, k + 1.0), f * f * (3.0 - 2.0 * f));
    t.g = min(1.0, t.g + uRegrow * smoothstep(0.6, 0.72, m) * (1.0 - t.r));
  }
  o = t;
}`;

const PRINT = `${PRELUDE}
uniform sampler2D uTerrain, uImage;
uniform vec2 uSize;
uniform vec4 uChannel;
out vec4 o;
void main() {
  vec4 t = texelFetch(uTerrain, ivec2(gl_FragCoord.xy), 0);
  vec2 uv = gl_FragCoord.xy / uSize;
  float v = textureLod(uImage, vec2(uv.x, 1.0 - uv.y), 0.0).r;
  o = clamp(max(t, uChannel * v), 0.0, 1.0);
}`;

// Walls between the plots of a breeding dish.
const FENCE = `${PRELUDE}
uniform vec2 uSize;
out vec4 o;
void main() {
  vec2 p = gl_FragCoord.xy / uSize * WORLD, d = abs(p - 256.0 * floor(p / 256.0 + 0.5));
  o = vec4(1.0 - smoothstep(3.5, 5.0, min(d.x, d.y)), 0.0, 0.0, 0.0);
}`;

// Currents that are always there. All but the well come from a stream function, so they carry
// things round without piling them up.
export const MAX_FIXTURES = 12;
export const CURRENTS = ['still', 'eddies', 'rolls', 'wind', 'tide'];
export const FIXTURES = ['whirl', 'pump', 'well', 'feeder'];
const CURRENT = `${PRELUDE}
uniform vec2 uSize;
uniform int uKind, uFixtures;
uniform vec4 uWeather;                 // speed, size, angle, time
uniform vec4 uPlace[${MAX_FIXTURES}];  // x, y, radius, strength
uniform vec2 uTurn[${MAX_FIXTURES}];   // kind, angle
out vec4 o;
float stream(vec2 p, vec2 per, float t) {
  float k = floor(t), f = t - k;
  return mix(vnoise(p, per, k), vnoise(p, per, k + 1.0), f * f * (3.0 - 2.0 * f));
}
void main() {
  vec2 p = gl_FragCoord.xy / uSize * WORLD, v = vec2(0.0), along = vec2(cos(uWeather.z), sin(uWeather.z));
  if (uKind == 1) {
    vec2 per = max(floor(WORLD / uWeather.y + 0.5), 2.0), q = p / WORLD * per;
    const float e = 0.08;
    float x = stream(q + vec2(e, 0.0), per, uWeather.w) - stream(q - vec2(e, 0.0), per, uWeather.w);
    float y = stream(q + vec2(0.0, e), per, uWeather.w) - stream(q - vec2(0.0, e), per, uWeather.w);
    v = vec2(y, -x) / (2.0 * e);
  } else if (uKind == 2) {
    vec2 q = p / WORLD * TAU * max(floor(WORLD / (2.0 * uWeather.y) + 0.5), 1.0);
    v = vec2(sin(q.x) * cos(q.y), -cos(q.x) * sin(q.y));
  } else if (uKind == 3) v = along;
  else if (uKind == 4) v = along * sin(uWeather.w * 2.0);
  v *= uWeather.x;
  for (int i = 0; i < uFixtures; i++) {
    int kind = int(uTurn[i].x);
    if (kind == 3) continue;
    vec2 d = wrapDelta(p - uPlace[i].xy);
    float r = uPlace[i].z * 0.42, q = dot(d, d) / (r * r), s = uPlace[i].w;
    if (q > 20.0) continue;
    if (kind == 0) v += s * vec2(-d.y, d.x) / r * exp(0.5 - 0.5 * q);
    else if (kind == 1) {
      vec2 a = vec2(cos(uTurn[i].y), sin(uTurn[i].y));
      vec2 grad = vec2(-a.y, a.x) - (a.x * d.y - a.y * d.x) * d / (r * r);
      v += s * 1.4 * vec2(grad.y, -grad.x) * exp(-0.5 * q);
    } else v -= s * d / r * exp(0.5 - 0.5 * q) * 0.7;
  }
  o = vec4(v, 0.0, 0.0);
}`;

export const MAX_HANDS = 8;
const HANDS = `${PRELUDE}
uniform sampler2D uBase;
uniform vec2 uSize;
uniform vec4 uHand[${MAX_HANDS}];   // x, y, pointer velocity
uniform float uMode[${MAX_HANDS}];  // which way each one turns, for mirrored swirls
uniform int uHands, uForce;
uniform vec2 uGrip;                 // radius, strength
uniform bool uMoved;
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize, p = uv * WORLD, v = uMoved ? textureLod(uBase, uv, 0.0).xy : vec2(0.0);
  for (int i = 0; i < uHands; i++) {
    vec2 d = wrapDelta(p - uHand[i].xy);
    float l = length(d), r = l / uGrip.x;
    if (r > 3.0) continue;
    float f = exp(-2.0 * r * r) * uGrip.y;
    vec2 n = d / max(l, 1e-3) * min(1.0, r * 4.0);
    if (uForce == 0) v += uHand[i].zw * f;
    else if (uForce == 1) v -= n * f * 2.2;
    else if (uForce == 2) v += n * f * 2.2;
    else v += vec2(-n.y, n.x) * f * 2.6 * uMode[i];
  }
  o = vec4(v, 0.0, 0.0);
}`;

// A close look at a small square of the commons, for following one creature.
const LOOK = 32;
const WINDOW = `${PRELUDE}
uniform sampler2D uCommons;
uniform vec2 uAt;
out vec4 o;
void main() { o = textureLod(uCommons, (uAt + (gl_FragCoord.xy - ${LOOK / 2}.0) * 2.0) / WORLD, 0.0); }`;

const REGIONS = [4, 2];
const TALLY = `${PRELUDE}
uniform sampler2D uCommons, uCommons2;
out vec4 o;
void main() {
  vec2 p = gl_FragCoord.xy, uv = vec2(mod(p.x, ${REGIONS[0]}.0) / ${REGIONS[0]}.0, p.y / ${REGIONS[1]}.0);
  float lod = ${Math.log2(512 / REGIONS[0])}.0;
  o = p.x < ${REGIONS[0]}.0 ? textureLod(uCommons, uv, lod) : textureLod(uCommons2, uv, lod);
}`;

// Reads a target back a few frames later instead of waiting for it.
export class Courier {
  constructor(gpu, w, h) {
    const gl = gpu.gl;
    Object.assign(this, { gpu, w, h, fence: null, data: new Float32Array(w * h * 4), pbo: gl.createBuffer() });
  }

  send(fbo, x = 0, y = 0) {
    const gl = this.gpu.gl;
    this.gpu.frame(fbo);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, this.data.byteLength, gl.STREAM_READ);
    gl.readPixels(x, y, this.w, this.h, gl.RGBA, gl.FLOAT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  }

  // True once, when what was sent has landed in this.data.
  landed() {
    const gl = this.gpu.gl;
    if (!this.fence || gl.clientWaitSync(this.fence, 0, 0) === gl.TIMEOUT_EXPIRED) return false;
    gl.deleteSync(this.fence);
    this.fence = null;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.data);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return true;
  }
}

export class World {
  constructor(gpu) {
    this.gpu = gpu;
    const p = (src) => gpu.program(src);
    this.p = {
      commons: p(COMMONS), senses: p(SENSES), paint: p(PAINT), wear: p(WEAR), print: p(PRINT), fence: p(FENCE),
      current: p(CURRENT), hands: p(HANDS), window: p(WINDOW), commons2: p(COMMONS2), tally: p(TALLY),
    };
    this.commons = gpu.target(512, 256, 'rgba16f', { linear: true, mips: true });
    this.commons2 = gpu.target(512, 256, 'rgba16f', { linear: true, mips: true });
    this.second = true;                 // is there anything in it?
    this.terrain = gpu.pair(1024, 512, 'rgba16f', { linear: true });
    this.senses = NATURE.map(() => gpu.target(512, 256, 'r16f', { linear: true }));
    this.spare = gpu.target(512, 256, 'r16f');
    this.sensing = [gpu.multi(...this.senses.slice(0, 4)), gpu.multi(...this.senses.slice(4), this.spare, gpu.target(512, 256, 'r16f'))];
    this.base = gpu.target(512, 256, 'rg16f', { linear: true });
    this.live = gpu.target(1024, 512, 'rg16f', { linear: true });
    this.touched = this.walled = false; // any terrain at all? lets organisms skip sensing it
    this.stale = true;                  // the senses no longer match the terrain or the food web
    this.population = NATURE.map(() => 0);
    this.regions = Array.from({ length: REGIONS[0] * REGIONS[1] }, () => NATURE.map(() => 0)); // the same by region
    this.season = 0;
    this.tally = gpu.target(REGIONS[0] * 2, REGIONS[1], 'rgba16f');
    this.counter = new Courier(gpu, this.tally.w, this.tally.h);
    this.window = gpu.target(LOOK, LOOK, 'rgba16f');
    this.scout = new Courier(gpu, LOOK, LOOK);
  }

  // ---- terrain ------------------------------------------------------------

  paint(batch, channel) {
    this.touched = this.stale = true;
    if (channel?.[0]) this.walled = true;
    this.gpu.step(this.p.paint, this.terrain, {
      uTerrain: this.terrain.read, uSize: [1024, 512], uChannel: channel || [0, 0, 0, 0], ...strokeValues({ ...batch, erase: !channel }),
    });
  }

  // source: a 1024 x 512 canvas whose red channel is the amount.
  print(source, channel) {
    const gl = this.gpu.gl;
    this.image ||= this.gpu.target(1024, 512, 'rgba8', { linear: true });
    this.gpu.hold(gl.TEXTURE_2D, this.image.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    this.touched = this.stale = true;
    if (channel[0]) this.walled = true;
    this.gpu.step(this.p.print, this.terrain, { uTerrain: this.terrain.read, uImage: this.image, uSize: [1024, 512], uChannel: channel });
  }

  fence() {
    this.gpu.pass(this.p.fence, this.terrain.read, { uSize: [1024, 512] });
    this.touched = this.walled = this.stale = true;
  }

  // steps: how much simulated time has gone by since the last call.
  wear(steps, { foodLife, eaten, regrow }) {
    if (regrow > 0) this.touched = true;
    if (!this.touched || (foodLife >= 1 && !eaten && !regrow)) return;
    this.season += steps / 5400;
    this.stale = true;
    this.gpu.step(this.p.wear, this.terrain, {
      uTerrain: this.terrain.read, uCommons: this.commons, uCommons2: this.commons2, uSize: [1024, 512], uFade: foodLife ** steps,
      uEaten: eaten * steps * 0.012, uRegrow: regrow * steps * 0.004, uTime: this.season % 4096,
    });
  }

  clearTerrain() {
    this.gpu.clear(this.terrain.read);
    this.touched = this.walled = false;
    this.stale = true;
  }

  // ---- what organisms know of each other ----------------------------------

  // on: six numbers, 0 for organisms that are not there.
  compose(views, on) {
    const g = this.gpu, uSize = [512, 256];
    g.pass(this.p.commons, this.commons, { uL: views.lenia, uP: views.physarum, uR: views.reaction, uB: views.boids, uOn: on.slice(0, 4), uSize });
    g.mips(this.commons);
    const second = on[4] > 0 || on[5] > 0;
    if (!second && !this.second) return;
    this.second = second;
    g.pass(this.p.commons2, this.commons2, { uC: views.particles, uA: views.automata, uOn: [on[4], on[5], 0, 0], uSize });
    g.mips(this.commons2);
  }

  // couple: the food web, six rows of six. who: which of the six need to know.
  sense(couple, appetite, who) {
    for (const from of [0, 4]) {
      if (!who.slice(from, from + 4).some(Boolean)) continue;
      const first = new Float32Array(16), last = new Float32Array(16), ground = new Float32Array(16);
      NATURE.slice(from, from + 4).forEach(([food, salt, wall, gain, far], i) => {
        const row = couple[from + i];
        first.set(row.slice(0, 4), i * 4);
        last.set([row[4], row[5], far, gain], i * 4);
        ground.set([from + i === 1 ? 0.5 * appetite : food, -salt, -wall, 0], i * 4);
      });
      this.gpu.pass(this.p.senses, this.sensing[from / 4], {
        uCommons: this.commons, uCommons2: this.commons2, uTerrain: this.terrain.read, uSize: [512, 256],
        uCouple: first, uCouple2: last, uGround: ground, uTouched: this.touched,
      });
    }
    this.stale = false;
  }

  // ---- currents -----------------------------------------------------------

  // weather: { kind, speed, size, angle }; fixtures: [{ kind, x, y, r, strength, angle }]
  blow(weather, fixtures, time) {
    const place = new Float32Array(4 * MAX_FIXTURES), turn = new Float32Array(2 * MAX_FIXTURES);
    fixtures.forEach((f, i) => {
      place.set([f.x, f.y, f.r, f.strength], i * 4);
      turn.set([FIXTURES.indexOf(f.kind), f.angle || 0], i * 2);
    });
    this.gpu.pass(this.p.current, this.base, {
      uSize: [512, 256], uKind: CURRENTS.indexOf(weather.kind), uWeather: [weather.speed, weather.size, weather.angle, time % 4096],
      uPlace: place, uTurn: turn, uFixtures: fixtures.length,
    });
  }

  grip(hand, copies, moved) {
    const at = new Float32Array(4 * MAX_HANDS), mode = new Float32Array(MAX_HANDS);
    copies.forEach((c, i) => { at.set([c.x, c.y, c.vx, c.vy], i * 4); mode[i] = c.flip; });
    this.gpu.pass(this.p.hands, this.live, {
      uBase: this.base, uSize: [1024, 512], uHand: at, uMode: mode, uHands: copies.length, uForce: hand.mode, uGrip: [hand.radius, hand.strength], uMoved: moved,
    });
  }

  // ---- looking back at the CPU --------------------------------------------

  // Presence of each organism in each region; `population` is the average over the dish.
  census() {
    if (this.counter.fence) {
      if (!this.counter.landed()) return false;
      const [w, h] = REGIONS, d = this.counter.data;
      this.regions.forEach((r, i) => {
        const at = (Math.floor(i / w) * w * 2 + (i % w)) * 4;
        for (let k = 0; k < 6; k++) r[k] = d[k < 4 ? at + k : at + w * 4 + k - 4];
      });
      this.population = this.population.map((_, k) => this.regions.reduce((s, r) => s + r[k], 0) / (w * h));
      return true;
    }
    this.gpu.pass(this.p.tally, this.tally, { uCommons: this.commons, uCommons2: this.commons2 });
    this.counter.send(this.tally.fbo);
    return false;
  }

  // Looks at the square around (x, y) for one of the six. The answer comes a few calls later.
  watch(x, y, who) {
    if (this.scout.fence) {
      if (!this.scout.landed()) return null;
      return { x: this.seen[0], y: this.seen[1], size: LOOK, step: 2, data: this.scout.data };
    }
    this.gpu.pass(this.p.window, this.window, { uCommons: who < 4 ? this.commons : this.commons2, uAt: [x, y] });
    this.scout.send(this.window.fbo);
    this.seen = [x, y];
    return null;
  }
}
