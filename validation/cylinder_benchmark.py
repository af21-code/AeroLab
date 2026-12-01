"""
Benchmark: flow past a circular cylinder at Reynolds number 100.

Reference values for an unconfined cylinder at Re = 100 (e.g. Williamson 1996;
Park, Kwon & Choi 1998): mean drag coefficient Cd ~ 1.33-1.35 and Strouhal
number St ~ 0.164-0.166. Our domain has a 10% blockage, which raises both
values slightly, so we accept Cd in [1.25, 1.60] and St in [0.15, 0.19].

Run:  python validation/cylinder_benchmark.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from lbm_reference import LBM  # noqa: E402

RE = 100.0
D = 24
U0 = 0.06
W_, H_ = 24 * D, 10 * D
CX, CY = 6 * D, 5 * D + 1  # slightly off-centre to trigger shedding


def run(steps: int = 30000, sample_every: int = 10) -> dict:
    yy, xx = np.mgrid[0:H_, 0:W_]
    mask = (((xx + 0.5 - CX) ** 2 + (yy + 0.5 - CY) ** 2) <= (D / 2) ** 2).astype(np.uint8)
    nu = U0 * D / RE
    lbm = LBM(mask, u0=U0, viscosity=nu, smagorinsky=0.0, open_bottom=True, open_top=True)
    t, cd, cl = [], [], []
    for n in range(steps):
        lbm.step()
        if n % sample_every == 0 and n > steps // 3:
            fx, fy = lbm.forces()
            q = 0.5 * U0 * U0 * D
            t.append(n)
            cd.append(fx.sum() / q)
            cl.append(fy.sum() / q)
    cd_a, cl_a = np.array(cd), np.array(cl)
    # Strouhal number from the dominant frequency of the lift coefficient
    spec = np.abs(np.fft.rfft(cl_a - cl_a.mean()))
    freqs = np.fft.rfftfreq(len(cl_a), d=sample_every)
    f_shed = freqs[np.argmax(spec[1:]) + 1]
    st = f_shed * D / U0
    return {
        "reynolds": RE,
        "diameter_cells": D,
        "steps": steps,
        "mean_cd": float(cd_a.mean()),
        "cl_amplitude": float((cl_a.max() - cl_a.min()) / 2),
        "strouhal": float(st),
    }


if __name__ == "__main__":
    res = run()
    out = Path(__file__).resolve().parent.parent / "docs" / "validation"
    out.mkdir(parents=True, exist_ok=True)
    (out / "cylinder_re100.json").write_text(json.dumps(res, indent=2))
    print(json.dumps(res, indent=2))
    ok = 1.25 <= res["mean_cd"] <= 1.60 and 0.15 <= res["strouhal"] <= 0.19
    print("PASS" if ok else "FAIL")
    sys.exit(0 if ok else 1)
