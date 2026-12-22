// The slide box: prepared slides, plus the ones a viewer keeps in this browser.

import { el, icon } from './dom.js';
import { SLIDES } from '../slides.js';

const KEY = 'polyculture.kept';
const LIMIT = 24;

const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const write = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; } };

export class Shelf {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('slides');
    this.grid = document.getElementById('slide-grid');
    this.opener = document.getElementById('open-slides');
    const close = document.getElementById('close-slides');
    close.append(icon(close.dataset.icon));
    this.opener.addEventListener('click', () => this.open());
    close.addEventListener('click', () => this.close());
    document.getElementById('keep-slide').addEventListener('click', () => this.keep());
    document.addEventListener('pointerdown', (e) => { if (!this.root.hidden && !this.root.contains(e.target)) this.close(false); });
  }

  open() {
    this.render();
    this.root.hidden = false;
    document.getElementById('toast').hidden = true;
    this.opener.setAttribute('aria-expanded', 'true');
    this.grid.querySelector('button')?.focus();
  }

  close(refocus = true) {
    if (this.root.hidden) return;
    this.root.hidden = true;
    this.opener.setAttribute('aria-expanded', 'false');
    if (refocus) this.opener.focus();
  }

  render() {
    const card = (name, picture, current, onpick, ondrop) => el('div', { class: 'slide', 'aria-current': current ? 'true' : null },
      el('button', { type: 'button', onclick: onpick }, el('div', { class: 'pic', style: { 'background-image': `url("${picture}")` } }), el('div', { class: 'name', text: name })),
      ondrop ? el('button', { type: 'button', class: 'drop', 'aria-label': `Throw away ${name}`, title: 'Throw away', onclick: ondrop }, icon('close')) : null);
    const kept = read();
    this.grid.replaceChildren(
      ...kept.map((k, i) => card(k.name, k.picture, false, () => { this.close(); this.app.loadState(k.state); }, () => {
        write(kept.filter((_, n) => n !== i));
        this.render();
      })),
      ...Object.entries(SLIDES).map(([id, s]) => card(s.name, `slides/${id}.webp`, this.app.slide === id, () => { this.close(); this.app.loadSlide(id); })),
    );
  }

  async keep() {
    const { app } = this, list = read();
    const same = list.filter((k) => k.name.replace(/ \d+$/, '') === app.title).length;
    const picture = await app.thumbnail();
    list.unshift({ name: same ? `${app.title} ${same + 1}` : app.title, picture, state: app.state() });
    const kept = write(list.slice(0, LIMIT));
    app.say(kept ? 'Kept in this browser.' : 'This browser would not store it. Copy the recipe under Machine instead.');
    this.render();
  }
}
