// The bench on the right: organism rows, and five sections (Rule, Food web, Climate, Optics, Machine).

import { el, icon, slider, chips, select, toggle, button } from './dom.js';
import { TITLES, controlsFor, GRIDS, relation } from './schema.js';
import { STRAINS } from '../slides.js';
import { STAINS, LAYER_IDS } from '../stains.js';
import { kernelProfile, growthCurve } from '../engine/lenia.js';
import { atlasAt } from '../engine/reaction.js';
import { REACTION } from '../engine/rules.js';

const TABS = [['rule', 'Rule'], ['web', 'Food web'], ['climate', 'Climate'], ['optics', 'Optics'], ['machine', 'Machine']];
const OPTIC_NAMES = [['brightfield', 'Bright field'], ['fluorescence', 'Fluorescence'], ['nomarski', 'Nomarski'], ['polarised', 'Polarised'], ['contour', 'Contour'], ['electron', 'Electron']];
const OPTIC_NOTES = {
  brightfield: 'White light through stained tissue. Where layers overlap, their stains multiply.',
  fluorescence: 'Dyes glow against a dark field.',
  nomarski: 'Interference contrast: slopes turn into light and shadow.',
  polarised: 'Crossed polars turn thickness into interference colour.',
  contour: 'Survey lines at equal thickness.',
  electron: 'A scanning beam: edges shine and hollows are dark. The stains are false colour.',
};
const SHORT = { lenia: 'Lenia', physarum: 'Physarum', reaction: 'Reaction', boids: 'Boids', particles: 'Particles', automata: 'Automata' };
const CURRENT_NAMES = [['still', 'Still'], ['eddies', 'Eddies'], ['rolls', 'Rolls'], ['wind', 'Wind'], ['tide', 'Tide']];
const CURRENT_NOTES = {
  still: 'The water does not move, except where you stir or a fixture pushes it.', eddies: 'Slow whirls that form, drift and fade.',
  rolls: 'A fixed pattern of counter-turning rolls, like a pan of soup.', wind: 'Everything drifts one way.', tide: 'Everything drifts out and back.',
};
const LATIN = /^(Orbium|Hydrogeminium|Tessellatium|Physarum) ?/;

const svg = (body) => {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 30 30" aria-hidden="true">${body}</svg>`;
  return t.content.firstChild;
};
// Filled disc: drawn to. Struck ring: repelled. Point: indifferent. Size is strength.
const mark = (v) => {
  const r = 4 + 9 * Math.min(1, Math.abs(v)), k = r * 0.6;
  if (Math.abs(v) < 0.05) return svg('<circle cx="15" cy="15" r="1.6" fill="currentColor" opacity=".45"/>');
  if (v > 0) return svg(`<circle cx="15" cy="15" r="${r}" fill="currentColor"/>`);
  return svg(`<circle cx="15" cy="15" r="${r - 1}" fill="none" stroke="currentColor" stroke-width="2"/><path d="M${15 - k} ${15 + k}L${15 + k} ${15 - k}" stroke="currentColor" stroke-width="2"/>`);
};

