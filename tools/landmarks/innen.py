"""Begehbare Räume: Wände mit gemaltem Licht und Muster, Dielen, Fenster und Türen von innen, Möbel aus alten Bauernstuben.

Räume sind Rechtecke (x0, x1, vorn, hinten) mit vorn > hinten in z. Von innen gesehen laufen die Wände
'v' (vorn), 'h' (hinten), 'l' (x0) und 'r' (x1) jeweils von links nach rechts, u beginnt links.
"""
from contextlib import contextmanager
from dataclasses import dataclass, field

import numpy as np
from shapely.geometry import Polygon, box as rect
from shapely.ops import unary_union

from bau import Model, polygons, ring, srgb, triangulate

WEISS = '#e9e7e0'


@dataclass
class Raum:
    x0: float
    x1: float
    vorn: float
    hinten: float
    boden: float
    decke: float
    farbe: str
    muster: object = None                    # Funktion(m, Länge, Höhe, freie Fläche)
    decke_farbe: str = '#eceae4'
    wolken: float = 0.12                     # wie fleckig die Farbe ist
    fenster: dict = field(default_factory=dict)   # Wand -> [(Mitte u, unten, Breite, Höhe)]
    tueren: dict = field(default_factory=dict)    # Wand -> [(Mitte u, Breite, Höhe)]
    saat: int = 1

    def wand(self, w):
        """Endpunkte (x, z) von links nach rechts, von innen gesehen"""
        a, b, v, h = self.x0, self.x1, self.vorn, self.hinten
        return {'v': ((b, v), (a, v)), 'h': ((a, h), (b, h)), 'l': ((a, v), (a, h)), 'r': ((b, h), (b, v))}[w]


def rauschen(saat):
    """weiches Rauschen über x, y aus wenigen Wellen"""
    r = np.random.default_rng(saat)
    k = r.normal(0, 1, (7, 2)) * np.array([0.8, 1.3, 1.9, 2.6, 4.0, 5.5, 8.0])[:, None]
    ph, a = r.uniform(0, 6.3, 7), np.array([1, 0.9, 0.8, 0.7, 0.5, 0.4, 0.3])
    return lambda P: (np.sin(np.asarray(P) @ k.T + ph) * a).sum(-1) / 2.6


def flaeche(m: Model, mat, form, z, farbe, saat=1, zelle=0.25, wolken=0.12, licht=None, normale=(0, 0, 1)):
    """Ebene Fläche aus kleinen Zellen, jede Ecke trägt eigene Farbe: Flecken, dunklere Ecken"""
    if not m.visible:
        m.plate(mat, form, z, z, farbe, sides=False)
        return
    zelle = zelle if m.full else 0.8
    x0, y0, x1, y1 = form.bounds
    nx, ny = max(1, round((x1 - x0) / zelle)), max(1, round((y1 - y0) / zelle))
    X, Y = np.linspace(x0, x1, nx + 1), np.linspace(y0, y1, ny + 1)
    P = []
    for i in range(nx):
        for j in range(ny):
            for q in polygons(rect(X[i], Y[j], X[i + 1], Y[j + 1]).intersection(form)):
                if q.area > 1e-5:
                    pts, idx = triangulate(q)
                    P.append(pts[idx].reshape(-1, 2))
    P = np.concatenate(P)
    t = 1 + wolken * rauschen(saat)(P)
    t = t * (licht(P) if licht else 1)
    m.tris(mat, np.c_[P, np.full(len(P), z)], normale, P, srgb(farbe) * t[:, None])


def ecken_dunkel(L, H, unten=0.0):
    """Licht sammelt sich in der Wandmitte, an Kanten zu Nachbarwänden und Decke wird es dunkler"""
    def licht(P):
        d = np.minimum(np.minimum(P[:, 0], L - P[:, 0]), np.minimum(P[:, 1] - unten, H - P[:, 1]) * 1.4)
        return 0.72 + 0.28 * (1 - np.exp(-np.clip(d, 0, None) / 0.32))
    return licht


def raum(m: Model, r: Raum, boden='dielen', boden_farbe='#6b4a3c', leiste='#4a3227', gardine=True, tiefe=0.3, rahmen='#ecebe4', decke=True):
    """Wände, Boden und Decke eines Raums. boden: 'dielen', 'ziegel' oder 'keiner'"""
    H = r.decke
    for k, w in enumerate('vhlr'):
        a, b = r.wand(w)
        with m.facing(a, b) as L:
            fe = [rect(u - br / 2, y, u + br / 2, y + h) for u, y, br, h in r.fenster.get(w, ())]
            tu = [rect(u - br / 2, r.boden - 0.05, u + br / 2, r.boden + h) for u, br, h in r.tueren.get(w, ())]
            frei = rect(0, r.boden, L, H).difference(unary_union(fe + tu)) if m.visible else rect(0, r.boden, L, H).difference(unary_union(tu))
            flaeche(m, 'putzglatt', frei, 0, r.farbe, r.saat * 10 + k, wolken=r.wolken, licht=ecken_dunkel(L, H, r.boden))
            if not m.visible:
                continue
            if r.muster and m.full:
                r.muster(m, L, H, frei)
            if leiste:
                for q in polygons(rect(0.02, r.boden, L - 0.02, r.boden + 0.13).difference(unary_union([t.buffer(0.09) for t in tu]))):
                    x0, y0, x1, y1 = q.bounds
                    m.box('holz', (x0, y0, 0), (x1, y1, 0.02), leiste, bevel=0.006, skip='z-y-')
            for i, f in enumerate(fe):
                fenster_innen(m, f, tiefe, rahmen, gardine and r.saat * 100 + k * 10 + i + 1)
    B, T = r.x1 - r.x0, r.vorn - r.hinten
    # Decke von unten, Boden von oben
    with m.at((r.x0, H, r.hinten), axes=((1, 0, 0), (0, 0, 1), (0, -1, 0))):
        if m.visible and decke:
            # Normale zum Fenster statt nach unten: Eine Decke bekommt ihr Licht vom Boden zurück. Das rechnet das Spiel nicht,
            # ohne diesen Kniff wäre sie fast schwarz
            zum_fenster = {'v': (0, 1, 0), 'h': (0, -1, 0), 'l': (-1, 0, 0), 'r': (1, 0, 0)}[next(iter(r.fenster), 'l')]
            flaeche(m, 'putzglatt', rect(0, 0, B, T), 0, r.decke_farbe, r.saat + 5, wolken=0.04, licht=ecken_dunkel(B, T), normale=zum_fenster)
    if boden == 'dielen':
        dielen(m, r, boden_farbe)
    elif boden == 'ziegel':
        ziegelboden(m, r)


