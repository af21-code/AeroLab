# AeroLab – Virtual Wind Tunnel

**An interactive, browser-based wind tunnel that shows how aerodynamics turns a road car into a GT3 race car.**

Start from an ordinary road car, then add aero parts one at a time (front splitter, canards, cooling ducts, rear spoiler, rear wing, diffuser, lower ride height) and watch the airflow and the numbers change live: drag, downforce, efficiency and front/rear aero balance.

AeroLab is built for two audiences:

- **People who are curious about car aerodynamics** but have no engineering background: every part comes with a short plain-language explanation of what it does and why.
- **Engineering students and recruiters**: the flow is computed by a real Lattice Boltzmann solver running on the GPU, the forces come from the simulated flow itself, and the solver is checked against a classic benchmark.

## Status

Work in progress. Planned steps:

1. GPU Lattice Boltzmann solver (D2Q9) with a moving ground, like the rolling road of a real wind tunnel.
2. Side-view car model with modular aero parts and presets from road car to GT3.
3. Force measurement and a telemetry panel (drag, downforce, L/D, aero balance).
4. Visual modes (smoke, velocity, pressure, vorticity) and an explain mode for non-experts.
5. Validation against a reference benchmark, plus CI.
6. Later: aircraft mode (airfoil, flaps, slats, angle of attack, stall).

## Project structure

```text
AeroLab/
├── index.html          # the app (runs directly in the browser, no build step)
├── src/                # JavaScript modules: solver, geometry, telemetry, UI
├── validation/         # Python benchmark that checks the numerical method
├── tests/              # automated tests
└── docs/               # notes and figures
```

## License

MIT © 2026 Angelo Fusco
