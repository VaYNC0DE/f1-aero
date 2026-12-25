# F1 Aero: how a Formula One car works

An interactive 3D race car that runs in the browser. Turn the car, pick a part, move the controls and watch what the air, heat and forces do. There are seven demos and a full pit stop.

**[Open the live page](https://vaync0de.github.io/f1-aero/how-f1-cars-work/)** (needs a browser with WebGL 2)

It is plain HTML, JavaScript modules and [three.js](https://threejs.org), with no framework and no build step.

## The demos

| Demo | What it shows |
| --- | --- |
| Front wing | How an upside-down wing pulls the car toward the track |
| Rear wing and DRS | Downforce in corners, and less drag when the flap opens |
| Floor and ground effect | Fast, low-pressure air in the tunnels under the car |
| Sidepods and cooling | Cooling traded against drag |
| Braking system | Motion turned into heat, and the air that carries it away |
| Suspension | What the wheel, push rod and spring do over a curb |
| Halo | How the hoop takes the hit from a loose wheel |

The **pit stop** is a staged scene with a crew of 14 and a stopwatch. Choose soft, medium or hard tires and replay it; each stop comes out slightly different.

## Run it locally

Browsers will not load the modules and data from a double-clicked file, so use a small local server:

```bash
git clone https://github.com/VaYNC0DE/f1-aero.git
cd f1-aero/how-f1-cars-work
python3 -m http.server 8000
```

Then open http://localhost:8000. On Windows the command may be `py` instead of `python3`. Once cloned, it works offline.

## What is in this repository

| Path | Contents |
| --- | --- |
| [`how-f1-cars-work/`](how-f1-cars-work/) | The page: `index.html`, code in `js/`, models and font in `assets/` |
| [`how-f1-cars-work/README.md`](how-f1-cars-work/README.md) | Guide to the code: where to start reading, what each file does, what is easy to change |
| [`how-f1-cars-work/model-scripts/`](how-f1-cars-work/model-scripts/) | Python and Node.js scripts that generate the 3D models. Only needed to change a shape |
| [`how-f1-cars-work/silver-version/`](how-f1-cars-work/silver-version/) | Backup of the earlier silver car |
| [`how-f1-cars-work/licenses/`](how-f1-cars-work/licenses/) | Licenses of three.js, meshoptimizer and the Saira font |

## How far to trust the numbers

The numbers come from simplified models tuned to published figures. They show how things change and roughly how big they are, not the data of one real car. The car is an original design with the proportions of a 2022–25 car. Sources are listed under **About** on the page.

This is an independent teaching project. It is not connected with any Formula One team, Formula 1 or the FIA.
