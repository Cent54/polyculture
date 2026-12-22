// Rules for each organism: named strains to start from, the controls that shape them, and
// generators for new ones.

import { mulberry } from './random.js';
import { atlasAt } from './reaction.js';

// Orbium unicaudatus, the first glider found in Lenia (Bert Chan).
export const ORBIUM = [
  [0, 0, 0, 0, 0, 0, 0.1, 0.14, 0.1, 0, 0, 0.03, 0.03, 0, 0, 0.3, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0.08, 0.24, 0.3, 0.3, 0.18, 0.14, 0.15, 0.16, 0.15, 0.09, 0.2, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0.15, 0.34, 0.44, 0.46, 0.38, 0.18, 0.14, 0.11, 0.13, 0.19, 0.18, 0.45, 0, 0, 0],
  [0, 0, 0, 0, 0.06, 0.13, 0.39, 0.5, 0.5, 0.37, 0.06, 0, 0, 0, 0.02, 0.16, 0.68, 0, 0, 0],
  [0, 0, 0, 0.11, 0.17, 0.17, 0.33, 0.4, 0.38, 0.28, 0.14, 0, 0, 0, 0, 0, 0.18, 0.42, 0, 0],
  [0, 0, 0.09, 0.18, 0.13, 0.06, 0.08, 0.26, 0.32, 0.32, 0.27, 0, 0, 0, 0, 0, 0, 0.82, 0, 0],
  [0.27, 0, 0.16, 0.12, 0, 0, 0, 0.25, 0.38, 0.44, 0.45, 0.34, 0, 0, 0, 0, 0, 0.22, 0.17, 0],
  [0, 0.07, 0.2, 0.02, 0, 0, 0, 0.31, 0.48, 0.57, 0.6, 0.57, 0, 0, 0, 0, 0, 0, 0.49, 0],
  [0, 0.59, 0.19, 0, 0, 0, 0, 0.2, 0.57, 0.69, 0.76, 0.76, 0.49, 0, 0, 0, 0, 0, 0.36, 0],
  [0, 0.58, 0.19, 0, 0, 0, 0, 0, 0.67, 0.83, 0.9, 0.92, 0.87, 0.12, 0, 0, 0, 0, 0.22, 0.07],
  [0, 0, 0.46, 0, 0, 0, 0, 0, 0.7, 0.93, 1, 1, 1, 0.61, 0, 0, 0, 0, 0.18, 0.11],
  [0, 0, 0.82, 0, 0, 0, 0, 0, 0.47, 1, 1, 0.98, 1, 0.96, 0.27, 0, 0, 0, 0.19, 0.1],
  [0, 0, 0.46, 0, 0, 0, 0, 0, 0.25, 1, 1, 0.84, 0.92, 0.97, 0.54, 0.14, 0.04, 0.1, 0.21, 0.05],
  [0, 0, 0, 0.4, 0, 0, 0, 0, 0.09, 0.8, 1, 0.82, 0.8, 0.85, 0.63, 0.31, 0.18, 0.19, 0.2, 0.01],
  [0, 0, 0, 0.36, 0.1, 0, 0, 0, 0.05, 0.54, 0.86, 0.79, 0.74, 0.72, 0.6, 0.39, 0.28, 0.24, 0.13, 0],
  [0, 0, 0, 0.01, 0.3, 0.07, 0, 0, 0.08, 0.36, 0.64, 0.7, 0.64, 0.6, 0.51, 0.39, 0.29, 0.19, 0.04, 0],
  [0, 0, 0, 0, 0.1, 0.24, 0.14, 0.1, 0.15, 0.29, 0.45, 0.53, 0.52, 0.46, 0.4, 0.31, 0.21, 0.08, 0, 0],
  [0, 0, 0, 0, 0, 0.08, 0.21, 0.21, 0.22, 0.29, 0.36, 0.39, 0.37, 0.33, 0.26, 0.18, 0.09, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0.03, 0.13, 0.19, 0.22, 0.24, 0.24, 0.23, 0.18, 0.13, 0.05, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0.02, 0.06, 0.08, 0.09, 0.07, 0.05, 0.01, 0, 0, 0, 0, 0],
];

