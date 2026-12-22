// Stains. Under white light a stain is what the glass lets through; under fluorescence the same
// organism needs a dye that glows, so every set has a version for each.

export const LAYER_IDS = ['lenia', 'physarum', 'reaction', 'boids', 'particles', 'automata'];

export const STAINS = {
  trichrome: {
    name: 'Trichrome',
    light: { lenia: ['#4a3a9c', '#c8559a', '#3d86c4'], physarum: ['#e59c00', '#dd5a2a', '#96aa1a'], reaction: ['#14897c', '#9ab83c', '#2f62a8'], boids: ['#bf1d4c', '#e0702f', '#6d2a8c'], particles: ['#0f7f9e', '#e0a21c', '#b8355f'], automata: ['#31425c', '#c4562f', '#6fa79a'] },
    dark: { lenia: ['#6f7dff', '#ff5fb0', '#35c8ff'], physarum: ['#ffb02e', '#ff6a3d', '#cfe85a'], reaction: ['#1fd6a8', '#2f7dff', '#b9ff6a'], boids: ['#ff4d6d', '#ffc48a', '#c77dff'], particles: ['#2fd4ff', '#ffc53d', '#ff5c93'], automata: ['#8fb8ff', '#ff8a4d', '#3fe0b8'] },
  },
  he: {
    name: 'H & E',
    light: { lenia: ['#4b3a8f', '#d9688f', '#8a5bb5'], physarum: ['#e07a94', '#c23f6b', '#b88ac0'], reaction: ['#a65a9e', '#e6a0b0', '#5a4a9a'], boids: ['#2f2a6e', '#a11f4f', '#7a4fa8'], particles: ['#7a3f9a', '#e58aa0', '#3a4f9a'], automata: ['#3d2a6a', '#cf5f86', '#b6a0cc'] },
    dark: { lenia: ['#8a7dff', '#ff6fa8', '#b48aff'], physarum: ['#ff7f9f', '#ff4f7d', '#d79cff'], reaction: ['#d06fd0', '#ff9fb8', '#7f73ff'], boids: ['#ffe1ea', '#ff5a8a', '#b08cff'], particles: ['#b07dff', '#ffa3b8', '#7f9cff'], automata: ['#c0a8ff', '#ff6f98', '#8f7fe0'] },
  },
  lugol: {
    name: 'Lugol',
    light: { lenia: ['#22324f', '#b06a28', '#56708f'], physarum: ['#c4872e', '#8f4d1c', '#d6b25a'], reaction: ['#7d5a33', '#cfa25a', '#33506b'], boids: ['#5a2414', '#a8531f', '#2b3a55'], particles: ['#3f5f7a', '#d08a3a', '#7a3a1c'], automata: ['#2f2a26', '#b9782f', '#8a9aa8'] },
    dark: { lenia: ['#7fa6d9', '#ff9d4d', '#a9c4e6'], physarum: ['#ffb347', '#ff7a33', '#ffe08a'], reaction: ['#d99a55', '#ffd08a', '#6fa0c8'], boids: ['#fff0d8', '#ff8f4d', '#8fb4e0'], particles: ['#8fc0e6', '#ffb35a', '#ff7f45'], automata: ['#ffe2b0', '#ff9a45', '#7fa8c8'] },
  },
  gram: {
    name: 'Gram',
    light: { lenia: ['#5a2a9a', '#e0607c', '#9a5fc8'], physarum: ['#e2566f', '#b5264a', '#f09a7a'], reaction: ['#7a49b8', '#ee9ab0', '#3f3aa0'], boids: ['#31156b', '#c21f4a', '#8a3fb0'], particles: ['#4f3fae', '#ea7f96', '#a23a9a'], automata: ['#3a1f7a', '#d84a68', '#b79ad8'] },
    dark: { lenia: ['#9a6bff', '#ff6f8f', '#cf94ff'], physarum: ['#ff5f7f', '#ff3f5f', '#ffa98a'], reaction: ['#ad7bff', '#ffa0bc', '#6f6bff'], boids: ['#efe0ff', '#ff4f74', '#c07aff'], particles: ['#8f8aff', '#ff8fa8', '#e07aff'], automata: ['#c8a8ff', '#ff5f80', '#8a7aff'] },
  },
  algae: {
    name: 'Fresh water',
    light: { lenia: ['#1f6f4a', '#a6b52a', '#2f8fa0'], physarum: ['#8fa31c', '#5a7a14', '#c9b52f'], reaction: ['#1a7f95', '#8cc9a0', '#2c5a8a'], boids: ['#8a3b1a', '#c97a1f', '#3a5f2a'], particles: ['#2a7f6a', '#d0a52a', '#a8552a'], automata: ['#1f4f3a', '#7fae2a', '#5aa8b0'] },
    dark: { lenia: ['#2fe08a', '#d8f04a', '#3fd0ff'], physarum: ['#c4e83a', '#8fd020', '#ffe45a'], reaction: ['#2fc8f0', '#8affc0', '#4a8aff'], boids: ['#ffb07a', '#ffd84a', '#7aff8a'], particles: ['#3fe8c0', '#ffd84a', '#ff9a5a'], automata: ['#9affb0', '#d0f04a', '#4ac8ff'] },
  },
  ink: {
    name: 'India ink',
    light: { lenia: ['#26262b', '#8a8a92', '#55555e'], physarum: ['#4a4a50', '#77777f', '#2c2c32'], reaction: ['#6a6a72', '#a8a8b0', '#3c3c44'], boids: ['#0f0f14', '#5c5c66', '#33333a'], particles: ['#1c1c22', '#6a6a74', '#9a9aa4'], automata: ['#202026', '#80808a', '#b4b4bc'] },
    dark: { lenia: ['#d8dce6', '#8a90a0', '#aab0c0'], physarum: ['#b0b6c6', '#7c8292', '#e2e6f0'], reaction: ['#8c94a8', '#c4cad8', '#6c7488'], boids: ['#ffffff', '#c0c6d4', '#969db0'], particles: ['#e6eaf4', '#9aa2b4', '#707890'], automata: ['#f0f4ff', '#a4acbe', '#606880'] },
  },
};

// ---- turning one picked colour into three related dyes, in OKLCH ----

const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gam = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

function toLch(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => lin(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), Math.atan2(B, A)];
}
function toHex([L, C, h]) {
  for (let c = C; c >= 0; c -= 0.01) {
    const A = c * Math.cos(h), B = c * Math.sin(h);
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    if (c < 0.011 || rgb.every((v) => v >= -0.001 && v <= 1.001)) {
      return `#${rgb.map((v) => Math.round(255 * gam(Math.min(1, Math.max(0, v)))).toString(16).padStart(2, '0')).join('')}`;
    }
  }
  return '#808080';
}
export function family(hex) {
  const [L, C, h] = toLch(hex);
  return [hex, toHex([Math.min(0.85, L + 0.1), C, h + 0.9]), toHex([L, C, h - 0.9])];
}
