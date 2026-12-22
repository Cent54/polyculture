// Playback along the bottom, and everything that leaves the page as a file.

import { el, icon } from './dom.js';
import { stamp } from './stamp.js';

export class Transport {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('transport');
    const b = (id, glyph, text, onclick, title, cls) => el('button', { type: 'button', id, class: cls, title, 'aria-label': text, onclick }, icon(glyph), el('span', { class: 'txt', text }));
    this.play = b('play', 'pause', 'Pause', () => app.togglePlay(), 'Play or pause (P)', 'primary');
    this.pace = el('input', { type: 'range', id: 'pace', min: '-1', max: '1', step: '0.05', value: '0', 'aria-label': 'Speed' });
    this.paceOut = el('output', { for: 'pace' });
    this.pace.addEventListener('input', () => app.setPace(4 ** +this.pace.value));
    this.quad = b('quad', 'quad', 'Side by side', () => app.toggleSplit(), 'Each organism on its own (V)', 'only-wide');
    this.photo = b('photo', 'photo', 'Photo', () => this.takePhoto(), 'Save this view as a PNG');
    this.film = b('film', 'record', 'Record', () => this.toggleFilm(), 'Record the dish as video', 'only-wide');
    this.bench = b('open-bench', 'bench', 'Controls', () => app.toggleSheet(), 'Controls', 'only-small');
    this.line = el('input', { type: 'range', id: 'line', min: '0', max: '1', step: 'any', value: '1', 'aria-label': 'Rewind' });
    this.line.addEventListener('input', () => app.scrub(+this.line.value));
    this.when = el('output', { for: 'line', text: 'now' });
    this.root.append(el('label', { class: 'line', title: 'Go back in time (,)' }, el('span', { text: 'Rewind' }), this.line, this.when));
    this.sound = b('sound', 'sound', 'Sound', () => app.toggleSound(), 'Listen to the dish (K)');
    this.root.append(el('div', { class: 'deck' },
      this.play,
      b('step', 'step', 'Step', () => app.step(), 'One step (.)', 'only-wide'),
      el('label', { class: 'pace' }, 'Speed', this.pace, this.paceOut),
      el('span', { class: 'sep' }),
      b('reseed', 'reseed', 'Reseed', () => app.reseed(), 'Start this dish again (R)'),
      b('surprise', 'dice', 'Surprise me', () => app.surprise(), 'A new dish with random strains and links (X)'),
      this.quad, this.sound,
      el('span', { class: 'sep' }),
      this.photo, this.film,
      b('bare', 'hide', 'Hide', () => app.toggleBare(), 'Hide everything but the dish (H)', 'only-wide'),
      this.bench,
    ));
    // Inside claude.ai a page may only save through this capability; on its own it can use a link.
    this.downloads = null;
    if (window.claude?.use) {
      this.photo.hidden = this.film.hidden = true;
      window.claude.use('downloads').then((d) => {
        this.downloads = d;
        this.photo.hidden = !d;
        this.film.hidden = !d || !canFilm();
      });
    } else this.film.hidden = !canFilm();
    this.sync();
  }

  get canSave() { return !this.photo.hidden; }

  sync() {
    const { engine } = this.app, on = engine.playing;
    this.play.replaceChildren(icon(on ? 'pause' : 'play'), el('span', { class: 'txt', text: on ? 'Pause' : 'Play' }));
    this.play.setAttribute('aria-label', on ? 'Pause' : 'Play');
    this.pace.value = Math.log(engine.pace) / Math.log(4);
    this.pace.style.setProperty('--p', `${(+this.pace.value + 1) * 50}%`);
    this.paceOut.textContent = `×${engine.pace.toFixed(engine.pace < 1 ? 2 : 1)}`;
    this.quad.setAttribute('aria-pressed', `${!!engine.split}`);
    this.bench.setAttribute('aria-pressed', `${document.body.classList.contains('sheet')}`);
    this.sound.setAttribute('aria-pressed', `${this.app.sound.on}`);
    this.clock();
  }

  // The rewind line runs from the oldest moment kept to now.
  clock() {
    const { engine } = this.app, kept = engine.timeline.moments, last = kept.at(-1);
    const now = Math.max(engine.age, last?.age ?? 0), empty = kept.length < 2 || !!engine.plots;
    this.line.disabled = empty;
    this.line.min = empty ? 0 : kept[0].age;
    this.line.max = empty ? 1 : now;
    if (document.activeElement !== this.line || !this.app.scrubbing) this.line.value = empty ? 1 : engine.age;
    const ago = now - engine.age, share = empty ? 1 : (engine.age - kept[0].age) / Math.max(1e-6, now - kept[0].age);
    this.line.style.setProperty('--p', `${100 * share}%`);
    this.when.textContent = ago < 0.05 ? 'now' : `${ago.toFixed(ago < 10 ? 1 : 0)} s ago`;
    this.line.setAttribute('aria-valuetext', this.when.textContent);
  }

  async save(filename, data) {
    try {
      if (this.downloads) await this.downloads.save({ filename, data });
      else {
        const a = el('a', { href: URL.createObjectURL(data), download: filename });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 20000);
      }
      this.app.say(`Saved ${filename}`);
    } catch (e) {
      if (e?.code === 'declined') return;
      this.app.say(e?.code === 'rate_limited' ? 'A save is already waiting for your answer.' : 'This page could not save the file here.');
    }
  }

  filename(kind, ext) {
    const name = this.app.title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return `${name || 'dish'}${kind ? `-${kind}` : ''}.${ext}`;
  }

  async takePhoto(whole = false) {
    const { engine } = this.app;
    const w = whole ? 4096 : Math.min(3840, Math.round(engine.css[0] * Math.max(2, devicePixelRatio)));
    const h = whole ? 2048 : Math.round((w * engine.css[1]) / engine.css[0]);
    const blob = await engine.photograph(w, h, whole);
    if (blob) await this.save(this.filename(whole ? 'tile' : '', 'png'), await stamp(blob, JSON.stringify(this.app.state())));
    else this.app.say('The picture was too large for this graphics card.');
  }

  toggleFilm() {
    if (this.recorder) { this.recorder.stop(); return; }
    const type = filmType(), stream = this.app.engine.canvas.captureStream(60), parts = [];
    const r = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 16e6 });
    const started = performance.now();
    const face = (glyph, text) => { this.film.replaceChildren(icon(glyph), el('span', { class: 'txt num', text })); this.film.setAttribute('aria-label', text); };
    const clock = setInterval(() => {
      const s = Math.floor((performance.now() - started) / 1000);
      face('stop', `Stop 0:${`${s}`.padStart(2, '0')}`);
      if (s >= 59) r.stop();
    }, 250);
    face('stop', 'Stop 0:00');
    this.film.setAttribute('aria-pressed', 'true');
    r.ondataavailable = (e) => e.data.size && parts.push(e.data);
    r.onstop = () => {
      clearInterval(clock);
      stream.getTracks().forEach((t) => t.stop());
      this.recorder = null;
      face('record', 'Record');
      this.film.setAttribute('aria-pressed', 'false');
      if (parts.length) this.save(this.filename('', type.includes('mp4') ? 'mp4' : 'webm'), new Blob(parts, { type }));
    };
    r.start(1000);
    this.recorder = r;
  }
}

const filmType = () => ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
const canFilm = () => typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream && !!filmType();
