// Prepared slides: whole-dish recipes. Anything a slide leaves out comes from BLANK.

import { LENIA, PHYSARUM, REACTION, BOIDS, PARTICLES, AUTOMATA } from './engine/rules.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
export const STRAINS = { lenia: LENIA, physarum: PHYSARUM, reaction: REACTION, boids: BOIDS, particles: PARTICLES, automata: AUTOMATA };

const BLANK = {
  lenia: { strain: 'amoebae', on: false }, physarum: { strain: 'veins', on: false },
  reaction: { strain: 'coral', on: false }, boids: { strain: 'starlings', on: false },
  particles: { strain: 'caterpillars', on: false }, automata: { strain: 'conway', on: false },
};

// Rail and road towns around Tokyo as (longitude, latitude). In 2010 Tero and colleagues put oat
// flakes at positions like these and Physarum joined them into something close to the rail map.
const KANTO = [
  [139.77, 35.68, 1.6], [139.64, 35.45, 1.3], [140.11, 35.61, 1.1], [139.62, 35.91, 1.2], [139.33, 35.66, 1],
  [139.15, 35.26, 0.9], [139.36, 35.44, 0.8], [139.67, 35.28, 0.9], [140.32, 35.78, 0.9], [140.47, 36.37, 1],
  [140.2, 36.08, 0.9], [139.88, 36.56, 1.1], [139.8, 36.31, 0.8], [139.01, 36.32, 1.1], [139.39, 36.15, 0.9],
  [138.57, 35.66, 1], [138.86, 35.1, 0.9], [139.07, 35.1, 0.7], [139.93, 35.38, 0.8], [140.83, 35.73, 0.8],
  [140.64, 35.97, 0.8], [138.94, 35.61, 0.7], [139.08, 35.99, 0.7], [139.87, 34.99, 0.8], [140.29, 35.43, 0.8],
  [139.33, 36.41, 0.8], [139.49, 35.93, 0.8], [139.98, 35.87, 0.9],
].map(([lon, lat, size]) => ({ kind: 'food', a: [512 + (lon - 139.72) * 90.4 * 2.4, 246 + (lat - 35.72) * 111 * 2.4], r: 7 * size }));

