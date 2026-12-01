"""
GPU/CPU parity check: compares the total force computed by the WebGL solver
(tests/parity.html, run in a browser) with the NumPy reference after the same
number of steps on the same GT3 car.

  python tools/parity.py '<PARITY json printed by the page>'
"""
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "validation"))
from lbm_reference import LBM  # noqa: E402

gpu = json.loads(sys.argv[1])
d = ROOT / "validation" / "output" / "masks"
place = json.loads((d / "index.json").read_text())["place"]
mask = np.fromfile(d / "7.bin", dtype=np.uint8).reshape(place["height"], place["width"])
lbm = LBM(mask, u0=0.08, viscosity=0.002)
for _ in range(gpu["steps"]):
    lbm.step()
fx, fy = lbm.forces()
cpu = {"fx": float(fx.sum()), "fy": float(fy.sum())}
scale = 0.5 * 0.08 ** 2 * place["length"]
err = max(abs(gpu["fx"] - cpu["fx"]), abs(gpu["fy"] - cpu["fy"])) / scale
print(json.dumps({"gpu": gpu, "cpu": cpu, "max_coefficient_difference": err}, indent=2))
print("PASS" if err < 1e-3 else "FAIL")
sys.exit(0 if err < 1e-3 else 1)
