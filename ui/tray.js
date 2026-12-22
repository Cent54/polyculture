// The breeding dish: a parent and seven mutants in walled plots. Pick one, breed from it again, or
// take it back to the dish it came from.

import { el, slider, button } from './dom.js';
import { TITLES } from './schema.js';
import { mutate } from '../engine/rules.js';

export class Tray {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('tray');
    this.plots = document.getElementById('plots');
    this.variation = 0.3;
  }

  get open() { return !!this.brood; }

  start(id, rule) {
    this.id = id;
    this.generation = 0;
    document.body.classList.add('breeding');
    this.root.hidden = this.plots.hidden = false;
    this.hint = el('p', { class: 'hint' });
    this.root.replaceChildren(
      el('div', { class: 'told' }, el('h2', { text: `Breeding ${TITLES[id]}` }), this.hint),
      slider({ id: 'variation', label: 'Mutation', min: 0.05, max: 0.8, step: 0.01, value: this.variation, oninput: (v) => { this.variation = v; } }),
      el('div', { class: 'row' },
        button('Breed from this one', () => this.breed(this.brood[this.pick]), { class: 'btn', id: 'breed-on' }),
        button('Grow it in the dish', () => this.app.leaveNursery(this.brood[this.pick]), { class: 'btn primary' }),
        button('Go back', () => this.app.leaveNursery()),
      ),
    );
    this.breed(rule);
    this.plots.firstChild.focus();
  }

  breed(rule) {
    const { app, id } = this, parent = { ...rule, ...(id === 'reaction' ? { atlas: false } : {}) };
    this.generation++;
    this.brood = [parent, ...Array.from({ length: 7 }, () => mutate(id, parent, Math.random, this.variation))];
    app.engine.breed(id, this.brood); // the parent sits top left
    app.engine.warm(90, 500);
    this.pick = 0;
    this.plots.replaceChildren(...this.brood.map((_, i) => el('button', {
      type: 'button', 'aria-pressed': `${i === 0}`, onclick: () => this.choose(i), ondblclick: () => this.breed(this.brood[i]),
    }, el('span', { text: i ? `Mutant ${i}` : 'Parent' }))));
    this.choose(0);
    this.layout();
  }

  choose(i) {
    this.pick = i;
    [...this.plots.children].forEach((n, k) => n.setAttribute('aria-pressed', `${k === i}`));
    this.hint.textContent = `Generation ${this.generation}. ${i ? `Mutant ${i} is chosen.` : 'Pick a plot you like, then breed from it.'}`;
  }

  // Shows the whole dish once, in the room above the controls.
  layout() {
    if (!this.open) return;
    const e = this.app.engine, [w, h] = e.css, small = w <= 860;
    const top = 16, bottom = h - this.root.getBoundingClientRect().top + 14, side = small ? 8 : 16;
    const scale = Math.min((w - 2 * side) / 1024, Math.max(60, h - top - bottom) / 512), mid = (top + h - bottom) / 2;
    e.setView({ x: 512, y: 256 + (mid - h / 2) / scale, zoom: scale / Math.max(w / 1024, h / 512) });
    Object.assign(this.plots.style, { width: `${1024 * scale}px`, height: `${512 * scale}px`, left: `${w / 2 - 512 * scale}px`, top: `${mid - 256 * scale}px` });
  }

  close() {
    this.brood = null;
    this.root.hidden = this.plots.hidden = true;
    document.body.classList.remove('breeding');
  }
}