const ring = (o) => ({ b: [1], mu: 0.15, sigma: 0.015, h: 1, r: 1, from: 0, to: 0, ...o });

// A random flow rule in the ranges used by Plantec et al.
export function randomFlow(random, { channels = 1, count = channels === 3 ? 12 : 8 } = {}) {
  const u = (a, b) => a + (b - a) * random();
  const kernels = [];
  for (let i = 0; i < count; i++) {
    let from = 0, to = 0;
    if (channels === 3) {
      from = i < 6 ? i % 3 : Math.floor(random() * 3);
      to = i < 6 ? i % 3 : (from + 1 + Math.floor(random() * 2)) % 3;
    }
    const round = (v) => Math.round(v * 1000) / 1000;
    kernels.push({
      b: [u(0, 1), u(0, 1), u(0, 1)].map(round),
      rings: [u(0, 1), u(0, 1), u(0, 1)].map(round),
      w: [u(0.01, 0.5), u(0.01, 0.5), u(0.01, 0.5)].map(round),
      mu: round(u(0.05, 0.5)), sigma: round(u(0.01, 0.18)), h: round(u(0.1, 1)), r: round(u(0.3, 1)), from, to,
    });
  }
  return { law: 'flow', R: Math.round(u(9, 17)), T: 5, channels, crowd: Math.round(u(1.4, 3.2) * 10) / 10, kernels, init: { density: 0.55, patch: 1.4 } };
}

export function randomGrowth(random) {
  const u = (a, b) => a + (b - a) * random();
  const round = (v) => Math.round(v * 1000) / 1000;
  const mu = u(0.12, 0.34);
  const rings = 1 + Math.floor(random() * 3);
  const b = Array.from({ length: rings }, () => round(u(0.25, 1)));
  b[Math.floor(random() * rings)] = 1;
  return {
    law: 'growth', R: Math.round(u(10, 18)), T: 10, channels: 1, peak: round(Math.min(1, mu * 2.6)),
    kernels: [ring({ b, mu: round(mu), sigma: round(mu * u(0.105, 0.17)) })], init: { density: 0.6, patch: 2.2 },
  };
}

// Strains found by searching random mass-conserving rules; the seed is the whole genome.
const strain = (name, note, seed, channels, count) => ({ name, note, rule: randomFlow(mulberry(seed), { channels, count }) });