@contextmanager
def an(m: Model, r: Raum, wand, u, vor=0.0, boden=True):
    """Achsen für ein Möbelstück an der Wand: Rückseite z = 0, vorn in den Raum, Mitte bei u"""
    a, b = r.wand(wand)
    with m.facing(a, b), m.at((u, r.boden if boden else 0, vor)):
        yield


def dielen(m: Model, r: Raum, farbe):
    if not m.full:
        m.quad('holz', (r.x0, r.boden, r.vorn), (r.x1, r.boden, r.vorn), (r.x1, r.boden, r.hinten), (r.x0, r.boden, r.hinten), farbe)
        return
    g = np.random.default_rng(r.saat + 50)
    m.quad('holz', (r.x0, r.boden - 0.008, r.vorn), (r.x1, r.boden - 0.008, r.vorn), (r.x1, r.boden - 0.008, r.hinten), (r.x0, r.boden - 0.008, r.hinten), '#1c1512')
    z = r.vorn
    f = srgb(farbe)
    n = rauschen(r.saat + 51)
    while z > r.hinten + 0.01:
        b = min(g.uniform(0.13, 0.19), z - r.hinten)
        ton = f * g.uniform(0.82, 1.14)
        X = np.linspace(r.x0, r.x1, max(2, int((r.x1 - r.x0) / 0.5)) + 1)
        for a, e in zip(X, X[1:]):
            P = np.array([(a, r.boden, z - 0.003), (e, r.boden, z - 0.003), (e, r.boden, z - b), (a, r.boden, z - b)])[[0, 1, 2, 0, 2, 3]]
            # in der Raummitte abgetreten, am Rand noch satt gestrichen
            mitte = np.exp(-(((P[:, 0] - (r.x0 + r.x1) / 2) / 1.3) ** 2 + ((P[:, 2] - (r.vorn + r.hinten) / 2) / 0.8) ** 2))
            c = ton * (1 + 0.1 * n(P[:, [0, 2]]))[:, None]
            m.tris('holz', P, (0, 1, 0), P[:, [2, 0]] * 0.7 + z, c * (1 - 0.25 * mitte[:, None]) + srgb('#a08a72') * 0.25 * mitte[:, None])
        z -= b


def ziegelboden(m: Model, r: Raum):
    if not m.full:
        m.quad('stein', (r.x0, r.boden, r.vorn), (r.x1, r.boden, r.vorn), (r.x1, r.boden, r.hinten), (r.x0, r.boden, r.hinten), '#8a6455')
        return
    g = np.random.default_rng(r.saat + 60)
    m.quad('putzglatt', (r.x0, r.boden - 0.012, r.vorn), (r.x1, r.boden - 0.012, r.vorn), (r.x1, r.boden - 0.012, r.hinten), (r.x0, r.boden - 0.012, r.hinten), '#5a5047')
    toene = ['#96604c', '#87584a', '#a4705a', '#7a5548', '#8f7364']
    b, l = 0.135, 0.285
    for j in range(int((r.vorn - r.hinten) / b) + 1):
        for i in range(-1, int((r.x1 - r.x0) / l) + 1):
            x, z = r.x0 + (i + 0.5 * (j % 2)) * l, r.vorn - j * b
            a, e, v, h = max(x + 0.006, r.x0), min(x + l - 0.006, r.x1), z - 0.005, max(z - b + 0.005, r.hinten)
            if e - a < 0.03 or v - h < 0.02:
                continue
            y = r.boden + g.uniform(-0.005, 0.003)
            m.quad('putzglatt', (a, y, v), (e, y, v), (e, y + g.uniform(-0.002, 0.002), h), (a, y, h), srgb(toene[g.integers(5)]) * g.uniform(0.85, 1.12))


def fenster_innen(m: Model, f, tiefe, farbe, saat):
    """Laibung, Flügelrahmen mit Kreuz, Fensterbrett und Scheibengardinen, alles von innen gesehen"""
    x0, y0, x1, y1 = f.bounds
    m.rim('putzglatt', f, -tiefe, 0, '#dcdad2', inward=True)
    with m.at((0, 0, -tiefe + 0.03)):
        mitte = (x0 + x1) / 2
        k = unary_union([ring(f.buffer(-0.05, join_style='mitre'), 0.05), rect(mitte - 0.035, y0, mitte + 0.035, y1),
                         *[rect(x0, y0 + (y1 - y0) * t - 0.014, x1, y0 + (y1 - y0) * t + 0.014) for t in (0.34, 0.67)]]).intersection(f)
        m.plate('lack', k, 0, 0.035, farbe)
        if m.full:
            m.box('metall', (mitte - 0.012, (y0 + y1) / 2 - 0.05, 0.035), (mitte + 0.012, (y0 + y1) / 2 + 0.05, 0.05), '#55514a')
    m.box('holz', (x0 - 0.03, y0 - 0.03, -tiefe + 0.03), (x1 + 0.03, y0 + 0.004, 0.05), farbe, bevel=0.008)
    if not saat or not m.full:
        return
    # Vorhangleiste und zwei geraffte Bahnen vor der Laibung
    m.box('holz', (x0 - 0.16, y1 + 0.05, 0.03), (x1 + 0.16, y1 + 0.12, 0.1), '#4b3124', bevel=0.006)
    b = (x1 - x0) * 0.36
    for s in (0, 1):
        a = x0 - 0.1 if s == 0 else x1 + 0.1 - b
        stoff(m, a, a + b, y0 - 0.12, y1 + 0.07, 0.065, '#e6e3da', saat + s)


