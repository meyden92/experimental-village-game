"""Shared grid, coordinate and raster helpers.

Working coordinates are UTM32 (E, N, H). Game coordinates: x = E - E0, y = H - H0, z = -(N - N0).
"""
from functools import lru_cache
from pathlib import Path

import numpy as np
import rasterio
from rasterio.windows import Window

E0, N0, H0 = 668700.0, 5394300.0, 376.0
TILE = 250
AGS = "09185139"
HEIGHT_MIN, HEIGHT_STEP = -50.0, 0.01

LAYERS = {  # pixel size, file name pattern below raw/
    "dgm1": (1.0, "dgm1/{e}_{n}.tif"),
    "dop20": (0.2, "dop20/32{e}_{n}.tif"),
    "dom20": (0.2, "dom20/32{e}_{n}_20_DOM.tif"),
    "cir": (0.2, "cir/{e}_{n}.tif"),
}


def tile_of(x, z):
    return int(np.floor(x / TILE)), int(np.floor(z / TILE))


def tile_bounds(ix, iz, pad=0):
    """UTM bounds (e0, n0, e1, n1) of a game tile."""
    e = E0 + ix * TILE
    n = N0 - iz * TILE
    return e - pad, n - TILE - pad, e + TILE + pad, n + pad


def game2(a):
    a = np.asarray(a, float)
    return np.c_[a[:, 0] - E0, N0 - a[:, 1]]


def game3(a):
    a = np.asarray(a, float)
    return np.c_[a[:, 0] - E0, a[:, 2] - H0, N0 - a[:, 1]]


def rnd(a, d=2):
    return np.round(np.asarray(a, float), d).tolist()


@lru_cache(maxsize=8)
def _open(path):
    return rasterio.open(path) if Path(path).exists() else None


def read(raw, layer, bounds, fill=0):
    """Native pixels of a layer for UTM bounds, row 0 in the north. Returns (array HxWxC, valid HxW)."""
    res, pat = LAYERS[layer]
    e0, n0, e1, n1 = bounds
    k = round(1000 / res)
    c0, c1 = round(e0 / res), round(e1 / res)
    r0, r1 = round(-n1 / res), round(-n0 / res)  # rows count southwards
    out, valid = None, np.zeros((r1 - r0, c1 - c0), bool)
    for ke in range(c0 // k, (c1 - 1) // k + 1):
        for kr in range(r0 // k, (r1 - 1) // k + 1):
            f = _open(str(Path(raw) / pat.format(e=ke, n=-kr - 1)))
            if f is None:
                continue
            a0, a1 = max(c0, ke * k), min(c1, (ke + 1) * k)
            b0, b1 = max(r0, kr * k), min(r1, (kr + 1) * k)
            d = np.moveaxis(f.read(window=Window(a0 - ke * k, b0 - kr * k, a1 - a0, b1 - b0)), 0, -1)
            if out is None:
                out = np.full((r1 - r0, c1 - c0, d.shape[2]), fill, d.dtype)
            s = np.s_[b0 - r0:b1 - r0, a0 - c0:a1 - c0]
            out[s] = d
            valid[s] = True if f.nodata is None else (d[..., 0] != f.nodata)
    if out is None:
        out = np.full(valid.shape + (1,), fill, "f4")
    return out, valid


def fill_nearest(a, valid):
    if valid.all() or not valid.any():
        return a
    from scipy.ndimage import distance_transform_edt
    i = distance_transform_edt(~valid, return_distances=False, return_indices=True)
    return a[tuple(i)]


def terrain(raw, bounds):
    """Ground heights in game metres on the 1 m vertex grid of the bounds, both edges included. Row 0 north."""
    e0, n0, e1, n1 = bounds
    d, v = read(raw, "dgm1", (e0 - 1, n0 - 1, e1 + 1, n1 + 1), fill=np.nan)
    d = fill_nearest(d[..., 0].astype("f8"), v)
    return (d[:-1, :-1] + d[1:, :-1] + d[:-1, 1:] + d[1:, 1:]) / 4 - H0


class Heights:
    """Bilinear ground height lookup for points in UTM inside the given bounds."""

    def __init__(self, raw, bounds):
        self.b, self.g = bounds, terrain(raw, bounds)

    def __call__(self, e, n):
        e, n = np.asarray(e, float), np.asarray(n, float)
        g = self.g
        c = np.clip(e - self.b[0], 0, g.shape[1] - 1.001)
        r = np.clip(self.b[3] - n, 0, g.shape[0] - 1.001)
        i, j = r.astype(int), c.astype(int)
        u, v = c - j, r - i
        # Same triangles as the game: each quad is split from (x+1, z) to (x, z+1).
        a, b, c_, d = g[i, j], g[i, j + 1], g[i + 1, j], g[i + 1, j + 1]
        return np.where(u + v <= 1, a + (b - a) * u + (c_ - a) * v, d + (c_ - d) * (1 - u) + (b - d) * (1 - v))


def toned(rgb, bounds, tone):
    """Aerial colours with the exposure differences between flight lots removed. tone: {(e km, n km): 3 lookup tables}."""
    e0, _, _, n1 = bounds
    out = rgb.copy()
    h, w = rgb.shape[:2]
    for ke in range(int(e0 // 1000), int((e0 + w * .2 - .1) // 1000) + 1):
        for kn in range(int((n1 - h * .2 + .1) // 1000), int((n1 - .1) // 1000) + 1):
            lut = tone.get((ke, kn))
            if lut is None:
                continue
            c0, c1 = max(0, round((ke * 1000 - e0) / .2)), min(w, round((ke * 1000 + 1000 - e0) / .2))
            r0, r1 = max(0, round((n1 - kn * 1000 - 1000) / .2)), min(h, round((n1 - kn * 1000) / .2))
            for c in range(3):
                out[r0:r1, c0:c1, c] = lut[c][rgb[r0:r1, c0:c1, c]]
    return out
