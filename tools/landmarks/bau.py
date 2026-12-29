"""Baukasten der Wahrzeichen: Mauern mit Öffnungen, Fenster, Dächer, Gesimse, Rohre, Schrift.

Lokale Achsen: x nach rechts, y nach oben, z zum Betrachter, der vor der Fassade steht.
y = 0 ist die Geländehöhe am Haupteingang. Alle Maße in Metern.

Jedes Gebäude wird dreimal gebaut (Model.lod): 0 voll, 1 vereinfacht für die Ferne,
2 nur feste Körper für die Kollision. Bausteine lassen von selbst weg, was eine Stufe nicht braucht.
"""
from __future__ import annotations

import json
import struct
from contextlib import contextmanager
from functools import lru_cache
from pathlib import Path

import mapbox_earcut as earcut
import numpy as np
from shapely import affinity
from shapely.geometry import LineString, MultiPolygon, Polygon, box as rect
from shapely.ops import unary_union

FULL, FAR, SOLID = 0, 1, 2
# Farben sind nach Fotos gewählt, in denen heller Putz fast weiß ist. Wirklich strahlt er etwa 0,7 zurück.
ALBEDO = 0.8
#: so weit hinter der Fassade liegt die innere Wandfläche, tiefer als jede Laibung
RUECKEN = 0.95
LOD_NAMES = ('lod0', 'lod1', 'col')


