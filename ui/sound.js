// The dish as music. A playhead sweeps it from left to right, eight beats to a crossing, and every
// organism it passes plays: the more of it there is, the louder and higher. Slow growers hold
// chords underneath.

import { LAYERS } from '../engine/engine.js';

const SCALE = [0, 3, 5, 7, 10];              // pentatonic, so nothing clashes
const CHORDS = [0, -4, 3, -2];
const BEAT = 0.2;
const hz = (degree, root) => 440 * 2 ** ((root + 12 * Math.floor(degree / 5) + SCALE[((degree % 5) + 5) % 5] - 69) / 12);

// Everything that makes a noise, on any kind of audio context.
export class Band {
  constructor(ctx) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0.9;
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -16;
    limit.ratio.value = 12;
    this.out.connect(limit).connect(ctx.destination);
    // A short, dark echo to give the dish some room.
    const echo = ctx.createDelay(1), back = ctx.createGain(), dark = ctx.createBiquadFilter();
    echo.delayTime.value = BEAT * 1.5; back.gain.value = 0.34; dark.frequency.value = 1700;
    this.room = ctx.createGain();
    this.room.gain.value = 0.35;
    this.room.connect(echo).connect(dark).connect(back).connect(echo);
    dark.connect(this.out);
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // Lenia hums a chord; slime mold is a slow wash of noise.
    this.hum = ctx.createGain();
    this.hum.gain.value = 0;
    const soft = ctx.createBiquadFilter();
    soft.frequency.value = 620;
    this.hum.connect(soft).connect(this.out);
    this.strings = [0, 2, 4].map((n) => {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = hz(n, 48);
      o.detune.value = (n - 2) * 4;
      o.connect(this.hum);
      o.start();
      return o;
    });
    this.wash = ctx.createGain();
    this.wash.gain.value = 0;
    this.band = ctx.createBiquadFilter();
    this.band.type = 'bandpass'; this.band.frequency.value = 500; this.band.Q.value = 2.5;
    const hiss = ctx.createBufferSource();
    hiss.buffer = noise; hiss.loop = true;
    hiss.connect(this.band).connect(this.wash).connect(this.out);
    hiss.start();
  }

  // One note with a sharp start and an exponential end.
  note(at, { type = 'sine', from, to = from, glide = 0.05, level, length, pan }) {
    const { ctx } = this, o = ctx.createOscillator(), g = ctx.createGain(), p = ctx.createStereoPanner();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(to, at + glide);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    p.pan.value = pan;
    o.connect(g).connect(p);
    p.connect(this.out);
    p.connect(this.room);
    o.start(at);
    o.stop(at + length + 0.02);
  }

  // regions: presence of each organism in 4 x 2 regions; heard: which organisms play.
  beat(step, at, regions, heard) {
    const column = Math.floor((step % 8) / 2), row = step % 2, here = regions[column + 4 * row], pan = (column - 1.5) / 2;
    const chord = CHORDS[Math.floor(step / 32) % CHORDS.length], mean = (k) => (heard[k] ? regions.reduce((s, r) => s + r[k], 0) / regions.length : 0);
    this.hum.gain.setTargetAtTime(Math.min(0.07, 0.4 * mean(0)), at, 0.8);
    this.strings.forEach((o, i) => o.frequency.setTargetAtTime(hz(i * 2 + chord, 48), at, 0.3));
    this.wash.gain.setTargetAtTime(Math.min(0.4, 2 * mean(1)), at, 0.8);
    if (heard[1]) this.band.frequency.setTargetAtTime(260 + 1500 * here[1], at, 0.25);
    const v = (k) => (heard[k] && Math.random() < 0.3 + 2 * here[k] ? here[k] : 0), degree = (k) => chord + Math.round(here[k] * 9) + row * 2, loud = (k) => Math.sqrt(here[k]);
    if (v(2) > 0.02) this.note(at, { from: hz(degree(2), 60), level: 0.05 + 0.3 * loud(2), length: 1.4, pan });
    if (v(3) > 0.01) { const f = hz(degree(3) + 5, 72); this.note(at + Math.random() * 0.06, { from: f, to: f * 1.5, glide: 0.07, level: 0.05 + 0.3 * loud(3), length: 0.16, pan }); }
    if (v(4) > 0.01) this.note(at, { type: 'triangle', from: hz(degree(4) + 5, 60), level: 0.05 + 0.4 * loud(4), length: 0.3, pan });
    if (v(5) > 0.01 && (step % 4 !== 3)) this.note(at, { type: 'square', from: hz(degree(5), 48), level: 0.03 + 0.2 * loud(5), length: 0.12, pan });
  }

  hush(at) { for (const g of [this.hum, this.wash]) g.gain.setTargetAtTime(0, at, 0.15); }
}

export class Sound {
  constructor(app) { this.app = app; this.on = false; }

  toggle() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) { this.app.say('This browser cannot make sound.'); return; }
    this.on = !this.on;
    if (this.on) {
      this.ctx ||= new Context();
      this.band ||= new Band(this.ctx);
      this.ctx.resume();
      this.step = 0;
      this.next = this.ctx.currentTime + 0.05;
      this.timer = setInterval(() => this.ahead(), 40);
    } else {
      clearInterval(this.timer);
      this.band.hush(this.ctx.currentTime);
      setTimeout(() => { if (!this.on) this.ctx.suspend(); }, 700);
    }
  }

  // Notes are booked a little ahead, so a slow frame never makes the rhythm stumble.
  ahead() {
    const { engine } = this.app, now = this.ctx.currentTime;
    if (!engine.playing || document.hidden) { this.band.hush(now); this.next = now + 0.05; return; }
    if (this.next < now) this.next = now + 0.02;
    while (this.next < now + 0.12) {
      this.band.beat(this.step++, this.next, engine.world.regions, LAYERS.map((id) => engine.layers[id].on && (!engine.solo || engine.solo === id)));
      this.next += BEAT;
    }
  }
}
