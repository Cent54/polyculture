# Polyculture

**Six kinds of artificial life growing in one dish, simulated live on your graphics card.**

[![Lenia bodies, a slime-mold net and a flock of boids living in one dish](media/clips/hero.webp)](https://cent54.github.io/polyculture/)

**[Open the live demo](https://cent54.github.io/polyculture/)** &nbsp;·&nbsp; [Watch the videos](https://cent54.github.io/polyculture/showcase.html)

Lenia, Physarum slime mold, reaction-diffusion, boids, Particle Life and cellular automata share one world. They can feed on each other, flee each other or ignore each other. It looks like stained tissue under a microscope. Plain JavaScript and WebGL2, with no libraries and no build step.

## Showcase

Each moving picture opens the full video, with sound.

| | |
|:---:|:---:|
| [![Mixed culture](media/clips/mixed.webp)](https://cent54.github.io/polyculture/showcase.html#mixed-culture)<br>**Mixed culture** · Lenia, Physarum, boids | [![Coral behind walls](media/clips/coral.webp)](https://cent54.github.io/polyculture/showcase.html#coral-behind-walls)<br>**Coral behind walls** · reaction-diffusion inside a slime-mold net |
| [![Caterpillars](media/clips/caterpillars.webp)](https://cent54.github.io/polyculture/showcase.html#caterpillars)<br>**Caterpillars** · Particle Life | [![Two gyres](media/clips/gyre.webp)](https://cent54.github.io/polyculture/showcase.html#two-gyres)<br>**Two gyres** · whirlpools and a pump |
| [![Heart tissue](media/clips/heart.webp)](https://cent54.github.io/polyculture/showcase.html#heart-tissue)<br>**Heart tissue** · spiral waves | [![Murmuration](media/clips/murmuration.webp)](https://cent54.github.io/polyculture/showcase.html#murmuration)<br>**Murmuration** · boids |
| [![Primordial cells](media/clips/primordial.webp)](https://cent54.github.io/polyculture/showcase.html#primordial-cells)<br>**Primordial cells** · one rule, cells appear | [![Neural worms](media/clips/neural.webp)](https://cent54.github.io/polyculture/showcase.html#neural-worms)<br>**Neural worms** · a neural automaton |
| [![A painted line grows into coral](media/clips/paint.webp)](https://cent54.github.io/polyculture/showcase.html#painted-coral)<br>**Paint a line** and watch it grow | [![Stirring the slime mold](media/clips/stir.webp)](https://cent54.github.io/polyculture/showcase.html#stirring)<br>**Stir the dish** with the pointer |

A 36-second tour of nine dishes: [watch it](https://cent54.github.io/polyculture/showcase.html#tour).

## The six organisms

| | Organism | What it does |
|---|---|---|
| <img src="media/stills/nuclei.jpg" width="240" alt="Lenia"> | **Lenia** | A continuous cousin of the Game of Life. Soft bodies glide, swell and split. |
| <img src="media/stills/rivals.jpg" width="240" alt="Physarum"> | **Physarum** | Tens of thousands of agents or more follow each other's trails, the way a slime mold does. |
| <img src="media/stills/heart.jpg" width="240" alt="Reaction-diffusion"> | **Reaction-diffusion** | Chemicals that react and spread: coral, spots, labyrinths and spiral waves. |
| <img src="media/stills/murmuration.jpg" width="240" alt="Boids"> | **Boids** | Each bird watches its neighbours, and a flock appears. |
| <img src="media/stills/caterpillars.jpg" width="240" alt="Particle Life"> | **Particle Life** | Coloured particles attract or repel each other and assemble into creatures. |
| <img src="media/stills/life.jpg" width="240" alt="Cellular automata"> | **Automata** | Conway's Game of Life, its relatives, Larger than Life, cyclic and neural rules. |

## Things to do

- **22 prepared slides** to start from, or "Surprise me".
- **Touch the dish:** seed, erase, stir, swirl, pull, push; paint food, salt and walls; print your own words or a picture into it.
- **Place machines:** whirls, pumps, wells and feeders that keep working.
- **Set the food web:** who is drawn to whom, and who runs away.
- **Change the rules:** named strains, random rules, mutation, and breeding by eye: pick the best of a parent and seven mutants.
- **Change the climate:** currents, winds, tides, food that runs out and grows back, rules that wander.
- **Look closer:** zoom, follow one individual, a loupe, mirror and kaleidoscope symmetry, side-by-side view.
- **Six microscope optics** and several stain sets, or your own dyes.
- **Keep it:** rewind, save a photo that carries the recipe of its dish (drop it back to regrow it), record video, turn on the sound.

| Breeding by eye | The food web |
|:---:|:---:|
| <img src="media/shots/breeding.jpg" alt="A parent and seven mutants growing in separate plots"> | <img src="media/shots/web.jpg" alt="The food web matrix beside the dish"> |
| **Particle Life: likes and dislikes** | **Whirls and pumps** |
| <img src="media/shots/particles.jpg" alt="The matrix editor for Particle Life"> | <img src="media/shots/climate.jpg" alt="Two whirls with a pump between them"> |
| **Side by side** | **Electron optics** |
| <img src="media/shots/split.jpg" alt="Four organisms shown in four panes"> | <img src="media/shots/optics.jpg" alt="Diatom-like bodies seen with electron optics"> |
| **Loupe and six-fold symmetry** | **Graphics time per organism** |
| <img src="media/shots/loupe.jpg" alt="A loupe over the Game of Life"> | <img src="media/shots/machine.jpg" alt="The Machine tab showing time per organism"> |

On a phone the tools move to the bottom of the screen and the bench becomes a sheet:

<p>
  <img src="media/shots/phone1.jpg" width="240" alt="Phone view of a mixed culture">
  <img src="media/shots/phone2.jpg" width="240" alt="Phone view of the particle strains">
  <img src="media/shots/phone3.jpg" width="240" alt="Phone view of the gyres">
</p>

## Controls

Drag to use the selected tool. Scroll or pinch to zoom. Hold <kbd>Space</kbd> and drag to move.

| Keys | Action |
|---|---|
| <kbd>A</kbd> <kbd>E</kbd> <kbd>G</kbd> | Seed, erase, follow |
| <kbd>S</kbd> <kbd>W</kbd> <kbd>D</kbd> <kbd>F</kbd> | Stir, swirl, pull, push |
| <kbd>T</kbd> <kbd>Y</kbd> <kbd>B</kbd> <kbd>C</kbd> | Food, salt, wall, clean |
| <kbd>Q</kbd> <kbd>U</kbd> <kbd>I</kbd> <kbd>J</kbd> | Whirl, pump, well, feeder |
| <kbd>1</kbd> to <kbd>6</kbd> | Switch an organism on or off (with <kbd>Shift</kbd>: solo) |
| <kbd>P</kbd> <kbd>.</kbd> | Pause, single step |
| <kbd>R</kbd> <kbd>X</kbd> <kbd>N</kbd> | Reseed, surprise me, breed |
| <kbd>O</kbd> <kbd>V</kbd> <kbd>L</kbd> <kbd>M</kbd> | Next optics, side by side, loupe, next symmetry |
| <kbd>[</kbd> <kbd>]</kbd> | Brush size |
| <kbd>+</kbd> <kbd>-</kbd> <kbd>0</kbd>, arrows | Zoom in, out, reset, move |
| <kbd>K</kbd> <kbd>H</kbd> | Sound, hide the controls |
| <kbd>Ctrl</kbd>+<kbd>Z</kbd>, <kbd>Esc</kbd> | Undo, close |

## Run it on your own computer

It is a static site. Any web server will do (opening `index.html` as a file will not, because it uses JavaScript modules):

```bash
git clone https://github.com/Cent54/polyculture.git
cd polyculture
python -m http.server 8000
```

Then open <http://localhost:8000>. You need a browser with WebGL2 and floating-point render targets. The fonts come from Google Fonts.

## How it works

- Every organism keeps its state in GPU textures and is advanced by fragment and vertex shaders. The world is a torus of 1024 × 512 units.
- Lenia convolves by fast Fourier transform on the GPU ([engine/fft.js](engine/fft.js)).
- Organisms meet through shared fields. Each one senses what the others leave behind, and the food web says how it responds.
- A governor lowers simulation speed or resolution if the machine falls behind 60 frames a second.

| File | Contents |
|---|---|
| [engine/](engine) | The simulations, the optics, rules and rewind timeline |
| [ui/](ui) | Tools, bench, fixtures, breeding tray, sound |
| [slides.js](slides.js) | The prepared slides |
| [main.js](main.js) | Puts the two together |

## Speed

In headless Microsoft Edge at 1920 × 1080, all 22 prepared slides held 60 frames a second on an Intel UHD 630, a laptop's integrated graphics. Heavier settings than the slides use (millions of agents, the finest grids) need a stronger card.

It has not been tested on real phones, in Safari or in Firefox. The phone pictures above come from an emulated phone screen.

## Models it builds on

- **Lenia:** Bert Wang-Chak Chan, 2019. The mass-conserving variants follow the idea of Flow-Lenia.
- **Physarum:** Jeff Jones, 2010.
- **Reaction-diffusion:** Gray-Scott, complex Ginzburg-Landau, Cahn-Hilliard, May-Leonard and others.
- **Boids:** Craig Reynolds, 1987.
- **Particle Life**, and the **Primordial Particle System** of Schmickl and colleagues, 2016.
- **Automata:** John Conway's Game of Life, Brian's Brain, Larger than Life, David Griffeath's cyclic automata, and small neural automata.
- **Tokyo slide:** after the 2010 experiment by Tero and colleagues, in which a slime mold found routes like Tokyo's railways.

The videos and pictures here were all rendered by the program itself. Their music is the dish's own sound.
