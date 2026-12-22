// The engine: owns the six simulations, decides how many steps each gets per frame, lets them
// sense each other, and keeps the frame rate by trading simulation speed and pixels for time.
//
//   const engine = new Engine(canvas);
//   engine.load(recipe);
//   engine.start();
//
// It knows nothing about the page around it.

import { GPU, EngineError, STROKES } from './gpu.js';
import { World, Courier, MAX_HANDS } from './world.js';
import { Lenia } from './lenia.js';
import { Physarum } from './physarum.js';
import { Reaction } from './reaction.js';
import { Boids } from './boids.js';
import { Particles } from './particles.js';
import { Automata } from './automata.js';
import { Optics, DARK_OPTICS } from './optics.js';
import { Timeline } from './timeline.js';
import { drifted } from './rules.js';
import { mulberry } from './random.js';

export { EngineError };
export const LAYERS = ['lenia', 'physarum', 'reaction', 'boids', 'particles', 'automata'];
const AGENTS = new Set(['physarum', 'boids', 'particles']); // made of individuals rather than cells
export const WORLD = [1024, 512];

const clone = (o) => JSON.parse(JSON.stringify(o));

export const FORCES = { stir: 0, pull: 1, push: 2, swirl: 3 };
export const GROUND = { food: [0, 1, 0, 0], salt: [0, 0, 1, 0], wall: [1, 0, 0, 0] };
export const CALM = { kind: 'still', speed: 0.6, size: 170, angle: 0 };

// Symmetries of the brush about the centre of the dish: 2 x 2 matrices, the first always identity.
const turn = (n) => Array.from({ length: n }, (_, i) => {
  const a = (i * 2 * Math.PI) / n;
  return [Math.cos(a), -Math.sin(a), Math.sin(a), Math.cos(a)];
});
const flipped = (list) => list.flatMap((m) => [m, [-m[0], -m[1], m[2], m[3]]]);
export const SYMMETRY = { off: turn(1), mirror: flipped(turn(1)), quarters: flipped(turn(2)), three: turn(3), six: turn(6), kaleidoscope: flipped(turn(4)) };

// Shortest way round the torus.
export const nearest = (dx, dy) => [dx - 1024 * Math.round(dx / 1024), dy - 512 * Math.round(dy / 512)];