export const LENIA = {
  orbium: {
    name: 'Orbium unicaudatus', latin: true, note: 'The classic glider. Head-on collisions can kill it or set off runaway growth.',
    rule: { law: 'growth', R: 13, T: 10, channels: 1, kernels: [ring({})], creature: 'orbium', init: { count: 14 } },
  },
  hydrogeminium: {
    name: 'Hydrogeminium natans', latin: true, note: 'Three-ring kernel; bodies split and rejoin.',
    rule: { law: 'growth', R: 18, T: 10, channels: 1, kernels: [ring({ b: [0.5, 1, 0.667], mu: 0.26, sigma: 0.036 })], peak: 0.9, init: { density: 0.7, patch: 2 } },
  },
  amoebae: strain('Amoebae', 'Loose bodies that engulf and shed.', 29, 3, 8),
  nuclei: strain('Nucleated cells', 'Membranes around drifting nuclei.', 30, 3, 8),
  chambers: strain('Chambers', 'Walled compartments with traffic inside.', 21, 3, 8),
  bacilli: strain('Bacilli', 'Rods that keep their distance.', 46, 3, 12),
  blastulae: strain('Blastulae', 'Restless clusters, always dividing.', 43, 3, 12),
  colony: strain('Colony', 'Sheets fringed with bead-like cells.', 11, 3, 12),
  islets: strain('Islets', 'Spotted islands in a drifting matrix.', 32, 3, 8),
  diatoms: strain('Diatoms', 'Radial shells. One stain, very calm.', 43, 1, 8),
  crescents: strain('Crescents', 'Hollow bodies that curl and close.', 52, 1, 8),
  swimmers: strain('Swimmers', 'Small, quick and never still.', 62, 1, 8),
  stars: { name: 'Starfish', note: 'Spreads by budding stars. Growth law: it can die.', rule: randomGrowth(mulberry(101)) },
  fairyring: { name: 'Fairy ring', note: 'Discs that eat outward from a rim.', rule: randomGrowth(mulberry(104)) },
  aquarium: {
    name: 'Tessellatium', latin: true, note: 'Fifteen kernels over three channels.',
    rule: {
      law: 'growth', R: 12, T: 2, channels: 3, peak: 1, init: { density: 0.6, patch: 2 },
      kernels: [
        [[1], 0.272, 0.0595, 0.138, 0.91, 0, 0], [[1], 0.349, 0.1585, 0.48, 0.62, 0, 0], [[1, 0.25], 0.2, 0.0332, 0.284, 0.5, 0, 0],
        [[0, 1], 0.114, 0.0528, 0.256, 0.97, 1, 1], [[1], 0.447, 0.0777, 0.5, 0.72, 1, 1], [[0.833, 1], 0.247, 0.0342, 0.622, 0.8, 1, 1],
        [[1], 0.21, 0.0617, 0.35, 0.96, 2, 2], [[1], 0.462, 0.1192, 0.218, 0.56, 2, 2], [[1], 0.446, 0.1793, 0.556, 0.78, 2, 2],
        [[0.917, 1], 0.327, 0.1408, 0.344, 0.79, 0, 1], [[0.75, 1], 0.476, 0.0995, 0.456, 0.5, 0, 2], [[0.917, 1], 0.379, 0.0697, 0.67, 0.72, 1, 0],
        [[1], 0.262, 0.0877, 0.42, 0.68, 1, 2], [[0.167, 1, 0], 0.412, 0.1101, 0.43, 0.82, 2, 0], [[1], 0.201, 0.0786, 0.278, 0.82, 2, 1],
      ].map(([b, mu, sigma, h, r, from, to]) => ({ b, mu, sigma, h, r, from, to })),
    },
  },
};

const G = { disperse: 0, twist: 0, model: 'grayscott', scale: 1, grain: 0, iterations: 10, cover: 0.3, epsilon: 0.03, threshold: 0.07, dominance: 1.6, feed: 0.0545, kill: 0.062 };
const gs = (name, feed, kill, note, extra) => ({ name, note, rule: { ...G, feed, kill, ...extra } });
export const REACTION = {
  coral: gs('Coral', 0.0545, 0.062, 'Branches that fill the dish and settle.'),
  mitosis: gs('Mitosis', 0.0367, 0.0649, 'Spots that divide like cells.'),
  worms: gs('Worms', 0.058, 0.065, 'Long threads, growing only at the tips.'),
  maze: gs('Labyrinth', 0.029, 0.057, 'Stripes that never quite settle.'),
  holes: gs('Honeycomb', 0.039, 0.058, 'Solid sheet with round holes.'),
  chaos: gs('Boil', 0.026, 0.051, 'Permanent chemical turbulence.'),
  pulse: gs('Pulsing solitons', 0.025, 0.06, 'Spots that flicker, split and die.'),
  skin: gs('Epithelium', 0.062, 0.0609, 'Sheets that meet along cell walls.', { cover: 0.16 }),
  spirals: { name: 'Heart tissue', note: 'Excitable medium: pulses and spirals.', rule: { ...G, model: 'excitable', epsilon: 0.03, iterations: 8, scale: 0.8, cover: 0.5 } },
  fibrillation: { name: 'Fibrillation', note: 'The same tissue, with spirals breaking up.', rule: { ...G, model: 'excitable', epsilon: 0.075, iterations: 8, scale: 0.8, cover: 0.5 } },
  cyclic: { name: 'Rock, paper, scissors', note: 'Three species chase each other in circles.', rule: { ...G, model: 'cyclic', dominance: 1.6, iterations: 6, scale: 0.8 } },
  clocks: { name: 'Drifting clocks', note: 'Every point keeps time and leans on its neighbours. They settle into spirals.', rule: { ...G, model: 'ginzburg', disperse: 0, twist: 1.1, iterations: 6, grid: 512 } },
  defects: { name: 'Defect turbulence', note: 'The same clocks, leaning the wrong way: order keeps tearing.', rule: { ...G, model: 'ginzburg', disperse: 2, twist: -1.4, iterations: 6, grid: 512 } },
  marble: { name: 'Oil and water', note: 'Two liquids that part, slowly, into larger and larger drops.', rule: { ...G, model: 'separation', cover: 0.5, iterations: 12 } },
  droplets: { name: 'Vinaigrette', note: 'Less oil than water, so it beads.', rule: { ...G, model: 'separation', cover: 0.3, iterations: 12 } },
};

