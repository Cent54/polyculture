// Small DOM helpers and the reusable controls.

export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) n.style.setProperty(p, x);
    else if (typeof v === 'boolean' && k in n) n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.filter((k) => k != null && k !== false));
  return n;
}

const PATHS = {
  play: '<path d="M6 4l10 6-10 6z" fill="currentColor"/>',
  pause: '<path d="M6.5 4v12M13.5 4v12" stroke-width="3"/>',
  step: '<path d="M4 4l8 6-8 6z"/><path d="M15.5 4v12"/>',
  seed: '<circle cx="10" cy="10" r="2.2" fill="currentColor"/><circle cx="4.5" cy="6" r="1.4"/><circle cx="15" cy="5" r="1.4"/><circle cx="5.5" cy="15" r="1.4"/><circle cx="15.5" cy="14" r="1.4"/>',
  erase: '<path d="M4 12.500l7-7.500 5 4.800-6 6.200H7z"/><path d="M8 8.500l5 4.600M10 16h7"/>',
  stir: '<path d="M3 13c3-6 5 3 8-2s3-5 6-4"/><path d="M14 5l3.200 2-2.400 2.800"/>',
  pull: '<circle cx="10" cy="10" r="1.4" fill="currentColor"/><path d="M10 2.500V6M8.300 4.500L10 6.200l1.700-1.700M10 17.500V14M8.300 15.500L10 13.800l1.700 1.700M2.500 10H6M4.500 8.300L6.200 10l-1.700 1.700M17.500 10H14M15.500 8.300L13.800 10l1.700 1.700"/>',
  push: '<circle cx="10" cy="10" r="1.4" fill="currentColor"/><path d="M10 6.500V2.500M8.300 4.200L10 2.500l1.700 1.700M10 13.500v4M8.300 15.800l1.700 1.700 1.700-1.700M6.500 10h-4M4.200 8.300L2.500 10l1.700 1.700M13.500 10h4M15.800 8.300l1.700 1.700-1.700 1.700"/>',
  swirl: '<path d="M10.200 10.200c-.8-1.300 1.700-2 2.300-.2.800 2.600-3.500 4-5 1.200C5.400 7.400 9.200 4.200 12.700 5.300c4.300 1.400 4.800 7.300 1 10.200"/><path d="M16.300 14.600l-2.800 1.100-.6-2.900"/>',
  food: '<ellipse cx="6.500" cy="7" rx="2.600" ry="1.700" transform="rotate(-30 6.500 7)"/><ellipse cx="13.500" cy="6" rx="2.600" ry="1.700" transform="rotate(25 13.500 6)"/><ellipse cx="7.500" cy="14" rx="2.600" ry="1.700" transform="rotate(20 7.500 14)"/><ellipse cx="14.500" cy="12.800" rx="2.600" ry="1.700" transform="rotate(-40 14.500 12.800)"/>',
  salt: '<rect x="3.500" y="4" width="5" height="5" transform="rotate(12 6 6.500)"/><rect x="11.500" y="3.500" width="4" height="4" transform="rotate(-18 13.500 5.500)"/><rect x="10" y="10.500" width="5.500" height="5.500" transform="rotate(8 12.700 13.200)"/><rect x="4.500" y="12.500" width="3" height="3" transform="rotate(-25 6 14)"/>',
  wall: '<path d="M3 5h14v10H3zM3 10h14M8 5v5M13 10v5"/>',
  clean: '<path d="M12.500 3l-3 6.500M6.500 8.800l6.200 2.900M6.500 8.800C5.500 11.500 4.500 14 3 16.500h7.500c1-1.500 1.700-3 2.200-4.800"/>',
  print: '<path d="M4 6V4h12v2M10 4v12M7.500 16h5"/>',
  reseed: '<path d="M16 10a6 6 0 1 1-2-4.500"/><path d="M16.500 2.500V6H13"/>',
  dice: '<rect x="3.500" y="3.500" width="13" height="13" rx="2.500"/><circle cx="7.300" cy="7.300" r="1" fill="currentColor"/><circle cx="12.700" cy="12.700" r="1" fill="currentColor"/><circle cx="10" cy="10" r="1" fill="currentColor"/>',
  quad: '<path d="M3.500 3.500h13v13h-13zM10 3.500v13M3.500 10h13"/>',
  photo: '<path d="M3 6.500h3.500L8 4.500h4l1.500 2H17v9H3z"/><circle cx="10" cy="11" r="2.700"/>',
  record: '<circle cx="10" cy="10" r="6.500"/><circle cx="10" cy="10" r="3" fill="currentColor"/>',
  stop: '<rect x="5" y="5" width="10" height="10" fill="currentColor"/>',
  hide: '<path d="M2.500 10s3-5 7.500-5 7.500 5 7.500 5-3 5-7.500 5-7.500-5-7.500-5z"/><circle cx="10" cy="10" r="2.200"/><path d="M4 16.500L16 3.500"/>',
  eye: '<path d="M2.500 10s3-5 7.500-5 7.500 5 7.500 5-3 5-7.500 5-7.500-5-7.500-5z"/><circle cx="10" cy="10" r="2.200"/>',
  bench: '<path d="M3 6h8.500M16 6h1M3 14h2M9.500 14H17"/><circle cx="13.700" cy="6" r="1.900"/><circle cx="7.200" cy="14" r="1.900"/>',
  close: '<path d="M5 5l10 10M15 5L5 15"/>',
  whirl: '<path d="M10 10m-1.500 0a1.500 1.500 0 1 0 3 0"/><path d="M4 10a6 6 0 0 1 10.200-4.300M16 10a6 6 0 0 1-10.200 4.300"/><path d="M14.800 2.800v3.300h-3.300M5.200 17.200v-3.300h3.300"/>',
  pump: '<path d="M3 10h12M11 5.500l4.500 4.500-4.500 4.500"/><path d="M4 5.500h3M4 14.500h3"/>',
  well: '<circle cx="10" cy="10" r="6.700"/><path d="M10 5v3M10 12v3M5 10h3M12 10h3"/><circle cx="10" cy="10" r=".7" fill="currentColor"/>',
  feeder: '<path d="M5 3.500h10l-3 6H8z"/><circle cx="10" cy="12.700" r=".9" fill="currentColor"/><circle cx="7.800" cy="15.700" r=".9" fill="currentColor"/><circle cx="12.200" cy="16.200" r=".9" fill="currentColor"/>',
  follow: '<path d="M3 7V3.500h3.500M13.500 3.500H17V7M17 13v3.500h-3.500M6.500 16.500H3V13"/><circle cx="10" cy="10" r="2.400" fill="currentColor"/>',
  loupe: '<circle cx="8.500" cy="8.500" r="5"/><path d="M12.200 12.200L17 17M6.500 8.500h4M8.500 6.500v4"/>',
  sound: '<path d="M3 8v4h3l4 3.500v-11L6 8z"/><path d="M13 7.500a3.500 3.500 0 0 1 0 5M15.300 5.200a6.800 6.800 0 0 1 0 9.600"/>',
  breed: '<circle cx="10" cy="4.500" r="2"/><circle cx="4.500" cy="15" r="2"/><circle cx="10" cy="15" r="2" fill="currentColor"/><circle cx="15.500" cy="15" r="2"/><path d="M10 6.500V13M10 9.500H4.500V13M10 9.500h5.500V13"/>',
};
export function icon(name) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="i" viewBox="0 0 20 20" aria-hidden="true">${PATHS[name]}</svg>`;
  return t.content.firstChild;
}

const fill = (r) => r.style.setProperty('--p', `${((r.value - r.min) / (r.max - r.min)) * 100}%`);

// A labelled range with an editable number. The element has a .set(value) method.
export function slider({ id, label, min, max, step, value, hint, oninput, onreset }) {
  const digits = Math.max(0, Math.min(4, Math.ceil(-Math.log10(step) - 1e-9)));
  const show = (v) => (+v).toFixed(digits);
  const range = el('input', { type: 'range', id, min: `${min}`, max: `${max}`, step: `${step}`, value: `${value}` });
  const box = el('input', { type: 'text', inputmode: 'decimal', class: 'val', id: `${id}-n`, 'aria-label': `${label}, exact value`, value: show(value) });
  const emit = () => { const v = +range.value; fill(range); box.value = show(v); oninput(v); };
  range.addEventListener('input', emit);
  box.addEventListener('focus', () => box.select());
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter') box.blur(); });
  box.addEventListener('change', () => {
    const v = parseFloat(box.value.replace(',', '.'));
    if (Number.isFinite(v)) range.value = v;
    emit();
  });
  const name = el('label', { for: id, text: label, title: hint ? `${hint}${onreset ? ' Double-click to reset.' : ''}` : onreset ? 'Double-click to reset' : null });
  if (onreset) name.addEventListener('dblclick', onreset);
  const n = el('div', { class: 'slider' }, name, box, range);
  n.set = (v) => { range.value = v; box.value = show(v); fill(range); };
  fill(range);
  return n;
}

export function chips(items, current, onpick) {
  return el('div', { class: 'chips' }, ...items.map(([id, name, latin]) => el('button', {
    type: 'button', id: `chip-${id}`, class: `chip${latin ? ' latin' : ''}`, text: name, 'aria-pressed': `${id === current}`, onclick: () => onpick(id),
  })));
}

export function select(id, label, options, value, onchange) {
  const s = el('select', { id }, ...options.map(([v, t]) => el('option', { value: `${v}`, text: t })));
  s.value = `${value}`;
  s.addEventListener('change', () => onchange(options.find(([v]) => `${v}` === s.value)[0]));
  return el('div', { class: 'field' }, el('label', { for: id, text: label }), s);
}

export function toggle(id, label, value, onchange) {
  const c = el('input', { type: 'checkbox', class: 'switch', id });
  c.checked = !!value;
  c.addEventListener('change', () => onchange(c.checked));
  return el('div', { class: 'field' }, el('label', { for: id, text: label }), c);
}

export const button = (label, onclick, props = {}) => el('button', { type: 'button', class: 'btn', text: label, onclick, ...props });

// True when a key press belongs to a text field.
export function typing(e) {
  const t = e.target;
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || (t.tagName === 'INPUT' && !/^(range|checkbox|color)$/.test(t.type));
}