def stoff(m: Model, x0, x1, unten, oben, z, farbe, saat=1, falten=9, tief=0.022):
    """hängender Stoff mit Falten, von beiden Seiten sichtbar"""
    g = np.random.default_rng(saat)
    if not m.full:
        m.quad('stoff', (x0, unten, z), (x1, unten, z), (x1, oben, z), (x0, oben, z), farbe)
        return
    n = max(8, int((x1 - x0) / 0.028))
    U = np.linspace(0, 1, n + 1)
    ph = g.uniform(0, 6.3, 3)
    f = lambda u, v: z + tief * (0.5 + 0.5 * v) * (np.sin(u * falten * 6.283 + ph[0] + 0.6 * np.sin(v * 3 + ph[1])) + 0.4 * np.sin(u * falten * 11 + ph[2]))
    V = np.linspace(0, 1, 6)
    for j in range(5):
        for i in range(n):
            u0, u1, v0, v1 = U[i], U[i + 1], V[j], V[j + 1]
            P = [(x0 + (x1 - x0) * u, oben + (unten - oben) * v - (0.012 * np.sin(u * 30) if v == 1 else 0), f(u, v)) for u, v in ((u0, v1), (u1, v1), (u1, v0), (u0, v0))]
            hell = 1 + 0.22 * np.sin((u0 + u1) / 2 * falten * 6.283 + ph[0])
            m.quad('stoff', *P, srgb(farbe) * hell)
            m.quad('stoff', *P[::-1], srgb(farbe) * hell)


def zarge(m: Model, u, breite, hoehe, boden, dicke, farbe):
    """Türfutter mit Bekleidung auf beiden Seiten einer Innenwand. Vorn ist z = 0, die Wand reicht bis -dicke"""
    a, b, o = u - breite / 2, u + breite / 2, boden + hoehe
    if not m.visible:
        return
    for x0, x1, y0, y1 in ((a - 0.08, a + 0.02, boden, o + 0.08), (b - 0.02, b + 0.08, boden, o + 0.08), (a, b, o - 0.02, o + 0.08)):
        m.box('holz', (x0, y0, -dicke - 0.018), (x1, y1, 0.018), farbe, bevel=0.006)


def tuerblatt(m: Model, angel, winkel, breite, hoehe, boden, farbe, felder=((0.05, 0.36), (0.42, 0.6), (0.66, 0.95)), bretter=False):
    """Offenes Türblatt. angel = (x, z), winkel in Grad um y; bei 0 zeigt das Blatt nach +x"""
    with m.at((angel[0], boden + 0.01, angel[1]), winkel):
        if not m.visible:
            m.box('holz', (0, 0, -0.02), (breite, hoehe, 0.02), farbe)
            return
        c = srgb(farbe)
        m.box('holz', (0, 0, -0.018), (breite, hoehe - 0.02, 0.018), c, bevel=0.005)
        for s in (1, -1):
            with m.at((0 if s > 0 else breite, 0, 0), 0 if s > 0 else 180):
                if bretter:
                    for y in (0.15, 0.8):
                        m.box('holz', (0.03, hoehe * y, 0.018), (breite - 0.03, hoehe * y + 0.13, 0.04), c * 0.9, bevel=0.006, skip='z-')
                    for i in range(1, 6):
                        m.plate('holz', rect(breite * i / 6 - 0.004, 0, breite * i / 6 + 0.004, hoehe - 0.02), 0.0185, 0.0185, c * 0.35, sides=False)
                else:
                    for u, o in felder:
                        q = rect(0.09, hoehe * u, breite - 0.09, hoehe * o)
                        m.plate('holz', ring(q.buffer(-0.022), 0.022), 0.018, 0.028, c * 1.05)
                        m.plate('holz', q.buffer(-0.05, join_style='mitre'), 0.018, 0.024, c * 0.93)
                x = breite - 0.06 if s > 0 else 0.06
                if m.full:
                    m.box('metall', (x - 0.02, hoehe * 0.5 - 0.09, 0.018), (x + 0.02, hoehe * 0.5 + 0.09, 0.024), '#2d2b28')
                    m.tube('metall', [(x, hoehe * 0.52, 0.02), (x, hoehe * 0.52, 0.065), (x - (0.11 if s > 0 else -0.11), hoehe * 0.52, 0.065)], 0.008, '#3a3733', 6)


# ---------------------------------------------------------------- Möbel, jeweils mit Fuß bei y = 0, Rückseite bei z = 0, vorn +z


def fuss(m: Model, x, z, y0, y1, farbe, r=0.024):
    """gedrechseltes Bein"""
    if not m.full:
        m.box('holz', (x - r, y0, z - r), (x + r, y1, z + r), farbe)
        return
    h = y1 - y0
    prof = [(0.5, 0), (0.75, 0.05), (0.6, 0.12), (0.8, 0.3), (1.05, 0.55), (0.7, 0.62), (1.2, 0.66), (0.75, 0.7), (1.15, 0.74), (1.15, 0.78)]
    m.lathe('holz', [(r * a, h * b) for a, b in prof], (x, y0, z), farbe, 10)
    m.box('holz', (x - r * 1.25, y0 + h * 0.78, z - r * 1.25), (x + r * 1.25, y1, z + r * 1.25), farbe, bevel=0.003)