export class Bench {
  constructor(app) {
    this.app = app;
    this.tab = 'rule';
    this.kernel = 0;
    this.pair = ['physarum', 'lenia'];
    this.history = [];
    this.tabs = document.getElementById('tabs');
    this.panel = document.getElementById('panel');
    TABS.forEach(([id, name], i) => {
      const b = el('button', { type: 'button', role: 'tab', id: `tab-${id}`, 'aria-controls': 'panel', text: name, onclick: () => this.open(id) });
      b.addEventListener('keydown', (e) => {
        const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!d) return;
        const next = TABS[(i + d + TABS.length) % TABS.length][0];
        this.open(next);
        document.getElementById(`tab-${next}`).focus();
      });
      this.tabs.append(b);
    });
    this.rows = {};
    for (const id of LAYER_IDS) {
      const on = el('input', { type: 'checkbox', class: 'switch', id: `on-${id}`, 'aria-label': `Grow ${TITLES[id]}` });
      on.addEventListener('change', () => app.setOn(id, on.checked));
      const strain = el('span');
      const cover = el('div', { class: 'cover num', title: 'Share of the dish it covers' });
      const solo = el('button', { type: 'button', class: 'solo', 'aria-label': `Show only ${TITLES[id]}`, title: `Show only ${TITLES[id]}`, onclick: () => app.setSolo(id) }, icon('eye'));
      const who = el('button', { type: 'button', class: 'who', onclick: () => { app.select(id); this.open('rule'); } }, el('b', { text: TITLES[id] }), strain);
      const row = el('div', { class: 'organism' }, on, who, cover, solo);
      this.rows[id] = { row, on, strain, cover, solo };
      document.getElementById('organisms').append(row);
    }
  }

  open(tab) { this.tab = tab; this.render(); this.panel.scrollTop = 0; }

  refreshRows() {
    const { app } = this;
    for (const id of LAYER_IDS) {
      const r = this.rows[id], layer = app.engine.layers[id];
      r.row.style.setProperty('--dye', app.dyes[id][0]);
      r.row.classList.toggle('sel', app.selected === id);
      r.row.classList.toggle('off', !layer.on);
      r.on.checked = layer.on;
      const s = STRAINS[id][layer.strain];
      r.strain.textContent = s ? s.name : 'Your own rule';
      r.strain.classList.toggle('latin', !!s && LATIN.test(s.name));
      r.solo.setAttribute('aria-pressed', `${app.engine.solo === id}`);
    }
  }

  render() {
    this.refreshRows();
    TABS.forEach(([id]) => {
      const b = document.getElementById(`tab-${id}`);
      b.setAttribute('aria-selected', `${id === this.tab}`);
      b.tabIndex = id === this.tab ? 0 : -1;
    });
    this.panel.setAttribute('aria-labelledby', `tab-${this.tab}`);
    this.live = null;
    const scroll = this.panel.scrollTop, focused = document.activeElement?.id;
    this.panel.replaceChildren(...this[this.tab]().filter(Boolean));
    this.panel.scrollTop = scroll;
    if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
    this.live?.();
  }

  // ---- Rule ---------------------------------------------------------------

  rule() {
    const { app } = this, id = app.selected, layer = app.engine.layers[id], rule = layer.rule;
    const strains = STRAINS[id], known = strains[layer.strain];
    const out = [el('div', { class: 'group' },
      el('h3', { text: `${TITLES[id]} strains` }),
      chips(Object.entries(strains).map(([k, s]) => [k, s.name, LATIN.test(s.name)]), layer.strain, (k) => app.setStrain(id, k)),
      el('p', { class: 'hint', text: known ? known.note : 'A rule of your own. Copy the recipe under Machine to keep it.' }),
      el('div', { class: 'row' },
        id === 'lenia' ? button('Random tissue', () => app.randomise(id), { title: 'Mass-conserving law: always survives' }) : button('Random', () => app.randomise(id)),
        id === 'lenia' ? button('Random growth', () => app.randomise(id, 'growth'), { title: 'Growth law: may spread or die' }) : null,
        button('Mutate', () => app.mutate(id), { title: 'Nudge every number a little' }),
        button('Breed', () => app.breed(), { title: 'Grow eight variants side by side and pick one (N)' }),
        button('Reseed', () => app.reseed(id)),
        button('Undo', () => app.undo(), { id: 'undo', title: 'Undo the last change (Ctrl Z)', disabled: !app.past.length }),
      ),
    )];
    if (id === 'lenia') out.push(this.kernels(rule));
    if (id === 'reaction' && rule.model === 'grayscott') out.push(this.map(rule));
    if (id === 'particles' && rule.law === 'forces') out.push(this.feelings(rule));
    for (const g of controlsFor(id, rule)) {
      out.push(el('div', { class: 'group' }, el('h3', { text: g.title }), ...g.items.map((c) => this.control(id, rule, c))));
    }
    out.push(el('div', { class: 'group' }, el('h3', { text: 'Layer' }),
      slider({ id: 'layer-speed', label: 'Speed', min: 0, max: 4, step: 0.05, value: layer.speed, oninput: (v) => app.engine.setLayer(id, { speed: v }) }),
      slider({ id: 'layer-strength', label: 'Stain strength', min: 0, max: 2, step: 0.01, value: layer.strength, oninput: (v) => { app.engine.setLayer(id, { strength: v }); app.redraw(); } }),
    ));
    return out;
  }

  control(id, rule, c) {
    const { app } = this, key = `${id}-${c.key}`;
    const apply = (v, rebuild) => {
      app.edit(id, { [c.key]: v });
      if (c.reseed) app.engine.reseed(id);
      if (rebuild) this.render();
    };
    if (c.also) return select(key, c.label, c.options, rule[c.key], (v) => { app.edit(id, { [c.key]: v, ...c.also(v) }); app.engine.reseed(id); this.render(); });
    if (c.options) return select(key, c.label, c.options, rule[c.key], (v) => apply(v, true));
    if (c.counts) return this.counts(id, key, c);
    if (c.put) return slider({ ...c, id: key, value: c.get(rule), oninput: (v) => app.edit(id, c.put(v, app.engine.layers[id].rule)) });
    if (c.toggle) return toggle(key, c.label, rule[c.key], (v) => apply(v));
    const value = rule[c.key] ?? { spread: 0.65, crowd: 2 }[c.key] ?? c.min;
    const base = STRAINS[id][app.engine.layers[id].strain]?.rule[c.key];
    const s = slider({ ...c, id: key, value, oninput: (v) => apply(v), onreset: base === undefined ? null : () => { s.set(base); apply(base); } });
    return s;
  }

  // Which numbers of neighbours, from none to all eight.
  counts(id, key, c) {
    const { app } = this, now = () => app.engine.layers[id].rule[c.key];
    return el('div', { class: 'counts', role: 'group', 'aria-label': c.label }, el('span', { text: c.label }),
      el('div', {}, ...Array.from({ length: 9 }, (_, n) => {
        const b = el('button', { type: 'button', id: `${key}-${n}`, class: 'num', text: `${n}`, 'aria-pressed': `${now().includes(n)}`, onclick: () => {
          app.edit(id, { [c.key]: now().includes(n) ? now().filter((v) => v !== n) : [...now(), n].sort() });
          b.setAttribute('aria-pressed', `${now().includes(n)}`);
        } });
        return b;
      })));
  }

  // Particle Life's whole genome: how each kind feels about each other kind.
  feelings(rule) {
    const { app } = this, n = rule.kinds, now = () => app.engine.layers.particles.rule.matrix;
    const [a, b, c] = app.dyes.particles, mix = (p, q) => `color-mix(in oklab, ${p}, ${q})`, ink = [a, b, c, mix(a, b), mix(b, c), mix(a, c)];
    this.kind = (this.kind || [0, 1]).map((v) => Math.min(v, n - 1));
    const [i, j] = this.kind, cells = {};
    const set = (r, s, v) => app.edit('particles', { matrix: now().map((row, x) => row.map((o, y) => (x === r && y === s ? v : o))) });
    const says = (r, s) => { const v = now()[r][s]; return `Kind ${r + 1} ${Math.abs(v) < 0.05 ? 'ignores' : v > 0 ? 'is drawn to' : 'is pushed from'} kind ${s + 1}`; };
    const dot = (k) => el('i', { class: 'dot', style: { '--dye': ink[k] } });
    const grid = el('div', { class: 'web kinds', style: { '--n': `${n}` } }, el('span'), ...Array.from({ length: n }, (_, k) => el('span', { class: 'head' }, dot(k))));
    for (let r = 0; r < n; r++) {
      grid.append(el('span', { class: 'side' }, dot(r)));
      for (let s = 0; s < n; s++) {
        const cell = el('button', { type: 'button', class: 'cell', id: `kind-${r}-${s}`, 'aria-pressed': `${r === i && s === j}`, 'aria-label': says(r, s), title: says(r, s), onclick: () => {
          if (r === i && s === j) set(r, s, now()[r][s] > 0.05 ? -0.7 : now()[r][s] < -0.05 ? 0 : 0.7);
          this.kind = [r, s];
          this.render();
        } }, mark(now()[r][s]));
        cell.style.color = ink[r];
        cells[`${r}-${s}`] = cell;
        grid.append(cell);
      }
    }
    const told = el('p', { class: 'sentence', text: `${says(i, j)}.` });
    return el('div', { class: 'group' }, el('h3', { text: 'Likes and dislikes' }), grid, told,
      slider({ id: 'feeling', label: 'Pushed to drawn', min: -1, max: 1, step: 0.01, value: now()[i][j], oninput: (v) => { set(i, j, v); told.textContent = `${says(i, j)}.`; cells[`${i}-${j}`].replaceChildren(mark(v)); } }),
      el('p', { class: 'hint', text: 'Rows feel, columns are felt. Nothing makes the feeling mutual, and that is what sets things moving.' }));
  }

  kernels(rule) {
    const { app } = this;
    const count = rule.kernels.length;
    this.kernel = Math.min(this.kernel, count - 1);
    const current = () => app.engine.layers.lenia.rule.kernels;
    const k = rule.kernels[this.kernel];
    const plot = el('canvas', { class: 'plot', height: '132', role: 'img', 'aria-label': 'What the kernel senses, and the density at which it grows' });
    const change = (patch) => {
      app.edit('lenia', { kernels: current().map((x, i) => (i === this.kernel ? { ...x, ...patch } : x)) });
      this.drawKernel(plot, current()[this.kernel]);
    };
    this.live = () => this.drawKernel(plot, current()[this.kernel]);
    const nth = ['first', 'second', 'third'];
    return el('div', { class: 'group' },
      el('h3', {}, el('span', { text: count > 1 ? `Kernels (${count})` : 'Kernel' }), el('span', { class: 'hint', text: rule.law === 'flow' ? 'Mass-conserving law' : 'Growth law' })),
      count > 1 ? chips(rule.kernels.map((_, i) => [i, `${i + 1}`]), this.kernel, (i) => { this.kernel = i; this.render(); }) : null,
      count > 1 && rule.channels > 1 ? el('p', { class: 'hint', text: `Senses the ${nth[k.from || 0]} stain and moves the ${nth[k.to || 0]}.` }) : null,
      plot,
      slider({ id: 'k-mu', label: 'Prefers a density of', min: 0.02, max: 0.6, step: 0.001, value: k.mu, hint: 'Growth centre, μ', oninput: (v) => change({ mu: v }) }),
      slider({ id: 'k-sigma', label: 'Tolerance', min: 0.002, max: 0.25, step: 0.001, value: k.sigma, hint: 'Growth width, σ', oninput: (v) => change({ sigma: v }) }),
      count > 1 ? slider({ id: 'k-h', label: 'Weight', min: 0, max: 1, step: 0.01, value: k.h, oninput: (v) => change({ h: v }) }) : null,
      count > 1 ? slider({ id: 'k-r', label: 'Relative size', min: 0.2, max: 1.2, step: 0.01, value: k.r, oninput: (v) => change({ r: v }) }) : null,
    );
  }

  context(canvas, h) {
    const dpr = Math.min(3, window.devicePixelRatio || 1), w = canvas.clientWidth || 300;
    canvas.style.height = `${h}px`;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const c = canvas.getContext('2d');
    c.scale(dpr, dpr);
    const css = getComputedStyle(document.documentElement);
    const v = (n) => css.getPropertyValue(n).trim();
    c.font = `13px ${v('--body')}`;
    return { c, w, h, ink: v('--ink'), ink2: v('--ink-2'), line: v('--line'), accent: v('--accent') };
  }

  drawKernel(canvas, k) {
    const { c, w, h, ink2, line } = this.context(canvas, 132);
    const dye = this.app.dyes.lenia, half = w / 2, zero = h / 2 + 8;
    c.strokeStyle = line;
    c.beginPath();
    c.moveTo(half, 0); c.lineTo(half, h);
    c.moveTo(half, zero); c.lineTo(w, zero);
    c.stroke();
    c.fillStyle = ink2;
    c.fillText('Senses', 9, 17);
    c.textAlign = 'right';
    c.fillText('Grows', w - 8, 17);
    c.fillText('Shrinks', w - 8, zero + 17);
    c.textAlign = 'left';
    // The kernel as a disc: exactly what the convolution sees.
    let peak = 1e-6;
    for (let r = 0; r <= 1.2; r += 0.01) peak = Math.max(peak, kernelProfile(k, r));
    const R = 46, cx = half / 2 + 8, cy = h / 2 + 6;
    c.strokeStyle = dye[0];
    c.lineWidth = 1.4;
    for (let r = 0.5; r < R; r++) {
      c.globalAlpha = kernelProfile(k, (r / R) * 1.1) / peak;
      c.beginPath(); c.arc(cx, cy, r, 0, 7); c.stroke();
    }
    c.globalAlpha = 1;
    c.lineWidth = 2;
    c.strokeStyle = dye[1];
    c.beginPath();
    const span = half - 12;
    for (let x = 0; x <= span; x++) {
      const y = zero - growthCurve(k, (x / span) * 0.6) * (h / 2 - 26);
      if (x) c.lineTo(half + 6 + x, y); else c.moveTo(half + 6, y);
    }
    c.stroke();
  }

  // Feed against kill, straightened along the fold where patterns live.
  map(rule) {
    const { app } = this, now = () => app.engine.layers.reaction.rule;
    const pad = el('canvas', {
      class: 'plot pad', id: 'pattern-map', height: '150', tabindex: '0', role: 'slider', 'aria-label': 'Pattern map: feed runs left to right, starvation bottom to top',
      'aria-valuemin': '0', 'aria-valuemax': '1', 'aria-valuenow': '0', 'aria-valuetext': `feed ${rule.feed}, kill ${rule.kill}`,
    });
    const locate = (f, k) => {
      const u = (f - 0.008) / 0.068;
      return [u, (k - (Math.sqrt(f) / 2 - f - 0.0035)) / (0.015 - 0.0085 * u)];
    };
    const draw = () => {
      const { c, w, h, ink, ink2, line, accent } = this.context(pad, 150);
      const spot = (f, k) => {
        const [u, v] = locate(f, k);
        return [Math.min(w - 9, Math.max(9, u * w)), Math.min(h - 9, Math.max(9, (1 - v) * h))];
      };
      c.fillStyle = line;
      for (const s of Object.values(REACTION)) {
        if (s.rule.model !== 'grayscott') continue;
        c.beginPath(); c.arc(...spot(s.rule.feed, s.rule.kill), 4, 0, 7); c.fill();
      }
      c.fillStyle = ink2;
      c.textAlign = 'center';
      [['turbulence', 0.14, 0.12], ['spots', 0.3, 0.86], ['stripes', 0.5, 0.36], ['worms', 0.82, 0.82], ['solid', 0.74, 0.07]]
        .forEach(([t, u, v]) => c.fillText(t, u * w, (1 - v) * h + 4));
      if (now().atlas) return;
      const at = spot(now().feed, now().kill);
      c.strokeStyle = ink; c.lineWidth = 2; c.beginPath(); c.arc(...at, 7.5, 0, 7); c.stroke();
      c.fillStyle = accent; c.beginPath(); c.arc(...at, 3.5, 0, 7); c.fill();
    };
    const set = (u, v) => {
      const clamp = (x) => Math.min(1, Math.max(0, x));
      const { feed, kill } = atlasAt(clamp(u), clamp(v)), was = now().atlas;
      app.edit('reaction', { feed: +feed.toFixed(4), kill: +kill.toFixed(4), atlas: false });
      if (was) { this.render(); return; }
      for (const key of ['feed', 'kill']) document.getElementById(`reaction-${key}`)?.closest('.slider').set(now()[key]);
      pad.setAttribute('aria-valuetext', `feed ${feed.toFixed(4)}, kill ${kill.toFixed(4)}`);
      draw();
    };
    const at = (e) => { const b = pad.getBoundingClientRect(); set((e.clientX - b.left) / b.width, 1 - (e.clientY - b.top) / b.height); };
    pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture(e.pointerId); at(e); });
    pad.addEventListener('pointermove', (e) => { if (e.buttons) at(e); });
    pad.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (!d) return;
      e.preventDefault();
      const [u, v] = locate(now().feed, now().kill);
      set(u + d[0] * 0.02, v + d[1] * 0.02);
    });
    this.live = draw;
    return el('div', { class: 'group' }, el('h3', { text: 'Pattern map' }), pad,
      toggle('reaction-atlas', 'Spread the whole map over the dish', !!rule.atlas, (v) => {
        app.edit('reaction', { atlas: v });
        app.engine.reseed('reaction');
        this.render();
      }));
  }

  // ---- Food web -----------------------------------------------------------

  web() {
    const { app } = this, couple = app.engine.couple;
    const grid = el('div', { class: 'web' }, el('span'), ...LAYER_IDS.map((id) => el('span', { class: 'head', title: TITLES[id], style: { '--dye': app.dyes[id][0] } }, el('i', { class: 'dot' }))));
    const cells = {};
    for (const row of LAYER_IDS) {
      grid.append(el('span', { class: 'side', style: { '--dye': app.dyes[row][0] } }, el('i', { class: 'dot' }), SHORT[row]));
      LAYER_IDS.forEach((col, j) => {
        if (row === col) { grid.append(el('span', { class: 'cell self' })); return; }
        const v = couple[row][j], says = `${TITLES[row]} ${relation(row, v)} ${TITLES[col]}`;
        const chosen = this.pair[0] === row && this.pair[1] === col;
        const b = el('button', { type: 'button', class: 'cell', id: `link-${row}-${col}`, 'aria-pressed': `${chosen}`, 'aria-label': says, title: says }, mark(v));
        b.style.color = app.dyes[row][0];
        b.addEventListener('click', () => {
          // Pressing the chosen cell again steps it: drawn to, repelled, indifferent.
          if (chosen) app.link(row, j, v > 0.05 ? -0.8 : v < -0.05 ? 0 : 0.8);
          this.pair = [row, col];
          this.render();
        });
        cells[`${row}-${col}`] = b;
        grid.append(b);
      });
    }
    const [row, col] = this.pair, j = LAYER_IDS.indexOf(col);
    const verb = el('b', { text: relation(row, couple[row][j]) });
    const link = slider({
      id: 'link', label: 'Repelled to drawn', min: -1, max: 1, step: 0.05, value: couple[row][j],
      oninput: (v) => { app.link(row, j, v); verb.textContent = relation(row, v); cells[`${row}-${col}`].replaceChildren(mark(v)); },
    });
    const plot = el('canvas', { class: 'plot', height: '128', role: 'img', 'aria-label': 'Share of the dish covered by each organism over the last minute' });
    this.live = () => this.drawHistory(plot);
    const missing = [row, col].filter((id) => !app.engine.layers[id].on);
    const all = LAYER_IDS.map((_, i) => i), web = (f) => all.map((i) => all.map((k) => (i === k ? 0 : f(i, k))));
    return [
      el('div', { class: 'group' },
        el('h3', { text: 'Who responds to whom' }),
        el('p', { class: 'hint', text: 'Rows respond to columns. Pick a pair and set it below, or press it again to step through.' }),
        grid,
        el('div', { class: 'legend' }, el('span', {}, mark(0.4), 'drawn to'), el('span', {}, mark(-0.4), 'repelled by'), el('span', {}, mark(0), 'indifferent')),
      ),
      el('div', { class: 'group' },
        el('p', { class: 'sentence' }, `${TITLES[row]} `, verb, ` ${TITLES[col]}.`),
        link,
        missing.length ? el('div', { class: 'row' }, ...missing.map((id) => button(`Add ${TITLES[id]} to the dish`, () => { app.setOn(id, true); this.render(); }))) : null,
        el('div', { class: 'row' },
          button('Everyone hunts', () => app.setWeb(this.ring())),
          button('Everyone hides', () => app.setWeb(web(() => -0.75))),
          button('Random web', () => app.randomWeb()),
          button('Cut all links', () => app.setWeb(web(() => 0))),
        ),
      ),
      el('div', { class: 'group' }, el('h3', { text: 'Cover, last minute' }), plot),
    ];
  }

  // Everyone who is in the dish hunts the next in line, the last one the first.
  ring() {
    const on = LAYER_IDS.filter((id) => this.app.engine.layers[id].on), line = on.length > 1 ? on : LAYER_IDS;
    return LAYER_IDS.map((a) => LAYER_IDS.map((b) => (line.includes(a) && b !== a && b === line[(line.indexOf(a) + 1) % line.length] ? 0.85 : 0)));
  }

  drawHistory(canvas) {
    const { c, w, h, ink2, line } = this.context(canvas, 128);
    const { app } = this, on = LAYER_IDS.filter((id) => app.engine.layers[id].on), data = this.history;
    const left = 32, pw = w - left - 72, top = 10, bottom = h - 20;
    let max = 0.05;
    data.forEach((d) => on.forEach((id) => { max = Math.max(max, d.v[LAYER_IDS.indexOf(id)]); }));
    max = Math.min(1, Math.ceil(max * 11) / 10);
    c.strokeStyle = line;
    c.fillStyle = ink2;
    c.textAlign = 'right';
    [0, max / 2, max].forEach((v) => {
      const y = bottom - (v / max) * (bottom - top);
      c.beginPath(); c.moveTo(left, y); c.lineTo(left + pw, y); c.stroke();
      c.fillText(`${Math.round(v * 100)}%`, left - 5, y + 4);
    });
    c.fillText('now', left + pw, h - 4);
    c.textAlign = 'left';
    c.fillText('60 s ago', left, h - 4);
    if (data.length < 2) return;
    const now = data[data.length - 1].t, labels = [];
    c.save();
    c.beginPath(); c.rect(left, 0, pw, h); c.clip();
    on.forEach((id) => {
      const i = LAYER_IDS.indexOf(id);
      let y = bottom;
      c.strokeStyle = app.dyes[id][0]; c.lineWidth = 2; c.lineJoin = 'round';
      c.beginPath();
      data.forEach((d, n) => {
        const x = left + pw * (1 - (now - d.t) / 60000);
        y = bottom - (Math.min(max, d.v[i]) / max) * (bottom - top);
        if (n) c.lineTo(x, y); else c.moveTo(x, y);
      });
      c.stroke();
      labels.push({ id, y });
    });
    c.restore();
    labels.sort((a, b) => a.y - b.y).forEach((l, n) => { l.at = n ? Math.max(l.y, labels[n - 1].at + 15) : l.y; });
    const over = Math.max(0, (labels.at(-1)?.at ?? 0) - bottom);
    labels.forEach((l) => {
      c.fillStyle = app.dyes[l.id][0];
      c.beginPath(); c.arc(left + pw, l.y, 3.5, 0, 7); c.fill();
      c.fillStyle = ink2;
      c.fillText(SHORT[l.id], left + pw + 9, l.at - over + 4);
    });
  }

  record(population) {
    const t = performance.now();
    this.history.push({ t, v: population });
    while (this.history.length && t - this.history[0].t > 60000) this.history.shift();
    LAYER_IDS.forEach((id, i) => {
      const v = population[i];
      this.rows[id].cover.textContent = this.app.engine.layers[id].on ? `${v < 0.095 ? (v * 100).toFixed(1) : Math.round(v * 100)}%` : '';
    });
    if (this.tab === 'web') this.live?.();
  }

  // ---- Climate ------------------------------------------------------------

  climate() {
    const { app } = this, e = app.engine, c = e.climate, moving = c.kind !== 'still';
    const set = (key) => (v) => app.setClimate({ [key]: v });
    return [
      el('div', { class: 'group' }, el('h3', { text: 'Current' }),
        chips(CURRENT_NAMES, c.kind, (kind) => { app.setClimate({ kind }); this.render(); }),
        el('p', { class: 'hint', text: CURRENT_NOTES[c.kind] }),
        moving ? slider({ id: 'current-speed', label: 'Speed', min: 0, max: 3, step: 0.05, value: c.speed, oninput: set('speed') }) : null,
        c.kind === 'eddies' || c.kind === 'rolls' ? slider({ id: 'current-size', label: 'Size', min: 40, max: 256, step: 1, value: c.size, oninput: set('size') }) : null,
        c.kind === 'wind' || c.kind === 'tide' ? slider({ id: 'current-angle', label: 'Heading, °', min: 0, max: 360, step: 5, value: Math.round((c.angle * 180) / Math.PI), oninput: (v) => app.setClimate({ angle: (v * Math.PI) / 180 }) }) : null,
      ),
      el('div', { class: 'group' }, el('h3', { text: 'Food' }),
        slider({ id: 'eaten', label: 'Eaten by who stands on it', min: 0, max: 2, step: 0.05, value: e.eaten, oninput: (v) => app.setSeasons({ eaten: v }) }),
        slider({ id: 'regrow', label: 'Grows back in meadows', min: 0, max: 2, step: 0.05, value: e.regrow, oninput: (v) => app.setSeasons({ regrow: v }) }),
        slider({ id: 'fades', label: 'Food and salt wash out', min: 0, max: 1, step: 0.01, value: Math.min(1, (1 - e.foodLife) * 200), oninput: (v) => app.setSeasons({ foodLife: 1 - v / 200 }) }),
        el('p', { class: 'hint', text: 'Paint food with the Food tool, or place a Feeder to have it dropped.' }),
      ),
      el('div', { class: 'group' }, el('h3', { text: 'Rules' }),
        slider({ id: 'wander', label: 'Let the rules wander', min: 0, max: 1, step: 0.01, value: e.wander, oninput: (v) => app.setSeasons({ wander: v }) }),
        el('p', { class: 'hint', text: 'Every number drifts slowly around where you set it, so the dish never settles.' }),
      ),
      el('div', { class: 'group' }, el('h3', { text: 'Fixtures' }),
        ...(e.fixtures.length ? e.fixtures.map((f, i) => el('div', { class: 'fitted' }, icon(f.kind), el('span', { text: { whirl: 'Whirl', pump: 'Pump', well: 'Well', feeder: 'Feeder' }[f.kind] }),
          button('Adjust', () => app.fixtures.open(i)), button('Remove', () => app.fixtures.remove(i))))
          : [el('p', { class: 'hint', text: 'None yet. Take Whirl, Pump, Well or Feeder from the tools and click in the dish.' })]),
      ),
    ];
  }
  refreshClimate() { if (this.tab === 'climate') this.render(); }

  // ---- Optics -------------------------------------------------------------

  optics() {
    const { app } = this, look = app.look, dark = app.isDark();
    return [
      el('div', { class: 'group' },
        el('h3', { text: 'Light path' }),
        el('div', { class: 'optic' }, ...OPTIC_NAMES.map(([id, name]) => button(name, () => app.setOptics(id), { id: `optic-${id}`, 'aria-pressed': `${look.mode === id}` }))),
        el('p', { class: 'hint', text: OPTIC_NOTES[look.mode] }),
        slider({ id: 'look-gain', label: 'Exposure', min: 0.2, max: 2.5, step: 0.01, value: look.gain, oninput: (v) => app.setLook({ gain: v }) }),
        slider({ id: 'look-relief', label: look.mode === 'contour' ? 'Line density' : 'Relief', min: 0, max: 1, step: 0.01, value: look.relief, oninput: (v) => app.setLook({ relief: v }) }),
        look.mode === 'fluorescence' ? slider({ id: 'look-glow', label: 'Glow', min: 0, max: 1, step: 0.01, value: look.glow, oninput: (v) => app.setLook({ glow: v }) }) : null,
      ),
      el('div', { class: 'group' },
        el('h3', { text: 'Stains' }),
        el('div', { class: 'stains' }, ...Object.entries(STAINS).map(([id, s]) => {
          const set = dark ? s.dark : s.light;
          return el('button', { type: 'button', id: `stain-${id}`, class: 'btn stain', 'aria-pressed': `${app.stain === id}`, onclick: () => app.setStain(id) },
            el('span', { class: 'bands', 'aria-hidden': 'true' }, ...LAYER_IDS.map((l) => el('i', { style: { background: set[l][0] } }))), s.name);
        })),
        look.mode === 'polarised' ? el('p', { class: 'hint', text: 'Between crossed polars, colour comes from thickness, so stains do not show.' }) : null,
      ),
      el('div', { class: 'group' },
        el('h3', { text: 'Your own dyes' }),
        el('div', { class: 'dyes' }, ...LAYER_IDS.map((id) => {
          const c = el('input', { type: 'color', id: `dye-${id}`, value: app.dyes[id][0] });
          c.addEventListener('input', () => app.setDye(id, c.value));
          return el('label', { for: `dye-${id}` }, TITLES[id], c);
        })),
      ),
      app.transport?.canSave ? el('div', { class: 'group' }, el('h3', { text: 'Pictures' }),
        el('div', { class: 'row' }, button('Save this view', () => app.transport.takePhoto()), button('Save as a tile', () => app.transport.takePhoto(true))),
        el('p', { class: 'hint', text: 'The dish has no edges, so the tile repeats without a seam. It is 4,096 × 2,048 pixels.' }),
      ) : null,
    ];
  }

  // ---- Machine ------------------------------------------------------------

  machine() {
    const { app } = this, e = app.engine;
    const bars = el('div', { class: 'costs' }), load = el('p', { class: 'hint' });
    this.live = () => {
      const cost = e.costs(), names = { ...TITLES, commons: 'Sensing', optics: 'Optics' };
      const rows = Object.keys(names).filter((k) => cost[k] !== undefined && (!TITLES[k] || e.layers[k].on));
      bars.replaceChildren(...rows.flatMap((k) => [
        el('span', { text: names[k] }),
        el('span', { class: 'bar' }, el('i', { style: { width: `${Math.min(100, (cost[k] / 16.7) * 100)}%`, '--dye': app.dyes[k]?.[0] || 'var(--ink-2)' } })),
        el('span', { class: 'num', text: `${cost[k].toFixed(1)} ms` }),
      ]));
      const a = e.auto, total = rows.reduce((s, k) => s + cost[k], 0);
      load.textContent = `${rows.length ? `${total.toFixed(1)} of the 16.7 ms a frame allows. ` : 'This browser does not report graphics time. '}Running at ${Math.round(a.load * 100)}% speed and ${Math.round(a.pixels * 100)}% resolution.`;
    };
    const file = el('input', { type: 'file', id: 'recipe-file', accept: 'image/png', class: 'visually-hidden', 'aria-label': 'Photo with a recipe' });
    file.addEventListener('change', () => file.files[0] && app.openPhoto(file.files[0], true));
    const box = el('textarea', { id: 'recipe', placeholder: 'Paste a recipe here', 'aria-label': 'Recipe', spellcheck: false });
    const keys = [['P', 'Play or pause'], ['.', 'One step'], [',', 'Back in time'], ['1 to 6', 'Organism on or off'], ['Shift 1 to 6', 'Show only that one'], ['Letters', 'Tools, as marked on each'], ['[ and ]', 'Brush size'], ['Space + drag', 'Move the dish, as do the arrows'], ['Scroll, + and −', 'Zoom'], ['0', 'Whole dish'], ['O', 'Next optics'], ['V', 'Side by side'], ['L', 'Loupe'], ['M', 'Next symmetry'], ['N', 'Breed the chosen organism'], ['K', 'Sound'], ['R', 'Reseed'], ['X', 'Surprise me'], ['Ctrl Z', 'Undo a rule change'], ['H', 'Hide the controls']];
    return [
      el('div', { class: 'group' },
        el('h3', { text: 'Graphics time per frame' }), bars, load,
        toggle('auto', 'Slow down to keep 60 frames a second', e.auto.on, (v) => { e.auto.on = v; if (!v) { e.auto.load = e.auto.pixels = 1; e.fit(); } }),
        el('p', { class: 'hint', text: app.gpuName() }),
      ),
      el('div', { class: 'group' }, el('h3', { text: 'Grid detail' }),
        ...Object.entries(GRIDS).map(([id, options]) => select(`grid-${id}`, TITLES[id], options, e.layers[id].rule.grid || (id === 'lenia' ? 512 : 1024), (v) => app.edit(id, { grid: v })))),
      el('div', { class: 'group' }, el('h3', { text: 'Recipe' }),
        el('p', { class: 'hint', text: 'Every rule, link and stain in this dish as text, to keep or send.' }),
        box,
        el('div', { class: 'row' }, button('Copy recipe', () => app.copyRecipe(box)), button('Load recipe', () => app.pasteRecipe(box.value)), el('label', { class: 'btn', for: 'recipe-file', text: 'From a photo' }), file),
        el('p', { class: 'hint', text: 'Every photo saved here carries its recipe. Open one here, or drop it on the dish.' }),
      ),
      el('div', { class: 'group' }, el('h3', { text: 'Keys' }),
        el('dl', { class: 'keys' }, ...keys.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })]))),
    ];
  }

  // Called twice a second for readings that change on their own.
  pulse() { if (this.tab === 'machine') this.live?.(); }
}