const P = {
  agents: 1 << 17, strains: 1, reach: 18, reachGain: 0, angle: 30, turn: 25, stride: 1.1, strideGain: 0, jitter: 4,
  deposit: 1, decay: 0.92, spread: 0.6, limit: 12, appetite: 1, rivalry: -0.5, chase: false, start: 'scatter', at: [512, 256], startR: 150,
};
const ph = (name, note, extra) => ({ name, note, rule: { ...P, ...extra } });
export const PHYSARUM = {
  veins: ph('Physarum polycephalum', 'Vein network that prunes itself.', { }),
  lace: ph('Lace', 'Short reach: a fine, fast mesh.', { reach: 7, angle: 45, turn: 45, stride: 0.9, decay: 0.88, spread: 0.5 }),
  cells: ph('Vesicles', 'Closed loops that swell and merge.', { reach: 24, angle: 60, turn: 60, stride: 1.4, decay: 0.9 }),
  rivers: ph('Rivers', 'Long reach, slow turning: braided streams.', { reach: 40, angle: 18, turn: 9, stride: 1.8, decay: 0.95, jitter: 6 }),
  pulse: ph('Breathing net', 'Reach grows where the trail is strong.', { reach: 6, reachGain: 9, angle: 35, turn: 30, stride: 0.7, strideGain: 0.35, decay: 0.9 }),
  rivals: ph('Three rivals', 'Strains avoid each other and hold territory.', { strains: 3, rivalry: -0.8, start: 'colonies', reach: 16 }),
  chase: ph('Pursuit', 'Each strain hunts the next.', { strains: 3, chase: true, reach: 20, angle: 35, turn: 28, stride: 1.4 }),
};

const B = {
  birds: 8192, flocks: 1, hawks: 0, sight: 26, space: 8, blind: 90, separation: 0.12, alignment: 0.08, cohesion: 0.012,
  wander: 0.03, speed: 1.9, agility: 0.09, body: 2.6, wake: 0.94, wakeMix: 0.8,
};
const bo = (name, note, extra) => ({ name, note, rule: { ...B, ...extra } });
export const BOIDS = {
  starlings: bo('Murmuration', 'Large, loose flocks that fold and turn.', {}),
  shoals: bo('Shoals', 'Three flocks that keep to their own.', { flocks: 3, cohesion: 0.02, space: 7 }),
  hunted: bo('Hunted', 'Four hawks; everyone else gets out of the way.', { hawks: 4, flocks: 2 }),
  swarm: bo('Midges', 'Strong pull, little alignment: mills, rings and crescents.', { alignment: 0.012, cohesion: 0.2, separation: 0.1, space: 5, wander: 0.05, speed: 1.6, sight: 44 }),
  columns: bo('Driver ants', 'Blind behind, so they follow and never lead: marching columns.', { alignment: 0.01, cohesion: 0.2, separation: 0.1, space: 5, wander: 0.05, speed: 1.6, sight: 44, blind: 200, agility: 0.15 }),
  dust: bo('Plankton', 'Thirty-two thousand small drifters.', { birds: 32768, sight: 16, space: 5, body: 1.5, speed: 1.2, wander: 0.05 }),
};