def tisch(m: Model, b, t, h=0.75, farbe='#5a3d2c', platte='#6d4c3c', lade=False):
    """Mitte bei x = z = 0"""
    m.box('holz', (-b / 2, h - 0.03, -t / 2), (b / 2, h, t / 2), platte, bevel=0.008)
    if not m.visible:
        return
    m.box('holz', (-b / 2 + 0.07, h - 0.13, -t / 2 + 0.07), (b / 2 - 0.07, h - 0.03, t / 2 - 0.07), farbe, bevel=0.004, skip='y+')
    for sx in (-1, 1):
        for sz in (-1, 1):
            fuss(m, sx * (b / 2 - 0.08), sz * (t / 2 - 0.08), 0, h - 0.03, farbe)
    if lade and m.full:
        m.box('holz', (-0.2, h - 0.12, t / 2 - 0.07), (0.2, h - 0.045, t / 2 - 0.058), srgb(farbe) * 1.12, bevel=0.003)
        m.ball('metall', (0, h - 0.08, t / 2 - 0.045), 0.012, '#8a7448', 8)


def stuhl(m: Model, farbe='#7a6238'):
    """Sitzmitte bei x = z = 0, Lehne hinten"""
    if not m.visible:
        m.box('holz', (-0.2, 0.42, -0.2), (0.2, 0.46, 0.2), farbe)
        return
    m.box('holz', (-0.21, 0.43, -0.2), (0.21, 0.46, 0.2), farbe, bevel=0.008)
    for s in (-1, 1):
        m.tube('holz', [(s * 0.18, 0, 0.18), (s * 0.17, 0.43, 0.16)], 0.016, farbe, 8)
        m.tube('holz', [(s * 0.19, 0, -0.22), (s * 0.175, 0.45, -0.18), (s * 0.185, 0.92, -0.25)], 0.016, farbe, 8)
        m.tube('holz', [(s * 0.18, 0.2, 0.17), (s * 0.18, 0.2, -0.2)], 0.01, farbe, 6)
        m.box('holz', (s * 0.05 - 0.013, 0.5, -0.215), (s * 0.05 + 0.013, 0.84, -0.2), farbe)
    m.box('holz', (-0.2, 0.82, -0.255), (0.2, 0.92, -0.235), farbe, bevel=0.006)
    m.box('holz', (-0.18, 0.5, -0.215), (0.18, 0.54, -0.198), farbe, bevel=0.004)


def kissen(m: Model, x0, x1, y, z0, z1, dick, farbe, saat=1, mat='stoff', beule=0.35, seg=10, web=()):
    """Weiches Polster: Kasten mit gerundeter, leicht verbeulter Oberseite. web: Farben für ein eingewebtes Muster aus Bögen"""
    if not m.full:
        m.box(mat, (x0, y, z0), (x1, y + dick, z1), farbe)
        return
    n = rauschen(saat)
    U = np.linspace(-1, 1, seg + 1)
    c = srgb(farbe)

    def p(u, v):
        rund = ((1 - abs(u) ** 5) * (1 - abs(v) ** 5)) ** 0.4
        h = dick * rund * (1 + beule * 0.4 * float(n([u * 1.1, v * 1.1])))
        return np.array((x0 + (x1 - x0) * (u * (0.955 + 0.045 * rund) + 1) / 2, y + max(h, 0), z0 + (z1 - z0) * (v * (0.955 + 0.045 * rund) + 1) / 2))

    G = np.array([[p(u, v) for v in U] for u in U])
    N = np.zeros_like(G)
    N[:, :] = np.cross(np.gradient(G, axis=1), np.gradient(G, axis=0))
    N /= np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-9)
    for i in range(seg):
        for j in range(seg):
            q = [(i, j), (i, j + 1), (i + 1, j + 1), (i, j), (i + 1, j + 1), (i + 1, j)]
            P = np.array([G[a] for a in q])
            t = np.array([0.8 + 0.2 * min(1.0, (G[a][1] - y) / dick) for a in q])
            m.tris(mat, P, np.array([N[a] for a in q]), P[:, [0, 2]], c * t[:, None])
    if not web:
        return
    g = np.random.default_rng(saat)
    lx, lz = x1 - x0, z1 - z0
    for j, z in enumerate(np.arange(0.03, lz - 0.02, 0.04)):
        for x in np.arange(0.05 + 0.03 * (j % 2), lx - 0.07, 0.075):
            f = srgb(web[(j // 2) % len(web)]) * g.uniform(0.85, 1.15)
            for (a, b), (d, e) in (((0, 0.012), (0.03, 0.0)), ((0.03, 0.0), (0.058, 0.016))):   # Bogen aus zwei Stücken
                R = [p(2 * (x + u) / lx - 1, 2 * (z + w) / lz - 1) for u, w in ((a, b + 0.017), (d, e + 0.017), (d, e), (a, b))]
                n0 = np.cross(R[1] - R[0], R[3] - R[0])
                n0 /= max(np.linalg.norm(n0), 1e-9)
                m.quad(mat, *[r + n0 * 0.006 for r in R], f)


def bett(m: Model, breite=0.95, laenge=1.95, farbe='#5b3a28', decke='#e7e3df', doppel=False, saat=1, kissen_farbe='#efece8'):
    """Kopfende bei z = 0, x von 0 bis breite, Füße bei z = laenge"""
    if not m.visible:
        m.box('holz', (0, 0.0, 0), (breite, 0.62, laenge), farbe)
        return
    kopf, unten = 1.05, 0.72
    n = 2 if doppel else 1
    b = breite / n
    for i in range(n):
        x = i * b
        for z, h in ((0.02, kopf), (laenge - 0.02, unten)):
            t = np.linspace(0, 1, 13)
            bogen = Polygon([(x + 0.02, 0.18), (x + b - 0.02, 0.18), *[(x + b - 0.04 - (b - 0.08) * u, h - 0.13 + 0.13 * np.sin(np.pi * u) ** 0.7) for u in t]])
            with m.at((0, 0, z)):
                m.plate('holz', bogen, -0.02, 0.02, farbe, back=True)
                if m.full:
                    q = rect(x + 0.12, 0.34, x + b - 0.12, h - 0.2)
                    for s in (1, -1):
                        with m.at((0 if s > 0 else 2 * x + b, 0, 0), 0 if s > 0 else 180):
                            m.plate('holz', ring(q.buffer(-0.025), 0.025), 0.02, 0.032, srgb(farbe) * 1.15)
            for sx in (x + 0.035, x + b - 0.035):
                if m.full:
                    m.lathe('holz', [(0.022, 0), (0.03, 0.06), (0.032, h - 0.12), (0.02, h - 0.08), (0.036, h - 0.04), (0.03, h - 0.005), (0.0, h + 0.012)], (sx, 0, z), farbe, 10)
                else:
                    m.box('holz', (sx - 0.03, 0, z - 0.03), (sx + 0.03, h, z + 0.03), farbe)
    for x in (0.02, breite - 0.045):
        m.box('holz', (x, 0.24, 0.02), (x + 0.025, 0.46, laenge - 0.02), farbe, bevel=0.004)
    for i in range(n):
        x = i * b
        kissen(m, x + 0.05, x + b - 0.05, 0.4, 0.06, laenge - 0.06, 0.14, '#d9d5cb', saat + i)
        kissen(m, x + 0.03, x + b - 0.03, 0.48, 0.52, laenge - 0.07, 0.2, decke, saat + 5 + i, beule=0.9, seg=14)
        # aufgestelltes Kopfkissen mit zwei Zipfeln
        with m.at((x + b / 2, 0.55, 0.3), axes=((1, 0, 0), (0, 0.94, -0.34), (0, 0.34, 0.94))):
            zipfelkissen(m, b * 0.74, 0.5, kissen_farbe, saat + 9 + i)


def zipfelkissen(m: Model, b, h, farbe, saat=1):
    """Aufgestelltes Federkissen, oben eingeschlagen, die Ecken stehen als Zipfel hoch. Unterkante y = 0, vorn z > 0"""
    if not m.full:
        m.box('stoff', (-b / 2, 0, -0.06), (b / 2, h * 0.75, 0.08), farbe)
        return
    n, k, c = rauschen(saat), 18, srgb(farbe)

    def p(u, v, s):
        oben = h * (0.66 + 0.34 * abs(u) ** 1.8)                 # Kerbe in der Mitte
        x = u * b / 2 * (1 - 0.1 * np.sin(np.pi * v))
        dick = 0.1 * ((1 - abs(u) ** 4) * (1 - abs(2 * v - 1) ** 4)) ** 0.5
        falte = 0.014 * np.sin(9 * u * (1.2 - v) + 2 * float(n([u * 1.4, v * 1.4]))) * (1 - abs(u) ** 6) * v * (1 - v) * 4
        return np.array((x, oben * v, s * (dick + 0.004) + (falte if s > 0 else 0)))

    U, V = np.linspace(-1, 1, k + 1), np.linspace(0, 1, 13)
    for s in (1, -1):
        G = np.array([[p(u, v, s) for v in V] for u in (U if s > 0 else -U)])
        N = np.cross(np.gradient(G, axis=0), np.gradient(G, axis=1))
        N /= np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-9)
        for i in range(k):
            for j in range(12):
                q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j), (i + 1, j + 1), (i, j + 1)]
                P = np.array([G[a] for a in q])
                m.tris('stoff', P, np.array([N[a] for a in q]), P[:, :2], np.repeat(c[None], 6, 0))