export const SLIDES = {
  tissue: {
    name: 'Mixed culture', note: 'Amoebae push through a slime-mold net that shies away from them. Birds feed along the bodies.',
    layers: { lenia: { strain: 'amoebae' }, physarum: { strain: 'veins', rule: { reach: 15 } }, boids: { strain: 'starlings', rule: { birds: 4096, body: 2.4 } } },
    couple: { physarum: [-0.8, 0, 0, 0], boids: [0.45, 0, 0, 0] },
  },
  coral: {
    name: 'Coral behind walls', note: 'Slime mold poisons the coral, so each cell of the net keeps its own garden.',
    layers: { physarum: { strain: 'cells' }, reaction: { strain: 'coral' } },
    couple: { reaction: [0, -1, 0, 0] },
  },
  aviary: {
    name: 'Aviary', note: 'Flocks refuse to cross the slime and stay penned until a wall breaks.',
    layers: { physarum: { strain: 'cells' }, boids: { strain: 'starlings' } },
    couple: { boids: [0, -1, 0, 0] },
  },
  tokyo: {
    name: 'Tokyo, 2010', note: 'Food marks 28 towns around Tokyo. Slime mold starts in the middle and works out the railway.',
    layers: { physarum: { strain: 'veins', rule: { agents: 1 << 16, start: 'disc', at: [523, 235], startR: 110, reach: 16, angle: 30, turn: 40, stride: 1, decay: 0.9, spread: 0.7, limit: 3.4, appetite: 2 } } },
    ground: [...KANTO, ...[[180, 24, 512, 24], [512, 24, 844, 24], [844, 24, 844, 256], [844, 256, 844, 488], [844, 488, 512, 488], [512, 488, 180, 488], [180, 488, 180, 256], [180, 256, 180, 24]]
      .map(([x, y, x2, y2]) => ({ kind: 'wall', a: [x, y], b: [x2, y2], r: 5 }))],
  },
  orbium: {
    name: 'Orbium pond', note: 'The first glider found in Lenia. The green spots can only divide where one has just swum.',
    layers: { lenia: { strain: 'orbium' }, reaction: { strain: 'mitosis', strength: 0.8, rule: { cover: 0.12, kill: 0.0664 } } },
    couple: { reaction: [1, 0, 0, 0] },
  },
  nuclei: { name: 'Nucleated cells', note: 'One mass-conserving Lenia rule, three stains. Stir it and it heals.', layers: { lenia: { strain: 'nuclei' } } },
  frenzy: {
    name: 'Feeding frenzy', note: 'Birds want the bodies. The bodies want the birds.', optics: 'fluorescence',
    layers: { lenia: { strain: 'crescents' }, boids: { strain: 'dust', strength: 0.7, rule: { birds: 16384 } } },
    couple: { boids: [0.9, 0, 0, 0], lenia: [0, 0, 0, 0.7] },
  },
  rivals: { name: 'Three rivals', note: 'Three strains of slime mold hold territory against each other.', layers: { physarum: { strain: 'rivals', rule: { agents: 1 << 18 } } } },
  heart: { name: 'Heart tissue', note: 'Excitable medium. Drag the eraser through a wave to start new spirals.', optics: 'fluorescence', layers: { reaction: { strain: 'spirals' } } },
  murmuration: { name: 'Murmuration', note: 'Eight thousand birds, four hawks, no leader.', layers: { boids: { strain: 'hunted' } } },
  thin: { name: 'Thin section', note: 'Labyrinth and slime mold between crossed polars, like a slice of rock.', optics: 'polarised',
    layers: { physarum: { strain: 'pulse' }, reaction: { strain: 'worms' } }, couple: { reaction: [0, -0.8, 0, 0], physarum: [0, 0, -0.4, 0] } },
  life: { name: 'Game of Life', note: 'Conway’s cells, with boids that graze on whatever is alive. Zoom in to count neighbours.',
    layers: { automata: { strain: 'conway' }, boids: { strain: 'starlings', rule: { birds: 2048 } } }, couple: { boids: [0, 0, 0, 0, 0, 0.9], automata: [0, 0, 0, 0.5, 0, 0] } },
  caterpillars: { name: 'Caterpillars', note: 'Particle Life: four kinds of particle, sixteen likes and dislikes, no other plan.', layers: { particles: { strain: 'caterpillars' } } },
  primordial: { name: 'Primordial cells', note: 'One rule: turn half way round, plus 17° for every neighbour. Give it a minute and the spores begin to divide.', optics: 'fluorescence', layers: { particles: { strain: 'primordial' } } },
  sparks: { name: 'Storm cells', note: 'Brian’s brain dies wherever it meets slime mold, so every mesh of the net holds a storm of its own.', optics: 'fluorescence',
    layers: { physarum: { strain: 'cells', strength: 0.7 }, automata: { strain: 'brain', rule: { spark: 0.7 } } }, couple: { automata: [0, -1, 0, 0, 0, 0] } },
  neural: { name: 'Neural worms', note: 'A neural network of three numbers, run on every cell again and again. Particles nest where the worms are not.',
    layers: { automata: { strain: 'worms' }, particles: { strain: 'frogspawn' } }, couple: { particles: [0, 0, 0, 0, 0, -1] } },
  marbled: { name: 'Marbled paper', note: 'Oil and water, combed by slow eddies.', layers: { reaction: { strain: 'marble' } }, climate: { kind: 'eddies', speed: 0.7, size: 170 } },
  clocks: { name: 'Clockwork', note: 'Every point is a clock that leans on its neighbours. Where they cannot agree, a spiral starts.', optics: 'fluorescence', layers: { reaction: { strain: 'clocks' } } },
  gyre: { name: 'Two gyres', note: 'Whirls carry slime mold round while pumps feed them. Drag a fixture to move it.',
    layers: { physarum: { strain: 'lace' }, boids: { strain: 'dust', rule: { birds: 16384 } } }, couple: { boids: [0, 0.6, 0, 0] },
    fixtures: [{ kind: 'whirl', x: 300, y: 256, r: 190, strength: 1.6, angle: 0 }, { kind: 'whirl', x: 724, y: 256, r: 190, strength: -1.6, angle: 0 }, { kind: 'pump', x: 512, y: 256, r: 90, strength: 1.4, angle: 1.5708 }] },
  diatoms: { name: 'Diatom shells', note: 'One mass-conserving Lenia rule under the electron microscope.', optics: 'electron', layers: { lenia: { strain: 'diatoms' } } },
  meadow: { name: 'Meadow', note: 'Food grows back in patches that move. Amoebae graze them bare, and particles follow the amoebae.',
    layers: { lenia: { strain: 'crescents' }, particles: { strain: 'comets' } }, couple: { particles: [0.8, 0, 0, 0, 0, 0] }, eaten: 0.6, regrow: 0.5 },
  atlas: { name: 'Pearson’s map', note: 'Every Gray-Scott pattern in one dish. Feed rises to the right; upward is closer to starving. Pick a spot in the Rule tab to grow only that.', layers: { reaction: { strain: 'coral', rule: { atlas: true, cover: 1 } } } },
};

export function recipeFor(id) {
  const s = SLIDES[id];
  const r = { slide: id, name: s.name, foodLife: s.foodLife ?? 1, eaten: s.eaten ?? 0, regrow: s.regrow ?? 0, wander: s.wander ?? 0, climate: s.climate, fixtures: clone(s.fixtures || []), ground: s.ground, layers: {}, couple: {} };
  for (const layer of Object.keys(BLANK)) {
    const spec = { ...BLANK[layer], ...(s.layers[layer] ? { on: true, ...s.layers[layer] } : {}) };
    r.layers[layer] = {
      on: spec.on, strength: spec.strength ?? 1, speed: spec.speed ?? 1, strain: spec.strain,
      rule: { ...clone(STRAINS[layer][spec.strain].rule), ...spec.rule },
    };
    r.couple[layer] = Object.keys(BLANK).map((_, j) => s.couple?.[layer]?.[j] ?? 0);
  }
  return r;
}
