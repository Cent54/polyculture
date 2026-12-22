// Pointer, wheel, touch and keyboard on the dish.

import { FORCES, WORLD, LAYERS } from '../engine/engine.js';
import { FIXTURES } from '../engine/world.js';
import { typing } from './dom.js';

export const TOOLS = [
  [['seed', 'Seed', 'A'], ['erase', 'Erase', 'E'], ['follow', 'Follow', 'G']],
  [['stir', 'Stir', 'S'], ['swirl', 'Swirl', 'W'], ['pull', 'Pull', 'D'], ['push', 'Push', 'F']],
  [['food', 'Food', 'T'], ['salt', 'Salt', 'Y'], ['wall', 'Wall', 'B'], ['clean', 'Clean', 'C']],
  [['whirl', 'Whirl', 'Q'], ['pump', 'Pump', 'U'], ['well', 'Well', 'I'], ['feeder', 'Feeder', 'J']],
];
const TOOL_KEYS = Object.fromEntries(TOOLS.flat().map(([id, , k]) => [k.toLowerCase(), id]));

export class Input {
  constructor(app, canvas) {
    this.app = app;
    this.ring = document.getElementById('ring');
    this.pointers = new Map();
    this.space = false;
    this.attach(canvas);
  }

  attach(canvas) {
    this.canvas = canvas;
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, (e) => this.up(e));
    canvas.addEventListener('pointerleave', () => { if (!this.pressing) { this.ring.hidden = true; this.look(null); } });
    canvas.addEventListener('blur', () => canvas.classList.remove('pressed'));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016)));
    }, { passive: false });
  }

  get engine() { return this.app.engine; }

  // The loupe rides on the pointer. Under a finger it would be hidden, so there it floats above.
  look(at) {
    if (!this.loupe) return;
    const small = innerWidth <= 860;
    this.engine.setLens(at && !this.engine.split ? { x: at[0], y: at[1] - (this.touch ? 130 : 0), radius: small ? 84 : 130, power: this.engine.view.zoom > 6 ? 2 : 4 } : null);
    this.app.redraw();
  }

  // Brush radius in world units: constant on screen, so zooming in gives finer control.
  radius() { return this.app.brush / this.engine.view.zoom; }

  zoomAt(px, py, factor) {
    const e = this.engine, [wx, wy] = e.toWorld(px, py);
    e.setView({ zoom: e.view.zoom * factor });
    const [nx, ny] = e.toWorld(px, py);
    e.setView({ x: e.view.x + wx - nx, y: e.view.y + wy - ny });
    this.app.viewChanged();
    this.ringAt(px, py);
    this.look([px, py]);
  }

  ringAt(x, y) {
    this.ring.hidden = this.space || this.panning || !!this.pinch || (this.touch && !this.pressing) || this.app.tool === 'follow';
    const r = this.radius() * this.engine.view.cssScale / this.engine.shrink;
    this.ring.style.width = this.ring.style.height = `${r * 2}px`;
    this.ring.style.transform = `translate(${x - r}px, ${y - r}px)`;
  }

  down(e) {
    this.canvas.classList.add('pressed'); // the focus frame is for people who arrive by keyboard
    this.canvas.focus({ preventScroll: true });
    this.canvas.setPointerCapture(e.pointerId);
    this.touch = e.pointerType === 'touch';
    this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (this.pointers.size === 2) { this.release(); this.pinch = this.span(); this.ring.hidden = true; return; }
    if (this.pointers.size > 2) return;
    if (e.button === 1 || e.button === 2 || this.space) {
      this.panning = true;
      this.canvas.classList.add('panning');
      this.ring.hidden = true;
      return;
    }
    const { app, engine } = this, at = engine.toWorld(e.clientX, e.clientY);
    app.fixtures.close();
    if (app.tool === 'follow') { app.followAt(at); return; }
    if (FIXTURES.includes(app.tool)) {
      const world = [((at[0] % 1024) + 1024) % 1024, ((at[1] % 512) + 512) % 512];
      this.planted = { i: app.fixtures.add(app.tool, world, this.radius() * 2.6), at };
      return;
    }
    if (this.loupe) this.look([e.clientX, e.clientY]);
    app.beforeStroke();
    this.pressing = this.fresh = true;
    this.at = this.last = at;
    this.ringAt(e.clientX, e.clientY);
  }

  move(e) {
    const p = this.pointers.get(e.pointerId);
    if (p) this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (p && (this.panning || this.pinch)) {
      const v = this.engine.view, k = this.engine.shrink / v.cssScale;
      if (this.panning) this.app.letGo();
      if (this.pinch) {
        const s = this.span(), was = this.pinch;
        this.pinch = s;
        this.engine.setView({ x: v.x - (s.x - was.x) * k, y: v.y + (s.y - was.y) * k });
        this.zoomAt(s.x, s.y, s.d / was.d);
      } else {
        this.engine.setView({ x: v.x - (e.clientX - p[0]) * k, y: v.y + (e.clientY - p[1]) * k });
        this.app.viewChanged();
      }
      return;
    }
    if (p && this.planted?.i >= 0) {
      // Dragging away from a new fixture points it: pumps blow that way.
      const [x, y] = this.engine.toWorld(e.clientX, e.clientY), dx = x - this.planted.at[0], dy = y - this.planted.at[1];
      if (this.app.tool === 'pump' && Math.hypot(dx, dy) > 6) this.app.fixtures.edit(this.planted.i, { angle: Math.atan2(dy, dx) }, 'angle');
      return;
    }
    if (this.pressing && p) this.at = this.engine.toWorld(e.clientX, e.clientY);
    this.ringAt(e.clientX, e.clientY);
    if (!this.touch || p) this.look([e.clientX, e.clientY]);
  }

  up(e) {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (this.pointers.size) return;
    this.planted = null;
    if (this.pressing && this.fresh) this.apply(); // a tap shorter than a frame still leaves a mark
    this.release();
    this.panning = false;
    this.canvas.classList.remove('panning');
    if (this.touch) { this.ring.hidden = true; this.look(null); }
  }

  release() {
    this.pressing = false;
    this.app.engine.setHand({ active: false, vx: 0, vy: 0 });
  }

  span() {
    const [a, b] = [...this.pointers.values()];
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1])) };
  }

  // Once per frame while a button is held.
  apply() {
    if (!this.pressing) return;
    const { app, engine } = this, tool = app.tool;
    const [x, y] = this.at, dx = x - this.last[0], dy = y - this.last[1];
    if (Math.abs(dx) > WORLD[0] / 2 || Math.abs(dy) > WORLD[1] / 2) { this.last = this.at; return; }
    if (tool in FORCES) {
      const h = engine.hand, clip = (v) => Math.max(-14, Math.min(14, v));
      engine.setHand({
        x, y, radius: this.radius() * 1.4, strength: app.strength * (tool === 'stir' ? 0.8 : 1), mode: FORCES[tool], active: true,
        vx: clip(h.vx * 0.4 + dx * 0.6), vy: clip(h.vy * 0.4 + dy * 0.6),
      });
    } else {
      engine.stroke(tool, this.last, this.at, this.radius(), app.everyone ? LAYERS : [app.selected], this.fresh);
      if (!engine.playing) app.redraw();
    }
    this.fresh = false;
    this.last = this.at;
  }
}