def schrank(m: Model, b, h, t, farbe, tueren=2):
    m.box('holz', (-b / 2, 0.06, 0), (b / 2, h, t), farbe, bevel=0.01, skip='z-')
    if not m.visible:
        return
    m.box('holz', (-b / 2 - 0.04, h, 0), (b / 2 + 0.04, h + 0.06, t + 0.04), farbe, bevel=0.015)
    m.box('holz', (-b / 2 - 0.02, 0, 0), (b / 2 + 0.02, 0.1, t + 0.02), srgb(farbe) * 0.85, bevel=0.01)
    w = b / tueren
    for i in range(tueren):
        x = -b / 2 + i * w
        with m.at((0, 0, t)):
            for y0, y1 in ((0.18, h * 0.45), (h * 0.5, h - 0.1)):
                m.plate('holz', ring(rect(x + 0.08, y0, x + w - 0.08, y1), 0.025), 0, 0.014, srgb(farbe) * 1.18)


def kommode(m: Model, b, h, t, farbe, laden=3):
    m.box('holz', (-b / 2, 0.08, 0), (b / 2, h, t), farbe, bevel=0.008, skip='z-')
    m.box('holz', (-b / 2 - 0.025, h, 0), (b / 2 + 0.025, h + 0.03, t + 0.025), srgb(farbe) * 1.1, bevel=0.008)
    if not m.full:
        return
    m.box('holz', (-b / 2 - 0.015, 0, 0), (b / 2 + 0.015, 0.1, t + 0.015), srgb(farbe) * 0.8, bevel=0.008)
    hh = (h - 0.14) / laden
    for i in range(laden):
        y = 0.13 + i * hh
        m.box('holz', (-b / 2 + 0.03, y, t), (b / 2 - 0.03, y + hh - 0.025, t + 0.014), srgb(farbe) * 1.08, bevel=0.006, skip='z-')
        for s in (-1, 1):
            m.ball('holz', (s * b * 0.27, y + hh / 2, t + 0.028), 0.017, '#2c1c14', 8)