// Six by six: how each kind feels about each other kind, from -1 to 1.
export function randomMatrix(random, kinds) {
  return Array.from({ length: 6 }, (_, i) => Array.from({ length: 6 }, (_, j) => (i < kinds && j < kinds ? +(random() * 2 - 1).toFixed(2) : 0)));
}
const L = {
  law: 'forces', count: 8192, kinds: 4, radius: 34, core: 0.3, strength: 1, drag: 0.3, noise: 0.02, size: 2.1, wake: 0.9, wakeMix: 0.6,
  turn: 180, crowdTurn: 17, pace: 0.134,
};
const pl = (name, note, seed, extra = {}) => ({ name, note, rule: { ...L, matrix: randomMatrix(mulberry(seed), extra.kinds || 4), ...extra } });
const snake = (kinds) => Array.from({ length: 6 }, (_, i) => Array.from({ length: 6 }, (_, j) => (i >= kinds || j >= kinds ? 0 : i === j ? 1 : (i + 1) % kinds === j ? 0.25 : 0)));
export const PARTICLES = {
  caterpillars: pl('Caterpillars', 'Banded bodies that feed on loose particles and grow longer.', 1),
  frogspawn: pl('Frogspawn', 'Yolk, white and shell, each cell keeping its distance.', 8, { kinds: 3 }),
  threads: pl('Threadworms', 'Five kinds that string themselves into chains.', 10, { kinds: 5 }),
  comb: pl('Honeycomb', 'Every nucleus clears a room of its own.', 24, { kinds: 3 }),
  eyes: pl('Eyespots', 'Rings within rings, packed until they touch.', 21),
  comets: pl('Comets', 'Pursuer and pursued stuck together, so they never stop.', 23, { kinds: 6 }),
  midges: pl('Restless', 'Clumps that form, chase and fall apart.', 22, { kinds: 5 }),
  snakes: pl('Snakes', 'Each kind likes itself, and the next one a little.', 1, { kinds: 6, matrix: snake(6) }),
  primordial: {
    name: 'Primordial cells', note: 'Turn by 180°, plus 17° for every neighbour. Spores swell into cells, and cells divide.',
    rule: { ...L, law: 'primordial', count: 8192, kinds: 1, radius: 12.5, noise: 0, size: 1.9, wake: 0.8, matrix: snake(1) },
  },
  spores: {
    name: 'Spores', note: 'The same law with a stronger turn: many small rings.',
    rule: { ...L, law: 'primordial', count: 8192, kinds: 1, radius: 11.3, crowdTurn: 24, noise: 0, size: 1.9, wake: 0.8, matrix: snake(1) },
  },
};

