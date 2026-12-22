// Which controls each organism has.

import { randomMatrix } from '../engine/rules.js';

export const TITLES = { lenia: 'Lenia', physarum: 'Physarum', reaction: 'Reaction–diffusion', boids: 'Boids', particles: 'Particles', automata: 'Automata' };

const doubling = (from, to) => {
  const out = [];
  for (let v = from; v <= to; v *= 2) out.push([v, v >= 1048576 ? `${v / 1048576} million` : v.toLocaleString('en')]);
  return out;
};

export function controlsFor(layer, rule) {
  if (layer === 'lenia') {
    return [{ title: 'Body', items: [
      { key: 'R', label: 'Kernel radius, cells', min: 5, max: 32, step: 1, hint: 'How far each point can sense. Sets the size of the creatures.' },
      { key: 'T', label: 'Time resolution', min: 1, max: 30, step: 1, hint: 'Steps per unit of time. Higher is slower and smoother.' },
      ...(rule.law === 'flow' ? [
        { key: 'crowd', label: 'Crowding limit', min: 0.5, max: 6, step: 0.1, hint: 'Density at which mass starts pushing back.' },
        { key: 'spread', label: 'Softness', min: 0.5, max: 0.95, step: 0.01, hint: 'How much each parcel of mass blurs as it moves.' },
      ] : []),
    ] }];
  }
  if (layer === 'physarum') {
    return [
      { title: 'Smell', items: [
        { key: 'reach', label: 'Sensor reach', min: 2, max: 60, step: 0.5, hint: 'Distance ahead that each agent smells.' },
        { key: 'angle', label: 'Sensor angle, °', min: 5, max: 120, step: 1 },
        { key: 'reachGain', label: 'Extra reach on strong trail', min: -4, max: 12, step: 0.1 },
        { key: 'limit', label: 'Smell limit', min: 1.5, max: 20, step: 0.1, hint: 'Trail stronger than this all smells the same, so crowds spill outward.' },
        { key: 'appetite', label: 'Pull of food', min: 0, max: 4, step: 0.05 },
      ] },
      { title: 'Movement', items: [
        { key: 'turn', label: 'Turning, °', min: 1, max: 120, step: 1 },
        { key: 'stride', label: 'Stride', min: 0.2, max: 4, step: 0.05 },
        { key: 'strideGain', label: 'Extra stride on strong trail', min: -0.3, max: 1, step: 0.01 },
        { key: 'jitter', label: 'Wobble, °', min: 0, max: 45, step: 1 },
      ] },
      { title: 'Trail', items: [
        { key: 'decay', label: 'Memory', min: 0.7, max: 0.985, step: 0.001, hint: 'Share of the trail that survives each step.' },
        { key: 'spread', label: 'Diffusion', min: 0, max: 1, step: 0.01 },
        { key: 'deposit', label: 'Deposit', min: 0.2, max: 3, step: 0.05 },
      ] },
      { title: 'Population', items: [
        { key: 'agents', label: 'Agents', options: doubling(1 << 14, 1 << 22) },
        { key: 'strains', label: 'Strains', options: [[1, '1'], [2, '2'], [3, '3']] },
        ...(rule.strains > 1 ? [{ key: 'rivalry', label: 'Between strains', min: -1.5, max: 1, step: 0.05, hint: 'Below zero they avoid each other, above zero they merge.' }] : []),
        ...(rule.strains > 2 ? [{ key: 'chase', label: 'Each strain hunts the next', toggle: true }] : []),
        { key: 'start', label: 'Start as', options: [['scatter', 'Scattered'], ['disc', 'Disc'], ['ring', 'Ring'], ['colonies', 'Colonies']], reseed: true },
      ] },
    ];
  }
  if (layer === 'reaction') {
    const m = rule.model;
    return [
      { title: 'Chemistry', items: [
        { key: 'model', label: 'Model', options: [['grayscott', 'Gray–Scott'], ['excitable', 'Excitable medium'], ['cyclic', 'Rock, paper, scissors'], ['ginzburg', 'Coupled clocks'], ['separation', 'Oil and water']] },
        ...(m === 'grayscott' && !rule.atlas ? [
          { key: 'feed', label: 'Feed', min: 0.004, max: 0.1, step: 0.0001 },
          { key: 'kill', label: 'Kill', min: 0.03, max: 0.074, step: 0.0001 },
        ] : []),
        ...(m === 'excitable' ? [
          { key: 'epsilon', label: 'Sluggishness', min: 0.012, max: 0.1, step: 0.001, hint: 'Past about 0.07, spirals start to break up.' },
          { key: 'threshold', label: 'Firing threshold', min: 0.01, max: 0.2, step: 0.001 },
        ] : []),
        ...(m === 'cyclic' ? [{ key: 'dominance', label: 'Dominance', min: 0.2, max: 3, step: 0.05, hint: 'How hard each species beats the next.' }] : []),
        ...(m === 'ginzburg' ? [
          { key: 'disperse', label: 'Lean on neighbours', min: -3, max: 3, step: 0.05, hint: 'Linear dispersion. Order breaks where this times the next falls below −1.' },
          { key: 'twist', label: 'Speed from strength', min: -3, max: 3, step: 0.05, hint: 'Nonlinear dispersion: how much a strong beat runs fast or slow.' },
        ] : []),
      ] },
      { title: 'Diffusion', items: [
        { key: 'scale', label: 'Pattern size', min: 0.25, max: 1, step: 0.01 },
        { key: 'grain', label: 'Grain', min: -0.9, max: 0.9, step: 0.01, hint: 'Diffuses faster up and down below zero, side to side above it.' },
        { key: 'iterations', label: 'Reactions per step', min: 1, max: 24, step: 1 },
        { key: 'cover', label: 'Seeded area', min: 0.01, max: 1, step: 0.01, reseed: true },
      ] },
    ];
  }
  if (layer === 'particles') {
    const free = rule.law !== 'primordial';
    return [
      { title: 'Law', items: [
        { key: 'law', label: 'Particles obey', options: [['forces', 'Likes and dislikes'], ['primordial', 'Turn with the crowd']],
          also: (v) => (v === 'forces' ? { kinds: 4, radius: 34, noise: 0.02, matrix: randomMatrix(Math.random, 4) } : { kinds: 1, radius: 12.5, noise: 0 }) },
        ...(free ? [
          { key: 'radius', label: 'Reach', min: 14, max: 64, step: 1, hint: 'How far a particle feels others.' },
          { key: 'core', label: 'Elbow room', min: 0.1, max: 0.6, step: 0.01, hint: 'Share of the reach inside which everyone pushes apart.' },
          { key: 'strength', label: 'Strength', min: 0.2, max: 3, step: 0.05 },
          { key: 'drag', label: 'Thickness of the water', min: 0.05, max: 0.9, step: 0.01 },
          { key: 'noise', label: 'Jostling', min: 0, max: 0.3, step: 0.01 },
        ] : [
          { key: 'turn', label: 'Turn, °', min: -180, max: 180, step: 1, hint: 'Added to the heading on every step.' },
          { key: 'crowdTurn', label: 'Turn per neighbour, °', min: -40, max: 40, step: 1, hint: 'Towards the more crowded side.' },
          { key: 'radius', label: 'Reach', min: 6, max: 24, step: 0.1 },
          { key: 'pace', label: 'Stride, share of reach', min: 0.03, max: 0.3, step: 0.002 },
          { key: 'noise', label: 'Wobble, °', min: 0, max: 20, step: 0.5 },
        ]),
      ] },
      { title: 'Population', items: [
        { key: 'count', label: 'Particles', options: doubling(1024, 1 << 16) },
        ...(free ? [{ key: 'kinds', label: 'Kinds', options: [2, 3, 4, 5, 6].map((n) => [n, `${n}`]) }] : []),
        { key: 'size', label: 'Body size', min: 0.8, max: 5, step: 0.1 },
        { key: 'wake', label: 'Wake length', min: 0.7, max: 0.99, step: 0.005 },
      ] },
    ];
  }
  if (layer === 'automata') {
    const f = rule.family, area = (2 * (rule.reach || 5) + 1) ** 2;
    const nth = (key, i, label, min, max, step) => ({ key: `${key}${i}`, label, min, max, step, get: (r) => r[key][i], put: (v, r) => ({ [key]: r[key].map((x, n) => (n === i ? v : x)) }) });
    return [
      { title: 'Rule', items: [
        { key: 'family', label: 'Family', options: [['life', 'Life-like'], ['bugs', 'Larger than Life'], ['cyclic', 'Cyclic'], ['neural', 'Neural']],
          also: (v) => ({ life: { states: 2, pace: 0.2, density: 0.32, patch: 0 }, bugs: { pace: 0.34, density: 0.5, patch: 0.4 }, cyclic: { states: 14, pace: 0.5 }, neural: { pace: 1 } }[v]) },
        ...(f === 'life' ? [
          { key: 'born', label: 'Born with this many neighbours', counts: true },
          { key: 'survive', label: 'Stays alive with this many', counts: true },
          { key: 'states', label: 'States', min: 2, max: 12, step: 1, hint: 'Past two, a dying cell rests for a while before its place is free.' },
        ] : []),
        ...(f === 'bugs' ? [
          { key: 'reach', label: 'Reach, cells', min: 2, max: 8, step: 1 },
          nth('birth', 0, 'Born from', 1, area, 1), nth('birth', 1, 'Born up to', 1, area, 1),
          nth('stay', 0, 'Lives from', 1, area, 1), nth('stay', 1, 'Lives up to', 1, area, 1),
        ] : []),
        ...(f === 'cyclic' ? [
          { key: 'states', label: 'States in the ring', min: 3, max: 24, step: 1 },
          { key: 'need', label: 'Neighbours needed', min: 1, max: 4, step: 1 },
        ] : []),
        ...(f === 'neural' ? [
          nth('weights', 0, 'Weight of corners', -1, 1, 0.005), nth('weights', 1, 'Weight of edges', -1, 1, 0.005), nth('weights', 2, 'Weight of the cell itself', -1, 1, 0.005),
          { key: 'activation', label: 'Activation', options: [['wave', 'Wave'], ['bell', 'Bell'], ['well', 'Well'], ['slime', 'Slime'], ['rise', 'Rise'], ['sine', 'Sine']] },
          { key: 'gain', label: 'Gain', min: 0.1, max: 2, step: 0.01 },
          { key: 'offset', label: 'Offset', min: -2, max: 2, step: 0.01 },
        ] : []),
      ] },
      { title: 'Growth', items: [
        { key: 'pace', label: 'Generations per step', min: 0.02, max: 1, step: 0.01 },
        ...(f === 'life' || f === 'bugs' ? [{ key: 'spark', label: 'Life from nothing', min: 0, max: 2, step: 0.05, hint: 'Now and then a few cells wake up by themselves, so the dish never dies out.' }, { key: 'density', label: 'Alive at the start', min: 0.02, max: 0.9, step: 0.01, reseed: true }] : []),
      ] },
    ];
  }
  return [
    { title: 'Flocking', items: [
      { key: 'separation', label: 'Separation', min: 0, max: 0.4, step: 0.005 },
      { key: 'alignment', label: 'Alignment', min: 0, max: 0.2, step: 0.002 },
      { key: 'cohesion', label: 'Cohesion', min: 0, max: 0.2, step: 0.002 },
      { key: 'wander', label: 'Wander', min: 0, max: 0.3, step: 0.005 },
    ] },
    { title: 'Sight', items: [
      { key: 'sight', label: 'Sight', min: 8, max: 60, step: 1 },
      { key: 'space', label: 'Personal space', min: 2, max: 20, step: 0.5 },
      { key: 'blind', label: 'Blind angle, °', min: 0, max: 300, step: 5 },
    ] },
    { title: 'Flight', items: [
      { key: 'speed', label: 'Top speed', min: 0.5, max: 5, step: 0.05 },
      { key: 'agility', label: 'Agility', min: 0.02, max: 0.3, step: 0.005 },
    ] },
    { title: 'Population', items: [
      { key: 'birds', label: 'Birds', options: doubling(1024, 1 << 17) },
      { key: 'flocks', label: 'Flocks', options: [[1, '1'], [2, '2'], [3, '3']] },
      { key: 'hawks', label: 'Hawks', min: 0, max: 12, step: 1 },
      { key: 'body', label: 'Body size', min: 1, max: 7, step: 0.1 },
      { key: 'wake', label: 'Wake length', min: 0.7, max: 0.99, step: 0.005 },
    ] },
  ];
}

export const GRIDS = {
  lenia: [[512, '512 × 256'], [1024, '1,024 × 512']],
  physarum: [[512, '512 × 256'], [1024, '1,024 × 512'], [2048, '2,048 × 1,024']],
  reaction: [[512, '512 × 256'], [1024, '1,024 × 512'], [2048, '2,048 × 1,024']],
  automata: [[256, '256 × 128'], [512, '512 × 256'], [1024, '1,024 × 512']],
};

// How the row organism responds to the column organism, in words.
export function relation(row, value) {
  if (Math.abs(value) < 0.05) return ['boids', 'particles', 'automata'].includes(row) ? 'ignore' : 'ignores';
  const drawn = value > 0;
  if (row === 'lenia') return drawn ? 'is drawn to' : 'shrinks from';
  if (row === 'reaction') return drawn ? 'feeds on' : 'is poisoned by';
  if (row === 'boids' || row === 'particles') return drawn ? 'follow' : 'avoid';
  if (row === 'automata') return drawn ? 'sprout on' : 'die on';
  return drawn ? 'follows' : 'avoids';
}