def srgb(code: str) -> np.ndarray:
    """'#rrggbb' in lineare Farbe"""
    c = np.array([int(code[i : i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def polygons(shape):
    if shape.is_empty:
        return []
    if isinstance(shape, Polygon):
        return [shape]
    return [g for g in getattr(shape, 'geoms', []) if isinstance(g, Polygon) and g.area > 1e-7]


def triangulate(poly: Polygon):
    """Punkte und Dreiecke einer Fläche mit Löchern, gegen den Uhrzeigersinn"""
    rings = [np.array(poly.exterior.coords)[:-1]] + [np.array(r.coords)[:-1] for r in poly.interiors]
    pts = np.concatenate(rings)[:, :2]
    idx = earcut.triangulate_float64(pts, np.cumsum([len(r) for r in rings]).astype(np.uint32)).reshape(-1, 3)
    a, b, c = pts[idx[:, 0]], pts[idx[:, 1]], pts[idx[:, 2]]
    area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    idx[area < 0] = idx[area < 0][:, ::-1]
    return pts, idx[np.abs(area) > 1e-10]


# ---------------------------------------------------------------- Umrisse


def opening(kind: str, x: float, y: float, w: float, h: float, rise: float = 0.0, seg: int = 14) -> Polygon:
    """Öffnung mit Mitte x und Unterkante y. rect, arch (Rundbogen), segment (flacher Bogen mit Stich `rise`), circle"""
    if kind == 'rect':
        return rect(x - w / 2, y, x + w / 2, y + h)
    if kind == 'circle':
        t = np.linspace(0, 2 * np.pi, 2 * seg + 1)[:-1]
        return Polygon(np.c_[x + w / 2 * np.cos(t), y + w / 2 + w / 2 * np.sin(t)])
    s = w / 2 if kind == 'arch' else rise
    r = (w * w / 4 + s * s) / (2 * s)
    half = np.arcsin(min(1.0, w / 2 / r))
    t = np.linspace(half, -half, seg + 1)
    cy = y + h - r
    top = np.c_[x + r * np.sin(t), cy + r * np.cos(t)]
    return Polygon([(x - w / 2, y), (x + w / 2, y), *top])


# ---------------------------------------------------------------- Modell


class Model:
    def __init__(self, lod: int):
        self.lod = lod
        self.parts: dict[str, list] = {}
        self.frame = np.eye(4)

    @property
    def full(self):
        return self.lod == FULL

    @property
    def visible(self):
        return self.lod != SOLID

    # -- Lage

    @contextmanager
    def at(self, origin=(0, 0, 0), yaw: float = 0.0, axes=None):
        """Unterkoordinaten. yaw in Grad um y, oder axes = (x, y, z) als Vektoren"""
        m = np.eye(4)
        if axes is None:
            a = np.radians(yaw)
            m[:3, 0], m[:3, 2] = (np.cos(a), 0, -np.sin(a)), (np.sin(a), 0, np.cos(a))
        else:
            m[:3, :3] = np.array([unit(v) for v in axes]).T
        m[:3, 3] = origin
        old = self.frame
        self.frame = old @ m
        try:
            yield self
        finally:
            self.frame = old

    @contextmanager
    def facing(self, p0, p1):
        """Fassade vom linken Punkt p0 zum rechten p1 (x, z), von außen gesehen. Liefert ihre Länge."""
        d = np.array([p1[0] - p0[0], p1[1] - p0[1]], float)
        with self.at((p0[0], 0, p0[1]), axes=((d[0], 0, d[1]), (0, 1, 0), (-d[1], 0, d[0]))):
            yield float(np.hypot(*d))

    # -- Dreiecke

    def tris(self, mat, pos, nor, uv, color):
        pos = np.asarray(pos, float).reshape(-1, 3)
        if len(pos) == 0:
            return
        nor = np.broadcast_to(np.asarray(nor, float), pos.shape)
        r = self.frame[:3, :3]
        col = np.broadcast_to(srgb(color) if isinstance(color, str) else color, pos.shape)
        self.parts.setdefault(mat, []).append(
            (pos @ r.T + self.frame[:3, 3], nor @ r.T, np.asarray(uv, float).reshape(-1, 2), col)
        )

    def quad(self, mat, a, b, c, d, color, uv=None):
        """Viereck gegen den Uhrzeigersinn; uv in Metern entlang der ersten Kante"""
        p = np.array([a, b, c, d], float)
        n = np.cross(p[2] - p[0], p[3] - p[1])
        if np.linalg.norm(n) < 1e-9:
            return
        n = unit(n)
        if uv is None:
            uv = self.planar(p, n)
        i = [0, 1, 2, 0, 2, 3]
        self.tris(mat, p[i], n, np.asarray(uv)[i], color)

    @staticmethod
    def planar(p, n):
        """Texturlage: an Wänden Länge und Höhe, auf flachen Flächen x und z"""
        if abs(n[1]) > 0.9:
            return p[:, [0, 2]]
        t = unit(np.cross((0, 1, 0), n))
        return np.c_[p @ t, p[:, 1] if abs(n[1]) < 0.1 else p @ np.cross(n, t)]

    # -- Grundkörper

    def box(self, mat, lo, hi, color, bevel=0.0, skip=''):
        """Quader. skip: Seiten, die niemand sieht, aus 'x-x+y-y+z-z+' (z. B. 'y-z-')"""
        lo, hi = np.minimum(lo, hi).astype(float), np.maximum(lo, hi).astype(float)
        b = min(bevel, *(0.45 * (hi - lo))) if self.full else 0.0
        faces = {'x-': (0, -1), 'x+': (0, 1), 'y-': (1, -1), 'y+': (1, 1), 'z-': (2, -1), 'z+': (2, 1)}
        for name, (ax, s) in faces.items():
            if name in skip:
                continue
            u, v = [(2, 1), (0, 2), (0, 1)][ax]
            n = np.zeros(3)
            n[ax] = s
            c = np.zeros((4, 3))
            c[:, ax] = hi[ax] if s > 0 else lo[ax]
            c[:, u] = [lo[u] + b, hi[u] - b, hi[u] - b, lo[u] + b]
            c[:, v] = [lo[v] + b, lo[v] + b, hi[v] - b, hi[v] - b]
            if np.dot(np.cross(c[1] - c[0], c[2] - c[0]), n) < 0:
                c = c[::-1]
            self.quad(mat, *c, color)
        if b <= 0:
            return
        # Fasen an den zwölf Kanten und Dreiecke an den Ecken
        mid = (lo + hi) / 2
        for ax in range(3):
            u, v = [i for i in range(3) if i != ax]
            for su in (-1, 1):
                for sv in (-1, 1):
                    if any(k in skip for k in (f'{"xyz"[u]}{"-+"[su > 0]}', f'{"xyz"[v]}{"-+"[sv > 0]}')):
                        continue
                    p = np.zeros((4, 3))
                    p[:, ax] = [lo[ax] + b, hi[ax] - b, hi[ax] - b, lo[ax] + b]
                    eu, ev = (hi[u] if su > 0 else lo[u]), (hi[v] if sv > 0 else lo[v])
                    p[:2, u], p[:2, v] = eu, ev - sv * b
                    p[2:, u], p[2:, v] = eu - su * b, ev
                    if np.dot(np.cross(p[1] - p[0], p[2] - p[0]), p.mean(0) - mid) < 0:
                        p = p[::-1]
                    self.quad(mat, *p, color)

    def plate(self, mat, shape, z0, z1, color, back=False, sides=True):
        """Fläche in x/y, von z0 bis z1 ausgezogen. Vorn ist z1."""
        if z0 > z1:
            z0, z1 = z1, z0
        for poly in polygons(shape):
            pts, idx = triangulate(poly)
            f = pts[idx].reshape(-1, 2)
            self.tris(mat, np.c_[f, np.full(len(f), z1)], (0, 0, 1), f, color)
            if back:
                g = pts[idx[:, ::-1]].reshape(-1, 2)
                self.tris(mat, np.c_[g, np.full(len(g), z0)], (0, 0, -1), g, color)
            if sides:
                self.rim(mat, poly, z0, z1, color)

    def rim(self, mat, poly, z0, z1, color, inward=False, smooth=True, skip_bottom=None):
        """Randflächen eines Umrisses. inward: Laibung, die Fläche zeigt in die Öffnung"""
        for k, ring in enumerate([poly.exterior, *poly.interiors]):
            p = np.array(ring.coords)[:-1, :2]
            if ring.is_ccw == (k > 0):
                p = p[::-1]
            if inward:
                p = p[::-1]
            q = np.roll(p, -1, 0)
            d = q - p
            length = np.hypot(*d.T)
            keep = length > 1e-6
            p, q, d, length = p[keep], q[keep], d[keep], length[keep]
            n = np.c_[d[:, 1], -d[:, 0]] / length[:, None]
            prev, nxt = np.roll(n, 1, 0), np.roll(n, -1, 0)
            # Bögen rund schattieren, Ecken scharf lassen
            na = np.where(((n * prev).sum(1) > 0.85)[:, None] & smooth, n + prev, n)
            nb = np.where(((n * nxt).sum(1) > 0.85)[:, None] & smooth, n + nxt, n)
            na /= np.linalg.norm(na, axis=1)[:, None]
            nb /= np.linalg.norm(nb, axis=1)[:, None]
            s = np.r_[0, np.cumsum(length)[:-1]]
            for i in range(len(p)):
                if skip_bottom is not None and max(p[i, 1], q[i, 1]) <= skip_bottom + 1e-6:
                    continue
                a, b = (*p[i], z0), (*q[i], z0)
                c, e = (*q[i], z1), (*p[i], z1)
                A, B = (*na[i], 0), (*nb[i], 0)
                upright = abs(n[i, 0]) > 0.7
                w = (lambda P, S: (P[2], P[1])) if upright else (lambda P, S: (S, P[2]))
                ua, ub, uc, ue = w(a, s[i]), w(b, s[i] + length[i]), w(c, s[i] + length[i]), w(e, s[i])
                self.tris(mat, [a, b, c, a, c, e], [A, B, B, A, B, A], [ua, ub, uc, ua, uc, ue], color)

    def tube(self, mat, points, r, color, seg=8, caps=True, solid=False):
        """Rohr entlang eines Linienzugs"""
        if self.lod == SOLID and not solid:
            return
        if self.lod == FAR:
            if r < 0.03:
                return
            seg = min(seg, 5)
        P = np.asarray(points, float)
        t = np.diff(P, axis=0)
        t /= np.linalg.norm(t, axis=1)[:, None]
        tan = np.vstack([t[:1], t[:-1] + t[1:], t[-1:]])
        tan /= np.linalg.norm(tan, axis=1)[:, None]
        ref = np.array((0, 1, 0)) if abs(tan[0, 1]) < 0.9 else np.array((1, 0, 0))
        rings, normals = [], []
        side = unit(np.cross(tan[0], ref))
        ang = np.linspace(0, 2 * np.pi, seg + 1)
        for i, p in enumerate(P):
            side = unit(side - tan[i] * (side @ tan[i]))
            up = np.cross(side, tan[i])
            n = np.outer(np.cos(ang), side) + np.outer(np.sin(ang), up)
            cosine = tan[i] @ t[min(i, len(t) - 1)]
            rings.append(p + n * r / max(0.5, cosine))
            normals.append(n)
        dist = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
        self.grid(mat, np.array(rings), np.array(normals), color, ang * r, dist)
        if caps and self.full:
            for i, s in ((0, -1), (-1, 1)):
                ring = rings[i][:-1]
                c = P[i]
                nxt = np.roll(ring, -1, 0)
                tri = np.stack([np.broadcast_to(c, ring.shape), *((nxt, ring) if s < 0 else (ring, nxt))], 1)
                if np.dot(np.cross(tri[0, 1] - tri[0, 0], tri[0, 2] - tri[0, 0]), s * tan[i]) < 0:
                    tri = tri[:, ::-1]
                self.tris(mat, tri.reshape(-1, 3), s * tan[i], np.zeros((len(ring) * 3, 2)), color)

    def grid(self, mat, P, N, color, us, vs, uv=None):
        """Gitter aus Ringen P[i, j] mit Normalen. Der Umlaufsinn richtet sich nach den Normalen."""
        a, b, c, d = P[:-1, :-1], P[:-1, 1:], P[1:, 1:], P[1:, :-1]
        na, nb, nc, nd = N[:-1, :-1], N[:-1, 1:], N[1:, 1:], N[1:, :-1]
        U, V = np.meshgrid(us, vs)
        T = np.stack([U, V], -1) if uv is None else uv
        ta, tb, tc, td = T[:-1, :-1], T[:-1, 1:], T[1:, 1:], T[1:, :-1]
        flip = (np.cross(b - a, c - a) * (na + nc)).sum() + (np.cross(c - a, d - a) * (na + nc)).sum() < 0
        o = [a, c, b, a, d, c] if flip else [a, b, c, a, c, d]
        on = [na, nc, nb, na, nd, nc] if flip else [na, nb, nc, na, nc, nd]
        ot = [ta, tc, tb, ta, td, tc] if flip else [ta, tb, tc, ta, tc, td]
        pos = np.stack(o, 2).reshape(-1, 3, 3)
        ok = np.linalg.norm(np.cross(pos[:, 1] - pos[:, 0], pos[:, 2] - pos[:, 0]), axis=1) > 1e-9
        self.tris(mat, pos[ok], np.stack(on, 2).reshape(-1, 3, 3)[ok].reshape(-1, 3),
                  np.stack(ot, 2).reshape(-1, 3, 2)[ok], color)

    def lathe(self, mat, profile, center, color, seg=20, sweep=(0, 360)):
        """Drehkörper um y. profile: (Radius, Höhe) von unten nach oben"""
        if self.lod == FAR:
            seg = max(6, seg // 2)
        pr = np.asarray(profile, float)
        ang = np.radians(np.linspace(*sweep, seg + 1))
        d = np.gradient(pr, axis=0) if len(pr) > 2 else np.repeat(np.diff(pr, axis=0), 2, 0)
        n2 = np.c_[d[:, 1], -d[:, 0]]
        n2 /= np.maximum(np.linalg.norm(n2, axis=1), 1e-9)[:, None]
        cs = np.c_[np.sin(ang), np.cos(ang)]
        P = np.stack([np.c_[r * cs[:, 0], np.full(len(ang), h), r * cs[:, 1]] for r, h in pr]) + np.asarray(center, float)
        N = np.stack([np.c_[a * cs[:, 0], np.full(len(ang), b), a * cs[:, 1]] for a, b in n2])
        self.grid(mat, P, N, color, ang * pr[:, 0].max(), pr[:, 1])

    def ball(self, mat, center, r, color, seg=16):
        t = np.linspace(-np.pi / 2, np.pi / 2, max(6, seg // 2) + 1)
        self.lathe(mat, np.c_[np.cos(t) * r, np.sin(t) * r], center, color, seg)

    def sweep(self, mat, path, profile, color, closed=False, ends=True):
        """Gesims, Rinne, Sockelkante: Profil (nach außen, nach oben) entlang eines Weges in der Draufsicht.

        path: Punkte (x, z) oder (x, y, z), außen liegt rechts der Laufrichtung, von oben gesehen
        gegen den Uhrzeigersinn um das Haus (Vorderseite von links nach rechts).
        """
        P = np.array([(p[0], 0, p[1]) if len(p) == 2 else p for p in path], float)
        n = len(P)
        seg = [(i, (i + 1) % n) for i in range(n if closed else n - 1)]
        out = []
        for i, j in seg:
            d = P[j] - P[i]
            out.append(unit((-d[2], 0, d[0])))
        prof = np.asarray(profile, float)
        for k, (i, j) in enumerate(seg):
            def corner(idx, other):
                if other is None:
                    return out[k]
                m = out[k] + out[other]
                return m / (1 + out[k] @ out[other])
            a = corner(i, (k - 1) % len(seg) if closed or k > 0 else None)
            b = corner(j, (k + 1) % len(seg) if closed or k < len(seg) - 1 else None)
            A = P[i] + prof[:, :1] * a + prof[:, 1:] * (0, 1, 0)
            B = P[j] + prof[:, :1] * b + prof[:, 1:] * (0, 1, 0)
            for q in range(len(prof) - 1):
                self.quad(mat, A[q], B[q], B[q + 1], A[q + 1], color)
            if ends and not closed:
                for flag, pts, s in ((k == 0, A, -1), (k == len(seg) - 1, B, 1)):
                    if flag:
                        c = pts.mean(0)
                        nn = s * unit(P[j] - P[i])
                        for q in range(len(prof)):
                            t = [c, pts[q], pts[(q + 1) % len(prof)]]
                            if np.dot(np.cross(t[1] - t[0], t[2] - t[0]), nn) < 0:
                                t = t[::-1]
                            self.tris(mat, t, nn, np.zeros((3, 2)), color)

    # -- Mauern und Öffnungen

    def wall(self, outline, holes=(), color='#e8e4dc', mat='putz', depth=0.18, reveal=None, hohl=False, offen=()):
        """Wand in der aktuellen Fassadenebene.

        outline: Polygon oder (x0, x1, y0, y1). holes: Liste aus (Umriss, Baufunktion oder None)
        oder (Umriss, Baufunktion, Laibungstiefe). Die Baufunktion bekommt (Model, Umriss) und
        steht mit z = 0 am Ende der Laibung. hohl: dahinter liegt ein begehbarer Raum mit eigenen Wänden,
        der Bau bekommt keine Rückseite. offen: Umrisse, durch die man hineingeht.
        """
        shape = outline if isinstance(outline, Polygon) else rect(outline[0], outline[2], outline[1], outline[3])
        if self.lod == SOLID and offen:
            shape = shape.difference(unary_union(offen))
        if self.visible and not (hohl and self.full):
            # Rückseite: wirft den Schatten der Mauer (Vorderseiten zeichnet die Schattenkarte nicht) und schließt die Öffnungen
            pts, idx = triangulate(shape)
            back = pts[idx[:, ::-1]].reshape(-1, 2)
            self.tris(mat, np.c_[back, np.full(len(back), -RUECKEN)], (0, 0, -1), back, color)
        if self.lod != FULL:
            self.plate(mat, shape, 0, 0, color, sides=False)
            if self.lod == FAR:
                for hole, fill, *_ in holes:
                    if fill:
                        with self.at((0, 0, 0.02)):
                            fill(self, hole)
            return
        cut = shape.difference(unary_union([h[0] for h in holes])) if holes else shape
        self.plate(mat, cut, 0, 0, color, sides=False)
        for hole, fill, *rest in holes:
            d = rest[0] if rest else depth
            self.rim(mat, hole, -d, 0, reveal or color, inward=True)
            if fill:
                with self.at((0, 0, -d)):
                    fill(self, hole)


# ---------------------------------------------------------------- Fenster und Türen


def ring(shape, width, bottom=True):
    """Rahmen der Breite width um eine Öffnung nach außen"""
    outer = shape.buffer(width, join_style='mitre')
    if not bottom:
        x0, y0, x1, _ = shape.bounds
        outer = outer.difference(rect(x0 - 2 * width, y0 - 2 * width, x1 + 2 * width, y0))
    return outer.difference(shape)


def bars(shape, cols=(), rows=(), width=0.04):
    """Sprossen an relativen Stellen 0..1, auf den Umriss beschnitten"""
    x0, y0, x1, y1 = shape.bounds
    g = [rect(x0 + (x1 - x0) * c - width / 2, y0, x0 + (x1 - x0) * c + width / 2, y1) for c in cols]
    g += [rect(x0, y0 + (y1 - y0) * r - width / 2, x1, y0 + (y1 - y0) * r + width / 2) for r in rows]
    return unary_union(g).intersection(shape) if g else Polygon()


def window(frame='#f2f1ec', cols=(0.5,), rows=(), mullion=0.09, sprosse=0.028, thin_cols=(), glass='glas',
           fw=0.065, curtain=None, blind=None, leben=None):
    """Fenster: Blendrahmen mit Flügeln, Pfosten (cols), Kämpfer und Sprossen (rows, thin_cols), Scheibe.
    leben: was hinter den Scheiben hängt, je Fenster anders: 'gardine' (Wohnung), 'lamellen' (Büro)"""
    nummer = [0]

    def build(m: Model, shape):
        x0, y0, x1, y1 = shape.bounds
        if not m.full:
            m.plate(glass, shape, 0, 0, '#ffffff', sides=False)
            m.plate('lack', ring(shape.buffer(-fw * 1.3, join_style='mitre'), fw * 1.3).union(bars(shape, cols, (), mullion)),
                    0.01, 0.01, frame, sides=False)
            return
        m.plate(glass, shape, -0.03, -0.03, '#ffffff', sides=False)
        inner = shape.buffer(-fw, join_style='mitre')
        m.plate('lack', shape.difference(inner).union(bars(shape, cols, (), mullion)), -0.03, 0.03, frame)
        # Flügelrahmen, eine Stufe hinter dem Blendrahmen, mit dunkler Dichtung an der Scheibe
        felder = polygons(inner.difference(bars(shape, cols, (), mullion)))
        for q in felder if fw > 0.055 else ():
            for breit, tief, farbe in ((0.052, -0.012, '#33363a'), (0.04, 0.008, frame)):
                f = q.difference(q.buffer(-breit, join_style='mitre'))
                if min(q.bounds[2] - q.bounds[0], q.bounds[3] - q.bounds[1]) > 0.2 and not f.is_empty:
                    m.plate('lack', f, tief, tief, farbe, sides=False)
        if leben:
            nummer[0] += 1
            _leben(m, inner, leben, np.random.default_rng(nummer[0] * 7919 + round(x0 * 100) * 31 + round(y0 * 100)))
        fine = unary_union([bars(inner, thin_cols, rows, sprosse)])
        if not fine.is_empty:
            m.plate('lack', fine, -0.03, 0.012, frame)
        if curtain:
            m.plate('stoff', inner.intersection(rect(x0, y0 + (y1 - y0) * (1 - curtain), x1, y1)), -0.028, -0.028, '#dcd8cd', sides=False)
        if blind:
            top = y1 - (y1 - y0) * blind
            slats = np.arange(top, y1 - 0.05, 0.075)
            for s in slats:
                m.box('metall', (x0 + fw * 0.6, s, 0.035), (x1 - fw * 0.6, s + 0.055, 0.05), '#b9bcbc', skip='z-x-x+')

    return build


def _leben(m: Model, f, art, r):
    """Vorhänge, Scheibengardinen oder Lamellen direkt hinter der Scheibe, nichts gleicht dem Nachbarfenster"""
    x0, y0, x1, y1 = f.bounds
    b, h = x1 - x0, y1 - y0
    z = -0.021                            # die gepackten Modelle runden auf etwa einen Millimeter

    def stoffbahn(a, e, unten, oben, ton):
        n = max(2, round((e - a) / 0.045))
        k = a + (e - a) * (np.arange(n + 1) + np.r_[0, r.uniform(-0.25, 0.25, n - 1), 0]) / n
        for i in range(n):
            t = ton * (0.72 if i % 2 else 1.0) * r.uniform(0.94, 1.04)
            c = '#%02x%02x%02x' % tuple(int(min(255, q * t)) for q in (232, 229, 220))
            q = rect(k[i], unten, k[i + 1], oben).intersection(f)
            if q.area > 1e-5:
                m.plate('stoff', q, z, z, c, sides=False)

    if art == 'lamellen':
        if r.random() < 0.15:
            return
        zu = r.uniform(0.35, 0.9)
        for x in np.arange(x0 + 0.02, x1, 0.095):
            q = rect(x, y0 + 0.03, min(x + 0.095 * zu, x1), y1).intersection(f)
            if q.area > 1e-5:
                m.plate('stoff', q, z, z, ['#c9cac6', '#bfc1be', '#d2d2cd'][r.integers(3)], sides=False)
        return
    wahl = r.random()
    if wahl < 0.45:                       # zwei zur Seite gezogene Bahnen
        w = b * r.uniform(0.13, 0.27)
        stoffbahn(x0, x0 + w, y0, y1, 0.86)
        stoffbahn(x1 - w * r.uniform(0.8, 1.1), x1, y0, y1, 0.86)
    elif wahl < 0.72:                     # Scheibengardine in der unteren Hälfte
        stoffbahn(x0, x1, y0, y0 + h * r.uniform(0.38, 0.55), 0.78)
    elif wahl < 0.86:                     # kurzer Querbehang
        stoffbahn(x0, x1, y1 - h * r.uniform(0.14, 0.24), y1, 0.82)


def louvre(color='#5a3524', pitch=0.3, frame='#4a2c1e', back='#120c09'):
    """Schallladen"""

    def build(m: Model, shape):
        x0, y0, x1, y1 = shape.bounds
        m.plate('lack', shape, -0.25, -0.25, back, sides=False)
        n = max(2, round((y1 - y0) / pitch))
        for i in range(n):
            y = y0 + (i + 0.15) * (y1 - y0) / n
            cut = shape.intersection(rect(x0, y, x1, y + 0.02))
            if cut.is_empty:
                continue
            a, _, b, _ = cut.bounds
            h = (y1 - y0) / n * 0.55
            m.quad('holz', (a, y, 0), (b, y, 0), (b, y + h, -0.2), (a, y + h, -0.2), color)
            m.quad('holz', (a, y - 0.03, 0), (b, y - 0.03, 0), (b, y, 0), (a, y, 0), color)
            m.quad('holz', (b, y - 0.03, 0), (a, y - 0.03, 0), (a, y + h - 0.03, -0.2), (b, y + h - 0.03, -0.2), color)
        if m.full:
            m.plate('lack', shape.difference(shape.buffer(-0.05, join_style='mitre')), -0.22, 0.0, frame)

    return build


def sill(m: Model, shape, color='#cfcac0', out=0.05, over=0.05, t=0.05, mat='stein', depth=0.18):
    """Fensterbank"""
    x0, y0, x1, _ = shape.bounds
    if m.visible:
        m.box(mat, (x0 - over, y0 - t, -depth), (x1 + over, y0, out), color, bevel=0.008, skip='z-')


def shutters(m: Model, shape, color='#1f3b32', width=None, open_=0.03):
    """Zwei aufgeklappte Fensterläden mit Lamellen"""
    if not m.visible:
        return
    x0, y0, x1, y1 = shape.bounds
    w = width or (x1 - x0) / 2
    for a in (x0 - w - open_, x1 + open_):
        b = a + w
        if not m.full:
            m.box('lack', (a, y0, 0), (b, y1, 0.045), color, skip='z-')
            continue
        r = 0.07
        body = rect(a, y0, b, y1)
        mid = (y0 + y1) / 2
        holes = [rect(a + r, y0 + r, b - r, mid - r / 2), rect(a + r, mid + r / 2, b - r, y1 - r)]
        m.plate('lack', body.difference(unary_union(holes)), 0.012, 0.05, color)
        for h in holes:
            hx0, hy0, hx1, hy1 = h.bounds
            n = int((hy1 - hy0) / 0.055)
            st = (hy1 - hy0) / n
            for i in range(n):
                y = hy0 + i * st
                m.quad('lack', (hx0, y, 0.04), (hx1, y, 0.04), (hx1, y + st, 0.018), (hx0, y + st, 0.018), color)


def panel_door(color, leaves=2, panels=((0.06, 0.42), (0.48, 0.94)), glazed=(), handle=True, mat='holz'):
    """Tür mit Füllungen; glazed nennt Füllungen mit Scheibe"""

    def build(m: Model, shape):
        x0, y0, x1, y1 = shape.bounds
        if not m.full:
            m.plate(mat, shape, 0, 0, color, sides=False)
            return
        m.plate(mat, shape, -0.05, -0.02, color, sides=False)
        lw = (x1 - x0) / leaves
        for i in range(leaves):
            a, b = x0 + i * lw + 0.008, x0 + (i + 1) * lw - 0.008
            leaf = shape.intersection(rect(a, y0, b, y1))
            H = y1 - y0
            holes = []
            for k, (p, q) in enumerate(panels):
                hole = rect(a + 0.11, y0 + p * H + 0.03, b - 0.11, y0 + q * H - 0.03).intersection(leaf.buffer(-0.09, join_style='mitre'))
                if hole.is_empty:
                    continue
                holes.append(hole)
                if k in glazed:
                    m.plate('glas', hole, 0, 0, '#ffffff', sides=False)
                else:
                    inner = hole.buffer(-0.06, join_style='mitre')
                    if not inner.is_empty:
                        m.plate(mat, inner, -0.02, 0.018, color)
            m.plate(mat, leaf.difference(unary_union(holes)) if holes else leaf, -0.02, 0.03, color)
        if handle:
            hx = x0 + lw + (0.09 if leaves > 1 else -0.1)
            m.box('metall', (hx - 0.02, y0 + 0.95, 0.03), (hx + 0.02, y0 + 1.2, 0.045), '#8a8478')
            m.tube('metall', [(hx, y0 + 1.1, 0.04), (hx, y0 + 1.1, 0.09), (hx + 0.12, y0 + 1.1, 0.09)], 0.011, '#8a8478', 6)

    return build


# ---------------------------------------------------------------- Dächer


def roof(m: Model, pts, color, mat='biber', t=0.12, soffit='#6b5a4a', soffit_mat='holz', eave=(0, 1), holes=()):
    """Dachfläche mit Dicke. pts gegen den Uhrzeigersinn von außen, eave = Kante, an der die Ziegelreihen liegen"""
    P = np.asarray(pts, float)
    # Newell, damit auch leicht windschiefe Punktfolgen eine gute Normale geben
    Q = np.roll(P, -1, 0)
    n = unit([((P[:, 1] - Q[:, 1]) * (P[:, 2] + Q[:, 2])).sum(), ((P[:, 2] - Q[:, 2]) * (P[:, 0] + Q[:, 0])).sum(),
              ((P[:, 0] - Q[:, 0]) * (P[:, 1] + Q[:, 1])).sum()])
    if n[1] < 0:
        raise ValueError('Dachfläche zeigt nach unten')
    u = unit(P[eave[1]] - P[eave[0]])
    v = np.cross(n, u)
    o = P[eave[0]]
    flat = np.c_[(P - o) @ u, (P - o) @ v]
    poly = Polygon(flat)
    if holes:
        poly = poly.difference(unary_union([Polygon([((np.array(h) - o) @ u, (np.array(h) - o) @ v) for h in hs]) for hs in holes]))
    with m.at(o, axes=(u, v, n)):
        m.plate(mat, poly, 0, 0, color, sides=False)
        if m.lod == FAR:
            return
        for p in polygons(poly):
            m.rim('lack' if mat in ('blech', 'trapez') else 'putzglatt', p, -t, 0, np.asarray(srgb(color)) * 0.75, smooth=False)
        pts2, idx = triangulate(polygons(poly)[0])
        g = pts2[idx[:, ::-1]].reshape(-1, 2)
        m.tris(soffit_mat, np.c_[g, np.full(len(g), -t)], (0, 0, -1), g[:, ::-1], soffit)


def ridge(m: Model, a, b, color, r=0.11, step=0.36, lift=0.0):
    """First- oder Gratziegel als überlappende Halbschalen"""
    a, b = np.array(a, float), np.array(b, float)
    if not m.visible:
        return
    if m.lod == FAR:
        m.tube('putzglatt', [a, b], r * 0.9, color, 5)
        return
    L = np.linalg.norm(b - a)
    t = (b - a) / L
    side = unit(np.cross(t, (0, 1, 0)))
    up = np.cross(side, t)
    n = max(1, round(L / step))
    ang = np.linspace(-0.9, np.pi + 0.9, 11)
    N = np.outer(np.cos(ang), side) + np.outer(np.sin(ang), up)
    for i in range(n):
        s0, s1 = i * L / n, (i + 1) * L / n + 0.03
        r0, r1 = r * 1.0, r * 1.14
        P = np.stack([a + t * s0 + N * r0, a + t * s1 + N * r1, a + t * s1 + N * (r1 - 0.02)]) + up * (lift - r * 0.35)
        shade = srgb(color) * (0.9 + 0.2 * (hash((i * 7919) % 101) % 10) / 10)
        m.grid('putzglatt', P[:2], np.stack([N, N]), shade, ang * r, [s0, s1])
        m.grid('putzglatt', P[1:], np.stack([t + N * 0, t + N * 0]), shade * 0.6, ang * r, [0, 0.02])


def gutter(m: Model, a, b, color='#7d8078', r=0.075, drop=None, wall=0.35, ground=0.0, side='b'):
    """Dachrinne von a nach b. drop: Fallrohr am Ende `side`, das um `wall` zur Hauswand zurückspringt"""
    if not m.visible:
        return
    a, b = np.array(a, float), np.array(b, float)
    t = unit(b - a)
    out = unit(np.cross((0, 1, 0), t)) * -1
    if m.lod == FAR:
        m.tube('metall', [a, b], r, color, 4)
        return
    ang = np.linspace(np.pi, 2 * np.pi, 9)
    N = np.outer(np.cos(ang), out) + np.outer(np.sin(ang), (0, 1, 0))
    L = np.linalg.norm(b - a)
    m.grid('metall', np.stack([a + N * r, b + N * r]), np.stack([N, N]), color, ang * r, [0, L])
    m.grid('metall', np.stack([a + N * (r - 0.006), b + N * (r - 0.006)]), np.stack([-N, -N]), srgb(color) * 0.5, ang * r, [0, L])
    m.tube('metall', [a + out * r, b + out * r], 0.012, color, 6)
    for e, s in ((a, -1), (b, 1)):
        for q in range(8):
            tri = [e, e + N[q] * r, e + N[q + 1] * r]
            if np.dot(np.cross(tri[1] - tri[0], tri[2] - tri[0]), s * t) < 0:
                tri = tri[::-1]
            m.tris('metall', tri, s * t, np.zeros((3, 2)), color)
    if drop:
        e = (b - t * drop) if side == 'b' else (a + t * drop)
        downpipe(m, e - np.array((0, r, 0)), out, wall, ground, color)


def downpipe(m: Model, top, out, wall, ground, color='#7d8078', r=0.05):
    top, out = np.array(top, float), np.array(out, float)
    foot = top - out * wall
    pts = [top, top - (0, 0.12, 0), foot - (0, 0.12 + wall * 0.7, 0), (foot[0], ground, foot[2])]
    m.tube('metall', pts, r, color, 8)
    if m.full:
        y = pts[2][1] - 0.6
        while y > ground + 0.3:
            m.lathe('metall', [(r + 0.012, -0.02), (r + 0.012, 0.02)], (foot[0], y, foot[2]), color, 10)
            y -= 2.0


def steps(m: Model, x0, x1, z0, y0, y1, n, tread=0.3, color='#b9b5ab', mat='stein', nose=0.02):
    """Treppe vor der Fassade: oberste Stufe endet bei z0, Stufen kommen auf den Betrachter zu"""
    h = (y1 - y0) / n
    # Sichtbare Stufen werfen keinen Schatten, sonst lägen sie im eigenen Fußschatten (src/sky/foot-shade.ts).
    # Den Schatten auf den Boden wirft ein etwas kleinerer Kern darunter.
    stein = mat == 'stein'
    schale = 'boden' if stein and m.visible else mat
    for i in range(n):
        top = y1 - i * h
        z = z0 + (i + 1) * tread
        m.box(schale, (x0, y0 - 1.0, z0 + i * tread if i else z0), (x1, top - 0.04, z), color, skip='y-z-')
        m.box(schale, (x0 - nose, top - 0.04, z - tread - 0.02), (x1 + nose, top, z + nose), color, bevel=0.01, skip='z-')
        if stein and m.visible and top - y0 > 0.3:
            m.box('stein', (x0 + 0.12, y0 - 1.0, z0), (x1 - 0.12, top - 0.15, z - 0.12), color, skip='y-z-')


def railing(m: Model, pts, h=0.95, color='#8e9494', r=0.021, bar=0.12, post=1.2, bar_r=0.007):
    """Geländer entlang eines Linienzugs auf Bodenhöhe"""
    P = [np.array(p, float) for p in pts]
    up = np.array((0, h, 0))
    if m.lod == SOLID:
        for a, b in zip(P, P[1:]):
            d = unit(np.cross(b - a, (0, 1, 0))) * 0.02
            m.quad('putz', a + d, b + d, b + d + up, a + d + up, '#ffffff')
            m.quad('putz', b - d, a - d, a - d + up, b - d + up, '#ffffff')
            m.quad('putz', a + d + up, b + d + up, b - d + up, a - d + up, '#ffffff')
        return
    m.tube('metall', [p + up for p in P], r, color, 8)
    m.tube('metall', [p + (0, 0.1, 0) for p in P], r * 0.7, color, 6)
    for a, b in zip(P, P[1:]):
        L = np.linalg.norm(b - a)
        k = max(1, round(L / post))
        for i in range(k + 1):
            p = a + (b - a) * i / k
            m.tube('metall', [p, p + up], r, color, 6)
        if m.full:
            q = max(1, round(L / bar))
            for i in range(1, q):
                p = a + (b - a) * i / q
                m.tube('metall', [p + (0, 0.1, 0), p + up], bar_r, color, 4, caps=False)


@lru_cache(None)
def _glyphs(text, family, weight, style):
    from matplotlib.font_manager import FontProperties
    from matplotlib.textpath import TextPath

    path = TextPath((0, 0), text, size=1, prop=FontProperties(family=family, weight=weight, style=style))
    shape = Polygon()
    for ring_ in sorted((Polygon(p) for p in path.to_polygons() if len(p) > 3), key=lambda p: -p.area):
        shape = shape.symmetric_difference(ring_.buffer(0))
    return shape.simplify(0.004)


def lettering(m: Model, text, x, y, height, color, depth=0.03, family='DejaVu Sans', weight='bold', style='normal', mat='lack', width=None):
    """Buchstaben, mittig bei x, Grundlinie y, Versalhöhe height"""
    if not m.visible:
        return
    g = _glyphs(text, family, weight, style)
    x0, _, x1, _ = g.bounds
    s = height / 0.73
    sx = width / (x1 - x0) if width else s
    g = affinity.scale(affinity.translate(g, -(x0 + x1) / 2, 0), sx, s, origin=(0, 0))
    m.plate(mat, affinity.translate(g, x, y), 0, depth, color, sides=m.full)


def cross(m: Model, base, h, w, color='#d8a93a', r=0.05, mat='gold'):
    """Turmkreuz mit Kleeblattenden"""
    x, y, z = base
    arm = y + h * 0.66
    for a, b in (((x, y, z), (x, y + h, z)), ((x - w / 2, arm, z), (x + w / 2, arm, z))):
        m.tube(mat, [a, b], r, color, 8)
    for p in ((x, y + h, z), (x - w / 2, arm, z), (x + w / 2, arm, z)):
        m.ball(mat, p, r * 2.1, color, 10)


# ---------------------------------------------------------------- Datei


def write_glb(path: Path, models: list[Model]):
    """Eine Datei mit den Knoten lod0, lod1 und col, je Material ein Teilnetz"""
    blob = bytearray()
    views, accessors, meshes, nodes = [], [], [], []
    materials = sorted({k for m in models for k in m.parts})

    def accessor(data, comp, kind, normalized=False, bounds=False):
        while len(blob) % 4:
            blob.append(0)
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': data.nbytes})
        blob.extend(data.tobytes())
        a = {'bufferView': len(views) - 1, 'componentType': comp, 'count': len(data), 'type': kind}
        if normalized:
            a['normalized'] = True
        if bounds:
            a['min'], a['max'] = data.min(0).tolist(), data.max(0).tolist()
        accessors.append(a)
        return len(accessors) - 1

    stats = {}
    for m in models:
        prims = []
        for mat, chunks in sorted(m.parts.items()):
            pos, nor, uv, col = (np.concatenate([c[i] for c in chunks]) for i in range(4))
            nor = nor / np.maximum(np.linalg.norm(nor, axis=1), 1e-9)[:, None]
            rgba = np.c_[np.clip(col * ALBEDO, 0, 1), np.ones(len(col))]
            attrs = {'POSITION': accessor(pos.astype('<f4'), 5126, 'VEC3', bounds=True)}
            if m.visible:
                attrs['NORMAL'] = accessor(nor.astype('<f4'), 5126, 'VEC3')
                attrs['TEXCOORD_0'] = accessor(uv.astype('<f4'), 5126, 'VEC2')
                attrs['COLOR_0'] = accessor((rgba * 65535).round().astype('<u2'), 5123, 'VEC4', True)
            prims.append({'attributes': attrs, 'material': materials.index(mat)})
        name = LOD_NAMES[m.lod]
        stats[name] = sum(len(c[0]) for ch in m.parts.values() for c in ch) // 3
        meshes.append({'name': name, 'primitives': prims})
        nodes.append({'name': name, 'mesh': len(meshes) - 1})
    while len(blob) % 4:
        blob.append(0)
    doc = {
        'asset': {'version': '2.0', 'generator': 'tools/landmarks'},
        'scene': 0,
        'scenes': [{'nodes': list(range(len(nodes)))}],
        'nodes': nodes, 'meshes': meshes, 'accessors': accessors, 'bufferViews': views,
        'materials': [{'name': k, 'doubleSided': False} for k in materials],
        'buffers': [{'byteLength': len(blob)}],
    }
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    path.write_bytes(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(blob)) + struct.pack('<I4s', len(text), b'JSON') + text
                     + struct.pack('<I4s', len(blob), b'BIN\0') + bytes(blob))
    return stats