def vitrine(m: Model, b, y0, h, t, farbe, geschirr=True):
    """Glasaufsatz mit zwei Türen, dahinter Teller und Krüge"""
    for x in (-b / 2, b / 2 - 0.03):
        m.box('holz', (x, y0, 0), (x + 0.03, y0 + h, t), farbe, bevel=0.004)
    m.box('holz', (-b / 2, y0, 0), (b / 2, y0 + h, 0.015), srgb(farbe) * 0.55)
    for y in (0, h * 0.36, h * 0.68, h - 0.02):
        m.box('holz', (-b / 2 + 0.03, y0 + y, 0.015), (b / 2 - 0.03, y0 + y + 0.02, t - 0.03), srgb(farbe) * 0.8)
    m.box('holz', (-b / 2 - 0.035, y0 + h, 0), (b / 2 + 0.035, y0 + h + 0.05, t + 0.035), farbe, bevel=0.012)
    if not m.visible:
        return
    with m.at((0, 0, t)):
        for s in (-1, 1):
            q = rect(min(0, s * b / 2), y0, max(0, s * b / 2), y0 + h)
            m.plate('holz', q.difference(q.buffer(-0.045, join_style='mitre')), -0.022, 0, farbe, back=True)
            m.plate('holz', rect(q.bounds[0], y0 + h * 0.5 - 0.012, q.bounds[2], y0 + h * 0.5 + 0.012), -0.018, -0.004, farbe)
    if geschirr and m.full:
        g = np.random.default_rng(int(b * 100))
        for y in (0.02, h * 0.36 + 0.02, h * 0.68 + 0.02):
            for x in np.linspace(-b / 2 + 0.12, b / 2 - 0.12, 4):
                tasse(m, x + g.uniform(-0.02, 0.02), y0 + y, t * 0.5, g.uniform(0.03, 0.045), g.uniform(0.07, 0.13), ['#e4e1d6', '#d7dcd9', '#c9b48f'][g.integers(3)])


def tasse(m: Model, x, y, z, r, h, farbe, mat='lack'):
    m.lathe(mat, [(0.0, 0.0), (r * 0.7, 0), (r * 0.95, h * 0.3), (r, h), (r * 0.88, h), (r * 0.8, h * 0.35), (0, h * 0.2)], (x, y, z), farbe, 12)


def teller(m: Model, x, y, z, r, farbe='#e8e5dc'):
    m.lathe('lack', [(0.0, 0.0), (r * 0.6, 0.0), (r, 0.022), (r * 0.98, 0.028), (r * 0.6, 0.008), (0.0, 0.008)], (x, y, z), farbe, 18)


def bank(m: Model, laenge, farbe, h=0.46, t=0.4, lehne=0.95, sprossen=True):
    """Bank mit Lehne, x von 0 bis laenge"""
    m.box('holz', (0, h - 0.035, 0.03), (laenge, h, t), farbe, bevel=0.008)
    if not m.visible:
        return
    n = max(2, round(laenge / 1.1) + 1)
    for x in np.linspace(0.03, laenge - 0.03, n):
        m.box('holz', (x - 0.02, 0, 0.05), (x + 0.02, h - 0.035, t - 0.04), farbe, bevel=0.005)
        m.box('holz', (x - 0.022, h, 0.0), (x + 0.022, lehne, 0.035), farbe, bevel=0.005)
    for y in (lehne - 0.08, h + 0.12):
        m.box('holz', (0, y, 0.002), (laenge, y + 0.07, 0.03), farbe, bevel=0.006)
    if sprossen and m.full:
        for x in np.arange(0.12, laenge - 0.08, 0.13):
            m.box('holz', (x - 0.012, h + 0.19, 0.008), (x + 0.012, lehne - 0.08, 0.024), farbe)


def sofa(m: Model, b, farbe, akzent, holz=None, saat=1):
    """Kanapee mit gerollten Armlehnen und gewebtem Muster, Rücken bei z = 0, Mitte x = 0"""
    if not m.visible:
        m.box('stoff', (-b / 2, 0, 0.05), (b / 2, 0.45, 0.75), farbe)
        m.box('stoff', (-b / 2, 0.45, 0), (b / 2, 0.95, 0.2), farbe)
        return
    c = srgb(farbe)
    kissen(m, -b / 2 + 0.1, b / 2 - 0.1, 0.27, 0.12, 0.76, 0.19, farbe, saat, beule=0.2, seg=16, web=(akzent, '#5a3f3c'))
    m.box('stoff', (-b / 2 + 0.05, 0.12, 0.08), (b / 2 - 0.05, 0.3, 0.72), c * 0.8, bevel=0.02)
    # Rückenlehne, leicht geneigt
    with m.at((0, 0.4, 0.17), axes=((1, 0, 0), (0, 0.26, 0.965), (0, -0.965, 0.26))):
        kissen(m, -b / 2 + 0.06, b / 2 - 0.06, -0.05, -0.6 + 0.0, 0.03, 0.16, farbe, saat + 1, beule=0.15, seg=16, web=(akzent, '#5a3f3c'))
    m.box('stoff', (-b / 2 + 0.06, 0.15, 0.0), (b / 2 - 0.06, 0.95, 0.09), c * 0.75, bevel=0.03)
    for s in (-1, 1):
        x = s * (b / 2 - 0.09)
        m.tube('stoff', [(x, 0.55, 0.05), (x, 0.55, 0.74)], 0.1, farbe, 16)
        m.box('stoff', (x - 0.07, 0.12, 0.05), (x + 0.07, 0.55, 0.74), c * 0.9, bevel=0.02)
        fuss(m, x, 0.68, 0, 0.13, holz or '#3b261b', 0.028)
        fuss(m, x, 0.08, 0, 0.13, holz or '#3b261b', 0.028)
    if holz:
        t = np.linspace(-1, 1, 17)
        for p, q in zip(t, t[1:]):
            f = lambda u: 0.97 + 0.07 * np.cos(u * np.pi / 2)
            m.quad('holz', (p * b / 2, f(p) - 0.07, 0.12), (q * b / 2, f(q) - 0.07, 0.12), (q * b / 2, f(q), 0.1), (p * b / 2, f(p), 0.1), holz)
            m.quad('holz', (p * b / 2, f(p), 0.1), (q * b / 2, f(q), 0.1), (q * b / 2, f(q), 0.0), (p * b / 2, f(p), 0.0), holz)
    if not m.full:
        return
    # Webmuster: kleine Rauten vor Sitzkante, Sitz und Rücken
    g = np.random.default_rng(saat)
    for x in np.arange(-b / 2 + 0.2, b / 2 - 0.18, 0.075):
        for k, y in enumerate((0.16, 0.22, 0.27)):
            u = x + 0.037 * (k % 2)
            q = Polygon([(u - 0.026, y), (u, y - 0.014), (u + 0.026, y), (u, y + 0.014)])
            m.plate('stoff', q, 0.7235, 0.7235, srgb(akzent) * g.uniform(0.8, 1.15), sides=False)