export function bindKeys(app, input) {
  const actions = {
    p: () => app.togglePlay(), '.': () => app.step(), '[': () => app.setBrush(app.brush / 1.2), ']': () => app.setBrush(app.brush * 1.2),
    '+': () => input.zoomAt(innerWidth / 2, innerHeight / 2, 1.25), '=': () => input.zoomAt(innerWidth / 2, innerHeight / 2, 1.25), '-': () => input.zoomAt(innerWidth / 2, innerHeight / 2, 0.8),
    0: () => { app.engine.setView({ x: 512, y: 256, zoom: 1 }); app.viewChanged(); },
    o: () => app.nextOptics(), v: () => app.toggleSplit(), r: () => app.reseed(), l: () => app.toggleLoupe(), m: () => app.nextSymmetry(), n: () => app.breed(), k: () => app.toggleSound(), ',': () => app.back(), x: () => app.surprise(), h: () => app.toggleBare(),
  };
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { app.escape(); return; }
    if (typing(e)) return;
    if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      input.space = true;
      input.canvas.classList.add('pan');
      input.ring.hidden = true;
      return;
    }
    const k = e.key.toLowerCase();
    if (app.tray.open && !['p', '.', 'o', 'k', 'n'].includes(k)) return; // the plots are for looking
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); app.undo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const onControl = e.target instanceof HTMLInputElement || e.target.closest?.('[role="slider"], [role="tablist"]');
    const pan = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (pan && !onControl) {
      const v = app.engine.view;
      e.preventDefault();
      app.letGo();
      app.engine.setView({ x: v.x + (pan[0] * 60) / v.zoom, y: v.y + (pan[1] * 60) / v.zoom });
      app.viewChanged();
      return;
    }
    const digit = /^Digit([1-6])$/.exec(e.code);
    if (digit) {
      const id = LAYERS[digit[1] - 1];
      if (e.shiftKey) app.setSolo(id); else app.setOn(id, !app.engine.layers[id].on);
      return;
    }
    if (TOOL_KEYS[k]) app.setTool(TOOL_KEYS[k]);
    else if (actions[k]) { e.preventDefault(); actions[k](); }
  });
  addEventListener('keyup', (e) => {
    if (e.code !== 'Space') return;
    input.space = false;
    input.canvas.classList.remove('pan');
  });
  addEventListener('blur', () => {
    input.space = false;
    input.canvas.classList.remove('pan');
    input.release();
  });
}
