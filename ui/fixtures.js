// Handles for the things fixed in the dish: whirls, pumps, wells and feeders.

import { el, icon, slider, button } from './dom.js';
import { MAX_FIXTURES } from '../engine/world.js';

const NAMES = { whirl: 'Whirl', pump: 'Pump', well: 'Well', feeder: 'Feeder' };
const DEG = 180 / Math.PI;

export class Fixtures {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('fixtures');
    this.chosen = -1;
    this.seen = '';
  }

  get list() { return this.app.engine.fixtures; }

  // Returns the index of the new one, or -1 when the dish is full.
  add(kind, [x, y], r) {
    const { app } = this;
    if (this.list.length >= MAX_FIXTURES) { app.say(`A dish holds ${MAX_FIXTURES} fixtures. Remove one first.`); return -1; }
    app.remember('rule');
    app.engine.setFixtures([...this.list, { kind, x, y, r: Math.min(260, Math.max(40, r)), strength: 1, angle: 0 }]);
    // Food that nobody eats would only pile up.
    if (kind === 'feeder' && !app.engine.eaten) app.engine.eaten = 0.5;
    app.changed();
    this.render();
    return this.list.length - 1;
  }

  edit(i, patch, key) {
    this.app.remember('rule', `fixture.${i}.${key}`);
    this.app.engine.setFixtures(this.list.map((f, n) => (n === i ? { ...f, ...patch } : f)));
    this.app.changed();
    this.place(true);
  }

  remove(i) {
    this.app.remember('rule');
    this.close();
    this.app.engine.setFixtures(this.list.filter((_, n) => n !== i));
    this.app.changed();
    this.render();
    this.app.bench.refreshClimate();
  }

  render() {
    this.root.replaceChildren(...this.list.map((f, i) => this.handle(f, i)));
    if (this.chosen >= this.list.length) this.close();
    this.place(true);
  }

  handle(f, i) {
    const n = el('button', { type: 'button', class: 'fixture', 'aria-label': `${NAMES[f.kind]} ${i + 1}. Drag or use the arrow keys to move it, Delete to remove it.`, title: `${NAMES[f.kind]}: drag to move, click to adjust` }, icon(f.kind));
    let from = null;
    n.addEventListener('pointerdown', (e) => { from = [e.clientX, e.clientY, false]; n.setPointerCapture(e.pointerId); });
    n.addEventListener('pointermove', (e) => {
      if (!from) return;
      if (!from[2] && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 4) return;
      from[2] = true;
      const [x, y] = this.app.engine.toWorld(e.clientX, e.clientY);
      this.edit(i, { x: ((x % 1024) + 1024) % 1024, y: ((y % 512) + 512) % 512 }, 'at');
    });
    n.addEventListener('pointerup', () => { this.moved = from?.[2]; from = null; });
    n.addEventListener('click', () => { if (!this.moved) this.open(i); this.moved = false; });
    n.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (d) {
        e.preventDefault(); e.stopPropagation();
        const g = this.list[i];
        this.edit(i, { x: (g.x + d[0] * 8 + 1024) % 1024, y: (g.y + d[1] * 8 + 512) % 512 }, 'at');
      } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.remove(i); }
    });
    return n;
  }

  // Keeps the handles over their places. Called every frame; does nothing while the view holds still.
  place(force) {
    const { engine } = this.app, v = engine.view, now = `${v.x} ${v.y} ${v.cssScale} ${engine.css}`;
    if (!this.list.length || (!force && now === this.seen)) return;
    this.seen = now;
    this.list.forEach((f, i) => {
      const n = this.root.children[i], [x, y] = engine.toScreen(f.x, f.y);
      if (!n) return;
      n.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      n.style.setProperty('--span', `${f.r * 2 * v.cssScale}px`);
      n.firstChild.style.transform = f.kind === 'pump' ? `rotate(${-f.angle * DEG}deg)` : f.kind === 'whirl' && f.strength < 0 ? 'scaleX(-1)' : '';
      n.classList.toggle('sel', i === this.chosen);
    });
  }

  open(i) {
    const same = this.chosen === i;
    this.close();
    if (same) return;
    this.chosen = i;
    const f = this.list[i], signed = f.kind !== 'feeder';
    this.popover = el('div', { class: 'popover beside', role: 'dialog', 'aria-label': NAMES[f.kind] },
      el('h3', { text: NAMES[f.kind] }),
      slider({ id: 'fx-strength', label: { whirl: 'Turns right to left', well: 'Pushes out to draws in' }[f.kind] || 'Strength', min: signed ? -3 : 0, max: 3, step: 0.05, value: f.strength, oninput: (v) => this.edit(i, { strength: v }, 'strength') }),
      slider({ id: 'fx-size', label: 'Reach', min: 30, max: 260, step: 5, value: f.r, oninput: (v) => this.edit(i, { r: v }, 'r') }),
      f.kind === 'pump' ? slider({ id: 'fx-angle', label: 'Heading, °', min: 0, max: 360, step: 5, value: ((f.angle * DEG) % 360 + 360) % 360, oninput: (v) => this.edit(i, { angle: v / DEG }, 'angle') }) : null,
      el('div', { class: 'row' }, button('Remove', () => this.remove(i)), button('Done', () => this.close(true), { class: 'btn primary' })),
    );
    document.body.append(this.popover);
    const [x, y] = this.app.engine.toScreen(f.x, f.y);
    this.popover.style.setProperty('--x', `${Math.min(innerWidth - 290, Math.max(12, x + 30))}px`);
    this.popover.style.setProperty('--y', `${Math.min(innerHeight - 250, Math.max(130, innerHeight - y - 100))}px`);
    this.place(true);
  }

  close(refocus) {
    const was = this.chosen;
    this.popover?.remove();
    this.popover = null;
    this.chosen = -1;
    if (was < 0) return;
    this.place(true);
    if (refocus) this.root.children[was]?.focus();
  }
}
