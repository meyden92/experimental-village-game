"""Figuren aus weich verschmolzenen Grundkörpern (Abstandsfeld, dann Marching Cubes)."""
import fast_simplification
import numpy as np
from skimage.measure import marching_cubes

from bau import Model, srgb


def kapsel(P, a, b, ra, rb=None):
    """Kegelstumpf mit runden Enden"""
    a, b = np.array(a, float), np.array(b, float)
    rb = ra if rb is None else rb
    d = b - a
    t = np.clip(((P - a) @ d) / (d @ d), 0, 1)
    return np.linalg.norm(P - a - t[..., None] * d, axis=-1) - (ra + (rb - ra) * t)


def ellipsoid(P, c, r):
    q = (P - np.array(c, float)) / np.array(r, float)
    k = np.linalg.norm(q, axis=-1)
    return (k - 1) * min(r)


def weich(felder, k=0.04):
    """weiche Vereinigung"""
    d = felder[0]
    for e in felder[1:]:
        h = np.clip(0.5 + 0.5 * (e - d) / k, 0, 1)
        d = e * (1 - h) + d * h - k * h * (1 - h)
    return d


def figur(m: Model, feld, lo, hi, schritt, farbe, mat='stein', anteil=1.0, rau=0.0, schmutz=0.0, fest=None):
    """feld(P) -> Abstand. anteil = Rest der Dreiecke nach dem Vereinfachen. fest: Kästen (von, bis) für die Kollision statt des ganzen Rahmens"""
    if m.lod == 2:
        for a, b in fest or [(lo, hi)]:
            m.box('stein', a, b, '#ffffff')
        return
    if m.lod == 1:
        schritt, anteil = schritt * 3, 0.5
    lo, hi = np.array(lo, float), np.array(hi, float)
    n = np.ceil((hi - lo) / schritt).astype(int) + 1
    g = np.stack(np.meshgrid(*[lo[i] + np.arange(n[i]) * schritt for i in range(3)], indexing='ij'), -1)
    d = feld(g)
    if rau:
        d = d + rau * (np.sin(g[..., 0] * 41 + 3 * np.sin(g[..., 1] * 23)) * np.sin(g[..., 1] * 37 + g[..., 2] * 29) * np.sin(g[..., 2] * 43))
    v, f, *_ = marching_cubes(d, 0.0, spacing=(schritt,) * 3)
    v = v + lo
    if anteil < 1:
        v, f = fast_simplification.simplify(v.astype(np.float32), f.astype(np.int32), 1 - anteil)
    e = schritt * 0.5
    grad = np.stack([feld(v + e * np.eye(3)[i]) - feld(v - e * np.eye(3)[i]) for i in range(3)], -1)
    grad /= np.maximum(np.linalg.norm(grad, axis=1), 1e-9)[:, None]
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    falsch = (np.cross(b - a, c - a) * grad[f].sum(1)).sum(1) < 0
    f[falsch] = f[falsch][:, ::-1]
    col = np.broadcast_to(srgb(farbe), v.shape).copy()
    if schmutz:
        # dunkel in Falten und auf der Unterseite
        falten = np.clip((feld(v + grad * schritt * 2.5) / (schritt * 2.5)), 0, 1)
        col *= (1 - schmutz * (1 - falten) - 0.35 * schmutz * np.clip(-grad[:, 1], 0, 1))[:, None]
    q = f.reshape(-1)
    m.tris(mat, v[q], grad[q], np.c_[v[q][:, 0] + v[q][:, 2], v[q][:, 1]], col[q])