def kachelofen(m: Model, b, t, h, farbe, saat=1, fuge='#1c2430'):
    """Ofen aus glasierten Kacheln mit Türchen und Ofenrohr, Rückseite z = 0, Mitte x = 0"""
    if not m.visible:
        m.box('stein', (-b / 2, 0, 0), (b / 2, h, t), farbe)
        return
    m.box('putzglatt', (-b / 2 + 0.006, 0.05, 0.006), (b / 2 - 0.006, h - 0.02, t - 0.006), fuge)
    m.box('stein', (-b / 2 - 0.03, 0, -0.0), (b / 2 + 0.03, 0.06, t + 0.03), '#5d5a55', bevel=0.006)
    g = np.random.default_rng(saat)
    n = max(3, round((h - 0.16) / 0.2))
    s = (h - 0.16) / n
    for p, q in (((-b / 2, t), (b / 2, t)), ((b / 2, t), (b / 2, 0)), ((-b / 2, 0), (-b / 2, t))):
        with m.facing(p, q) as L:
            k = max(2, round(L / 0.2))
            for j in range(n):
                for i in range(k):
                    f = srgb(farbe) * g.uniform(0.72, 1.3)
                    m.box('lack', (L * i / k + 0.003, 0.06 + j * s + 0.003, -0.01), (L * (i + 1) / k - 0.003, 0.06 + (j + 1) * s - 0.003, 0.012), f, bevel=0.012, skip='z-')
                    if j == n - 1 and m.full:
                        x, y = L * (i + 0.5) / k, 0.06 + (j + 0.5) * s
                        m.plate('lack', ring(Polygon([(x + 0.05 * np.cos(a), y + 0.055 * np.sin(a)) for a in np.linspace(0, 6.283, 13)[:-1]]), 0.012), 0.012, 0.02, f * 1.2)
    m.box('lack', (-b / 2 - 0.025, h - 0.1, 0), (b / 2 + 0.025, h, t + 0.025), farbe, bevel=0.02)
    with m.at((0, 0, t + 0.012)):
        for y, w, hh in ((0.24, 0.2, 0.22), (h * 0.68, 0.22, 0.15)):
            m.box('metall', (-w / 2, y, 0), (w / 2, y + hh, 0.02), '#a9a79f', bevel=0.005)
            if m.full:
                for i in range(5):
                    m.plate('lack', rect(-w / 2 + 0.03 + i * (w - 0.06) / 5, y + 0.04, -w / 2 + 0.05 + i * (w - 0.06) / 5, y + hh - 0.05), 0.0205, 0.0205, '#26241f', sides=False)
                m.ball('metall', (w / 2 - 0.02, y + hh / 2, 0.03), 0.012, '#6c6a64', 8)


def rohr(m: Model, punkte, r=0.065, farbe='#3c3d3d'):
    m.tube('metall', punkte, r, farbe, 14)
    if m.full:
        for p in punkte[1:-1]:
            m.ball('metall', p, r * 1.06, farbe, 12)


def herd(m: Model, b, t, h, ziegel=None, blau='#3d63a5'):
    """Sparherd: gemauert, Eisenplatte mit Ringen, Türchen. Rückseite z = 0, Mitte x = 0"""
    if ziegel:
        m.box('putzglatt', (-b / 2, 0, 0), (b / 2, h - 0.04, t), '#d9d2c6', skip='z-')
        if m.full:
            g = np.random.default_rng(4)
            for p, q in (((-b / 2, t), (b / 2, t)), ((b / 2, t), (b / 2, 0)), ((-b / 2, 0), (-b / 2, t))):
                with m.facing(p, q) as L:
                    for j in range(int((h - 0.06) / 0.077)):
                        for i in range(-1, int(L / 0.25) + 1):
                            a, e = max(0, (i + 0.5 * (j % 2)) * 0.25 + 0.006), min(L, (i + 1 + 0.5 * (j % 2)) * 0.25 - 0.006)
                            if e - a > 0.03:
                                m.box('putzglatt', (a, j * 0.077 + 0.006, 0), (e, j * 0.077 + 0.07, 0.006), srgb(ziegel) * g.uniform(0.8, 1.15), skip='z-')
    else:
        m.box('putzglatt', (-b / 2, 0, 0), (b / 2, h - 0.04, t), '#d8d6cf', bevel=0.01, skip='z-')
        m.plate('putzglatt', rect(-b / 2 + 0.12, 0.16, b / 2 - 0.12, h - 0.2), t + 0.004, t + 0.004, blau, sides=False)
    m.box('metall', (-b / 2 - 0.03, h - 0.04, 0), (b / 2 + 0.03, h, t + 0.03), '#3a3634', bevel=0.006)
    if not m.full:
        return
    kreis = lambda x, z, r: Polygon([(x + r * np.cos(a), z + r * np.sin(a)) for a in np.linspace(0, 6.283, 25)[:-1]])
    with m.at((0, h, t), axes=((1, 0, 0), (0, 0, -1), (0, 1, 0))):
        for x in (-b * 0.27, b * 0.13):
            for r in (0.05, 0.09, 0.13):
                m.plate('metall', ring(kreis(x, t * 0.48, r), 0.006), 0.0, 0.005, '#7d7973')
    with m.at((0, 0, t + 0.008)):
        for x, y, w, hh in ((-b * 0.28, 0.42, 0.22, 0.2), (-b * 0.28, 0.16, 0.22, 0.16), (b * 0.16, 0.24, 0.36, 0.34)):
            m.box('metall', (x - w / 2, y, 0), (x + w / 2, y + hh, 0.016), '#4a4642', bevel=0.004)
            m.ball('metall', (x + w / 2 - 0.03, y + hh * 0.6, 0.03), 0.013, '#9b8f6c', 8)
    m.tube('metall', [(-b / 2, h - 0.1, t + 0.07), (b / 2, h - 0.1, t + 0.07)], 0.009, '#a39a83', 8)
    for x in (-0.06, 0.05):                       # zwei Schöpflöffel an der Stange
        m.tube('metall', [(x, h - 0.1, t + 0.075), (x, h - 0.32, t + 0.075)], 0.005, '#b5b3ac', 6)
        m.ball('metall', (x, h - 0.35, t + 0.075), 0.034, '#b5b3ac', 10)