const A = { family: 'life', born: [3], survive: [2, 3], states: 2, pace: 0.2, density: 0.32, patch: 0, spark: 0, weights: [0.68, -0.9, -0.66], activation: 'well', gain: 1, offset: 0, need: 1, reach: 5, birth: [34, 45], stay: [34, 58] };
const lf = (name, note, born, survive, states = 2, extra = {}) => ({ name, note, rule: { ...A, born, survive, states, ...extra } });
const nn = (name, note, weights, activation, gain, extra = {}) => ({ name, note, rule: { ...A, family: 'neural', weights, activation, gain, pace: 1, ...extra } });
export const AUTOMATA = {
  conway: lf('Game of Life', 'Conway, 1970. Born with three neighbours, alive with two or three.', [3], [2, 3]),
  highlife: lf('HighLife', 'Conway’s rule, plus birth with six. It has a pattern that copies itself.', [3, 6], [2, 3]),
  daynight: lf('Day and night', 'Dead and alive can swap roles and nothing changes.', [3, 6, 7, 8], [3, 4, 6, 7, 8], 2, { density: 0.5 }),
  brain: lf('Brian’s brain', 'Every cell fires once, then rests. Nothing ever sits still.', [2], [], 3, { density: 0.12 }),
  starwars: lf('Star wars', 'Walls that shoot at each other.', [2], [3, 4, 5], 4, { density: 0.3 }),
  belzhab: lf('Embers', 'Slow-burning fronts, eight states long.', [2, 3], [2, 3], 8, { density: 0.2 }),
  coral: lf('Slow coral', 'Born with three, hard to kill: crystals with rough edges.', [3], [4, 5, 6, 7, 8], 2, { density: 0.4, patch: 0.35 }),
  maze: lf('Mazectric', 'Grows corridors until there is no room left.', [3], [1, 2, 3, 4], 2, { density: 0.3, patch: 0.25 }),
  bugs: { name: 'Bosco’s bugs', note: 'Conway’s idea with a neighbourhood eleven cells wide. The gliders have become animals.', rule: { ...A, family: 'bugs', reach: 5, birth: [34, 45], stay: [34, 58], pace: 0.34, density: 0.5, patch: 0.4 } },
  spirals: { name: 'Cyclic spirals', note: 'Fourteen states in a ring, each eaten by the next.', rule: { ...A, family: 'cyclic', states: 14, need: 1, pace: 0.5 } },
  worms: nn('Neural worms', 'One small table of weights, applied to itself for ever.', [0.68, -0.9, -0.66], 'well', 0.6),
  mitosis: nn('Neural mitosis', 'The same machine with other weights: cells that split.', [-0.939, 0.88, 0.4], 'slime', 0.9),
  slime: nn('Neural slime', 'Membranes that crawl and heal.', [0.8, -0.85, -0.2], 'slime', 0.89),
  waves: nn('Neural waves', 'Ripples that never run out.', [0.565, -0.716, 0.627], 'wave', 1.2),
};

// ---- new strains ------------------------------------------------------------

const pick = (random, list) => list[Math.floor(random() * list.length)];
const between = (random, a, b, digits = 3) => +(a + (b - a) * random()).toFixed(digits);

