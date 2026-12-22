// Going back in time: exact copies of the whole dish, taken on the graphics card while it runs.
//
// A copy every second and a half would soon fill the memory, so the older the copies, the further
// apart they are kept: the last seconds are dense, the first minutes a handful. Textures that are
// let go are used again, which costs nothing and never stalls.

const EVERY = 1.5; // seconds of simulated time
const BYTES = { r16f: 2, rg16f: 4, r32f: 4, rgba16f: 8, rg32f: 8, rgba32f: 16 };

export class Timeline {
  constructor(engine) {
    this.engine = engine;
    this.gpu = engine.gpu;
    this.budget = (matchMedia('(pointer: coarse)').matches ? 64 : 192) * 1e6;
    this.moments = []; // oldest first
    this.pool = [];
  }

  clear() { while (this.moments.length) this.drop(this.moments[0]); }

  // Called every running frame.
  note() {
    this.forget(this.engine.age); // running on from an earlier moment writes a new future
    const last = this.moments.at(-1);
    if (last && this.engine.age - last.age < EVERY) return;
    this.moments.push(this.capture());
    this.thin();
  }

  // ---- copies -------------------------------------------------------------

  // Copies a target into a texture of the same shape, used before if there is one.
  keep(target) {
    const i = this.pool.findIndex((t) => t.w === target.w && t.h === target.h && t.format === target.format);
    const t = i >= 0 ? this.pool.splice(i, 1)[0] : this.gpu.target(target.w, target.h, target.format, { blank: false });
    this.gpu.copy(target, t);
    return t;
  }

  capture() {
    const e = this.engine, w = e.world, parts = {};
    for (const id in e.sims) if (e.layers[id].on) parts[id] = e.sims[id].moment.map((t) => this.keep(t));
    return {
      age: e.age, recipe: e.recipe(), parts, page: e.page?.(),
      terrain: w.touched ? this.keep(w.terrain.read) : null, walled: w.walled, season: w.season, wind: e.wind.time,
    };
  }

  // The kept moment closest to this age.
  at(age) { return this.moments.reduce((a, b) => (Math.abs(b.age - age) < Math.abs(a.age - age) ? b : a)); }

  // Puts the dish back exactly as it was. Leaves the other moments alone.
  restore(m) {
    const e = this.engine, w = e.world, kept = this.moments;
    this.moments = []; // load() clears the line
    e.load(m.recipe, { reseed: false });
    this.moments = kept;
    for (const id in m.parts) {
      e.layers[id].seeded = true;
      e.sims[id].moment.forEach((t, i) => this.gpu.copy(m.parts[id][i], t));
    }
    if (m.terrain) {
      this.gpu.copy(m.terrain, w.terrain.read);
      w.touched = true;
      w.walled = m.walled;
    }
    w.season = m.season;
    e.wind.time = m.wind;
    e.age = m.age;
    e.recall();
  }

  // Forget what came after this age.
  forget(age) { while (this.moments.length && this.moments.at(-1).age > age + 1e-6) this.drop(this.moments.at(-1)); }

  textures(m) { return [...Object.values(m.parts).flat(), ...(m.terrain ? [m.terrain] : [])]; }

  // Hands the textures of a moment back for others to use.
  release(m) {
    this.pool.push(...this.textures(m));
    m.parts = {};
    m.terrain = null;
    this.trim();
  }

  drop(m) {
    const i = this.moments.indexOf(m);
    if (i >= 0) this.moments.splice(i, 1);
    this.release(m);
  }

  // Shapes that no dish uses any more go back to the driver.
  trim() { while (this.pool.length > 12) this.gpu.free(this.pool.shift()); }

  thin() {
    const list = this.moments, now = this.engine.age;
    const size = (m) => this.textures(m).reduce((s, t) => s + t.w * t.h * BYTES[t.format], 0);
    let total = list.reduce((s, m) => s + size(m), 0);
    while (list.length > 3 && (total > this.budget || list.length > 60)) {
      // Drop the one whose neighbours are closest together for their age.
      let best = Infinity, which = 1;
      for (let i = 1; i < list.length - 1; i++) {
        const gap = (list[i + 1].age - list[i - 1].age) / (now - list[i].age + 6);
        if (gap < best) { best = gap; which = i; }
      }
      total -= size(list[which]);
      this.drop(list[which]);
    }
  }
}