def topf(m: Model, x, y, z, r, h, aussen, innen='#d9d6cc', griffe=True):
    m.lathe('lack', [(0, 0), (r * 0.94, 0), (r, h * 0.12), (r, h), (r * 1.05, h + 0.004), (r * 1.03, h + 0.01), (r * 0.94, h)], (x, y, z), aussen, 18)
    m.lathe('lack', [(r * 0.94, h), (r * 0.9, h * 0.35), (0, h * 0.3)], (x, y, z), innen, 18)
    if griffe and m.full:
        for s in (-1, 1):
            m.tube('lack', [(x + s * r, y + h * 0.7, z - 0.025), (x + s * (r + 0.03), y + h * 0.72, z), (x + s * r, y + h * 0.7, z + 0.025)], 0.006, aussen, 6)


def bild(m: Model, x, y, b, h, motiv='landschaft', rahmen='#4a2f20', saat=1):
    """Gerahmtes Bild in der Wandebene: nur Farbflächen, kein bestimmtes Werk"""
    q = rect(x - b / 2, y - h / 2, x + b / 2, y + h / 2)
    m.box('holz', (x - b / 2, y - h / 2, 0), (x + b / 2, y + h / 2, 0.022), rahmen, bevel=0.008, skip='z-')
    if not m.full:
        return
    g = np.random.default_rng(saat)
    i = q.buffer(-0.035, join_style='mitre')
    x0, y0, x1, y1 = i.bounds
    f = lambda form, c, k: m.plate('lack', form.intersection(i), 0.023 + k * 0.005, 0.023 + k * 0.005, c, sides=False)
    if motiv == 'landschaft':
        f(i, '#8fa3a0', 0)
        for k, c in enumerate(('#6f8a78', '#55704f', '#6e6a44')):
            t = np.linspace(x0, x1, 12)
            o = y1 - (y1 - y0) * (0.35 + 0.18 * k) + 0.03 * np.sin(t * 14 + g.uniform(0, 6))
            f(Polygon([(x0, y0), (x1, y0), *zip(t[::-1], o[::-1])]).buffer(0), c, 1 + k)
    else:                                          # Andachtsbild oder Porträt: Oval mit Figur
        f(i, '#cfc3a4' if motiv == 'oval' else '#7a8f9a', 0)
        k = lambda cx, cy, rx, ry, c, e: f(Polygon([(cx + rx * np.cos(a), cy + ry * np.sin(a)) for a in np.linspace(0, 6.283, 21)[:-1]]), c, e)
        mx, my = (x0 + x1) / 2, (y0 + y1) / 2
        bb, hh = x1 - x0, y1 - y0
        k(mx, my, bb * 0.42, hh * 0.44, '#8d7f68' if motiv == 'oval' else '#a9b5a4', 1)
        k(mx, my - hh * 0.22, min(bb * 0.26, hh * 0.24), hh * 0.27, '#7d3a36' if motiv != 'oval' else '#3c3733', 2)
        k(mx, my + hh * 0.14, hh * 0.1, hh * 0.12, '#d2ab8c', 3)
        if motiv == 'maria':
            k(mx + hh * 0.13, my - hh * 0.02, hh * 0.07, hh * 0.08, '#d9b597', 4)
            for s in (-1, 1):
                k(mx + s * bb * 0.33, my - hh * 0.12, hh * 0.09, hh * 0.2, '#b98b86', 2)


def kruzifix(m: Model, x, y, h=0.38):
    m.box('holz', (x - 0.012, y - h / 2, 0), (x + 0.012, y + h / 2, 0.016), '#2f2018', skip='z-')
    m.box('holz', (x - h * 0.28, y + h * 0.17, 0), (x + h * 0.28, y + h * 0.23, 0.016), '#2f2018', skip='z-')
    if m.full:
        c = '#b9a582'
        m.tube('gold', [(x, y - h * 0.3, 0.026), (x + 0.004, y - h * 0.1, 0.03), (x, y + h * 0.13, 0.026)], 0.013, c, 8)
        for s in (-1, 1):
            m.tube('gold', [(x, y + h * 0.13, 0.026), (x + s * h * 0.24, y + h * 0.2, 0.022)], 0.007, c, 6)
        m.ball('gold', (x, y + h * 0.18, 0.032), 0.017, c, 8)


def pendel(m: Model, x, z, decke, laenge=0.45, farbe='#5d625c'):
    """Emaillierter Lampenschirm am Kabel"""
    if not m.visible:
        return
    y = decke - laenge
    m.tube('lack', [(x, decke, z), (x, y + 0.1, z)], 0.005, '#2a2622', 6)
    prof = [(0.02, 0.12), (0.03, 0.08), (0.06, 0.06), (0.15, 0.0), (0.155, -0.006)]
    m.lathe('lack', prof[::-1], (x, y, z), farbe, 20)
    m.lathe('lack', [(0.02, 0.11), (0.055, 0.055), (0.15, -0.004)], (x, y, z), '#e9e6dc', 20)
    m.ball('stoff', (x, y + 0.02, z), 0.03, '#f4eccf', 12)


def schablone(form, farbe, abstand, y, hoehe_faktor=1.0):
    """Gemalter Fries: form(x, y) liefert Umrisse mit Farbe"""
    def male(m, L, H, frei):
        n = max(1, round(L / abstand))
        for i in range(n):
            for q, c in form(L * (i + 0.5) / n, H - y):
                m.plate('putzglatt', q.intersection(frei), 0.004, 0.004, c or farbe, sides=False)
    return male
