// The tool rail on the left, and the popover that prints words or pictures into the ground.

import { el, icon, slider, select, button } from './dom.js';
import { TOOLS } from './input.js';
import { TITLES } from './schema.js';
import { FIXTURES } from '../engine/world.js';

export const MIRRORS = [['off', 'Off'], ['mirror', 'Mirror'], ['quarters', 'Quarters'], ['three', 'Three turns'], ['six', 'Six turns'], ['kaleidoscope', 'Kaleidoscope']];

export class Rail {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('tools');
    this.buttons = {};
    for (const set of TOOLS) {
      this.root.append(el('div', { class: 'set' }, ...set.map(([id, name, key]) => {
        const b = el('button', { type: 'button', id: `tool-${id}`, title: `${name} (${key})`, 'aria-keyshortcuts': key, onclick: () => app.setTool(id) }, icon(id), name);
        this.buttons[id] = b;
        return b;
      })));
    }
    this.opener = el('button', { type: 'button', id: 'open-print', 'aria-expanded': 'false', title: 'Print words or a picture into the ground', onclick: () => this.toggle() }, icon('print'), 'Print');
    this.loupe = el('button', { type: 'button', id: 'loupe', 'aria-pressed': 'false', title: 'A magnifier on the pointer (L)', 'aria-keyshortcuts': 'L', onclick: () => app.toggleLoupe() }, icon('loupe'), 'Loupe');
    this.root.children[0].append(this.loupe);
    this.root.children[2].append(this.opener);
    this.size = slider({ id: 'brush', label: 'Brush', min: 4, max: 160, step: 1, value: app.brush, oninput: (v) => app.setBrush(v, true) });
    this.force = slider({ id: 'force', label: 'Force', min: 0.1, max: 2, step: 0.05, value: app.strength, oninput: (v) => { app.strength = v; } });
    this.reach = el('div', { class: 'field stack' });
    this.mirror = select('mirror', 'Symmetry', MIRRORS, 'off', (v) => app.setSymmetry(v));
    this.root.append(el('div', { class: 'reach' }, this.size, this.force, this.reach, this.mirror));
    this.sync();
  }

  sync() {
    const { app } = this;
    for (const [id, b] of Object.entries(this.buttons)) b.setAttribute('aria-pressed', `${app.tool === id}`);
    this.size.set(app.brush);
    this.force.hidden = !['stir', 'swirl', 'pull', 'push'].includes(app.tool);
    const living = app.tool === 'seed' || app.tool === 'erase', following = app.tool === 'follow';
    this.loupe.setAttribute('aria-pressed', `${!!app.input?.loupe}`);
    this.mirror.hidden = following || FIXTURES.includes(app.tool);
    if (app.engine) this.mirror.lastElementChild.value = app.engine.symmetry;
    this.reach.hidden = !living && !following;
    if (following) {
      const on = Object.keys(TITLES).filter((id) => app.engine.layers[id].on);
      this.reach.replaceChildren(...select('acts-on', 'Follows', on.map((id) => [id, TITLES[id]]), on.includes(app.selected) ? app.selected : on[0], (v) => { app.select(v); app.bench.render(); }).childNodes);
    }
    if (living) {
      const f = select('acts-on', app.tool === 'seed' ? 'Seeds' : 'Erases', [[false, app.selected === 'reaction' ? 'Reaction' : TITLES[app.selected]], [true, 'Every organism']], app.everyone, (v) => { app.everyone = v; });
      this.reach.replaceChildren(...f.childNodes);
    }
  }

  // ---- printing -----------------------------------------------------------

  toggle(open = !this.popover) {
    this.opener.setAttribute('aria-expanded', `${open}`);
    if (!open) { this.popover?.remove(); this.popover = null; return; }
    if (this.popover) return;
    document.getElementById('toast').hidden = true;
    const words = el('input', { type: 'text', id: 'print-words', placeholder: 'Words to print', 'aria-label': 'Words to print', maxlength: '60', value: this.words || 'hello' });
    words.addEventListener('input', () => { this.words = words.value; this.picture = null; file.value = ''; });
    words.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.print(); });
    const file = el('input', { type: 'file', id: 'print-file', accept: 'image/*', class: 'visually-hidden' });
    file.addEventListener('change', () => file.files[0] && this.take(file.files[0]));
    this.kind ??= 'food';
    this.note = el('p', { class: 'hint', text: 'Prints across the middle of what you see. You can also drop a picture on the dish.' });
    this.popover = el('div', { class: 'popover', role: 'dialog', 'aria-label': 'Print into the ground' },
      words,
      el('div', { class: 'row' }, el('label', { class: 'btn', for: 'print-file', text: 'Choose a picture' }), file),
      select('print-kind', 'Print it in', [['food', 'Food'], ['wall', 'Wall'], ['salt', 'Salt']], this.kind, (v) => { this.kind = v; }),
      this.note,
      el('div', { class: 'row' }, button('Print', () => this.print(), { class: 'btn primary' }), button('Clear the ground', () => { this.app.engine.world.clearTerrain(); this.app.redraw(); })),
    );
    document.body.append(this.popover);
    const rail = this.root.getBoundingClientRect(), from = this.opener.getBoundingClientRect();
    this.popover.style.setProperty('--x', `${rail.right + 10}px`);
    this.popover.style.setProperty('--y', `${Math.max(90, innerHeight - from.bottom - 60)}px`);
    words.focus();
    words.select();
  }

  // Accepts a file from the picker or dropped on the dish.
  async take(file) {
    this.toggle(true);
    try {
      this.picture = await createImageBitmap(file);
      this.note.textContent = `Ready: ${file.name}. Dark parts print strongest.`;
    } catch {
      this.picture = null;
      this.note.textContent = 'That file is not a picture this browser can read. Try a PNG or JPEG.';
    }
  }

  print() {
    const { app } = this, words = document.getElementById('print-words').value.trim();
    if (!this.picture && !words) { this.note.textContent = 'Type some words or choose a picture first.'; return; }
    // Fit it into the part of the dish that no panel covers.
    const rail = this.root.getBoundingClientRect(), bench = document.getElementById('bench').getBoundingClientRect();
    const wideScreen = innerWidth > 860, x0 = wideScreen ? rail.right : 0, x1 = wideScreen ? bench.left : innerWidth;
    const e = app.engine, scale = e.view.cssScale / e.shrink, [cx, cy] = e.split ? [e.view.x, e.view.y] : e.toWorld((x0 + x1) / 2, innerHeight / 2);
    const wide = Math.min(1024, (x1 - x0) / scale) * 0.86, high = Math.min(512, innerHeight / scale) * 0.6;
    const ink = this.picture ? inkOfPicture(this.picture, wide, high) : inkOfWords(words, wide, high);
    // The dish wraps round, so the print does too.
    const sheet = el('canvas', { width: '1024', height: '512' }), c = sheet.getContext('2d');
    c.fillStyle = '#000';
    c.fillRect(0, 0, 1024, 512);
    c.globalCompositeOperation = 'lighten';
    for (const ox of [-1024, 0, 1024]) for (const oy of [-512, 0, 512]) c.drawImage(ink, cx - ink.width / 2 + ox, 512 - cy - ink.height / 2 + oy);
    app.print(sheet, this.kind);
  }
}

