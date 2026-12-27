"""Höfe an der Hauptstraße in Block 7: Lastzüge, Radlader, Tank, Betonträger, Weidegeräte, Schutt und Kleinbauten."""
import math
import random
import numpy as np
from vehicles import tyre
from yardworks import heap

DARK, GLASS, TINT = '#25282a', '#11181b', '#bcbcbc'


# Lastwagen ---------------------------------------------------------------------
def wheel(m, x, z, r=0.46, w=0.3, rim='#b9bcbb'):
    tyre(m, r, w, (x, r, z), rim=rim)
    m.solid((x, r, z), (w, r * 1.9, r * 1.7))


def side(m, outline, thick, x=0):
    """Umriss in (z, y), Dicke quer zur Fahrtrichtung"""
    m.push((x, 0, 0), (0, -90, 0)).extrude(outline, thick).pop()


class Hull:
    """Fahrzeughülle: Stirn mit runden Ecken, gerade Seiten, Dach und Rückwand. Die Profile dz und dw rücken Stirn und Seiten je Höhe ein.
    Scheiben, Grill und Leuchten sind Ausschnitte (patch) derselben Fläche, etwas davor."""

    def __init__(self, m, front, back, w, ys, dz, dw, D=0.5, bow=6.0):
        self.m, self.front, self.back, self.W, self.ys, self.dz, self.dw, self.D, self.bow = m, front, back, w / 2, ys, dz, dw, D, bow

    def at(self, f, y, off=0.0):
        """f von -1 bis 1 quer über die Stirn, bei 1 liegt die Ecke zur Seitenwand"""
        half, z = self.W - np.interp(y, self.ys, self.dw), self.front + np.interp(y, self.ys, self.dz)
        c, s = max(math.cos(f * math.pi / 2), 0.0), math.sin(f * math.pi / 2)
        return np.array([math.copysign((half + off) * abs(s) ** (2 / self.bow), s), y, z - self.D + (self.D + off) * c ** (2 / self.bow)])

    def cross(self, x):
        """Lage quer über die Stirn aus dem Anteil der halben Breite"""
        return math.copysign(math.asin(min(1.0, abs(x) ** (self.bow / 2))) * 2 / math.pi, x)

    def patch(self, x0, x1, lo, hi, off, n=1, k=1):
        n, k = max(1, n // (1, 2, 4)[self.m.q]), max(1, k // (1, 2, 4)[self.m.q])
        self.grid([self.cross(x) for x in np.linspace(x0, x1, n + 1)], np.linspace(lo, hi, k + 1), off)

    def grid(self, us, vs, off, part='kit'):
        P, N, I, e, k = [], [], [], 1e-3, len(us)
        for y in vs:
            for u in us:
                du = self.at(min(u + e, 1), y, off) - self.at(max(u - e, -1), y, off)
                dv = self.at(u, min(y + 0.02, self.ys[-1]), off) - self.at(u, max(y - 0.02, self.ys[0]), off)
                nn = np.cross(du, dv)
                P.append(self.at(u, y, off))
                N.append(nn / max(np.linalg.norm(nn), 1e-9))
        for j in range(len(vs) - 1):
            for i in range(k - 1):
                q = j * k + i
                I += [q, q + 1, q + k + 1, q, q + k + 1, q + k]
        P = np.array(P)
        self.m.add(P, N, P[:, :2], I, part)

    def shell(self, us, levels, round_top, part='car', arches=(), sill=0.0):
        """round_top: Höhe, ab der die Seiten ins Dach übergehen; arches: Radausschnitte (z, Höhe, Halbmesser) unterhalb von sill"""
        m, b, y1 = self.m, self.back, levels[-1]
        self.grid(us, levels, 0, part)
        inset = lambda y: np.interp(y, self.ys, self.dw)
        for s in (-1, 1):
            upper = [y for y in levels if y >= sill - 1e-6] if arches else levels
            P, N, I = [], [], []
            for y in upper:
                lean = min(0.95, max(0.0, (y - round_top) / max(y1 - round_top, 1e-6)))
                for z in (self.front + np.interp(y, self.ys, self.dz) - self.D, b):
                    P.append([s * (self.W - inset(y)), y, z])
                    N.append([s * (1 - lean), lean, 0])
            for j in range(len(upper) - 1):
                q = 2 * j
                f = [q, q + 1, q + 3, q, q + 3, q + 2]
                I += f if s > 0 else f[::-1]
            m.add(P, N, np.array(P)[:, [2, 1]], I, part)
            if arches:
                n, zs = (17, 9, 6)[m.q], [self.front - self.D, b]
                for z, y, r in arches:
                    zs += [z + r * math.cos(a) for a in np.linspace(0, math.pi, n)] + [z + r + 1e-3, z - r - 1e-3]
                P, I = [], []
                for z in sorted(zs, reverse=True):
                    foot = max([levels[0]] + [y + math.sqrt(max(r * r - (z - c) ** 2, 0)) for c, y, r in arches if abs(z - c) <= r])
                    P += [[s * self.W, foot, z], [s * self.W, sill, z]]
                for j in range(len(zs) - 1):
                    q = 2 * j
                    f = [q, q + 2, q + 3, q, q + 3, q + 1]
                    I += f if s > 0 else f[::-1]
                m.add(P, [[s, 0, 0]] * len(P), np.array(P)[:, [2, 1]], I, part)
        top = [self.at(u, y1) for u in us]
        top += [np.array([top[-1][0], y1, b]), np.array([top[0][0], y1, b])]
        fan = lambda n: [v for i in range(1, n - 1) for v in (0, i, i + 1)]
        m.add(top, [[0, 1, 0]] * len(top), np.array(top)[:, [0, 2]], fan(len(top)), part)
        rear = [[-self.W + inset(y), y, b] for y in levels] + [[self.W - inset(y), y, b] for y in reversed(levels)]
        m.add(rear, [[0, 0, -1]] * len(rear), np.array(rear)[:, :2], fan(len(rear)), part)


def cab(m, front, depth=1.75, w=2.36, y0=0.62, h=1.95, color=TINT, tint=1):
    """Frontlenkerkabine ohne Marke; front ist die z-Lage der Stirnseite.
    Die Hülle ist eine gebogene Fläche, Scheibe, Grill und Leuchten sind Ausschnitte derselben Fläche und folgen der Rundung."""
    b, y1, W, tall, D = front - depth, y0 + h, w / 2, h > 2.1, 0.5
    glass0, glass1 = y0 + 1.0, min(y0 + 1.8, y1 - 0.28)
    ys = [y0, y0 + 0.1, y0 + 0.9, glass1, y1 - 0.24, y1 - 0.09, y1]
    dz = [-0.05, 0, 0, -0.17, -0.2 - 0.14 * (y1 - 0.24 - glass1), -0.3 - 0.14 * (y1 - 0.24 - glass1), -0.5 - 0.14 * (y1 - 0.24 - glass1)]
    dw = [0.03, 0, 0, 0.025, 0.045, 0.085, 0.2]

    hull = Hull(m, front, b, w, ys, dz, dw, D)
    at, cross, patch = hull.at, hull.cross, hull.patch
    paint = lambda: m.mat('plain', color, 0.3, 0, tint)
    dark = lambda: m.mat('plain', '#1e2022', 0.55)
    # Hülle: Stirn mit Ecken, dahinter gerade Seiten, Dach und Rückwand
    turns = {0: 25, 1: 13, 2: 7}[m.q]
    us = np.linspace(-1, 1, turns)
    levels = [y0, y0 + 0.1, y0 + 0.9, glass1, y1 - 0.24, y1 - 0.16, y1 - 0.09, y1 - 0.035, y1] if m.q == 0 else ys
    paint()
    hull.shell(us, levels, y0 + 1.0)
    fine = 14
    # Windschutzscheibe mit schwarzem Rand, sie zieht sich um die Ecken
    m.mat('plain', '#0c0e0f', 0.3)
    patch(-0.965, 0.965, glass0 - 0.05, glass1 + 0.045, 0.004, fine, 4)
    m.mat('plain', '#1b262b', 0.05)
    patch(-0.94, 0.94, glass0, glass1, 0.008, fine, 4)
    if m.q < 2:
        # Sonnenblende, Wischer, Armaturenbrett hinter der Scheibe
        m.mat('plain', '#2a2320', 0.15)
        patch(-0.93, 0.93, glass1 - 0.02, glass1 + 0.15, 0.1, fine, 1)
        m.mat('plain', '#17191a', 0.8)
        for x in (-0.55, 0.0, 0.5):
            p, q = at(cross(x + 0.0001), glass0 - 0.02, 0.03), at(cross(x + 0.38), glass0 + 0.05, 0.022)
            m.rod(p, q, 0.009, 5).box((0.05, 0.03, 0.03), p, bevel=0.006)
            m.rod(at(cross(x + 0.12), glass0 + 0.02, 0.018), at(cross(min(x + 0.62, 0.93)), glass0 + 0.085, 0.018), 0.006, 4)
    # Grill: dunkles Feld, davor Lamellen in Wagenfarbe
    dark()
    patch(-0.72, 0.72, y0 + 0.2, y0 + 0.86, 0.006, 8, 2)
    rows = {0: 5, 1: 3, 2: 0}[m.q]
    for i in range(rows):
        y = y0 + 0.24 + (i + 0.5) * 0.58 / rows
        m.mat('plain', '#3b3f42', 0.35, 0.2)
        patch(-0.69, 0.69, y - 0.022, y + 0.02, 0.026, 8, 1)
        paint()
        patch(-0.69, 0.69, y + 0.02, y + 0.034, 0.028, 8, 1)
    m.mat('metal', '#bfc5c6', 0.25, 0.85)
    patch(-0.72, 0.72, y0 + 0.845, y0 + 0.875, 0.03, 8, 1)
    # Stoßfänger mit Leuchten, Kennzeichen und Trittkante
    low = y0 - 0.33
    m.mat('plain', '#34383b' if tint else color, 0.45)
    P, N, I = [], [], []
    ring = [at(u, y0 + 0.1, 0.045) for u in us]
    ring = [np.array([ring[0][0], 0, front - 1.0])] + ring + [np.array([ring[-1][0], 0, front - 1.0])]
    prof = [(low, -0.06), (low + 0.05, 0), (y0 + 0.06, 0), (y0 + 0.13, -0.045)]
    centre = np.array([0, 0, front - 0.6])
    for (ya, oa), (yb, ob) in zip(prof, prof[1:]):
        base = len(P)
        for y, o in ((ya, oa), (yb, ob)):
            for i, p in enumerate(ring):
                q0, q1 = ring[max(i - 1, 0)], ring[min(i + 1, len(ring) - 1)]
                t = q1 - q0
                nn = np.array([-t[2], 0, t[0]])
                nn = nn / max(np.linalg.norm(nn), 1e-9)
                if nn @ np.array([p[0], 0, p[2] - centre[2]]) < 0:
                    nn = -nn
                P.append([p[0] + nn[0] * o, y, p[2] + nn[2] * o])
                N.append([nn[0], (oa - ob) / max(yb - ya, 1e-6) * 0.7, nn[2]])
        k = len(ring)
        for i in range(k - 1):
            I += [base + i, base + i + 1, base + k + i + 1, base + i, base + k + i + 1, base + k + i]
    m.add(P, N, np.array(P)[:, :2], I)
    # Leuchten sitzen auf der Rundung des Stoßfängers
    for s in (-1, 1):
        for x0, x1, lo, hi, c, r, o in ((0.56, 0.93, y0 - 0.2, y0 - 0.0, '#16181a', 0.3, 0.05), (0.59, 0.72, y0 - 0.175, y0 - 0.03, '#dfe6e8', 0.05, 0.056), (0.74, 0.86, y0 - 0.175, y0 - 0.03, '#c9d2d5', 0.05, 0.056), (0.875, 0.92, y0 - 0.175, y0 - 0.03, '#cf6f14', 0.15, 0.056)):
            m.mat('plain', c, r)
            us3 = [cross(s * x) for x in np.linspace(x0, x1, 4 if m.q == 0 else 2)]
            pts = [at(u, y0 + 0.1, o) for u in us3]
            if s < 0:
                pts = pts[::-1]
            for p, q in zip(pts, pts[1:]):
                m.quad([[p[0], lo, p[2]], [q[0], lo, q[2]], [q[0], hi, q[2]], [p[0], hi, p[2]]])
        if m.q < 2:
            m.mat('plain', '#e3e8e8', 0.1).push((s * W * 0.68, y0 - 0.25, front + 0.047)).lathe([(0.04, 0), (0.035, 0.012), (0, 0.016)], 14, rot=(90, 0, 0)).pop()
    m.mat('plain', '#dcdcd6', 0.5).box((0.52, 0.115, 0.008), (0, y0 - 0.13, front + 0.055), bevel=0)
    for s in (-1, 1):
        x = s * (W + 0.003)
        seat, sill = front - D - 0.02, y0 + 1.0
        # Seitenfenster, Türfugen, Griff
        m.mat('plain', '#0c0e0f', 0.3)
        side(m, [(seat - 0.86, sill - 0.04), (seat + 0.06, sill - 0.14), (seat + 0.02, glass1 + 0.0), (seat - 0.86, glass1 + 0.0)], 0.012, s * (W - 0.012))
        m.mat('plain', '#1b262b', 0.05)
        side(m, [(seat - 0.82, sill), (seat + 0.02, sill - 0.09), (seat - 0.015, glass1 - 0.04), (seat - 0.82, glass1 - 0.04)], 0.012, s * (W - 0.009))
        if m.q < 2:
            m.mat('plain', '#17191a', 0.8)
            for z in (seat + 0.13, seat - 0.93):
                m.box((0.006, glass1 - y0 - 0.02, 0.011), (s * (W - 0.0), (y0 + glass1) / 2 + 0.02, z), (0, 0, s * 0.6), bevel=0)
            m.box((0.006, 0.011, 1.06), (x, y0 + 0.05, seat - 0.4), bevel=0)
            m.box((0.024, 0.035, 0.17), (x + s * 0.006, y0 + 0.8, seat - 0.78), bevel=0.007)
            m.mat('metal', '#33373a', 0.5, 0.5).rod([s * (W + 0.02), y0 + 0.55, b + 0.12], [s * (W + 0.02), y0 + 1.45, b + 0.12], 0.014, 6)
        # Spiegel an Armen: großer und kleiner in einem Gehäuse
        arm = [s * (W + 0.19), glass1 - 0.3, front - 0.12]
        dark()
        m.tube([[s * (W - 0.03), glass1 + 0.05, front - 0.36], [s * (W + 0.12), glass1 + 0.07, front - 0.17], [arm[0], glass1 + 0.0, arm[2]]], 0.014, 6)
        m.rod([s * (W - 0.03), sill + 0.05, front - 0.36], [arm[0], sill + 0.12, arm[2]], 0.012, 6)
        m.push(arm, (0, s * -14, 0))
        m.box((0.2, 0.62, 0.1), (0, 0, 0), bevel=0.035)
        m.mat('metal', '#cfd8dc', 0.04, 1).box((0.165, 0.37, 0.006), (0, 0.09, -0.05), bevel=0).box((0.165, 0.16, 0.006), (0, -0.2, -0.05), bevel=0)
        m.pop()
        # Einstieg mit Stufen, Kotflügel hinter der Tür
        m.mat('plain', '#2a2d2f', 0.6).box((0.32, y0 - 0.33, 0.5), (s * (W - 0.18), 0.33 + (y0 - 0.33) / 2, front - 0.36), bevel=0.02)
        for y in (0.36, 0.36 + (y0 - 0.36) * 0.55):
            m.mat('metal', '#8b9193', 0.45, 0.7).box((0.06, 0.03, 0.42), (s * (W - 0.005), y, front - 0.38), bevel=0.006)
    if m.q < 2:
        for i in range(5 if tall else 3):
            x = (i - (2 if tall else 1)) * (0.42 if tall else 0.8)
            m.mat('plain', '#d9891f', 0.2).box((0.09, 0.03, 0.05), (x, y1 - 0.03, front + dz[-1] + 0.09), bevel=0.01)
    if tall:
        # Windabweiser auf dem Dach bis zur Höhe des Aufliegers
        zf, zb = front + dz[-1] - 0.12, b + 0.1
        n = (10, 5, 2)[m.q]
        curve = [(zf - (zf - zb) * t, y1 - 0.01 + 0.78 * math.sin(t * math.pi / 2) ** 0.8 * min(1, (3.72 - y1) / 0.78)) for t in np.linspace(0, 1, n + 1)]
        paint()
        hw = W - 0.2
        for (za, ya), (zc, yc) in zip(curve, curve[1:]):
            m.quad([[-hw, ya, za], [hw, ya, za], [hw, yc, zc], [-hw, yc, zc]])
            for s in (-1, 1):
                q = [[s * hw, y1 - 0.02, za], [s * hw, y1 - 0.02, zc], [s * hw, yc, zc], [s * hw, ya, za]]
                m.quad(q if s > 0 else q[::-1])
        m.mat('plain', '#1e2022', 0.7).quad([[hw, y1 - 0.02, zb], [-hw, y1 - 0.02, zb], [-hw, curve[-1][1], zb], [hw, curve[-1][1], zb]])
    m.mat('plain', DARK, 0.7).box((w - 0.3, 0.1, depth - 0.1), (0, y0 - 0.03, front - depth / 2), bevel=0)
    m.solid((0, y0 + h / 2 - 0.05, front - depth / 2), (w, h + 0.1, depth))


def frame(m, z0, z1, y=0.78):
    m.mat('plain', DARK, 0.7, 0.2)
    for s in (-1, 1):
        m.box((0.09, 0.2, z1 - z0), (s * 0.42, y, (z0 + z1) / 2), bevel=0.01)
    for i in range(4):
        m.box((0.84, 0.1, 0.08), (0, y, z0 + 0.1 + i * (z1 - z0 - 0.2) / 3), bevel=0)
    for s in (-1, 1):
        m.mat('plain', '#8f1512', 0.25).box((0.32, 0.11, 0.04), (s * 0.85, y - 0.05, z0 - 0.01), bevel=0.01)
    m.mat('plain', DARK, 0.7, 0.2).box((2.1, 0.13, 0.05), (0, y - 0.05, z0 + 0.03), bevel=0.01)


def flatbed(m, z0, z1, w=2.44, y=0.98, wall=0.42, color=TINT, tint=1, posts=True):
    """Leere Pritsche mit niedrigen Bordwänden und Holzboden"""
    l, c = z1 - z0, (z0 + z1) / 2
    m.mat('plain', '#4a4f50', 0.7, 0.2).box((w - 0.06, 0.1, l - 0.02), (0, y, c), bevel=0.008)
    n = (7, 1, 1)[m.q]
    for i in range(n):
        m.mat('wood', ('#8d857a', '#7d766c', '#968d80')[i % 3], 0.9).box(((w - 0.1) / n - 0.008, 0.03, l - 0.08), (-(w - 0.1) / 2 + (i + 0.5) * (w - 0.1) / n, y + 0.065, c), bevel=0, grain=2)
    m.mat('metal', color, 0.5, 0.05, tint)
    parts = max(1, round(l / 2.6))
    for s in (-1, 1):
        for i in range(parts):
            m.box((0.035, wall, l / parts - 0.09), (s * (w / 2 - 0.02), y + 0.05 + wall / 2, z0 + (i + 0.5) * l / parts), bevel=0.006)
        m.box((w - 0.1, wall, 0.035), (0, y + 0.05 + wall / 2, c + s * (l / 2 - 0.02)), bevel=0.006)
        if m.q == 0:
            for i in range(parts):
                for k in (0.33, 0.66):
                    m.box((0.02, 0.035, l / parts - 0.12), (s * (w / 2 + 0.004), y + 0.05 + wall * k, z0 + (i + 0.5) * l / parts), bevel=0.004)
    if posts:
        m.mat('plain', '#43494a', 0.6, 0.2)
        for s in (-1, 1):
            for i in range(parts + 1):
                m.box((0.06, wall + 0.14, 0.07), (s * (w / 2 - 0.02), y + 0.03 + wall / 2, z0 + 0.03 + i * (l - 0.06) / parts), bevel=0.01)
    for s in (-1, 1):
        m.solid((s * (w / 2 - 0.02), y + wall / 2, c), (0.09, wall + 0.12, l)).solid((0, y + wall / 2, c + s * (l / 2 - 0.02)), (w, wall + 0.12, 0.09))
    m.solid((0, y, c), (w, 0.18, l))


def lorry(m, l=8.9):
    """Dreiachsiger Pritschenwagen für Lastzüge, die Fläche leer"""
    f, r = l / 2, -l / 2
    frame(m, r, f - 0.3)
    cab(m, f)
    flatbed(m, r, f - 1.95)
    for s in (-1, 1):
        for z in (f - 1.15, r + 1.35, r + 2.4):
            wheel(m, s * 1.02, z)
        m.mat('metal', '#8f9698', 0.4, 0.7)
        m.push((s * 0.86, 0.66, 0.9), (90, 0, 0)).cyl(0.26, 0.95, seg=18, bevel=0.02).pop()
        m.mat('plain', '#2f3436', 0.7).box((0.05, 0.05, 2.2), (s * 1.16, 0.62, 0.3), bevel=0).box((0.05, 0.05, 2.2), (s * 1.16, 0.8, 0.3), bevel=0)
        for z in (-0.6, 0.3, 1.2):
            m.box((0.05, 0.42, 0.06), (s * 1.13, 0.77, z), bevel=0)


def lorry_trailer(m, l=6.9, bar=1.25):
    """Anhänger dazu: zwei Achsen, Drehschemel, Deichsel nach vorn"""
    f = (l + bar) / 2 - bar
    r = f - l
    frame(m, r, f)
    flatbed(m, r, f)
    for s in (-1, 1):
        for z in (f - 1.1, r + 1.4):
            wheel(m, s * 1.02, z)
        m.mat('plain', DARK, 0.6, 0.2).rod([s * 0.42, 0.62, f - 0.3], [0, 0.56, f + bar - 0.1], 0.045, 8)
    m.push((0, 0.54, f + bar - 0.08)).cyl(0.09, 0.05, seg=14).pop()
    m.solid((0, 0.58, f + bar / 2), (0.3, 0.12, bar))


def light_truck(m, l=5.9, box=0):
    """Kleinlaster: weiße Kabine, einfärbbarer Aufbau als Pritsche oder Koffer"""
    f, r = l / 2, -l / 2
    frame(m, r, f - 0.3, 0.62)
    cab(m, f, 1.6, 2.0, 0.5, 1.72, '#dfe0db', 0)
    if box:
        w, a, b = 2.25, f - 1.7, r
        m.mat('metal', TINT, 0.45, 0.05, 1).box((w, box, a - b), (0, 0.8 + box / 2, (a + b) / 2), bevel=0.02)
        m.mat('metal', '#a5abac', 0.4, 0.7)
        for s in (-1, 1):
            for z in (a, b):
                m.box((0.07, box + 0.01, 0.05), (s * (w / 2 - 0.03), 0.8 + box / 2, z), bevel=0.008)
            for y in (0.83, 0.78 + box):
                m.box((0.02, 0.07, a - b), (s * w / 2, y, (a + b) / 2), bevel=0.004)
        for x in (-0.3, 0.3):
            m.rod([x, 0.9, b - 0.03], [x, 0.7 + box, b - 0.03], 0.013, 6)
        m.solid((0, 0.8 + box / 2, (a + b) / 2), (w, box, a - b))
    else:
        flatbed(m, r, f - 1.72, 2.1, 0.8, 0.36, posts=False)
    for s in (-1, 1):
        for z in (f - 0.95, r + 1.05):
            wheel(m, s * 0.86, z, 0.36, 0.24)


def loader(m):
    """Radlader, einfärbbar: Knickgelenk, Kabine, die Schaufel ruht vorn (+z) auf dem Boden"""
    for s in (-1, 1):
        for z in (-1.25, 1.0):
            tyre(m, 0.62, 0.44, (s * 0.8, 0.62, z), True, '#d8d3c0')
            m.solid((s * 0.8, 0.62, z), (0.44, 1.16, 1.05))
    m.mat('plain', DARK, 0.7).box((0.8, 0.42, 3.1), (0, 0.72, -0.15), bevel=0.04).cyl(0.2, 0.7, (0, 0.55, -0.1), seg=16)
    m.mat('plain', TINT, 0.45, 0, 1)
    m.loft([(0.82, 0.58, 0.66, 0.14), (1.42, 0.58, 0.68, 0.18), (1.56, 0.5, 0.58, 0.2)], (0, 0, -1.72))
    side(m, [(0.35, 0.6), (1.35, 0.6), (1.45, 0.95), (1.0, 1.35), (0.55, 1.3)], 0.72)
    for s in (-1, 1):
        for z in (-1.25, 1.0):
            for k in range(5):
                a = math.pi * (0.22 + 0.14 * k)
                m.box((0.5, 0.025, 0.36), (s * 0.8, 0.62 + 0.74 * math.sin(a), z + 0.74 * math.cos(a)), (90 - math.degrees(a), 0, 0), bevel=0)
    m.mat('plain', DARK, 0.7)
    for i in range(6):
        m.box((0.7, 0.03, 0.012), (0, 0.92 + i * 0.08, -2.4), bevel=0.002)
    x, z0, z1, y0, y1 = 0.6, -1.02, 0.24, 1.0, 2.5
    m.mat('plain', '#2b2f31', 0.55)
    for s in (-1, 1):
        for z in (z0, z1):
            m.rod([s * x, y0, z], [s * (x - 0.04), y1, z - 0.06], 0.035, 8).solid((s * x, (y0 + y1) / 2, z), (0.09, y1 - y0, 0.09))
        m.box((0.05, 0.4, z1 - z0), (s * x, y0 + 0.2, (z0 + z1) / 2), bevel=0.01)
        m.mat('plain', '#aebdc0', 0.08, 0, 0.35).quad([[s * x, y0 + 0.42, z0 + 0.04], [s * x, y0 + 0.42, z1 - 0.04], [s * (x - 0.04), y1 - 0.03, z1 - 0.1], [s * (x - 0.04), y1 - 0.03, z0 - 0.02]], None, 'veil').mat('plain', '#2b2f31', 0.55)
    m.box((2 * x, 0.35, 0.05), (0, y0 + 0.18, z1), bevel=0.01).box((0.46, 0.12, 0.46), (0, 1.35, -0.55), bevel=0.04).box((0.46, 0.55, 0.12), (0, 1.62, -0.8), (-8, 0, 0), bevel=0.04)
    m.mat('plain', '#e4e2d8', 0.5).loft([(y1, 0.68, 0.76, 0.1), (y1 + 0.08, 0.68, 0.76, 0.12), (y1 + 0.13, 0.6, 0.68, 0.14)], (0, 0, -0.42))
    m.mat('plain', '#d9772b', 0.4).cyl(0.06, 0.12, (0.4, y1 + 0.12, -0.8), seg=12)
    p, q = np.array([1.35, 0.9]), np.array([0.5, 2.3])
    for s in (-1, 1):
        m.mat('plain', TINT, 0.5, 0, 1).box((0.1, 0.22, math.hypot(*(q - p)) + 0.1), (s * 0.42, *((p + q) / 2)), (math.degrees(math.atan2(-(q - p)[0], (q - p)[1])), 0, 0), bevel=0.02)
    m.mat('metal', '#c9cdce', 0.2, 1).rod([0, 1.2, 1.0], [0, 0.72, 2.15], 0.035, 8).mat('plain', DARK, 0.5).rod([0, 1.25, 0.9], [0, 0.98, 1.55], 0.055, 10)
    m.mat('metal', '#77705f', 0.7, 0.5)
    arc = [(0.9, 2.42), (0.55, 2.28), (0.15, 2.32), (0.02, 2.55), (0.02, 3.05)]
    for (y, z), (yy, zz) in zip(arc, arc[1:]):
        m.box((2.0, 0.035, math.hypot(yy - y, zz - z) + 0.03), (0, (y + yy) / 2, (z + zz) / 2), (math.degrees(math.atan2(-(yy - y), zz - z)), 0, 0), bevel=0.004)
    for s in (-1, 1):
        side(m, [(2.55, 0.02), (3.05, 0.02), (2.42, 0.9), (2.28, 0.55), (2.32, 0.15)], 0.03, s * 0.99)
    m.solid((0, 1.1, -1.72), (1.16, 0.95, 1.36)).solid((0, 0.8, 0.3), (0.8, 0.8, 2.2)).solid((0, 2.57, -0.42), (1.36, 0.14, 1.52)).solid((0, 0.45, 2.33), (2.0, 0.9, 0.16)).solid((0, 0.05, 2.7), (2.0, 0.12, 0.7)).solid((0, 1.6, -0.55), (0.6, 0.6, 0.6))


def hay_wagon(m, l=5.0, w=2.15, bar=1.5):
    """Alter Holzwagen: Bretterboden auf zwei Achsen, Rungen, Deichsel nach vorn"""
    f = (l + bar) / 2 - bar
    c = f - l / 2
    for i in range((9, 3, 1)[m.q]):
        n = (9, 3, 1)[m.q]
        m.mat('wood', ('#9a8a72', '#857560', '#a89a82')[i % 3], 0.95).box((w / n - 0.012, 0.045, l + (i * 7 % 3) * 0.03), (-w / 2 + (i + 0.5) * w / n, 0.98, c), bevel=0.004, grain=2)
    m.mat('wood', '#6f604e', 0.95)
    for s in (-1, 1):
        m.box((0.12, 0.16, l), (s * 0.5, 0.87, c), bevel=0.01)
        m.box((0.06, 0.2, l), (s * (w / 2 + 0.02), 1.02, c), bevel=0.01)
        for z in (f - 0.1, c, f - l + 0.1):
            m.box((0.07, 0.75, 0.07), (s * (w / 2 + 0.02), 1.25, z), bevel=0.01)
        for z in (f - 0.75, f - l + 0.85):
            wheel(m, s * 0.86, z, 0.38, 0.2, '#8a3b2c')
    m.mat('metal', '#5b5148', 0.8, 0.4)
    for z in (f - 0.75, f - l + 0.85):
        m.rod([-0.86, 0.38, z], [0.86, 0.38, z], 0.045, 8).box((0.9, 0.36, 0.1), (0, 0.62, z), bevel=0.01)
    for s in (-1, 1):
        m.rod([s * 0.35, 0.5, f - 0.6], [0, 0.42, f + bar - 0.05], 0.035, 7)
    m.solid((0, 0.9, c), (w, 0.24, l), climb=True).solid((0, 0.45, f + bar / 2), (0.2, 0.12, bar))


# Hofgerät ----------------------------------------------------------------------
def steel_tank(m, l=5.4, r=1.0):
    """Liegender Stahltank auf zwei Sätteln, Domdeckel oben"""
    n = 9
    dish = [(r * math.sin(math.pi / 2 * i / n), -0.36 * math.cos(math.pi / 2 * i / n)) for i in range(n + 1)]
    body = l - 0.72
    m.mat('metal', TINT, 0.5, 0.1, 1).push((0, r + 0.28, -body / 2), (90, 0, 0)).lathe(dish + [(r, body)] + [(a, body - b) for a, b in dish[::-1]], 40, crease=30).pop()
    for z in (-body / 2, -body / 6, body / 6, body / 2):
        m.push((0, r + 0.28, z - 0.03), (90, 0, 0)).lathe([(r, 0), (r + 0.012, 0.005), (r + 0.012, 0.055), (r, 0.06)], 40).pop()
    m.cyl(0.28, 0.22, (0, 2 * r + 0.22, 0.6), seg=22).cyl(0.33, 0.03, (0, 2 * r + 0.44, 0.6), seg=22)
    m.mat('metal', '#7b6a58', 0.8, 0.4).cyl(0.05, 0.4, (0, 2 * r + 0.24, -1.0), seg=10)
    m.mat('concrete', '#a9a59a', 0.95)
    for z in (-1.5, 1.5):
        m.box((1.7, 0.75, 0.3), (0, 0.375, z), bevel=0.015).solid((0, 0.4, z), (1.7, 0.8, 0.3))
    m.solid((0, r + 0.28, 0), (r * 1.95, r * 1.45, l * 0.96)).solid((0, r + 0.28, 0), (r * 1.3, r * 1.95, l * 0.94))


def beams(m, l=6.0):
    """Stapel weißer Betonträger, zwei Lagen auf Kanthölzern"""
    m.mat('wood', '#8a7355', 0.95)
    for y in (0.05, 0.47):
        for z in (-l / 2 + 0.8, 0, l / 2 - 0.8):
            m.box((1.25, 0.09, 0.1), (0, y, z), bevel=0.006)
    R = random.Random(3)
    for lay, y in enumerate((0.265, 0.685)):
        for i in range(3):
            m.mat('concrete', ('#dcdad2', '#e4e2db', '#d2d0c7')[(i + lay) % 3], 0.9)
            x, z = (i - 1) * 0.41, R.uniform(-0.08, 0.08)
            for yy, h, w in ((-0.12, 0.09, 0.34), (0, 0.17, 0.14), (0.12, 0.09, 0.34)):
                m.box((w, h, l - 0.2), (x, y + yy, z), bevel=0.012)
    m.solid((0, 0.43, 0), (1.2, 0.86, l - 0.1), climb=True)


def long_trough(m, l=4.6):
    """Langer Futtertrog aus Brettern auf Böcken"""
    m.mat('wood', '#8b7a63', 0.95)
    for s in (-1, 1):
        for k, y in enumerate((0.42, 0.58)):
            m.mat('wood', ('#8b7a63', '#9b8a72')[k], 0.95).box((l, 0.15, 0.03), (0, y, s * (0.3 + k * 0.05)), (s * 16, 0, 0), bevel=0.006)
        m.box((0.03, 0.34, 0.72), (s * (l / 2 - 0.01), 0.5, 0), bevel=0.006)
    m.box((l, 0.03, 0.58), (0, 0.35, 0), bevel=0.004).mat('soil', '#a98f58', 1).box((l - 0.1, 0.06, 0.6), (0, 0.42, 0), bevel=0)
    m.mat('wood', '#6e5f4c', 0.95)
    for x in (-l / 2 + 0.4, 0, l / 2 - 0.4):
        for s in (-1, 1):
            m.box((0.09, 0.5, 0.09), (x, 0.24, s * 0.34), (s * -14, 0, 0), bevel=0.008)
    m.solid((0, 0.46, 0), (l, 0.4, 0.75)).solid((0, 0.15, 0), (l - 0.6, 0.3, 0.7))


def feed_ring(m, r=0.95, h=0.95):
    """Futterring aus verzinktem Rohr mit Heu"""
    pts = lambda y: [[r * math.sin(a), y, r * math.cos(a)] for a in np.linspace(0, 2 * math.pi, 33)[:-1]]
    m.mat('metal', '#9aa1a2', 0.45, 0.8)
    for y in (0.05, 0.5, h):
        m.tube(pts(y), 0.022, 8, closed=True)
    for i in range(14):
        a = 2 * math.pi * i / 14
        m.rod([r * math.sin(a), 0.03, r * math.cos(a)], [r * math.sin(a + 0.12), h, r * math.cos(a + 0.12)], 0.014, 6)
    m.mat('soil', '#b0945a', 1).lathe([(r * 0.86, 0.02), (r * 0.8, 0.3), (r * 0.5, 0.52), (0, 0.6)], 18, crease=80)
    m.solid((0, 0.3, 0), (1.3, 0.6, 1.3))
    for i in range(8):
        a = 2 * math.pi * i / 8
        m.solid((r * math.sin(a), h / 2, r * math.cos(a)), (0.74, h, 0.06), ry=math.degrees(a))


def bath(m, l=1.7, w=0.75, h=0.58):
    """Alte Badewanne als Viehtränke, mit Wasser gefüllt"""
    k = [(0.12, l / 2 - 0.2, w / 2 - 0.14, 0.16), (0.2, l / 2 - 0.1, w / 2 - 0.07, 0.2), (h - 0.05, l / 2 - 0.03, w / 2 - 0.03, 0.26), (h - 0.03, l / 2, w / 2, 0.28), (h, l / 2, w / 2, 0.28)]
    m.mat('plain', '#dfe0da', 0.25).loft(k, caps=(True, False))
    m.loft([(h, l / 2 - 0.045, w / 2 - 0.045, 0.24), (h + 0.001, l / 2, w / 2, 0.28)], caps=(False, False))
    m.mat('plain', '#4d6060', 0.06).loft([(h - 0.09, l / 2 - 0.05, w / 2 - 0.05, 0.24), (h - 0.085, l / 2 - 0.05, w / 2 - 0.05, 0.24)])
    m.mat('plain', '#dfe0da', 0.25).loft([(h, l / 2 - 0.045, w / 2 - 0.045, 0.24), (h - 0.09, l / 2 - 0.05, w / 2 - 0.05, 0.24)], caps=(False, False))
    m.mat('metal', '#6f6a62', 0.7, 0.5)
    for x in (-l / 2 + 0.35, l / 2 - 0.35):
        for z in (-0.18, 0.18):
            m.box((0.06, 0.16, 0.06), (x, 0.08, z), bevel=0.01)
    m.solid((0, h / 2, 0), (l - 0.05, h, w - 0.03), climb=True)


def harrow(m, w=2.9):
    """Alte Scheibenegge: Rahmen und Scheiben mit Rost, Deichsel nach vorn"""
    m.mat('metal', '#7a4a30', 0.85, 0.35)
    for z in (-0.75, 0.55):
        m.box((w, 0.09, 0.09), (0, 0.72, z), bevel=0.01)
    for x in (-w / 2 + 0.1, 0, w / 2 - 0.1):
        m.box((0.08, 0.08, 1.4), (x, 0.72, -0.1), bevel=0.01)
    for s in (-1, 1):
        m.rod([s * 0.5, 0.72, 0.55], [0, 0.55, 1.7], 0.035, 8)
    for z, tilt in ((-0.65, 12), (0.45, -12)):
        m.push((0, 0.29, z), (0, tilt, 0)).mat('metal', '#5c4334', 0.8, 0.4).rod([-w / 2 + 0.1, 0, 0], [w / 2 - 0.1, 0, 0], 0.03, 8)
        n = (11, 9, 5)[m.q]
        for i in range(n):
            x = -w / 2 + 0.15 + i * (w - 0.3) / (n - 1)
            m.mat('metal', ('#6d4028', '#80513a', '#5e4a3e')[i % 3], 0.8, 0.4).push((x, 0, 0), (0, 0, 90)).lathe([(0, -0.03), (0.16, -0.015), (0.28, 0.03), (0.16, 0.0), (0, -0.012)], 20, crease=60).pop()
        for x in (-w / 2 + 0.3, w / 2 - 0.3):
            m.rod([x, 0, 0], [x, 0.43, 0], 0.03, 7)
        m.solid((0, 0, 0), (w - 0.2, 0.56, 0.5)).pop()
    m.solid((0, 0.72, -0.1), (w, 0.1, 1.4)).solid((0, 0.62, 1.1), (0.4, 0.12, 1.1))


def rubble(m, seed=4, base='#a9a498'):
    """Haufen aus Betonbruch, Balken und Ziegeln"""
    heap(m, 6.2, 5.2, 1.25, 'soil', base, seed, flat=0.75, drape=0)
    R = random.Random(seed)
    for i in range((46, 24, 9)[m.q]):
        a, d = R.uniform(0, 2 * math.pi), math.sqrt(R.random()) * 0.8
        x, z = 2.6 * d * math.cos(a), 2.1 * d * math.sin(a)
        y = 1.08 * (1 - d) ** 0.75 + 0.03
        rot = (R.uniform(-28, 28), R.uniform(0, 180), R.uniform(-28, 28))
        k = R.random()
        if k < 0.62:
            m.mat('concrete', R.choice(('#b9b5aa', '#a5a197', '#c9c5b9')), 0.95).box((R.uniform(0.3, 0.95), R.uniform(0.08, 0.2), R.uniform(0.25, 0.6)), (x, y, z), rot, bevel=0.02)
        elif k < 0.82:
            m.mat('brick', R.choice(('#a5583f', '#8f4a37')), 0.95).box((0.3, 0.14, 0.24), (x, y, z), rot, bevel=0.01)
        else:
            m.mat('wood', R.choice(('#8d785c', '#6f604e')), 0.95).box((R.uniform(1.0, 2.0), 0.07, 0.13), (x, y + 0.05, z), rot, bevel=0.006)


def block(m, l=1.6, w=0.8, h=0.6):
    """Betonblock mit Noppen, wie er auf Höfen als Mauer und Absperrung dient"""
    m.mat('concrete', '#c4c0b4', 0.95).box((l, h, w), (0, h / 2, 0), bevel=0.025)
    for x in (-l / 4, l / 4):
        m.box((0.26, 0.09, 0.26), (x, h + 0.045, 0), bevel=0.03)
    m.solid((0, h / 2, 0), (l, h, w), climb=True)


def big_box(m, w=1.8, h=0.85, d=0.95):
    """Großer Kunststoffkasten mit Rand und Deckel, einfärbbar"""
    m.mat('plain', TINT, 0.6, 0, 1).loft([(0.08, w / 2 - 0.06, d / 2 - 0.06, 0.06), (h - 0.08, w / 2 - 0.02, d / 2 - 0.02, 0.06)])
    m.box((w + 0.04, 0.06, d + 0.04), (0, h - 0.05, 0), bevel=0.015).box((w - 0.02, 0.05, d - 0.02), (0, h, 0), bevel=0.02)
    if m.q == 0:
        for i in range(5):
            for s in (-1, 1):
                m.box((0.05, h - 0.2, 0.03), (-w / 2 + (i + 0.5) * w / 5, h / 2, s * (d / 2 - 0.03)), bevel=0.01)
    m.mat('plain', DARK, 0.8)
    for x in (-w / 2 + 0.2, w / 2 - 0.2):
        m.box((0.12, 0.1, d - 0.1), (x, 0.05, 0), bevel=0.01)
    m.solid((0, h / 2, 0), (w, h, d), climb=True)


# Garten und Straße --------------------------------------------------------------
def metal_shed(m, w=2.8, d=2.2, h=1.95):
    """Gerätehaus aus Blech mit flachem Pultdach, einfärbbar, Doppeltür vorn"""
    m.mat('concrete', '#a8a59b', 0.95).box((w + 0.1, 0.08, d + 0.1), (0, 0.03, 0), bevel=0.01)
    m.mat('metal', TINT, 0.5, 0.15, 1).box((w, h, d), (0, h / 2 + 0.05, 0), bevel=0.01)
    if m.q == 0:
        for s in (-1, 1):
            for i in range(12):
                m.box((0.05, h - 0.1, 0.014), (-w / 2 + (i + 0.5) * w / 12, h / 2 + 0.05, -d / 2), bevel=0.004)
            for i in range(9):
                m.box((0.014, h - 0.1, 0.05), (s * w / 2, h / 2 + 0.05, -d / 2 + (i + 0.5) * d / 9), bevel=0.004)
    m.mat('metal', '#585e60', 0.5, 0.3).box((w + 0.24, 0.07, d + 0.26), (0, h + 0.12, 0), (3, 0, 0), bevel=0.01)
    m.mat('metal', '#d9dad6', 0.5, 0.15)
    for s in (-1, 1):
        m.box((0.74, h - 0.22, 0.03), (s * 0.38, h / 2 + 0.04, d / 2 + 0.01), bevel=0.006)
    m.mat('metal', '#3f4547', 0.4, 0.6).box((0.03, 0.18, 0.05), (0.06, 1.0, d / 2 + 0.04), bevel=0.006)
    m.solid((0, h / 2 + 0.08, 0), (w + 0.05, h + 0.18, d + 0.05))


def louvre(m, w=6.0, d=2.6, h=2.45):
    """Weiße Lamellenpergola aus Aluminium auf vier Pfosten"""
    m.mat('metal', '#e6e7e3', 0.4, 0.05)
    for x in (-w / 2 + 0.07, w / 2 - 0.07):
        for z in (-d / 2 + 0.07, d / 2 - 0.07):
            m.box((0.13, h, 0.13), (x, h / 2, z), bevel=0.01).solid((x, h / 2, z), (0.13, h, 0.13))
        m.box((0.1, 0.2, d), (x, h - 0.1, 0), bevel=0.01)
    for z in (-d / 2 + 0.05, d / 2 - 0.05):
        m.box((w, 0.2, 0.1), (0, h - 0.1, z), bevel=0.01)
    n = (20, 20, 10)[m.q]
    for i in range(n):
        m.box((0.2 * 20 / n, 0.022, d - 0.2), (-w / 2 + 0.25 + i * (w - 0.5) / (n - 1), h - 0.08, 0), (0, 0, 24), bevel=0.004)
    m.solid((0, h - 0.1, 0), (w, 0.2, d))


def beach_chair(m):
    """Strandkorb aus hellem Geflecht mit gestreiftem Polster"""
    w, d = 1.22, 0.85
    m.mat('wood', '#cbbd9d', 0.85)
    m.box((w, 0.4, d), (0, 0.24, 0.02), bevel=0.02)
    for s in (-1, 1):
        side(m, [(-0.42, 0.4), (0.38, 0.4), (0.36, 0.72), (0.3, 1.52), (-0.2, 1.6), (-0.46, 1.45)], 0.05, s * (w / 2 - 0.025))
        m.box((0.1, 0.04, 0.5), (s * (w / 2 - 0.06), 0.74, 0.12), bevel=0.01)
    m.box((w - 0.1, 1.12, 0.05), (0, 1.0, -0.4), (-5, 0, 0), bevel=0.01).box((w, 0.05, 0.62), (0, 1.57, 0.02), (6, 0, 0), bevel=0.02)
    for i in range(6):
        m.mat('fabric', ('#ece8dc', '#5d86ab')[i % 2], 0.95)
        x = -0.46 + i * 0.184
        m.box((0.182, 0.1, 0.56), (x, 0.49, 0.06), bevel=0.02).box((0.182, 0.66, 0.08), (x, 0.88, -0.3), (-10, 0, 0), bevel=0.02)
    m.solid((0, 0.27, 0.02), (w, 0.54, d), climb=True).solid((0, 1.05, -0.38), (w, 1.1, 0.12)).solid((0, 1.58, 0), (w, 0.08, 0.7))
    for s in (-1, 1):
        m.solid((s * (w / 2 - 0.03), 0.95, -0.05), (0.08, 1.1, 0.72))


def signal(m, h=3.3):
    """Fußgängerampel: Mast mit Signal für die Fahrbahn (+z) und für Fußgänger (+x), Taster"""
    m.mat('metal', '#8d9496', 0.45, 0.6).cyl(0.057, h, seg=16).cyl(0.1, 0.03, seg=16)
    def head(at, ry, lamps):
        m.push(at, (0, ry, 0))
        k = len(lamps) * 0.29
        m.mat('plain', '#2a2e2f', 0.55).box((0.3, k, 0.2), (0, 0, 0.18), bevel=0.02).box((0.05, 0.05, 0.12), (0, 0, 0.05), bevel=0.005)
        for i, c in enumerate(lamps):
            y = k / 2 - 0.145 - i * 0.29
            m.mat('plain', c, 0.25).cyl(0.1, 0.012, (0, y, 0.28), (90, 0, 0), 18)
            m.mat('plain', '#1d2021', 0.6).push((0, y, 0.28), (90, 0, 0)).lathe([(0.112, 0), (0.112, 0.15), (0.104, 0.15), (0.104, 0)], 18, arc=360).pop()
        m.pop()
    head((0, h - 0.42, 0), 0, ('#5a1512', '#5e4513', '#2fae5a'))
    head((0, 2.25, 0), 90, ('#d2281e', '#123a22'))
    m.mat('plain', '#e2c02a', 0.5).box((0.1, 0.2, 0.09), (0.0, 1.05, 0.09), bevel=0.012).mat('plain', '#26292a', 0.4).cyl(0.025, 0.012, (0, 1.05, 0.135), (90, 0, 0), 12)
    m.solid((0, h / 2, 0), (0.13, h, 0.13))


MODELS = {
    'pritschenlaster': lorry, 'pritschenhaenger': lorry_trailer, 'kleinlaster': light_truck, 'kofferlaster': lambda m: light_truck(m, 7.0, 2.1),
    'radlader': loader, 'holzwagen': hay_wagon, 'stahltank': steel_tank, 'betontraeger': beams, 'futtertrog': long_trough, 'futterring': feed_ring, 'badewanne': bath,
    'scheibenegge': harrow, 'bauschutt': rubble, 'betonblock': block, 'grosskasten': big_box, 'geraetehaus': metal_shed, 'pergola-lamelle': louvre,
    'strandkorb': beach_chair, 'fussgaengerampel': signal,
}
