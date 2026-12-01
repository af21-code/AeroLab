"""Fast checks of the NumPy reference solver (run in CI)."""
import numpy as np

from lbm_reference import LBM, feq, W, C


def test_equilibrium_moments():
    f = feq(1.02, 0.05, -0.01)
    assert np.isclose(f.sum(), 1.02)
    assert np.isclose((f * C[:, 0]).sum() / f.sum(), 0.05)
    assert np.isclose((f * C[:, 1]).sum() / f.sum(), -0.01)
    assert np.isclose(W.sum(), 1.0)


def test_uniform_flow_over_rolling_road_stays_uniform():
    mask = np.zeros((40, 120), np.uint8)
    mask[:2, :] = 255
    lbm = LBM(mask, u0=0.08, viscosity=0.002)
    for _ in range(1500):
        lbm.step()
    ux, uy = lbm.velocity()
    assert np.abs(ux[2:] - 0.08).max() < 1e-10
    assert np.abs(uy[2:]).max() < 1e-10


def test_block_feels_drag_and_flow_stays_bounded():
    mask = np.zeros((60, 200), np.uint8)
    mask[:2, :] = 255
    mask[10:30, 50:70] = 1
    lbm = LBM(mask, u0=0.06, viscosity=0.01)
    for _ in range(1500):
        lbm.step()
    fx, _ = lbm.forces()
    rho = lbm.f.sum(axis=0)[mask == 0]
    assert fx.sum() > 0
    assert 0.9 < rho.min() and rho.max() < 1.1
