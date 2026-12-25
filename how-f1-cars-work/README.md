# How F1 cars work

The code behind the page: a 3D race car, seven demos and a pit stop. No framework and no build step, just HTML, JavaScript modules and three.js.

It is the same program as the page, laid out for reading: one statement per line, clearer names and more comments.

## Run it

Browsers will not load modules and data from a file you double-click, so let a small server hand them out. In a terminal, inside this folder:

```
python3 -m http.server 8000
```

Then open http://localhost:8000. On Windows the command may be `py` instead of `python3`. Everything is in the folder, so it also works offline.

## Where to start reading

1. **`js/main.js`**, from `boot()` down. It loads everything, builds the scene and starts the loop. In every frame, `step(dt)` moves the world on and `draw()` draws it.
2. **`js/demos.js`**, the front wing. All demos have the same shape: words, camera, controls, and a `tick()` that does the physics.
3. **`js/air.js`**, the class `WingSection`. About 150 lines that solve the air around a wing with vortices and Gaussian elimination.
4. **`js/pit.js`**, the function `plan()`. It works out a whole pit stop in advance, so any moment can be shown by asking for its time.
5. **`js/crew.js`**, the function `pose()`. Hands and feet are told where to be, and the rest of the body follows.

## What is where

| File | What it does |
| --- | --- |
| `index.html` | Page structure and all styles |
| `js/main.js` | Start-up, camera moves, frame loop, stopwatch |
| `js/stage.js` | Renderer, glow, motion blur, floor reflection, light panels |
| `js/world.js` | Dark studio, night track, painted pit box |
| `js/car.js` | Paint, materials, wheels, suspension arms |
| `js/demos.js` | The seven demos: words, controls and physics |
| `js/air.js` | Airflow and the glowing ribbons that show it |
| `js/pit.js` | The pit stop: timing, wheels, guns, jacks, sparks |
| `js/crew.js` | The crew figures |
| `js/ui.js` | Panels, sliders, labels, units |
| `js/audio.js` | Sound, made from scratch in the browser |
| `assets/` | 3D models, floor shadow and font |
| `lib/three.js` | three.js, the 3D library, packed into one file |
| `model-scripts/` | Python scripts that generate the 3D models |
| `silver-version/` | The earlier silver car, an exact backup in its original compact form |
| `licenses/` | Licenses of three.js, meshoptimizer and the Saira font |

## Good to know

- **Directions.** Meters everywhere. The car points along +z, +y is up, +x is the car's left, and the origin is on the ground halfway between the axles.
- **Two languages.** Text marked `/* glsl */` is GLSL, which runs on the graphics card for every pixel. Values reach it through `sceneUniforms` (in `stage.js`) and `carUniforms` (in `car.js`).
- **Short names.** In the math, single letters are points, directions and angles. The comment above each class or function says what matters.

## Easy things to change

| To change | Look for |
| --- | --- |
| Paint colors | `SIL`, `BLK` and `TUR` at the top of `LIVERY_GLSL` in `js/car.js` |
| The names on the car | the `paintWord(...)` lines in `js/car.js` |
| How long a pit stop takes | `tFinish` in `plan()`, `js/pit.js` |
| The words in a demo | `text`, `law` and `ui.note(...)` in `js/demos.js` |

## The 3D models

The car, the crew and their tools were not drawn by hand. The scripts in `model-scripts/` generate them, and `rebuild.sh` runs them in order. `body.py` is the most interesting one: it blends the nose, sidepods and engine cover into one smooth surface. You only need any of this to change a shape.
