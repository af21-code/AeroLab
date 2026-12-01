"""
CPU reference implementation of the AeroLab solver, in NumPy.

It mirrors the WebGL shaders in src/shaders.js line by line (D2Q9, pull
streaming, regularised BGK collision with a Smagorinsky subgrid model, free-stream inlet
and top boundary, zero-gradient outlet, half-way bounce-back on solids,
moving-wall bounce-back on the ground, momentum-exchange forces), so that the
numerical method can be checked against reference results without a GPU.
"""
from __future__ import annotations

import numpy as np

C = np.array([(0, 0), (1, 0), (0, 1), (-1, 0), (0, -1), (1, 1), (-1, 1), (-1, -1), (1, -1)])
W = np.array([4 / 9] + [1 / 9] * 4 + [1 / 36] * 4)
OPP = np.array([0, 3, 4, 1, 2, 7, 8, 5, 6])
MIRROR_Y = np.array([0, 1, 4, 3, 2, 8, 7, 6, 5])
GROUND = 255


def feq(rho: np.ndarray | float, ux: np.ndarray | float, uy: np.ndarray | float) -> np.ndarray:
    """Equilibrium distributions, shape (9, ...)."""
    rho, ux, uy = np.broadcast_arrays(np.asarray(rho, float), np.asarray(ux, float), np.asarray(uy, float))
    usq = ux * ux + uy * uy
    out = np.empty((9,) + rho.shape)
    for i, (cx, cy) in enumerate(C):
        cu = cx * ux + cy * uy
        out[i] = W[i] * rho * (1 + 3 * cu + 4.5 * cu * cu - 1.5 * usq)
    return out


SPONGE_INLET, SPONGE_OUTLET, SPONGE_TOP, SPONGE_MAX = 30, 80, 40, 0.04


def sponge_profile(h: int, w: int) -> np.ndarray:
    """Relaxation strength of the absorbing layers, shape (H, W). Same formula as the shader."""
    ys, xs = np.mgrid[0:h, 0:w].astype(float)
    a = np.clip((SPONGE_INLET - xs) / SPONGE_INLET, 0, 1)
    b = np.clip((xs - (w - 1 - SPONGE_OUTLET)) / SPONGE_OUTLET, 0, 1)
    c = np.clip((ys - (h - 1 - SPONGE_TOP)) / SPONGE_TOP, 0, 1)
    return SPONGE_MAX * np.maximum(np.maximum(a, b), c) ** 2