export function randomRule(layer, random, current) {
  const u = (a, b, d) => between(random, a, b, d);
  if (layer === 'lenia') return randomFlow(random, { channels: random() < 0.75 ? 3 : 1, count: 8 });
  if (layer === 'physarum') {
    const strains = pick(random, [1, 1, 2, 3]);
    return {
      ...current, strains, reach: u(4, 45, 1), reachGain: random() < 0.35 ? u(-2, 9, 1) : 0, angle: u(12, 90, 0), turn: u(6, 80, 0),
      stride: u(0.6, 2.4, 2), strideGain: random() < 0.3 ? u(-0.1, 0.5, 2) : 0, jitter: u(0, 14, 0), decay: u(0.82, 0.965), spread: u(0.25, 0.9, 2),
      limit: u(3, 14, 1), rivalry: u(-1.2, 0.6, 2), chase: strains === 3 && random() < 0.4,
    };
  }
  if (layer === 'reaction') {
    const model = pick(random, ['grayscott', 'grayscott', 'grayscott', 'excitable', 'cyclic', 'ginzburg']);
    const base = { ...current, model, atlas: false, grain: random() < 0.25 ? u(-0.7, 0.7, 2) : 0, scale: u(0.6, 1, 2) };
    if (model === 'grayscott') return { ...base, ...atlasAt(random(), 0.15 + 0.7 * random()), iterations: 10 };
    if (model === 'excitable') return { ...base, epsilon: u(0.02, 0.085), threshold: u(0.04, 0.1), iterations: 8 };
    if (model === 'ginzburg') return { ...base, disperse: u(-1, 2.5, 2), twist: u(-2, 1.4, 2), iterations: 6 };
    return { ...base, dominance: u(0.7, 2.6, 2), iterations: 6 };
  }
  if (layer === 'particles') {
    if (random() < 0.12) return { ...current, law: 'primordial', kinds: 1, radius: 11.3, turn: u(150, 190, 0), crowdTurn: u(5, 24, 0), noise: 0 };
    const kinds = pick(random, [3, 4, 5, 6]);
    return { ...current, law: 'forces', kinds, matrix: randomMatrix(random, kinds), radius: u(24, 46, 0), core: u(0.2, 0.45, 2), strength: u(0.6, 1.6, 2), drag: u(0.15, 0.5, 2), noise: 0.02 };
  }
  if (layer === 'automata') {
    const family = pick(random, ['life', 'life', 'neural', 'neural', 'bugs', 'cyclic']);
    const some = (p, from) => [1, 2, 3, 4, 5, 6, 7, 8].filter((n) => n >= from && random() < p);
    if (family === 'life') return { ...current, family, born: [pick(random, [2, 3, 3]), ...some(0.2, 4)], survive: some(0.4, 1), states: pick(random, [2, 2, 3, 4, 6, 10]), density: 0.3, patch: 0, pace: 0.25 };
    if (family === 'cyclic') return { ...current, family, states: Math.floor(u(5, 20, 0)), need: pick(random, [1, 1, 2]), pace: 0.5 };
    if (family === 'bugs') { const reach = pick(random, [4, 5, 6, 7]), n = (2 * reach + 1) ** 2, lo = u(0.26, 0.3), hi = u(0.36, 0.4), q = (v) => Math.round(v * n); return { ...current, family, reach, birth: [q(lo), q(hi)], stay: [q(lo), q(hi + u(0.06, 0.14))], density: 0.5, patch: 0.4, pace: 0.34 }; }
    return { ...current, family, weights: [u(-1, 1), u(-1, 1), u(-1, 1)], activation: pick(random, ['well', 'slime', 'wave', 'bell']), gain: u(0.5, 1.3, 2), offset: u(0, 1.5, 2), pace: 1 };
  }
  return {
    ...current, flocks: pick(random, [1, 2, 3]), hawks: pick(random, [0, 0, 0, 2, 5]), sight: u(14, 44, 0), space: u(4, 14, 1), blind: u(20, 200, 0),
    separation: u(0.05, 0.3, 2), alignment: u(0, 0.16), cohesion: u(0.002, 0.12), wander: u(0, 0.12, 2), speed: u(1, 3.2, 1), agility: u(0.04, 0.2),
  };
}

// Where a rule has drifted to at time t (seconds): slow waves around the setting, each number at
// its own pace, so nothing ever repeats and nothing strays far.
export function drifted(layer, rule, t, amount) {
  const next = JSON.parse(JSON.stringify(rule));
  const wave = (i) => (Math.sin(t * (0.021 + 0.0071 * (i % 7)) + i * 2.4) + 0.6 * Math.sin(t * (0.057 + 0.0113 * (i % 5)) + i * 4.1)) / 1.6;
  if (layer === 'lenia') {
    const k = (rule.law === 'flow' ? 0.3 : 0.02) * amount;
    next.kernels.forEach((g, i) => { g.mu *= 1 + k * wave(i * 3); g.sigma *= 1 + k * wave(i * 3 + 1); });
  } else if (layer === 'reaction' && rule.model === 'grayscott') {
    next.feed = Math.min(0.09, Math.max(0.006, rule.feed + 0.009 * amount * wave(1)));
    next.kill = Math.min(0.072, Math.max(0.03, rule.kill + 0.0028 * amount * wave(2)));
  } else {
    Object.entries(GENES[layer]).forEach(([key, [lo, hi]], i) => {
      if (key !== 'decay' && Number.isFinite(rule[key])) next[key] = Math.min(hi, Math.max(lo, rule[key] * (1 + 0.45 * amount * wave(i + 5))));
    });
    if (layer === 'physarum') next.decay = Math.min(0.985, Math.max(0.7, 1 - (1 - rule.decay) * (1 + 0.4 * amount * wave(4))));
  }
  return next;
}

