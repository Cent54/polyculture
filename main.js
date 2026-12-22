// Polyculture: ties the engine to the page. Everything a control can do is a method of `app`.

import { Engine, LAYERS, GROUND } from './engine/engine.js';
import { CURRENTS, FIXTURES, MAX_FIXTURES } from './engine/world.js';
import { LAWS } from './engine/particles.js';
import { FAMILIES, ACTIVATIONS } from './engine/automata.js';
import { MODELS } from './engine/reaction.js';
import { OPTICS, DARK_OPTICS, hexToLinear } from './engine/optics.js';
import { randomRule, randomGrowth, mutate } from './engine/rules.js';
import { SLIDES, STRAINS, recipeFor } from './slides.js';
import { STAINS, family } from './stains.js';
import { Bench } from './ui/bench.js';
import { Fixtures } from './ui/fixtures.js';
import { Input, bindKeys } from './ui/input.js';
import { Rail, MIRRORS } from './ui/rail.js';
import { Shelf } from './ui/shelf.js';
import { Sound } from './ui/sound.js';
import { readStamp } from './ui/stamp.js';
import { Transport } from './ui/transport.js';
import { Tray } from './ui/tray.js';
import { TITLES, relation } from './ui/schema.js';
import { button } from './ui/dom.js';

const $ = (id) => document.getElementById(id);
const clone = (o) => JSON.parse(JSON.stringify(o));
const any = (list) => list[Math.floor(Math.random() * list.length)];
const root = document.documentElement;

