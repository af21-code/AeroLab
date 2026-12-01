# AeroLab – Virtual Wind Tunnel

[![Live demo](https://img.shields.io/badge/Live%20demo-af21--code.github.io%2FAeroLab-3cc6c0)](https://af21-code.github.io/AeroLab/)
[![CI](https://github.com/af21-code/AeroLab/actions/workflows/ci.yml/badge.svg)](https://github.com/af21-code/AeroLab/actions/workflows/ci.yml)
[![Deploy](https://github.com/af21-code/AeroLab/actions/workflows/pages.yml/badge.svg)](https://github.com/af21-code/AeroLab/actions/workflows/pages.yml)

**An interactive wind tunnel in the browser that shows how aerodynamics turns a road car into a GT3 race car.**

**▶ Try it live: [af21-code.github.io/AeroLab](https://af21-code.github.io/AeroLab/)** (desktop browser with WebGL2; no install)

Start from an ordinary road car, then add aero parts one at a time (lower ride height, flat floor, front splitter, canards, cooling duct, diffuser, rear wing) and watch the airflow and the numbers change live: lift or downforce, drag, and the aero load on each axle.

AeroLab is built for two audiences:

- **People who are curious about car aerodynamics** with no engineering background: every part comes with a short, plain-language explanation of what it does, why it works, and what to look at on screen. A guided tour builds the GT3 car step by step.
- **Engineers, students and recruiters**: the flow is computed by a real Lattice Boltzmann solver running on the GPU, the forces come from the simulated flow itself, the GPU code is checked against an independent CPU reference, and the method is validated on a classic benchmark.

No install and no build step: it is a static web page (WebGL2) that runs in any recent desktop browser. It is published on GitHub Pages at **https://af21-code.github.io/AeroLab/**, redeployed automatically on every push to `main` (`.github/workflows/pages.yml`).

## What you can do

| Control | What it shows |
| --- | --- |
| **Build a GT3 step by step** | Guided tour from road car to GT3, one part at a time, with an explanation for each |
| **Presets** | Road car, Sport (lowered, flat floor, ducktail), GT3 (full aero package) |
| **Aero parts** | Toggle each part; adjust the rear wing angle (0–20°) |
| **Visual modes** | Smoke streaks, air speed, pressure coefficient, vorticity |
| **Telemetry** (bottom left) | Lift/downforce, drag, efficiency, front and rear axle load, history chart, downforce by part, change against the road car |

## How it works

Everything runs in the browser:

```text
 ┌──────────────┐   mask (part id per cell)   ┌───────────────────────────┐
 │ geometry.js  │ ──────────────────────────▶ │ lbm.js + shaders.js (GPU) │
 │ car + parts  │                             │ D2Q9 Lattice Boltzmann    │
 └──────────────┘                             └────────────┬──────────────┘
                                                           │ force field (per cell, per part)
                                     ┌─────────────────────▼─────────────────────┐
                                     │ telemetry.js: Cd, lift/downforce, axle    │
                                     │ loads, time averaging, breakdown by part  │
                                     └───────────────────────────────────────────┘
```

- **Solver** (`src/shaders.js`, `src/lbm.js`): D2Q9 Lattice Boltzmann method on an 800 × 300 grid, BGK collision with a Smagorinsky large-eddy model for stability at a Reynolds number of about 11,200. All the flow stays on the GPU in floating-point textures; the CPU only uploads the car and reads back forces a few times per second.
- **Wind tunnel boundaries**: free-stream inlet, free-slip ceiling, pressure outlet, absorbing layers that let pressure waves leave the tunnel, and a **rolling road**: the ground moves at the air speed, as in real automotive wind tunnels, so there is no unrealistic boundary layer on the floor.
- **Car** (`src/geometry.js`, `src/naca.js`): side-view road car built from polygons; each aero part has its own id in the obstacle mask. The rear wing is a two-element inverted NACA 6412 airfoil. Wheels and wing pylons are drawn but not simulated, because in a 2D side view they would wrongly block the air that in reality passes beside them.
- **Forces** (`src/telemetry.js`): momentum-exchange method on every link between air and car, using gauge pressure so that each part's contribution is meaningful. Axle loads come from the moment about the rear contact patch. Values are time-averaged, because the wake behind a car is unsteady.

## Validation

Everything in `validation/` can be re-run with Python and NumPy.

| Check | Result |
| --- | --- |
| **GPU vs CPU reference** (`tests/parity.html`, `tools/parity.py`): same car, same 400 steps, WebGL solver against an independent NumPy implementation of the same scheme | force coefficients agree to **6 × 10⁻⁵** |
| **Cylinder at Re = 100** (`validation/cylinder_benchmark.py`): classic benchmark for the numerical method | drag coefficient **1.42**, Strouhal number **0.160** (literature for an unconfined cylinder: about 1.33–1.35 and 0.164–0.166; our 10% blockage raises the drag slightly) |
| **Uniform flow over the rolling road** (`validation/test_reference.py`) | stays exactly uniform (no spurious boundary layer, no instability) |

### Road car to GT3 (`validation/car_buildup.py`)

Same scheme and same car as the app, run with the CPU reference solver (800 × 300 cells, 7,000 steps, averaged over the second half). Coefficients use the car length as reference.

| Configuration | Drag coefficient | Lift (−) / downforce (+) | Change vs road car |
| --- | --- | --- | --- |
| Road car | 0.35 | -0.66 | – |
| + lower ride height | 0.31 | -1.55 | -0.89 downforce, -11% drag |
| + flat floor | 0.32 | -1.06 | -0.40 downforce, -9% drag |
| Full GT3 package (all parts, wing 8°) | 0.42 | 0.00 | +0.66 downforce, +20% drag |

What the study shows, and what the app explains along the way:

- A road car lifts: the fast air over the curved roof has low pressure.
- **Lowering alone makes it worse.** With the bumpy underside of a road car, the narrow gap chokes the air and the pressure under the car rises.
- A **flat floor** recovers most of that, and the full package (splitter, canards, cooling duct, diffuser, rear wing) cancels the road car's lift, at the price of about 20% more drag.
- In this 2D model the GT3 package ends close to zero lift rather than in strong downforce, because a 2D body cannot shed air sideways and its roof suction is exaggerated. The change against the road car is the meaningful number.

Results are saved in `docs/validation/`. Reproduce with:

```bash
node tools/export_masks.mjs validation/output/masks 1
python validation/car_buildup.py validation/output/masks 7000 0.002 0,1,2,7
```


## Limitations (read this before quoting numbers)

- **2D side view.** The air cannot go around the sides of the car, so the body generates more lift than a real car and side effects (canard vortices, wheel wakes) are missing. Trends are physical; absolute numbers are not real-car coefficients.
- **Low Reynolds number.** About 11,200 against roughly 10,000,000 for a real car at motorway speed; the subgrid model keeps the flow stable but does not make it a full-scale simulation.
- **Under-resolved details.** The underbody gap is only 5–9 cells high and the radiator in the cooling duct is not modelled.
- **Unsteady wake.** Forces fluctuate with vortex shedding, so the telemetry is time-averaged and needs a few seconds to settle after each change.

## Run it locally

```bash
python3 -m http.server 8000   # any static server works
# open http://localhost:8000
npm test                      # unit tests (geometry, NACA, telemetry)
pip install -r validation/requirements.txt
pytest -q validation          # fast checks of the reference solver
python validation/cylinder_benchmark.py
```

## Project structure

```text
AeroLab/
├── index.html, styles.css   # the app
├── src/                     # solver, shaders, geometry, telemetry, UI text
├── tests/                   # unit tests and the GPU parity page
├── validation/              # NumPy reference solver, benchmarks, build-up study
├── tools/                   # mask export for validation, parity comparison
└── docs/validation/         # saved validation results
```

## Roadmap

- Aircraft mode: airfoil with flaps and slats, angle of attack, stall.
- Side-by-side comparison of two configurations.
- Italian translation of the explanations.

## License

MIT © 2026 Angelo Fusco