// Where the middle of a body is, in a window onto the commons: presence counts less with distance.
function centre({ x, y, size, step, data }, channel, width) {
  let sx = 0, sy = 0, sum = 0;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const dx = (i + 0.5 - size / 2) * step, dy = (j + 0.5 - size / 2) * step, v = data[(j * size + i) * 4 + channel];
      const w = Math.max(v - 0.06, 0) * Math.exp(-(dx * dx + dy * dy) / width);
      sx += dx * w; sy += dy * w; sum += w;
    }
  }
  return sum > 0.4 ? [x + sx / sum, y + sy / sum] : null;
}

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    this.gpu = new GPU(canvas);
    this.world = new World(this.gpu);
    this.sims = {
      lenia: new Lenia(this.gpu), physarum: new Physarum(this.gpu),
      reaction: new Reaction(this.gpu), boids: new Boids(this.gpu),
      particles: new Particles(this.gpu), automata: new Automata(this.gpu),
    };
    this.optics = new Optics(this.gpu);
    this.timeline = new Timeline(this);
    this.view = { x: 512, y: 256, zoom: 1, scale: 1 };
    this.lamp = [1, 1, 1];
    this.playing = false;
    this.pace = 1;
    this.frameNo = 0;
    this.age = 0;                // seconds of simulated time in this dish, at normal pace
    this.owed = Object.fromEntries(LAYERS.map((id) => [id, 0]));
    this.strokes = [];
    this.strokeId = 0;
    this.symmetry = 'off';
    this.hand = { x: 0, y: 0, vx: 0, vy: 0, mode: 0, radius: 60, strength: 1, active: false };
    this.climate = { ...CALM };
    this.fixtures = [];
    this.wander = 0;
    this.wind = { time: 0, stale: true };
    this.dirty = true;           // the picture no longer matches the state
    this.lens = null;            // { x, y, radius, power } in CSS pixels
    this.chase = null;           // what the camera is following
    this.plots = null;           // { id, rules } while breeding
    this.web = '';
    this.worn = 0;
    this.auto = { on: true, load: 1, pixels: 1, slow: 0, fast: 0, wait: 0, gap: 16.7, last: 0 };
    this.random = mulberry(20260);
    this.lost = false;
    this.onFrame = this.onLost = this.onLostSight = null;
    this.loop = this.loop.bind(this);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      this.stop();
      this.onLost?.();
    });
  }

  // ---- recipes ------------------------------------------------------------

  // recipe: { layers: { lenia: { on, strength, speed, rule }, ... }, couple, foodLife, eaten, regrow,
  //           climate, fixtures, wander, ground }
  load(recipe, { reseed = true, keepGround = false } = {}) {
    const r = clone(recipe);
    this.endBreeding();
    this.timeline.clear();
    this.follow(null);
    this.layers = r.layers;
    this.couple = Object.fromEntries(LAYERS.map((id) => [id, LAYERS.map((_, j) => r.couple[id]?.[j] ?? 0)]));
    this.foodLife = r.foodLife ?? 1;
    this.eaten = r.eaten ?? 0;
    this.regrow = r.regrow ?? 0;
    this.wander = r.wander ?? 0;
    this.climate = { ...CALM, ...r.climate };
    this.fixtures = r.fixtures || [];
    this.wind.stale = this.dirty = true;
    this.age = 0;
    if (!keepGround) this.world.clearTerrain();
    for (const id of LAYERS) this.applyRule(id);
    if (r.ground && !keepGround) this.lay(r.ground);
    if (reseed) for (const id of LAYERS) this.reseed(id);
  }

  // ground: [{ kind, a, b?, r }]. Pieces of one kind and width share a pass.
  lay(ground) {
    const open = new Map(), all = [];
    for (const g of ground) {
      const key = `${g.kind} ${g.r}`;
      let b = open.get(key);
      if (!b || b.count === STROKES) {
        open.set(key, (b = this.batch({ radius: g.r, id: 0 })));
        all.push([b, GROUND[g.kind]]);
      }
      this.addLine(b, g.a, g.b || g.a, 0);
    }
    for (const [b, channel] of all) this.world.paint(b, channel);
  }

  applyRule(id, rule = this.layers[id].rule) {
    const sim = this.sims[id];
    let restart = false;
    if (id === 'lenia') {
      const law = sim.rule && sim.rule.law, ch = sim.rule && sim.rule.channels;
      restart = sim.resize(rule.grid || 512);
      sim.setRule(rule);
      restart = restart || (law && (law !== rule.law || ch !== rule.channels));
    } else if (id === 'physarum') {
      restart = sim.resize(rule.grid || 1024, rule.strains);
      restart = sim.populate(rule.agents) || restart;
      restart = sim.setRule(rule) || restart;
    } else if (id === 'reaction') {
      restart = sim.resize(rule.grid || 1024);
      restart = sim.setRule(rule) || restart;
    } else if (id === 'boids') {
      restart = sim.populate(rule.birds);
      sim.setRule(rule);
    } else if (id === 'particles') {
      restart = sim.populate(rule.count);
      restart = sim.setRule(rule) || restart;
    } else {
      restart = sim.resize(rule.grid || 512);
      restart = sim.setRule(rule) || restart;
    }
    return restart;
  }

  // Change some of a layer's rule while it runs. Reseeds only if the old state is unusable.
  setRule(id, patch) {
    Object.assign(this.layers[id].rule, clone(patch));
    if (this.applyRule(id)) this.reseed(id);
  }

  // Swap the whole rule, keeping what is already growing wherever the new rule can use it.
  replaceRule(id, rule, reseed = false) {
    this.layers[id].rule = clone(rule);
    if (this.applyRule(id) || reseed) this.reseed(id);
  }

  setLayer(id, patch) {
    const was = this.layers[id].on;
    Object.assign(this.layers[id], patch);
    if (!was && this.layers[id].on && !this.layers[id].seeded) this.reseed(id);
    this.dirty = true;
  }

  reseed(id) {
    if (!id) { LAYERS.forEach((l) => this.reseed(l)); return; }
    if (!this.layers[id].on) { this.layers[id].seeded = false; return; }
    this.sims[id].reset(this.random);
    this.sims[id].resolve?.();
    this.layers[id].seeded = this.dirty = true;
  }

  // Turn a layer on with nothing growing in it yet, ready to be painted.
  introduce(id) {
    if (this.layers[id].on) return;
    this.sims[id].reset(this.random);
    this.clear(id);
    Object.assign(this.layers[id], { on: true, seeded: true });
  }

  clear(id) {
    if (!id) { LAYERS.forEach((l) => this.layers[l].on && this.clear(l)); return; }
    this.sims[id].clear();
    this.sims[id].resolve?.();
    this.dirty = true;
  }

  // What load() needs to grow this dish again. Hand-painted terrain is not part of it.
  recipe() {
    const { layers, couple, foodLife, eaten, regrow, wander, climate, fixtures } = this;
    const out = clone({ layers, couple, foodLife, eaten, regrow, wander, climate, fixtures });
    for (const id of LAYERS) delete out.layers[id].seeded;
    return out;
  }

  // ---- climate ------------------------------------------------------------

  setClimate(patch) { Object.assign(this.climate, patch); this.wind.stale = true; }
  setFixtures(list) { this.fixtures = list; this.wind.stale = true; }

  setWander(v) {
    this.wander = v;
    if (!v) for (const id of LAYERS) this.applyRule(id); // back to where they were set
  }

  // The rules wander around where they were set, without losing the setting.
  drift() {
    for (const id of LAYERS) if (this.layers[id].on) this.applyRule(id, drifted(id, this.layers[id].rule, this.age, this.wander));
  }

  // Feeders drop a flake now and then.
  drip(rate) {
    for (const f of this.fixtures) {
      if (f.kind !== 'feeder' || Math.random() > 0.035 * rate * f.strength) continue;
      const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * f.r, at = [f.x + d * Math.cos(a), f.y + d * Math.sin(a)];
      const b = this.batch({ radius: 4 + 5 * Math.random(), id: 0 });
      this.addLine(b, at, at, 0);
      this.world.paint(b, GROUND.food);
    }
  }

  // ---- breeding -----------------------------------------------------------

  // Eight walled plots, each running its own rule for one organism, all in the same pass.
  breed(id, rules) {
    this.timeline.clear();
    this.follow(null);
    for (const l of LAYERS) this.layers[l].on = l === id;
    this.world.clearTerrain();
    this.world.fence();
    this.setFixtures([]);
    this.setClimate(CALM);
    this.wander = this.eaten = this.regrow = 0;
    this.layers[id].rule = clone(rules[0]);
    this.applyRule(id);
    this.sims[id].setPlots(clone(rules));
    this.plots = { id, rules };
    this.reseed(id);
  }

  endBreeding() {
    if (!this.plots) return;
    this.sims[this.plots.id].setPlots(null);
    this.plots = null;
  }

  // ---- hands --------------------------------------------------------------

  // Queue a brush stroke. what: 'seed' | 'erase' | 'food' | 'salt' | 'wall' | 'clean'.
  stroke(what, a, b, radius, layers, start) {
    this.strokes.push({ what, a, b, radius, layers, start, id: start ? ++this.strokeId : this.strokeId });
    if (this.strokes.length > 24) this.strokes.shift();
  }

  setHand(patch) { Object.assign(this.hand, patch); }

  batch({ radius, id, erase = false, start = false }) {
    return { lines: new Float32Array(4 * STROKES), count: 0, radius, erase, id, start, strokes: [] };
  }

  addLine(batch, a, b, copy) {
    batch.lines.set([a[0], a[1], b[0], b[1]], 4 * batch.count++);
    batch.strokes.push({ a, b, copy });
  }

  // The strokes since the last frame, mirrored, and grouped so that each group is one pass.
  batches() {
    const out = [], ops = SYMMETRY[this.symmetry] || SYMMETRY.off;
    for (const s of this.strokes) {
      const key = [s.what, s.id, s.radius, s.layers].join();
      ops.forEach(([a, b, c, d], copy) => {
        let last = out.at(-1);
        if (!last || last.key !== key || last.batch.count === STROKES) {
          last = { key, what: s.what, layers: s.layers, batch: this.batch({ ...s, erase: s.what === 'erase' }) };
          out.push(last);
        }
        const move = ([x, y]) => [512 + a * (x - 512) + b * (y - 256), 256 + c * (x - 512) + d * (y - 256)];
        this.addLine(last.batch, move(s.a), move(s.b), copy);
      });
    }
    this.strokes.length = 0;
    return out;
  }

  applyStrokes() {
    const agents = Object.fromEntries([...AGENTS].map((id) => [id, []]));
    if (!this.strokes.length) return agents;
    for (const { what, layers, batch } of this.batches()) {
      if (GROUND[what] || what === 'clean') { this.world.paint(batch, GROUND[what] || null); continue; }
      for (const id of layers) {
        if (!this.layers[id].on) continue;
        if (agents[id]) agents[id].push(batch);
        else { this.sims[id].brush(batch); this.retouched = true; }
      }
    }
    // Agents take one batch per step; keep the latest few rather than fall behind.
    for (const id of AGENTS) agents[id] = agents[id].slice(-3);
    return agents;
  }

  // ---- following ----------------------------------------------------------

  // Keep the camera on whatever is at a point: one agent for slime mold and birds, a moving body
  // for the others. null lets go.
  follow(at) {
    this.chase = null;
    if (!at) return;
    const { layer: id, point: [x, y] } = at;
    const agents = AGENTS.has(id) ? this.individuals(id) : null;
    this.chase = { id, x, y, lost: 0 };
    if (!agents) return;
    // One stalled readback, on the click only: the nearest of the first few thousand.
    const gl = this.gpu.gl, rows = Math.min(agents.h, Math.max(1, Math.ceil(16384 / agents.w)));
    const data = new Float32Array(agents.w * rows * 4);
    this.gpu.frame(agents.fbo);
    gl.readPixels(0, 0, agents.w, rows, gl.RGBA, gl.FLOAT, data);
    let best = Infinity, k = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (id === 'physarum' && data[i + 3] < 0.5) continue;
      const [dx, dy] = nearest(data[i] - x, data[i + 1] - y), d = dx * dx + dy * dy;
      if (d < best) { best = d; k = i / 4; }
    }
    Object.assign(this.chase, { at: [k % agents.w, Math.floor(k / agents.w)], x: data[k * 4], y: data[k * 4 + 1] });
    this.spy ||= new Courier(this.gpu, 1, 1);
  }

  individuals(id) { const s = this.sims[id]; return (id === 'physarum' ? s.agents : id === 'boids' ? s.birds : s.state).read; }

  // Positions arrive a few frames late; the camera eases after them, so the delay never shows.
  track() {
    const c = this.chase;
    const give = () => { this.follow(null); this.onLostSight?.(); };
    if (!this.layers[c.id].on) { give(); return; }
    let seen = null;
    if (c.at) {
      if (!this.spy.fence) this.spy.send(this.individuals(c.id).fbo, ...c.at);
      else if (this.spy.landed()) seen = [this.spy.data[0], this.spy.data[1]];
    } else {
      const k = LAYERS.indexOf(c.id), w = this.world.watch(c.x, c.y, k);
      if (w) seen = centre(w, k % 4, c.held ? 420 : 1600); // a click need not be exact
      if (w && !seen && ++c.lost > 20) { give(); return; }
    }
    if (seen) {
      const [dx, dy] = nearest(seen[0] - c.x, seen[1] - c.y);
      c.lost = 0;
      c.held = true;
      c.x += dx; c.y += dy;
    }
    const [dx, dy] = nearest(c.x - this.view.x, c.y - this.view.y);
    this.setView({ x: this.view.x + dx * 0.1, y: this.view.y + dy * 0.1 });
  }

  // ---- frame --------------------------------------------------------------

  start() {
    if (this.running || this.lost) return;
    this.running = true;
    this.auto.last = 0;
    this.raf = requestAnimationFrame(this.loop);
  }

  stop() { this.running = false; cancelAnimationFrame(this.raf); }

  loop(now) {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = this.auto.last ? now - this.auto.last : 16.7;
    this.auto.last = now;
    this.govern(dt);
    try { this.tick(Math.min(dt, 50) / 1000); } catch (e) {
      if (e.code !== 'lost') throw e; // the browser announces a lost card in its own time
      this.stop();
      return;
    }
    this.onFrame?.(dt);
  }

  // Build the shaders other rules will need, one after another, while the driver has nothing better
  // to do. Without this the first change to a new kind of rule stops the picture for a moment.
  async prepare() {
    const g = this.gpu, pause = () => new Promise((done) => setTimeout(done, 60));
    if (!g.parallel) return;
    for (const sim of Object.values(this.sims)) for (const make of sim.ahead?.() ?? []) {
      while (this.plots) await pause(); // breeding has shaders of its own
      if (this.lost || g !== this.gpu) return;
      const p = make();
      while (!g.built(p)) { await pause(); if (this.lost || g !== this.gpu) return; }
      if (!p.uniforms) g.finish(p);
      await pause();
    }
  }

  // Grow ahead of the picture, for at most this many steps or milliseconds.
  warm(steps, ms) {
    const was = this.playing, until = performance.now() + ms;
    this.playing = this.unseen = true;
    for (let i = 0; i < steps && performance.now() < until; i++) {
      this.tick(1 / 60);
      if (i % 8 === 7) this.gpu.gl.finish(); // so the clock measures the GPU, not the queue
    }
    this.playing = was;
    this.unseen = false;
    this.dirty = true;
    this.auto.last = 0;
  }

  // dt in seconds. Exposed so tests and exports can drive the engine without a display.
  // Returns false when nothing moved and nothing had to be drawn.
  tick(dt) {
    const g = this.gpu, world = this.world, h = this.hand;
    const advance = this.playing || !!this.stepOnce;
    g.passes = 0;
    this.frameNo++;
    if (this.frameNo % 6 === 3) g.pollTimers();
    if (!advance && !this.strokes.length && !this.dirty) return false;
    g.timing = this.frameNo % 6 === 0;
    // A steady display gets a steady number of steps, not one that wobbles with its clock.
    const beats = Math.abs(dt * 60 - 1) < 0.06 ? 1 : dt * 60;
    const rate = this.stepOnce ? 1 : beats * this.pace * this.auto.load;
    this.stepOnce = false;

    const strokes = this.applyStrokes();
    if (advance) {
      this.age += rate / 60;
      this.wind.time += rate / 400;
      this.worn += rate;
      if (this.wander && this.frameNo % 15 === 0) this.drift();
      this.drip(rate);
      if (this.frameNo % 4 === 0) { world.wear(this.worn, this); this.worn = 0; }
    }
    const env = this.surroundings();
    if (advance) g.time('commons', () => { this.sense(env); this.blow(env); });

    for (const id of LAYERS) {
      const layer = this.layers[id], sim = this.sims[id], queue = strokes[id] || [];
      if (!layer.on || (!advance && !queue.length && !(this.retouched && sim.resolve))) continue;
      g.time(id, () => {
        let n = 0;
        if (advance) {
          this.owed[id] += rate * layer.speed;
          n = Math.floor(this.owed[id] + 1e-6);
          this.owed[id] -= n;
          n = Math.min(n, id === 'physarum' ? 6 : 8);
        }
        if (id === 'reaction') {
          if (advance) {
            env.iterations = Math.min(60, Math.max(1, Math.round(rate * layer.speed * layer.rule.iterations)));
            sim.step(env);
          }
        } else {
          for (let i = 0; i < Math.max(n, queue.length); i++) sim.step(env, queue[i]);
        }
        sim.resolve?.();
      });
    }
    this.retouched = false;

    // Organisms that sense each other are looked at every other frame, the rest often enough for the chart.
    const counting = this.frameNo % 5 === 0;
    if (advance && (counting || this.chase || (this.linked && this.frameNo % 2 === 0))) {
      g.time('commons', () => this.mingle());
      if (counting || world.counter.fence) this.censusDone = world.census() || this.censusDone;
    }
    if (this.chase) this.track();
    if (advance && !this.unseen && !this.plots) this.timeline.note();
    if (!this.unseen) { this.dirty = false; this.draw(); }
    h.vx *= 0.6; h.vy *= 0.6;
    return true;
  }

  // What the simulations need to know about the world this frame.
  surroundings() {
    const w = this.world, aware = {};
    // A changed food web, or an organism that came or went, makes the old senses wrong.
    const web = JSON.stringify([this.couple, LAYERS.map((id) => this.layers[id].on)]);
    if (web !== this.web) { this.web = web; w.stale = this.strange = true; }
    this.linked = false;
    for (const id of LAYERS) {
      const any = this.layers[id].on && this.couple[id].some((v, i) => v !== 0 && this.layers[LAYERS[i]].on);
      aware[id] = any || w.touched;
      this.linked ||= any;
    }
    return { senses: w.senses, aware, terrain: w.terrain.read, touched: w.touched, walled: w.walled, flow: w.base, moving: false, iterations: 0, seed: 1000 };
  }

  mingle() {
    const three = ['cyclic', 'ginzburg'].includes(this.layers.reaction.rule.model) ? 2 : 1;
    this.world.compose(this.views(), LAYERS.map((id) => (this.layers[id].on ? (id === 'reaction' ? three : 1) : 0)));
    if (this.linked) this.world.stale = true;
  }

  sense(env) {
    if (!this.world.stale || !LAYERS.some((id) => env.aware[id] && this.layers[id].on)) return;
    if (this.strange) this.mingle();
    this.strange = false;
    this.world.sense(LAYERS.map((id) => this.couple[id]), this.layers.physarum.rule.appetite ?? 1, LAYERS.map((id) => env.aware[id] && this.layers[id].on));
  }

  // Currents, fixtures and hands: does the medium move, and how?
  blow(env) {
    const h = this.hand, c = this.climate, windy = c.kind !== 'still' && c.speed > 0;
    const moved = windy || this.fixtures.some((f) => f.kind !== 'feeder');
    const restless = windy && (c.kind === 'eddies' || c.kind === 'tide') && this.frameNo % 4 === 0;
    if (moved && (this.wind.stale || restless)) { this.world.blow(windy ? c : CALM, this.fixtures, this.wind.time); this.wind.stale = false; }
    if (h.active) {
      const copies = (SYMMETRY[this.symmetry] || SYMMETRY.off).slice(0, MAX_HANDS).map(([a, b, m, d]) => ({
        x: 512 + a * (h.x - 512) + b * (h.y - 256), y: 256 + m * (h.x - 512) + d * (h.y - 256),
        vx: a * h.vx + b * h.vy, vy: m * h.vx + d * h.vy, flip: Math.sign(a * d - b * m),
      }));
      this.world.grip(h, copies, moved);
      env.flow = this.world.live;
    }
    env.moving = moved || h.active;
  }

  views() {
    return Object.fromEntries(LAYERS.map((id) => [id, this.sims[id].view]));
  }

  // After the state was replaced from outside, everything derived from it has to follow.
  recall() {
    this.world.stale = this.strange = this.wind.stale = this.dirty = true;
    const env = this.surroundings(), on = LAYERS.filter((id) => this.layers[id].on);
    for (const id of on) this.sims[id].resolve?.();
    this.sense(env);
    for (const id of on) { this.sims[id].recall(env); this.sims[id].resolve?.(); }
  }

  // ---- display ------------------------------------------------------------

  // look: { mode, gain, relief, glow }, dyes: { lenia: [hex x3], ... }, lamp: linear RGB background
  setLook(look, dyes, lamp) {
    this.look = { ...look };
    this.lamp = lamp;
    this.optics.setDyes(dyes, DARK_OPTICS.has(look.mode));
    this.dirty = true;
  }

  setLens(lens) { this.lens = lens; this.dirty = true; }

  resize(cssW, cssH, dpr) {
    this.css = [cssW, cssH];
    this.dpr = dpr;
    this.fit();
  }

  fit() {
    if (!this.css) return;
    const [cw, ch] = this.css;
    const cap = Math.min(1, Math.sqrt(3.2e6 / (cw * ch * this.dpr * this.dpr)));
    const s = this.dpr * cap * this.auto.pixels;
    const w = Math.max(16, Math.round(cw * s)), h = Math.max(16, Math.round(ch * s));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.setView({});
  }

  // Zoom 1 covers the window; the world repeats past its edges, so panning never ends.
  // While breeding, the dish is shown once, at whatever zoom the page asks for.
  setView({ x = this.view.x, y = this.view.y, zoom = this.view.zoom }) {
    const v = this.view;
    v.zoom = Math.min(24, Math.max(this.plots ? 0.05 : 1, zoom));
    v.x = this.plots ? x : ((x % 1024) + 1024) % 1024;
    v.y = this.plots ? y : ((y % 512) + 512) % 512;
    if (this.css) {
      v.cssScale = Math.max(this.css[0] / 1024, this.css[1] / 512) * v.zoom;
      v.scale = v.cssScale * (this.canvas.width / this.css[0]);
    }
    this.dirty = true;
  }

  // The panes when split: one for each organism in the dish, and all together (-1) if one is left over.
  get panes() {
    const who = LAYERS.map((_, i) => i).filter((i) => this.layers[LAYERS[i]].on), tall = this.css && this.css[1] > this.css[0];
    if (who.length < 2 || who.length % 2) who.push(-1);
    const long = Math.ceil(who.length / 2), short = who.length > 2 ? 2 : 1, [cols, rows] = who.length > 2 ? [long, short] : [2, 1];
    return tall ? { cols: rows, rows: cols, who } : { cols, rows, who };
  }

  // How much smaller everything is drawn while split.
  get shrink() { if (!this.split) return 1; const { cols, rows } = this.panes; return Math.min(cols, rows); }

  // CSS pixels in the canvas to world units.
  toWorld(px, py) {
    const [w, h] = this.css, v = this.view;
    if (this.split) {
      const { cols, rows } = this.panes, pw = w / cols, ph = h / rows, k = Math.min(cols, rows) / v.cssScale;
      return [v.x + ((px % pw) - pw / 2) * k, v.y - ((py % ph) - ph / 2) * k];
    }
    return [v.x + (px - w / 2) / v.cssScale, v.y - (py - h / 2) / v.cssScale];
  }

  // The other way, to the copy of that place nearest the middle of the screen.
  toScreen(x, y) {
    const [w, h] = this.css, v = this.view, [dx, dy] = this.plots ? [x - v.x, y - v.y] : nearest(x - v.x, y - v.y);
    return [w / 2 + dx * v.cssScale, h / 2 - dy * v.cssScale];
  }

  draw() {
    const mix = LAYERS.map((l) => (this.layers[l].on && (!this.solo || this.solo === l) ? this.layers[l].strength : 0));
    const { width: w, height: h } = this.canvas;
    let lens = null;
    if (this.lens && this.css) {
      const s = w / this.css[0];
      lens = { x: this.lens.x * s, y: h - this.lens.y * s, radius: this.lens.radius * s, power: this.lens.power };
    }
    this.gpu.time('optics', () => this.optics.render({
      w, h, view: this.view, split: this.split ? this.panes : null, mix, lens, whole: !!this.plots,
      sims: this.sims, world: this.world, look: this.look, lamp: this.lamp,
    }));
  }

  // Renders the current state at another size and hands back a PNG blob.
  async photograph(width, height, wholeWorld) {
    const { width: w0, height: h0 } = this.canvas, view = { ...this.view }, { split, lens } = this;
    this.canvas.width = width; this.canvas.height = height;
    this.lens = null;
    if (wholeWorld) { this.split = false; Object.assign(this.view, { x: 512, y: 256, scale: width / 1024 }); }
    else this.view.scale = view.scale * (width / w0);
    this.draw();
    const blob = await new Promise((done) => this.canvas.toBlob(done, 'image/png'));
    this.canvas.width = w0; this.canvas.height = h0;
    Object.assign(this, { split, lens });
    Object.assign(this.view, view);
    this.draw();
    return blob;
  }

  // ---- keeping pace -------------------------------------------------------

  // GPU milliseconds per layer, if the browser exposes timer queries.
  costs() {
    const out = {};
    for (const [k, t] of this.gpu.timers) if (t.seen) out[k] = t.ms;
    return out;
  }

  govern(dt) {
    const a = this.auto;
    if (dt > 250) { a.slow = a.fast = 0; return; } // tab was hidden
    a.gap += (dt - a.gap) * 0.08;
    if (!a.on || !this.playing) return;
    const c = this.costs(), spent = Object.values(c).reduce((s, v) => s + v, 0);
    // A slow display is not our fault if the GPU was mostly idle; only react when we caused it.
    a.slow = a.gap > 21 && (spent === 0 || spent > 10) ? a.slow + 1 : 0;
    a.fast = a.gap < 18 && (spent === 0 || spent < 8.5) ? a.fast + 1 : 0;
    if (a.slow > 40) {
      a.slow = 0;
      a.wait = Math.min(3600, (a.wait || 240) * 2); // back off longer after every stumble
      if (a.pixels > 0.75) { a.pixels = 0.75; this.fit(); }
      else if (a.load > 0.3) a.load = Math.max(0.25, a.load * 0.75);
      else if (a.pixels > 0.5) { a.pixels = 0.5; this.fit(); }
    } else if (a.fast > (a.wait || 240)) {
      a.fast = 0;
      if (a.load < 1) a.load = Math.min(1, a.load / 0.75);
      else if (a.pixels < 1) { a.pixels = Math.min(1, a.pixels + 0.25); this.fit(); }
    }
  }
}
