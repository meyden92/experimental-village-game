"""Räumliches Rauschen für Geometrie und Masken: gleicher Ort, gleicher Wert."""
import numpy as np


def _hash(ix, iy, iz, seed):
    h = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263 + iz.astype(np.int64) * 2147483647 + seed * 1274126177) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFFFF).astype(np.float32) / 0x7FFFFF - 1


def noise(p, size, seed=0):
    """p: (…, 3) in Metern, size: Größe eines Flecks. Ergebnis etwa -1 bis 1."""
    q = np.asarray(p, np.float64) / size + 1000
    i = np.floor(q)
    f = (q - i).astype(np.float32)
    f = f * f * f * (f * (f * 6 - 15) + 10)
    i = i.astype(np.int64)
    total = 0
    for dx in (0, 1):
        wx = f[..., 0] if dx else 1 - f[..., 0]
        for dy in (0, 1):
            wy = f[..., 1] if dy else 1 - f[..., 1]
            for dz in (0, 1):
                wz = f[..., 2] if dz else 1 - f[..., 2]
                total = total + _hash(i[..., 0] + dx, i[..., 1] + dy, i[..., 2] + dz, seed) * wx * wy * wz
    return total * 1.6


# Jede Lage liegt gedreht im Raum, sonst zeichnen sich die Achsen des Rasters als Blöcke ab.
_TURN = np.array([[0.36, 0.48, -0.8], [-0.8, 0.6, 0.0], [0.48, 0.64, 0.6]])


def fbm(p, size, octaves=4, seed=0, gain=0.55):
    out = 0
    norm = 0
    p = np.asarray(p, np.float64)
    for k in range(octaves):
        p = p @ _TURN.T
        out = out + noise(p, size / 2**k, seed + k * 17) * gain**k
        norm += gain ** (2 * k)
    return out / norm**0.5


def step(lo, hi, x):
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def chips(p, above):
    """Abplatzungen am Sockel, 0 bis 1. above: Höhe über der Sockelkante, unten negativ."""
    near = np.exp(-((np.asarray(above) + 0.03) / 0.09) ** 2)
    return step(0.84, 0.98, fbm(p, 0.3, 4, 71) * 0.45 + near * 0.6)