function inkOfWords(words, wide, high) {
  const cv = el('canvas'), c = cv.getContext('2d');
  const face = (px) => `600 ${px}px ${getComputedStyle(document.documentElement).getPropertyValue('--body')}`;
  c.font = face(100);
  const px = Math.max(8, Math.min(high, (100 * wide) / c.measureText(words).width));
  cv.width = Math.ceil(wide) + 8;
  cv.height = Math.ceil(px * 1.3);
  c.font = face(px);
  c.fillStyle = '#fff';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(words, cv.width / 2, cv.height / 2);
  return cv;
}

function inkOfPicture(bitmap, wide, high) {
  const s = Math.min(wide / bitmap.width, high / bitmap.height);
  const cv = el('canvas', { width: `${Math.max(1, Math.round(bitmap.width * s))}`, height: `${Math.max(1, Math.round(bitmap.height * s))}` });
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.imageSmoothingQuality = 'high';
  c.drawImage(bitmap, 0, 0, cv.width, cv.height);
  const img = c.getImageData(0, 0, cv.width, cv.height), d = img.data;
  let lo = 255, hi = 0, clear = false;
  const lum = new Uint8Array(d.length / 4);
  for (let i = 0; i < lum.length; i++) {
    const a = d[i * 4 + 3];
    if (a < 128) { clear = true; continue; }
    lum[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2];
    lo = Math.min(lo, lum[i]); hi = Math.max(hi, lum[i]);
  }
  // A cut-out prints as its shape; a photograph prints as its shadows, stretched to full contrast.
  const flat = clear && hi - lo < 90;
  for (let i = 0; i < lum.length; i++) {
    const a = d[i * 4 + 3] / 255, dark = flat ? 1 : Math.min(1, Math.max(0, ((hi - lum[i]) / Math.max(1, hi - lo) - 0.35) / 0.35));
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255 * dark * a;
    d[i * 4 + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  return cv;
}