const app = {
  engine: null,
  selected: 'physarum',
  slide: null, title: '', note: '',
  look: { mode: 'brightfield', gain: 1, relief: 0.35, glow: 0.5 },
  home: 'brightfield',          // optics to return to after a slide that brought its own
  stain: 'trichrome', custom: { light: {}, dark: {} }, dyes: null,
  tool: 'stir', brush: 40, strength: 1, everyone: false,
  past: [],

  // ---- dishes -------------------------------------------------------------

  // Everything needed to grow this dish again, as plain JSON.
  state() {
    const { slide, title, note, look, stain, custom, selected } = this;
    return clone({ slide, title, note, look, stain, custom, selected, recipe: this.engine.recipe() });
  },

  loadState(s, { remember = true, reseed = true } = {}) {
    const safe = repair(s.recipe);
    if (this.tray.open) this.tray.close(); // the dish it came from is already the last step to undo
    else if (remember) this.remember('dish');
    this.scrubbing = false;
    this.fixtures.close();
    this.letGo();
    this.engine.solo = null;
    this.engine.load(safe, { reseed });
    Object.assign(this, { slide: s.slide ?? null, title: s.title || 'Unlabelled', note: s.note || '' });
    if (s.look) this.look = { ...this.look, ...s.look };
    if (STAINS[s.stain]) this.stain = s.stain;
    if (s.custom) this.custom = clone(s.custom);
    this.selected = LAYERS.includes(s.selected) && safe.layers[s.selected].on ? s.selected : LAYERS.find((l) => safe.layers[l].on) || 'lenia';
    this.trial = null;
    this.bench.history.length = 0;
    this.light();
    this.engine.setView({ x: 512, y: 256, zoom: 1 });
    this.refresh();
  },

  loadSlide(id, options) {
    const s = SLIDES[id];
    this.loadState({
      slide: id, title: s.name, note: s.note, recipe: recipeFor(id), look: { mode: s.optics || this.home, gain: 1, relief: 0.35, glow: 0.5 },
      selected: LAYERS.find((l) => s.layers[l]),
    }, options);
    try { history.replaceState(null, '', `#${id}`); } catch { /* a sandbox may refuse; the slide still loads */ }
  },

  // Two or three organisms with random strains and a few random links between them.
  surprise() {
    const recipe = recipeFor('tissue');
    const pool = [...LAYERS].sort(() => Math.random() - 0.5), on = pool.slice(0, Math.random() < 0.45 ? 3 : 2);
    for (const id of LAYERS) {
      const layer = recipe.layers[id];
      layer.on = on.includes(id);
      layer.strain = any(Object.keys(STRAINS[id]).filter((k) => k !== 'aquarium'));
      layer.rule = clone(STRAINS[id][layer.strain].rule);
      if (layer.on && Math.random() < 0.35) { layer.rule = randomRule(id, Math.random, layer.rule); layer.strain = null; }
      if (id === 'physarum' && layer.rule.agents > 1 << 17) layer.rule.agents = 1 << 17;
    }
    recipe.couple = randomLinks(on);
    if (Math.random() < 0.2) recipe.climate = { kind: any(['eddies', 'rolls', 'tide']), speed: 0.5 + 0.6 * Math.random(), size: 120 + 110 * Math.random(), angle: 6.28 * Math.random() };
    this.loadState({ slide: null, title: binomial(), note: describe(recipe), recipe, stain: any(['trichrome', 'trichrome', 'he', 'lugol', 'gram', 'algae']), custom: { light: {}, dark: {} }, look: { mode: this.look.mode }, selected: on[0] });
    try { history.replaceState(null, '', '#'); } catch { /* as above */ }
  },

  reseed(id) {
    if (id && !this.engine.layers[id].on) { this.setOn(id, true); return; }
    this.engine.reseed(id);
    this.bench.history.length = 0;
    this.redraw();
  },

  // ---- undo ---------------------------------------------------------------

  // kind 'rule' goes back without disturbing what is growing; 'dish' brings the old dish back.
  // Calls sharing a key within a second (a slider drag) count as one change.
  remember(kind, key) {
    if (!this.engine?.layers) return;
    const now = performance.now(), last = this.past.at(-1);
    if (key && last?.key === key && now - last.at < 1000) { last.at = now; return; }
    const line = this.engine.timeline;
    // A dish is kept as it stands, down to the last cell; its rule is enough for the rest.
    this.past.push({ kind, key, at: now, state: this.state(), moment: kind === 'dish' ? line.capture() : null });
    const whole = this.past.filter((s) => s.moment);
    if (whole.length > 3) { line.release(whole[0].moment); whole[0].moment = null; }
    if (this.past.length > 60) { const s = this.past.shift(); if (s.moment) line.release(s.moment); }
    const b = $('undo');
    if (b) b.disabled = false;
  },

  undo() {
    if (this.tray.open) { this.leaveNursery(); return; }
    const step = this.past.pop();
    if (!step) { this.say('Nothing to undo.'); return; }
    if (step.kind === 'dish') { this.bringBack(step); return; }
    const { recipe, title, note, slide } = step.state;
    for (const id of LAYERS) {
      const { rule, ...rest } = recipe.layers[id];
      this.engine.setLayer(id, rest);
      if (JSON.stringify(rule) !== JSON.stringify(this.engine.layers[id].rule)) this.engine.replaceRule(id, rule);
    }
    this.engine.couple = clone(recipe.couple);
    Object.assign(this.engine, { eaten: recipe.eaten, regrow: recipe.regrow, foodLife: recipe.foodLife });
    this.engine.setClimate(clone(recipe.climate));
    this.engine.setFixtures(clone(recipe.fixtures));
    if (recipe.wander !== this.engine.wander) this.engine.setWander(recipe.wander);
    Object.assign(this, { title, note, slide });
    this.fixtures.close();
    this.refresh();
  },

  // A dish from before, exactly as it was left if its cells were kept.
  bringBack(step) {
    this.loadState(step.state, { remember: false, reseed: !step.moment });
    if (!step.moment) return;
    this.engine.timeline.restore(step.moment);
    this.engine.timeline.release(step.moment);
    this.refresh();
  },

  // ---- going back in time -------------------------------------------------

  // Show the dish at an earlier age, held still. Pressing Play carries on from there.
  scrub(age) {
    const e = this.engine, line = e.timeline;
    if (line.moments.length < 2 || this.tray.open) return;
    if (!this.scrubbing) {
      this.play(false);
      this.scrubbing = true;
      if (line.moments.at(-1).age < e.age - 1e-6) line.moments.push(line.capture());
    }
    const m = line.at(age);
    if (Math.abs(m.age - e.age) > 1e-6) {
      line.restore(m);
      Object.assign(this, m.page);
      this.bench.history.length = 0;
      this.label();
      this.fixtures.render();
    }
    this.transport.clock();
    clearTimeout(this.settling);
    this.settling = setTimeout(() => this.bench.render(), 200);
  },
  back() {
    const kept = this.engine.timeline.moments, before = kept.filter((m) => m.age < this.engine.age - 0.5);
    if (before.length) this.scrub(before.at(-1).age); else this.say('That is as far back as this dish remembers.');
  },

  // ---- breeding -----------------------------------------------------------

  breed() {
    if (this.tray.open) { this.leaveNursery(); return; }
    const id = this.selected, e = this.engine;
    this.remember('dish');
    this.fixtures.close();
    this.letGo();
    this.toggleSheet(false);
    if (e.split) this.toggleSplit();
    if (this.input.loupe) this.toggleLoupe();
    e.solo = null;
    this.shelf.close(false);
    this.rail.toggle(false);
    this.play(true);
    this.tray.start(id, clone(e.layers[id].rule));
    this.fixtures.render();
    this.transport.sync();
  },

  // Back to the dish as it was, with the chosen rule growing in it if there is one.
  leaveNursery(rule) {
    const { id } = this.tray, step = this.past.pop();
    this.tray.close();
    this.bringBack(step);
    if (rule) { this.remember('rule'); this.adopt(id, clone(rule)); }
    this.transport.sync();
  },

  // ---- organisms ----------------------------------------------------------

  select(id) { this.selected = id; this.rail.sync(); this.bench.refreshRows(); },

  setOn(id, on) {
    this.remember('rule');
    this.engine.setLayer(id, { on });
    if (!on && this.engine.solo === id) this.engine.solo = null;
    if (on) this.select(id);
    this.changed();
    this.bench.render();
    this.redraw();
  },

  setSolo(id) {
    const e = this.engine;
    if (!e.layers[id].on) e.setLayer(id, { on: true });
    e.solo = e.solo === id ? null : id;
    this.bench.refreshRows();
    this.redraw();
  },

  setStrain(id, key) {
    this.remember('rule');
    const e = this.engine, layer = e.layers[id], rule = clone(STRAINS[id][key].rule), was = layer.rule;
    if (was.grid) rule.grid = was.grid;
    layer.strain = key;
    // Agents adapt to a new rule in place. The others are bred for their own seeds.
    e.replaceRule(id, rule, CELLS.has(id));
    if (!layer.on) e.setLayer(id, { on: true });
    this.trial = null;
    this.changed();
    this.refresh();
  },

  randomise(id, kind) {
    this.remember('rule');
    this.trial = kind === 'growth' || id === 'automata' ? { id, tries: 1, since: this.clock } : null;
    this.adopt(id, kind === 'growth' ? randomGrowth(Math.random) : randomRule(id, Math.random, this.engine.layers[id].rule), CELLS.has(id));
  },

  mutate(id) {
    this.remember('rule');
    this.adopt(id, mutate(id, this.engine.layers[id].rule, Math.random));
  },

  adopt(id, rule, reseed = false) {
    const e = this.engine, layer = e.layers[id];
    if (layer.rule.grid) rule.grid = layer.rule.grid;
    layer.strain = null;
    e.replaceRule(id, rule, reseed);
    if (!layer.on) e.setLayer(id, { on: true });
    this.changed();
    this.refresh();
  },

  // One control on the bench moved.
  edit(id, patch) {
    this.remember('rule', `${id}.${Object.keys(patch).join()}`);
    this.engine.setRule(id, patch);
    this.changed();
    this.redraw();
  },

  // Growth-law Lenia and automata can be dead ends; try another rather than show an empty dish.
  watchTrial(population) {
    const t = this.trial;
    if (!t || !this.engine.playing || this.clock - t.since < 4 || population[LAYERS.indexOf(t.id)] > 0.002) return;
    if (t.tries >= 5) { this.trial = null; this.say(t.id === 'lenia' ? 'These rules keep dying out. Try Random tissue, which cannot.' : 'These rules keep dying out. Press Random to go on looking.'); return; }
    this.say('That one died out. Trying another.');
    this.trial = { id: t.id, tries: t.tries + 1, since: this.clock };
    this.adopt(t.id, t.id === 'lenia' ? randomGrowth(Math.random) : randomRule(t.id, Math.random, this.engine.layers[t.id].rule), true);
  },

  // ---- food web -----------------------------------------------------------

  link(row, j, v) {
    this.remember('rule', `link.${row}.${j}`);
    this.engine.couple[row][j] = v;
    this.changed();
  },
  setWeb(matrix) {
    this.remember('rule');
    LAYERS.forEach((id, i) => { this.engine.couple[id] = [...matrix[i]]; });
    this.changed();
    this.bench.render();
  },
  randomWeb() {
    const on = LAYERS.filter((id) => this.engine.layers[id].on), links = randomLinks(on.length > 1 ? on : LAYERS);
    this.setWeb(LAYERS.map((id) => links[id]));
  },

  // ---- climate ------------------------------------------------------------

  setClimate(patch) {
    this.remember('rule', `climate.${Object.keys(patch).join()}`);
    this.engine.setClimate(patch);
    this.changed();
  },
  setSeasons({ wander, ...patch }) {
    this.remember('rule', `seasons.${wander === undefined ? Object.keys(patch).join() : 'wander'}`);
    Object.assign(this.engine, patch);
    if (wander !== undefined) this.engine.setWander(wander);
    this.changed();
  },

  // ---- optics -------------------------------------------------------------

  isDark() { return DARK_OPTICS.has(this.look.mode); },

  // Applies look and stains to the engine, and turns the page's own lights to match.
  light() {
    const side = this.isDark() ? 'dark' : 'light';
    root.dataset.stage = side;
    this.dyes = { ...STAINS[this.stain][side], ...this.custom[side] };
    this.engine.setLook(this.look, this.dyes, hexToLinear(getComputedStyle(root).getPropertyValue('--stage').trim()));
    [...document.querySelectorAll('#label .swatches i')].forEach((n, i) => n.style.setProperty('--dye', this.dyes[LAYERS[i]][0]));
  },

  setOptics(mode) {
    this.look.mode = this.home = mode;
    this.chosen = true;
    this.light();
    this.bench.render();
    this.redraw();
  },
  nextOptics() {
    this.setOptics(OPTICS[(OPTICS.indexOf(this.look.mode) + 1) % OPTICS.length]);
    this.say({ brightfield: 'Bright field', fluorescence: 'Fluorescence', nomarski: 'Nomarski', polarised: 'Polarised', contour: 'Contour', electron: 'Electron' }[this.look.mode]);
  },
  setLook(patch) { Object.assign(this.look, patch); this.light(); this.redraw(); },
  setStain(id) { this.stain = id; this.custom = { light: {}, dark: {} }; this.light(); this.bench.render(); this.redraw(); },
  setDye(id, hex) { this.custom[this.isDark() ? 'dark' : 'light'][id] = family(hex); this.light(); this.bench.refreshRows(); this.redraw(); },

  // ---- hands --------------------------------------------------------------

  setTool(id) {
    this.tool = id;
    this.rail.sync();
    const hint = { follow: 'Click a creature to keep it in view.', whirl: 'Click in the dish to place a whirl.', pump: 'Press and drag to aim a pump.', well: 'Click to place a well. It draws things in.', feeder: 'Click to place a feeder. It drops food now and then.' }[id];
    if (hint) this.say(hint);
  },
  setSymmetry(v) { this.engine.symmetry = v; this.rail.sync(); },
  nextSymmetry() {
    const i = MIRRORS.findIndex(([v]) => v === this.engine.symmetry), [v, name] = MIRRORS[(i + 1) % MIRRORS.length];
    this.setSymmetry(v);
    this.say(`Symmetry: ${name.toLowerCase()}`);
  },
  toggleLoupe() {
    if (this.engine.split && !this.input.loupe) { this.say('The loupe works on a single view.'); return; }
    this.input.loupe = !this.input.loupe;
    if (!this.input.loupe) this.engine.setLens(null);
    else this.say(matchMedia('(pointer: coarse)').matches ? 'Touch the dish to look through the loupe.' : 'Move over the dish to look closer.');
    this.rail.sync();
    this.redraw();
  },
  followAt(point) {
    const e = this.engine, id = e.layers[this.selected].on ? this.selected : LAYERS.find((l) => e.layers[l].on);
    if (!id) return;
    e.follow({ layer: id, point });
    if (e.view.zoom < 3) { e.setView({ zoom: 3 }); this.viewChanged(); }
    $('following').textContent = `Following ${TITLES[id]}. Let go`;
    $('following').hidden = false;
    this.play(true);
  },
  letGo() { if (this.engine.chase) this.engine.follow(null); $('following').hidden = true; },
  toggleSound() { this.sound.toggle(); this.transport.sync(); if (this.sound.on) this.say('Every organism plays where the playhead finds it.'); },
  setBrush(v, quiet) {
    this.brush = Math.min(160, Math.max(4, v));
    if (!quiet) this.rail.size.set(this.brush);
  },
  // Seeding an organism that is not in the dish yet adds it, empty, so only the stroke grows.
  beforeStroke() {
    if (this.tool !== 'seed' || this.everyone || this.engine.layers[this.selected].on) return;
    this.remember('rule');
    this.engine.introduce(this.selected);
    this.changed();
    this.bench.render();
  },
  print(sheet, kind) { this.engine.world.print(sheet, GROUND[kind]); this.redraw(); },

  // ---- time and view ------------------------------------------------------

  play(on) { this.engine.playing = on; if (on) this.scrubbing = false; this.transport.sync(); },
  togglePlay() { this.play(!this.engine.playing); },
  step() { this.play(false); this.scrubbing = false; this.engine.stepOnce = true; },
  setPace(v) { this.engine.pace = v; this.transport.sync(); },
  toggleSplit() {
    if (!this.engine.split && LAYERS.filter((l) => this.engine.layers[l].on).length < 2) { this.say('Only one organism is in the dish. Switch another on to see them side by side.'); return; }
    this.engine.split = !this.engine.split;
    $('fixtures').hidden = !!this.engine.split;
    if (this.input.loupe) this.toggleLoupe();
    this.fixtures.close();
    this.transport.sync();
    this.panes();
    this.viewChanged();
  },
  toggleBare() {
    const bare = document.body.classList.toggle('bare');
    if (bare) this.say('Press H or Esc to bring the controls back.');
  },
  toggleSheet(on) { $('toast').hidden = true; document.body.classList.toggle('sheet', on); this.transport.sync(); if (document.body.classList.contains('sheet')) this.bench.render(); },
  escape() {
    if (this.tray.open) this.leaveNursery();
    else if (this.fixtures.popover) this.fixtures.close(true);
    else if (this.rail.popover) { this.rail.toggle(false); this.rail.opener.focus(); } else if (!this.shelf.root.hidden) this.shelf.close();
    else if (document.body.classList.contains('sheet')) this.toggleSheet(false);
    else document.body.classList.remove('bare');
  },
  viewChanged() {
    const v = this.engine.view, px = v.cssScale / this.engine.shrink;
    // The longest round number of cells that fits in about 110 pixels.
    const cells = [1, 2, 5, 10, 20, 50, 100, 200].filter((n) => n * px <= 116).pop() || 1;
    $('scale').firstElementChild.style.width = `${cells * px}px`;
    $('scale').lastElementChild.textContent = `${cells} cell${cells > 1 ? 's' : ''}${v.zoom > 1.005 ? `, ×${v.zoom.toFixed(1)}` : ''}`;
    this.redraw();
  },
  redraw() { this.engine.dirty = true; if (!this.engine.running) this.engine.draw(); }, // while running, the next frame shows it

  // ---- words --------------------------------------------------------------

  // The dish has drifted from what its label said.
  changed() {
    this.slide = null;
    this.note = `Your version. ${describe(this.engine)}`;
    this.label();
  },
  // Names over the panes of the split view.
  panes() {
    const q = $('quads'), { cols, rows, who } = this.engine.panes;
    q.hidden = !this.engine.split;
    if (q.hidden) return;
    q.style.gridTemplate = `repeat(${rows}, 1fr) / repeat(${cols}, 1fr)`;
    q.replaceChildren(...who.map((k) => { const s = document.createElement('span'); s.textContent = k < 0 ? 'Together' : TITLES[LAYERS[k]]; return s; }));
    // Towards the middle of the window, where no panel covers them.
    [...q.children].forEach((s, i) => { const c = (i % cols) - (cols - 1) / 2; s.style.justifySelf = c < 0 ? 'end' : c > 0 ? 'start' : 'center'; s.classList.toggle('top', i < cols); });
  },
  label() {
    this.panes();
    $('slide-name').textContent = this.title;
    $('slide-note').textContent = this.note;
    document.querySelectorAll('#label .swatches i').forEach((n, i) => n.classList.toggle('off', !this.engine.layers[LAYERS[i]].on));
  },
  refresh() { this.label(); this.fixtures.render(); this.rail.sync(); this.transport.sync(); this.bench.render(); this.viewChanged(); },
  say(text, ms = 3200) {
    const t = $('toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(this.saying);
    this.saying = setTimeout(() => { t.hidden = true; }, ms);
  },
  gpuName() {
    const m = /ANGLE \([^,]+, ([^,]+?)( Direct3D| \(0x|,|\)$)/.exec(this.engine.gpu.renderer);
    return (m ? m[1] : this.engine.gpu.renderer) || '';
  },

  async copyRecipe(box) {
    box.value = JSON.stringify(this.state());
    try { await navigator.clipboard.writeText(box.value); this.say('Recipe copied.'); } catch { box.select(); this.say('Select the text and copy it yourself: this browser refused.'); }
  },
  pasteRecipe(text) {
    let s;
    try { s = JSON.parse(text); repair(s.recipe); } catch { this.say('That is not a Polyculture recipe. Paste one exactly as it was copied.'); return; }
    this.loadState(s);
    this.say('Recipe loaded.');
  },
  // A photo saved from this page has its recipe inside.
  async openPhoto(file, only) {
    const text = await readStamp(file);
    if (text) this.pasteRecipe(text);
    else if (only) this.say('There is no recipe in that picture. Photos saved from this page have one.');
    return !!text;
  },
  async thumbnail() {
    const blob = await this.engine.photograph(376, 188, true);
    const bitmap = await createImageBitmap(blob), c = document.createElement('canvas');
    c.width = 376; c.height = 188;
    c.getContext('2d').drawImage(bitmap, 0, 0);
    return c.toDataURL('image/jpeg', 0.82);
  },
};

// Organisms made of cells rather than agents: a new rule usually needs a fresh start.
const CELLS = new Set(['lenia', 'reaction', 'automata']);

// ---- chance -----------------------------------------------------------------

function randomLinks(ids) {
  const couple = Object.fromEntries(LAYERS.map((id) => [id, LAYERS.map(() => 0)]));
  const pairs = ids.flatMap((a) => ids.filter((b) => b !== a).map((b) => [a, b])).sort(() => Math.random() - 0.5);
  pairs.forEach(([a, b], i) => {
    if (i > 0 && Math.random() < 0.5) return;
    couple[a][LAYERS.indexOf(b)] = +((0.4 + 0.5 * Math.random()) * (Math.random() < 0.5 ? 1 : -1)).toFixed(2);
  });
  return couple;
}

// Invented names in the manner of the real ones.
function binomial() {
  const genus = any(['Umbr', 'Vort', 'Lact', 'Cirr', 'Morul', 'Tess', 'Flamm', 'Noct', 'Plic', 'Ser', 'Vag', 'Lun', 'Dendr', 'Sphaer', 'Undul', 'Palp'])
    + any(['iella', 'ium', 'ococcus', 'aria', 'ospira', 'idium', 'omyxa', 'ina', 'onema', 'oglena']);
  return `${genus} ${any(['natans', 'errans', 'quieta', 'ambigua', 'reticulata', 'famelica', 'gregaria', 'mirabilis', 'tremula', 'vagans', 'crepitans', 'solitaria', 'inconstans', 'laciniata', 'praedatrix', 'sociabilis'])}`;
}

function describe({ layers, couple }) {
  const on = LAYERS.filter((id) => layers[id].on);
  if (!on.length) return 'Nothing is growing.';
  const cast = on.map((id) => STRAINS[id][layers[id].strain]?.name || `${TITLES[id]} with a rule of its own`);
  const links = on.flatMap((a) => LAYERS.map((b, j) => (layers[b].on && Math.abs(couple[a][j]) >= 0.05 ? `${TITLES[a]} ${relation(a, couple[a][j])} ${TITLES[b]}` : null))).filter(Boolean);
  return `${cast.join(', ')}.${links.length ? ` ${links.slice(0, 2).join('. ')}.` : ''}`;
}

// A recipe may come from an older version or from someone's clipboard: fill gaps, refuse nonsense.
function repair(recipe) {
  if (!recipe?.layers || !recipe.couple) throw new Error('not a recipe');
  const base = recipeFor('tissue'), num = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const c = recipe.climate || {}, climate = {
    kind: CURRENTS.includes(c.kind) ? c.kind : 'still', speed: num(c.speed, 0, 3, 0.6), size: num(c.size, 40, 256, 170), angle: num(c.angle, -7, 7, 0),
  };
  const fixtures = (Array.isArray(recipe.fixtures) ? recipe.fixtures : []).filter((f) => FIXTURES.includes(f?.kind)).slice(0, MAX_FIXTURES).map((f) => ({
    kind: f.kind, x: num(f.x, 0, 1024, 512), y: num(f.y, 0, 512, 256), r: num(f.r, 20, 300, 100), strength: num(f.strength, -3, 3, 1), angle: num(f.angle, -7, 7, 0),
  }));
  const out = {
    foodLife: num(recipe.foodLife, 0, 1, 1), eaten: num(recipe.eaten, 0, 2, 0), regrow: num(recipe.regrow, 0, 2, 0), wander: num(recipe.wander, 0, 1, 0),
    climate, fixtures, ground: recipe.ground, layers: {}, couple: {},
  };
  for (const id of LAYERS) {
    const got = recipe.layers[id] || {}, strain = got.strain in STRAINS[id] ? got.strain : null;
    const plain = strain ? STRAINS[id][strain].rule : base.layers[id].rule;
    const rule = { ...clone(id === 'lenia' && got.rule ? {} : plain), ...clone(got.rule || {}) };
    for (const [k, v] of Object.entries(rule)) {
      const like = plain[k];
      if (typeof like === 'number' && !Number.isFinite(v)) rule[k] = like;
    }
    if (id === 'lenia') {
      if (!Array.isArray(rule.kernels) || !rule.kernels.length) throw new Error('not a recipe');
      rule.kernels = rule.kernels.slice(0, 16);
      rule.R = num(rule.R, 3, 40, 13);
      rule.T = num(rule.T, 1, 60, 10);
    }
    if (id === 'physarum') rule.agents = 2 ** Math.round(Math.log2(num(rule.agents, 1024, 1 << 22, 1 << 17)));
    if (id === 'boids') rule.birds = 2 ** Math.round(Math.log2(num(rule.birds, 256, 1 << 17, 8192)));
    if (id === 'reaction' && !MODELS.includes(rule.model)) rule.model = 'grayscott';
    if (id === 'particles') {
      if (!LAWS.includes(rule.law)) rule.law = 'forces';
      rule.count = 2 ** Math.round(Math.log2(num(rule.count, 256, 1 << 16, 8192)));
      rule.kinds = Math.round(num(rule.kinds, 1, 6, 4));
      rule.radius = num(rule.radius, 4, 64, 34);
      rule.matrix = LAYERS.map((_, i) => LAYERS.map((__, j) => num(rule.matrix?.[i]?.[j], -1, 1, 0))); // six kinds at most
    }
    if (id === 'automata') {
      const list = (v, d) => (Array.isArray(v) ? v.filter((n) => Number.isInteger(n) && n >= 0 && n <= 8) : d);
      const pair = (v, d) => (Array.isArray(v) ? [0, 1].map((i) => num(v[i], 0, 441, d[i])) : d);
      if (!FAMILIES.includes(rule.family)) rule.family = 'life';
      if (!ACTIVATIONS.includes(rule.activation)) rule.activation = 'well';
      Object.assign(rule, { born: list(rule.born, [3]), survive: list(rule.survive, [2, 3]), birth: pair(rule.birth, [34, 45]), stay: pair(rule.stay, [34, 58]) });
      rule.weights = [0, 1, 2].map((i) => num(rule.weights?.[i], -2, 2, 0));
      rule.states = Math.round(num(rule.states, 2, 32, 2));
      rule.reach = Math.round(num(rule.reach, 1, 10, 5));
      rule.spark = num(rule.spark, 0, 2, 0);
    }
    if (rule.grid) rule.grid = [256, 512, 1024, 2048].includes(rule.grid) ? rule.grid : 512;
    out.layers[id] = { on: !!got.on, strain, strength: num(got.strength, 0, 2, 1), speed: num(got.speed, 0, 4, 1), rule };
    out.couple[id] = LAYERS.map((_, j) => num(recipe.couple[id]?.[j], -1, 1, 0));
  }
  return out;
}

// ---- boot -------------------------------------------------------------------

function trouble(title, text, ...actions) {
  const h = document.createElement('h2'), p = document.createElement('p');
  h.textContent = title;
  p.textContent = text;
  $('trouble').replaceChildren(h, p, ...actions);
  $('trouble').hidden = false;
}

function connect(canvas) {
  const engine = new Engine(canvas);
  app.engine = engine;
  app.clock = 0;
  let beat = 0, frames = 0, spent = 0;
  engine.page = () => ({ title: app.title, note: app.note, slide: app.slide });
  engine.onLostSight = () => { app.letGo(); app.say('Lost sight of it.'); };
  engine.onFrame = (dt) => {
    app.input.apply();
    app.fixtures.place();
    if (engine.playing) app.clock += dt / 1000;
    beat += dt;
    if (dt < 250) { frames++; spent += dt; } // a hidden tab is not a slow one
    if (beat < 250) return;
    beat = 0;
    if (engine.censusDone) {
      engine.censusDone = false;
      app.bench.record(engine.world.population);
      app.watchTrial(engine.world.population);
    }
    app.bench.pulse();
    app.transport.clock();
    if (spent > 900) { $('rate').textContent = engine.playing ? `${Math.round((frames * 1000) / spent)} frames a second` : 'Paused'; frames = spent = 0; }
  };
  engine.onLost = () => {
    const state = app.state(), playing = engine.playing;
    trouble('The graphics card let go of the dish', 'This happens when a computer sleeps or another program needs the card. Your rules are safe; the dish has to grow again.',
      button('Grow it again', () => {
        const fresh = canvas.cloneNode(false);
        canvas.replaceWith(fresh);
        $('trouble').hidden = true;
        connect(fresh);
        app.input.attach(fresh);
        app.past.forEach((s) => { s.moment = null; }); // those copies went with the card
        if (app.tray.open) app.tray.close();
        app.engine.load(recipeFor('tissue'), { reseed: false });
        app.light();
        size();
        app.loadState(state, { remember: false });
        app.play(playing);
        app.engine.start();
        setTimeout(() => app.engine.prepare(), 1500);
      }, { class: 'btn primary' }));
  };
}

function size() {
  const { clientWidth: w, clientHeight: h } = $('dish');
  if (!w || !h) return;
  app.engine.resize(w, h, window.devicePixelRatio || 1);
  app.panes();
  app.tray?.layout();
  app.viewChanged();
}

function prefersDark() {
  return root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
}

function start(saved) {
  try {
    connect($('stage'));
  } catch (e) {
    console.error(e);
    if (e.code === 'webgl2') trouble('This dish needs WebGL 2', 'Your browser has it switched off or does not support it. A current version of Chrome, Edge, Firefox or Safari with graphics acceleration on will run it.');
    else if (e.code === 'float') trouble('This graphics card cannot run the dish', 'The simulations need floating-point textures, which this device does not offer. Try a computer or a newer phone.');
    else trouble('The dish did not start', 'Something went wrong while setting up the graphics card. Reload the page to try again.');
    return;
  }
  window.polyculture = app;
  app.home = app.look.mode = prefersDark() ? 'fluorescence' : 'brightfield';
  app.engine.load(recipeFor('tissue'), { reseed: false });
  app.fixtures = new Fixtures(app);
  app.sound = new Sound(app);
  app.tray = new Tray(app);
  app.input = new Input(app, $('stage'));
  app.bench = new Bench(app);
  app.rail = new Rail(app);
  app.shelf = new Shelf(app);
  app.transport = new Transport(app);
  bindKeys(app, app.input);
  app.light();
  size();

  const named = () => decodeURIComponent(location.hash.slice(1));
  if (saved.state) {
    Object.assign(app, saved.hands);
    app.loadState(saved.state, { remember: false });
    app.engine.pace = saved.pace;
  } else app.loadSlide(named() in SLIDES ? named() : 'tissue', { remember: false });

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (still && !saved.state) {
    app.engine.warm(240, 4000); // grow something to look at, then hold it
    app.play(false);
    app.say('Paused, because your device asks for less motion. Press Play when you like.', 8000);
  } else {
    app.engine.warm(150, 700); // the first seconds are only noise
    app.play(saved.playing ?? true);
    if (!saved.state) setTimeout(() => app.say(matchMedia('(pointer: coarse)').matches ? 'Drag to stir the dish. Two fingers move and zoom.' : 'Drag to stir the dish. Scroll to zoom.', 6000), 1500);
  }
  app.engine.start();
  app.refresh();
  setTimeout(() => app.engine.prepare(), 1500);

  new ResizeObserver(size).observe($('dish'));
  $('following').addEventListener('click', () => { app.letGo(); $('stage').focus(); });
  addEventListener('hashchange', () => { if (named() in SLIDES && named() !== app.slide) app.loadSlide(named()); });
  const follow = () => {
    if (app.chosen) return;
    app.home = prefersDark() ? 'fluorescence' : 'brightfield';
    if (!SLIDES[app.slide]?.optics) { app.look.mode = app.home; app.light(); app.bench.render(); }
  };
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', follow);
  new MutationObserver(follow).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  const dish = $('dish');
  dish.addEventListener('dragover', (e) => e.preventDefault());
  dish.addEventListener('drop', (e) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) app.openPhoto(file).then((opened) => opened || app.rail.take(file));
  });

  // When a new version of this page arrives, carry the dish across the reload.
  window.claude?.hot?.snapshot(() => ({
    state: app.state(), playing: app.engine.playing, pace: app.engine.pace,
    hands: { tool: app.tool, brush: app.brush, strength: app.strength, everyone: app.everyone, home: app.home, chosen: app.chosen },
  }));
}

if (window.claude?.hot?.ready) window.claude.hot.ready((data) => start(data ?? {}));
else start(window.claude?.hot?.data ?? {});