// Nudges the numbers that shape behaviour and leaves population, grid and start alone.
const GENES = {
  physarum: { reach: [2, 60], angle: [5, 120], turn: [2, 120], stride: [0.2, 4], decay: [0.7, 0.985], spread: [0, 1], limit: [1.5, 20] },
  reaction: { epsilon: [0.012, 0.1], threshold: [0.02, 0.2], dominance: [0.2, 3], disperse: [-3, 3], twist: [-3, 3] },
  particles: { radius: [14, 64], core: [0.1, 0.6], strength: [0.2, 3], drag: [0.05, 0.9] },
  automata: { gain: [0.2, 2] },
  boids: { sight: [8, 60], space: [2, 20], separation: [0, 0.4], alignment: [0, 0.2], cohesion: [0, 0.2], speed: [0.5, 5], agility: [0.02, 0.3] },
};
export function mutate(layer, rule, random, amount = 0.16) {
  const next = JSON.parse(JSON.stringify(rule));
  const push = (v, by) => +(v + (random() * 2 - 1) * by).toFixed(3);
  if (layer === 'particles') {
    if (rule.law === 'primordial') {
      next.turn = push(rule.turn, 110 * amount);
      next.crowdTurn = push(rule.crowdTurn, 20 * amount);
      return next;
    }
    next.matrix = rule.matrix.map((row, i) => row.map((v, j) => (i < rule.kinds && j < rule.kinds ? Math.min(1, Math.max(-1, push(v, 2.2 * amount))) : 0)));
    next.radius = Math.min(64, Math.max(14, push(rule.radius, 26 * amount)));
    return next;
  }
  if (layer === 'automata') {
    if (rule.family === 'neural') { next.weights = rule.weights.map((v) => push(v, 0.5 * amount)); next.gain = Math.max(0.1, push(rule.gain, 0.8 * amount)); }
    else if (rule.family === 'cyclic') next.states = Math.max(4, Math.min(24, rule.states + Math.round((random() * 2 - 1) * 24 * amount)));
    else if (rule.family === 'bugs') for (const k of ['birth', 'stay']) next[k] = rule[k].map((v) => Math.round(push(v, 22 * amount))).sort((a, b) => a - b);
    else {
      // Flip one entry of the table, sometimes two. Birth from nothing would only flash.
      for (let i = random() < 0.35 ? 2 : 1; i > 0; i--) {
        const key = random() < 0.4 ? 'born' : 'survive', n = 1 + Math.floor(random() * 8);
        next[key] = next[key].includes(n) ? next[key].filter((v) => v !== n) : [...next[key], n].sort();
      }
    }
    return next;
  }
  const nudge = (v, [lo, hi]) => Math.min(hi, Math.max(lo, +(v * (1 + (random() * 2 - 1) * amount) + (random() - 0.5) * (hi - lo) * amount * 0.12).toFixed(4)));
  if (layer === 'lenia') {
    // Growth rules sit on a knife edge, so they get a much gentler push.
    const k = rule.law === 'flow' ? 1 : 0.12;
    next.kernels.forEach((g) => {
      g.mu = +(g.mu * (1 + (random() * 2 - 1) * amount * k)).toFixed(4);
      g.sigma = +(g.sigma * (1 + (random() * 2 - 1) * amount * k)).toFixed(4);
      if (rule.kernels.length > 1) g.h = Math.min(1, Math.max(0.02, +(g.h * (1 + (random() * 2 - 1) * amount * 1.6)).toFixed(3)));
    });
    return next;
  }
  if (layer === 'reaction' && rule.model === 'grayscott') {
    next.feed = Math.min(0.09, Math.max(0.006, +(rule.feed + (random() - 0.5) * 0.007).toFixed(4)));
    next.kill = Math.min(0.072, Math.max(0.03, +(rule.kill + (random() - 0.5) * 0.0035).toFixed(4)));
    return next;
  }
  for (const [key, range] of Object.entries(GENES[layer])) next[key] = nudge(rule[key], range);
  return next;
}
