"""
Road car -> GT3 build-up, computed with the NumPy reference solver.

For every step of the guided tour (road car, then one aero part at a time),
the script runs the same scheme as the browser app and reports the time-averaged
drag coefficient, downforce coefficient (-Cl), efficiency and front-axle share
of the downforce. It checks the physical trends the app is meant to show.

Masks come from the JavaScript geometry, so both sides use the same car:
  node tools/export_masks.mjs validation/output/masks 1
  python validation/car_buildup.py validation/output/masks
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from lbm_reference import LBM  # noqa: E402

U0 = 0.08
VISCOSITY = 0.002
WHEEL_FRONT_X, WHEEL_REAR_X = 0.17, 0.80


def measure(mask: np.ndarray, place: dict, steps: int, average_from: int, viscosity: float) -> dict:
    lbm = LBM(mask, u0=U0, viscosity=viscosity)
    length = place["length"]
    q = 0.5 * U0 * U0 * length
    xf = place["x0"] + WHEEL_FRONT_X * length
    xr = place["x0"] + WHEEL_REAR_X * length
    ys, xs = np.mgrid[0:mask.shape[0], 0:mask.shape[1]]
    arm_y = ys + 0.5 - place["groundRows"]
    arm_x = xs + 0.5 - xr
    acc = np.zeros(3)
    n = 0
    for k in range(steps):
        lbm.step()
        if k >= average_from and k % 20 == 0:
            fx, fy = lbm.forces()
            moment = (arm_x * fy - arm_y * fx).sum()
            acc += (fx.sum(), fy.sum(), moment / (xr - xf))
            n += 1
    fx, fy, front = acc / n
    cd, df = fx / q, -fy / q
    return {
        "cd": round(float(cd), 3),
        "downforce": round(float(df), 3),
        "efficiency": round(float(df / cd), 2),
        "front_share": round(float(front / -fy), 3) if fy < 0 else None,
    }


def main(mask_dir: str, steps: int, viscosity: float, only: list[int] | None = None) -> None:
    d = Path(mask_dir)
    index = json.loads((d / "index.json").read_text())
    place = index["place"]
    shape = (place["height"], place["width"])
    flow_through = place["length"] / U0
    results = []
    for i, name in enumerate(index["steps"]):
        if only is not None and i not in only:
            continue
        mask = np.fromfile(d / f"{i}.bin", dtype=np.uint8).reshape(shape)
        r = measure(mask, place, steps, average_from=int(min(steps // 2, flow_through)), viscosity=viscosity)
        r["config"] = name
        results.append(r)
        print(json.dumps(r), flush=True)
    out = Path(__file__).resolve().parent.parent / "docs" / "validation"
    out.mkdir(parents=True, exist_ok=True)
    tag = "" if only is None else "_" + "-".join(map(str, only))
    (out / f"car_buildup_{place['width']}x{place['height']}{tag}.json").write_text(json.dumps(
        {"grid": place, "u0": U0, "viscosity": viscosity, "steps": steps, "results": results}, indent=2))


if __name__ == "__main__":
    mask_dir = sys.argv[1] if len(sys.argv) > 1 else "validation/output/masks"
    steps = int(sys.argv[2]) if len(sys.argv) > 2 else 12000
    visc = float(sys.argv[3]) if len(sys.argv) > 3 else VISCOSITY
    subset = [int(v) for v in sys.argv[4].split(",")] if len(sys.argv) > 4 else None
    main(mask_dir, steps, visc, subset)