class LBM:
    """
    mask: (H, W) uint8 array, row 0 = bottom. 0 fluid, 1..254 solid parts, 255 moving ground.
    """

    def __init__(self, mask: np.ndarray, u0: float, viscosity: float, smagorinsky: float = 0.17,
                 open_bottom: bool = False, open_top: bool = False, pressure_outlet: bool = True,
                 regularized: bool = False, ground_mode: str = "equilibrium",
                 sponge: bool = True):
        """open_top=True uses a free-stream top boundary (used for the cylinder benchmark);
        otherwise the top is a free-slip wall, like the ceiling of a wind tunnel."""
        self.mask = mask.astype(np.uint8)
        self.h, self.w = mask.shape
        self.u0 = u0
        self.tau0 = 3 * viscosity + 0.5
        self.cs2 = smagorinsky ** 2
        self.open_bottom = open_bottom
        self.open_top = open_top
        self.pressure_outlet = pressure_outlet
        self.regularized = regularized
        self.ground_mode = ground_mode
        self.sponge = sponge_profile(self.h, self.w) if sponge else None
        self.solid = self.mask > 0
        self.ground = self.mask == GROUND
        self.body = self.solid & ~self.ground
        self.f = np.broadcast_to(feq(1.0, u0, 0.0)[:, None, None], (9, self.h, self.w)).copy()
        self.f_free = feq(1.0, u0, 0.0)
        self.f_rest = feq(1.0, 0.0, 0.0)
        # for each direction: is the upstream neighbour p - c_i solid / ground?
        self.from_solid = [self._shift(self.solid, cx, cy) for cx, cy in C]
        self.from_ground = [self._shift(self.ground, cx, cy) for cx, cy in C]
        # for each direction: is the downstream neighbour p + c_i a body cell?
        self.to_body = [self._shift(self.body, -cx, -cy) for cx, cy in C]
        self.steps = 0

    @staticmethod
    def _shift(a: np.ndarray, cx: int, cy: int) -> np.ndarray:
        """out[y, x] = a[y - cy, x - cx], False outside the domain."""
        out = np.zeros_like(a)
        h, w = a.shape
        ys = slice(max(cy, 0), h + min(cy, 0))
        xs = slice(max(cx, 0), w + min(cx, 0))
        yd = slice(max(-cy, 0), h + min(-cy, 0))
        xd = slice(max(-cx, 0), w + min(-cx, 0))
        out[ys, xs] = a[yd, xd]
        return out

    def step(self) -> None:
        f = self.f
        fs = np.empty_like(f)
        rho_own = f.sum(axis=0)
        for i, (cx, cy) in enumerate(C):
            fs[i] = np.roll(f[i], shift=(cy, cx), axis=(0, 1))
            if cx == 1:
                fs[i][:, 0] = self.f_free[i]           # inlet (overwritten below anyway)
            if cx == -1:
                fs[i][:, -1] = f[i][:, -1]             # outlet: zero gradient
            if cy == -1:
                if self.open_top:
                    fs[i][-1, :] = self.f_free[i]
                else:
                    # top: free-slip wall (specular reflection): f_i(x) = f*_m(i)(x - cx)
                    m = MIRROR_Y[i]
                    fs[i][-1, :] = np.roll(f[m][-1, :], cx)
                    if cx == 1:
                        fs[i][-1, 0] = self.f_free[i]
                    elif cx == -1:
                        fs[i][-1, -1] = f[m][-1, -1]
            if cy == 1:
                fs[i][0, :] = self.f_free[i] if self.open_bottom else f[OPP[i]][0, :]
            # bounce-back from solids
            fb = self.from_solid[i]
            fs[i][fb] = f[OPP[i]][fb]
            fg = self.from_ground[i]
            if fg.any():
                if self.ground_mode == "bounce":
                    fs[i][fg] += 6.0 * W[i] * (cx * self.u0)
                else:
                    # equilibrium moving wall: populations leaving the road carry
                    # the road speed, at the local density of the fluid cell
                    fs[i][fg] = feq(rho_own[fg], self.u0, 0.0)[i]
        rho = fs.sum(axis=0)
        ux = (fs * C[:, 0, None, None]).sum(axis=0) / rho
        uy = (fs * C[:, 1, None, None]).sum(axis=0) / rho
        un = np.sqrt(ux * ux + uy * uy)
        lim = np.where(un > 0.35, 0.35 / np.maximum(un, 1e-12), 1.0)
        ux *= lim
        uy *= lim
        fe = feq(rho, ux, uy)
        d = fs - fe
        pxx = (d * (C[:, 0] ** 2)[:, None, None]).sum(axis=0)
        pyy = (d * (C[:, 1] ** 2)[:, None, None]).sum(axis=0)
        pxy = (d * (C[:, 0] * C[:, 1])[:, None, None]).sum(axis=0)
        q = np.sqrt(2.0 * (pxx * pxx + pyy * pyy + 2.0 * pxy * pxy))
        tau = 0.5 * (self.tau0 + np.sqrt(self.tau0 ** 2 + 18.0 * self.cs2 * q / rho))
        # regularised collision: keep only the second-order (stress) part of the
        # non-equilibrium, which removes the ghost modes that make plain BGK unstable
        out = np.empty_like(fs)
        for i, (cx, cy) in enumerate(C):
            if not self.regularized:
                out[i] = fs[i] - d[i] / tau
                continue
            qxx, qyy, qxy = cx * cx - 1 / 3, cy * cy - 1 / 3, cx * cy
            fneq = 4.5 * W[i] * (qxx * pxx + qyy * pyy + 2.0 * qxy * pxy)
            out[i] = fe[i] + (1.0 - 1.0 / tau) * fneq
        bad = ~((rho > 0.3) & (rho < 3.0))
        out[:, bad] = self.f_free[:, None]
        if self.sponge is not None:
            # absorbing layers: relax the density towards the reference value near the
            # inlet, outlet and ceiling, so pressure (sound) waves leave the domain
            # instead of bouncing around the tunnel and shaking the force readings
            target = feq(1.0, ux, uy)
            out += self.sponge * (target - out)
        if self.pressure_outlet:
            # outlet: equilibrium at the reference density with the local velocity
            out[:, :, -1] = feq(1.0, ux[:, -1], uy[:, -1])
        out[:, self.solid] = self.f_rest[:, None]
        out[:, :, 0] = self.f_free[:, None]
        self.f = out
        self.steps += 1

    def forces(self) -> tuple[np.ndarray, np.ndarray]:
        """Per-cell momentum-exchange force on the body, (Fx, Fy) arrays of shape (H, W)."""
        fx = np.zeros((self.h, self.w))
        fy = np.zeros((self.h, self.w))
        fluid = ~self.solid
        for i, (cx, cy) in enumerate(C):
            if i == 0:
                continue
            link = self.to_body[i] & fluid
            # subtract the reference pressure (rest equilibrium) so that the force on
            # each part is the gauge-pressure force; the total on a closed body is unchanged
            fx[link] += 2.0 * cx * (self.f[i][link] - W[i])
            fy[link] += 2.0 * cy * (self.f[i][link] - W[i])
        return fx, fy

    def velocity(self) -> tuple[np.ndarray, np.ndarray]:
        rho = self.f.sum(axis=0)
        ux = (self.f * C[:, 0, None, None]).sum(axis=0) / rho
        uy = (self.f * C[:, 1, None, None]).sum(axis=0) / rho
        return ux, uy
