"""Handpumpe am Weiher im Freilichtmuseum "Haus im Moos": Holzbottich, Rinne zum Wasser, Weg aus Kalkplatten, Wasserlinsen.

Nach zwei Fotos von Wikimedia Commons ("Brunnen und Weiher", "Frosch im Weiher", CC BY-SA 4.0, nur angesehen), Maße geschätzt.
Der Weiher folgt dem Geländemodell und dem Luftbild. Angenommen: an welcher Stelle des Ufers die Pumpe steht.
Achsen: x von der Pumpe zum Wasser, z nach rechts.
"""
import numpy as np
from scipy.spatial import Delaunay, Voronoi
from shapely import contains_xy
from shapely.geometry import Point, Polygon

from bau import Model, srgb, unit
from bauten.oexler_stadel import balken
from ort import Ort
from plastik import ellipsoid, figur, kapsel, weich

IDS = []
NUR_NAH = True
ORT = Ort((3615.6, 724.6), (3619.4, 722.8), -2.65, mitte=(3615.6, 724.6))
WASSER = -0.41
KALK = ['#bdb6a6', '#c6bfaf', '#b0a793', '#bdae90', '#a9a192']
ROST, ROST2, SCHWARZ = '#8c623f', '#6f4a31', '#232424'
FASS = (0.05, 0.3)
grund = lambda x: float(np.interp(x, [-9, 0, 1.6, 2.6, 3.4, 4.4], [-0.01, -0.01, -0.03, -0.14, -0.3, -0.46]))


def platte(m: Model, form: Polygon, y, dick, farbe, saat, mat='stoff', kipp=0.012, fleck=None):
    """Bruchstein mit gebrochener Kante, welliger Oberseite und Flecken. fleck: zweite Farbe für Rost oder Moos"""
    g = np.random.default_rng(saat)
    c = np.array(form.centroid.coords[0])
    ring = np.array(form.exterior.coords)[:-1]
    if form.exterior.is_ccw:
        ring = ring[::-1]
    P, n0 = [], (0.045 if m.full else 0.3)
    for a, b in zip(ring, np.roll(ring, -1, 0)):                   # Kanten unterteilen und verrauschen
        n = max(1, int(np.linalg.norm(b - a) / n0))
        P += [a + (b - a) * t / n + (g.normal(0, 0.004, 2) if m.full else 0) for t in range(n)]
    P = np.array(P)
    k, neig, ph = len(P), g.normal(0, kipp, 2), g.uniform(0, 6, 6)
    def welle(q):
        u, v = q[:, 0], q[:, 1]
        return 0.004 * np.sin(u * 13 + ph[0] + np.sin(v * 9 + ph[1])) + 0.003 * np.sin(v * 21 + ph[2] + u * 11) + 0.0015 * np.sin(u * 47 + v * 39 + ph[3])
    hoch = lambda q: y + (q - c) @ neig + (welle(q) if m.full else 0)
    basis = srgb(farbe) * g.uniform(0.88, 1.08)
    def ton(q, f=1.0):
        u, v = q[:, 0], q[:, 1]
        w = 1 + 0.1 * np.sin(u * 17 + ph[4] + 2 * np.sin(v * 8 + ph[1])) * np.sin(v * 19 + ph[5]) + g.normal(0, 0.05, len(q))
        t = basis * w[:, None] * f
        if fleck is not None:
            z = np.clip(np.sin(u * 7 + ph[2]) * np.sin(v * 6 + ph[3]) + 0.35, 0, 1)[:, None]
            t = t * (1 - z) + srgb(fleck) * w[:, None] * f * z
        return np.clip(t, 0, 1)
    innen = c + (P - c) * 0.955
    lage = lambda q, h: np.c_[q[:, 0], hoch(q) + h, q[:, 1]]
    ringe = [(lage(P, 0) * (1, 0, 1) + (0, y - dick, 0), ton(P, 0.62)), (lage(P, -0.014), ton(P, 0.84)), (lage(innen, 0), ton(innen))]
    for (a, ta), (b, tb) in zip(ringe, ringe[1:]):
        a1, b1, ta1, tb1 = (np.roll(q, -1, 0) for q in (a, b, ta, tb))
        for D, F in (((a, a1, b1), (ta, ta1, tb1)), ((a, b1, b), (ta, tb1, tb))):
            n = np.cross(D[1] - D[0], D[2] - D[0])
            n /= np.maximum(np.linalg.norm(n, axis=1), 1e-9)[:, None]
            Q = np.stack(D, 1).reshape(-1, 3)
            m.tris(mat, Q, np.repeat(n, 3, 0), np.c_[Q[:, 0] + Q[:, 2], Q[:, 1]], np.stack(F, 1).reshape(-1, 3))
    flaeche = Polygon(innen)
    q = innen
    if m.full:
        x0, z0, x1, z1 = flaeche.bounds
        r = np.stack(np.meshgrid(np.arange(x0, x1, 0.045), np.arange(z0, z1, 0.045)), -1).reshape(-1, 2) + 0.0
        r += g.normal(0, 0.008, r.shape)
        q = np.r_[innen, r[contains_xy(flaeche.buffer(-0.018), r[:, 0], r[:, 1])]]
    T = Delaunay(q).simplices
    T = T[contains_xy(flaeche, *q[T].mean(1).T)]
    V, F = lage(q, 0), ton(q)
    e = 0.004
    n = np.c_[-(hoch(q + (e, 0)) - hoch(q - (e, 0))) / (2 * e), np.ones(len(q)), -(hoch(q + (0, e)) - hoch(q - (0, e))) / (2 * e)]
    n /= np.linalg.norm(n, axis=1)[:, None]
    A, B, C = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]
    um = np.cross(B - A, C - A)[:, 1] < 0
    T[um] = T[um][:, ::-1]
    m.tris(mat, V[T].reshape(-1, 3), n[T].reshape(-1, 3), V[T].reshape(-1, 3)[:, [0, 2]], F[T].reshape(-1, 3))


def weg(m: Model):
    """Unregelmäßige Kalkplatten, ein bis drei nebeneinander"""
    if not m.visible:
        return
    umriss = Polygon([(-1.75, -1.35), (-1.15, -1.75), (-0.2, -1.6), (1.6, -1.35), (3.3, -1.2), (3.45, -0.35), (2.1, -0.18), (1.0, -0.2), (0.35, -0.42), (-0.45, -0.5), (-1.2, -0.45), (-1.8, -0.75)])
    g = np.random.default_rng(401)
    x0, z0, x1, z1 = umriss.bounds
    pts = []
    for i, x in enumerate(np.arange(x0 - 1, x1 + 1, 0.42)):
        for z in np.arange(z0 - 1, z1 + 1, 0.4):
            pts.append((x + g.normal(0, 0.075), z + (i % 2) * 0.2 + g.normal(0, 0.075)))
    v = Voronoi(pts)
    for k, r in enumerate(v.point_region):
        reg = v.regions[r]
        if not reg or -1 in reg:
            continue
        f = Polygon(v.vertices[reg]).intersection(umriss)
        if f.is_empty or f.geom_type != 'Polygon' or f.area < 0.035:
            continue
        f = f.buffer(-0.022 - g.uniform(0, 0.012), join_style='mitre').simplify(0.03)
        if f.is_empty or f.geom_type != 'Polygon' or f.area < 0.02:
            continue
        platte(m, f, grund(f.centroid.x) + g.uniform(0.035, 0.06), 0.1, g.choice(KALK), 410 + k)


def bottich(m: Model):
    x, z = FASS
    g = np.random.default_rng(420)
    block = Polygon([(x - 0.52, z - 0.3), (x - 0.2, z - 0.46), (x + 0.3, z - 0.42), (x + 0.5, z - 0.05), (x + 0.42, z + 0.36), (x - 0.1, z + 0.44), (x - 0.5, z + 0.3)])
    u = 0.2
    if m.lod == 2:
        m.box('stein', (x - 0.48, -0.1, z - 0.4), (x + 0.46, u, z + 0.4), '#ffffff', skip='y-')
        m.box('holz', (x - 0.27, u, z - 0.27), (x + 0.27, u + 0.46, z + 0.27), '#ffffff', skip='y-')
        return
    platte(m, block, u, 0.35, '#b3a083', 421, 'stein', 0.004, '#9a7146')
    H, r0, r1 = 0.5, 0.265, 0.315
    n = 26 if m.full else 10
    R = lambda y: r0 + (r1 - r0) * y / H
    for k in range(n):                                             # Dauben
        a, b = 2 * np.pi * k / n + 0.006, 2 * np.pi * (k + 1) / n - 0.006
        f = srgb(g.choice(['#5a3a28', '#66432d', '#4b3023', '#6d4a33'])) * g.uniform(0.85, 1.12)
        P = lambda w, r, y: (x + r * np.cos(w), u + y, z + r * np.sin(w))
        h = H + g.uniform(-0.004, 0.004)
        m.quad('holz', P(b, R(0), 0), P(a, R(0), 0), P(a, R(h), h), P(b, R(h), h), f, [(R(0) * (b - a), 0), (0, 0), (0, h), (R(0) * (b - a), h)])
        d = 0.026
        m.quad('holz', P(b, R(h), h), P(a, R(h), h), P(a, R(h) - d, h), P(b, R(h) - d, h), f * 1.25)
        m.quad('holz', P(a, R(h) - d, h), P(a, R(0.3) - d, 0.3), P(b, R(0.3) - d, 0.3), P(b, R(h) - d, h), f * 0.6)
    seg = 40 if m.full else 12
    for y in (0.1, 0.33):                                          # helle Reifen
        m.lathe('metall', [(R(y) - 0.002, y - 0.02), (R(y) + 0.005, y - 0.018), (R(y + 0.018) + 0.005, y + 0.018), (R(y) - 0.002, y + 0.02)], (x, u, z), '#b09a63', seg)
    m.lathe('lack', [(R(0.42) - 0.02, 0.425), (0, 0.425)], (x, u, z), '#2b2115', seg)
    if m.full:                                                     # alter Lederlappen am Einlauf der Rinne
        s = np.linspace(0, 1, 7)
        A = np.array([[(x + 0.17 + 0.24 * a, u + H + 0.03 + 0.025 * np.sin(3.5 * a + 2 * b) - 0.02 * abs(b - 0.4), z - 0.3 + 0.26 * b + 0.05 * a) for a in s] for b in s])
        N = np.broadcast_to(np.array((0, 1.0, 0)), A.shape)
        m.grid('stoff', A, N, '#6d5444', s * 0.2, s * 0.2)
        m.grid('stoff', A - (0, 0.004, 0), -N, '#4a382d', s * 0.2, s * 0.2)


def rinne(m: Model):
    """Lange Holzrinne vom Bottich bis über das Wasser"""
    x, z = FASS
    a, b = np.array((x + 0.24, 0.655, z - 0.12)), np.array((4.35, -0.12, 0.02))
    if m.lod == 2:
        return
    y = unit(b - a)
    q = unit(np.cross(y, (0, 1, 0)))
    o = np.cross(q, y)
    L = float(np.linalg.norm(b - a))
    with m.at(tuple(a), axes=(tuple(np.cross(y, o)), tuple(y), tuple(o))):
        m.box('holz', (-0.075, 0, -0.055), (0.075, L, -0.03), '#84694f', bevel=0.004)
        m.box('stoff', (-0.036, 0.004, -0.03), (0.036, L - 0.004, -0.026), '#7e3f35')
        for s in (-1, 1):
            m.box('holz', (s * 0.036, 0, -0.03), (s * 0.075, L, 0.035), '#978067' if s < 0 else '#89735c', bevel=0.006)
    for t in (0.42, 0.8):                                          # Pfosten unter der Rinne
        p = a + (b - a) * t
        for s in (-1, 1):
            m.tube('holz', [(p[0], grund(p[0]) - 0.35, p[2] + s * 0.11), (p[0], p[1] + 0.0, p[2] + s * 0.1)], 0.02, '#6d543c', 7)
        balken(m, (p[0], p[1] - 0.075, p[2] - 0.15), (p[0], p[1] - 0.075, p[2] + 0.15), 0.04, 0.04, '#7a5f45', 0.005)


def pumpe(m: Model):
    x, z = FASS[0] - 0.16, FASS[1] + 0.44
    if m.lod == 2:
        m.box('metall', (x - 0.08, -0.1, z - 0.08), (x + 0.08, 1.25, z + 0.08), '#ffffff', skip='y-')
        return
    seg = 28 if m.full else 9
    m.lathe('holz', [(0.055, -0.3), (0.052, 0.44)], (x, 0, z), '#7e6a48', 14)
    f = lambda *p: m.lathe('lack', list(p), (x, 0, z), ROST, seg)
    f((0, 0.42), (0.115, 0.42), (0.118, 0.425), (0.118, 0.45), (0.075, 0.46), (0.068, 0.49), (0.066, 0.88), (0.076, 0.9), (0.076, 0.93), (0.07, 0.945), (0.072, 1.14), (0.1, 1.15), (0.1, 1.175), (0.05, 1.19), (0.03, 1.21), (0, 1.21))
    if m.full:
        g = np.random.default_rng(430)
        for w in np.radians((45, 135, 225, 315)):                  # Schrauben am Flansch und Deckel
            for y, r in ((0.45, 0.097), (1.175, 0.085)):
                m.lathe('metall', [(0.011, 0), (0.011, 0.012), (0, 0.013)], (x + r * np.cos(w), y, z + r * np.sin(w)), '#4e3a2b', 6)
        for k in range(130):                                       # abgeplatzte Farbe und Rostflecken
            w, y, h = g.uniform(0, 2 * np.pi), g.uniform(0.5, 1.12), g.uniform(0.006, 0.03)
            r = (0.0675 if y < 0.885 else 0.0735)
            if 0.86 < y < 0.96 or y + h > 1.13:
                continue
            b = g.uniform(0.05, 0.22)
            P = lambda q, yy: (x + r * np.cos(q), yy, z + r * np.sin(q))
            m.quad('stoff', P(w + b, y), P(w, y), P(w + b * 0.2, y + h), P(w + b * 0.8, y + h), g.choice([ROST2, '#5d4a35', '#a9794c', '#6a6c56', '#653a26']))
    # Auslauf über dem Bottich, vorn nach unten gebogen
    d = unit(np.array((0.42, 0, -0.9)))
    p = lambda s, y: (x + d[0] * s, y, z + d[2] * s)
    m.tube('lack', [p(0.05, 0.93), p(0.12, 0.945), p(0.24, 0.965), p(0.31, 0.96), p(0.35, 0.93), p(0.36, 0.885)], 0.033, ROST, 14 if m.full else 7)
    if m.full:
        m.tube('lack', [p(0.36, 0.905), p(0.36, 0.875)], 0.04, ROST2, 14)
        m.tube('stoff', [p(0.36, 0.8745), p(0.36, 0.873)], 0.029, '#17120e', 12)
        m.tube('lack', [p(0.06, 0.93), p(0.09, 0.935)], 0.045, ROST2, 14)
    # Schwengel: Gabel am Kopf, Hebel in großem Bogen nach unten, Kolbenstange
    e = unit(np.array((-0.55, 0, -0.84)))
    h = lambda s, y, q=0.0: (x + e[0] * s - e[2] * q, y, z + e[2] * s + e[0] * q)
    for q in (-0.028, 0.028):
        m.tube('metall', [h(0.02, 1.18, q), h(0.05, 1.3, q), h(0.06, 1.37, q)], 0.012, '#6f6f6a', 7)
    m.tube('metall', [h(0.06, 1.355, -0.045), h(0.06, 1.355, 0.045)], 0.013, '#83837c', 8)
    bogen = [(-0.075, 1.49), (-0.05, 1.53), (0.0, 1.535), (0.06, 1.49), (0.09, 1.4), (0.105, 1.25), (0.12, 1.05), (0.15, 0.88), (0.2, 0.74), (0.23, 0.68)]
    m.tube('metall', [h(*b) for b in bogen], 0.021, SCHWARZ, 10 if m.full else 6)
    if m.full:
        m.ball('metall', h(0.235, 0.67), 0.027, SCHWARZ, 12)
    m.tube('metall', [h(-0.07, 1.5), h(-0.03, 1.36), h(0.0, 1.2)], 0.009, '#8a8a84', 7)
    # kleines Schild am Pfosten, ohne lesbaren Text
    s = d
    c = np.array((x, 0.36, z)) + np.array((-0.03, 0, -0.075))
    with m.at(tuple(c), 200):
        m.box('lack', (-0.1, -0.045, -0.006), (0.1, 0.045, 0.004), '#e6e7e4', bevel=0.003)
        if m.full:
            for i in range(11):
                m.box('stoff', (-0.075 + i * 0.0135, -0.008, 0.004), (-0.066 + i * 0.0135, 0.008, 0.0045), '#4a4d52')


def linsen(m: Model):
    """Wasserlinsen in Teppichen auf dem Weiher und ein Frosch, der herausschaut"""
    if not m.full:
        return
    g = np.random.default_rng(440)
    see = Polygon([ORT.lokal(*p) for p in ((3619.4, 720.2), (3620.7, 718.6), (3623, 718), (3625.2, 718.6), (3626, 721), (3626.1, 725), (3626.5, 728.8), (3627.9, 731.6), (3628.1, 734.2), (3626.9, 736.2), (3624.8, 736.7), (3623.3, 735.4), (3622.6, 732.4), (3622.3, 729.4), (3621.3, 726.6), (3619.9, 724.5), (3619.0, 722.4))]).buffer(-0.15)
    x0, z0, x1, z1 = see.bounds
    q = g.uniform((x0, z0), (x1, z1), (60000, 2))
    q = q[contains_xy(see, q[:, 0], q[:, 1])]
    feld = np.sin(q[:, 0] * 1.3 + 2 * np.sin(q[:, 1] * 0.9)) + np.sin(q[:, 1] * 1.7 + 1.5 * np.sin(q[:, 0] * 1.1 + 1)) + 0.5 * np.sin(q[:, 0] * 5.1 + q[:, 1] * 3.7)
    rand = np.array([see.exterior.distance(Point(p)) for p in q])
    q = q[(feld + 0.9 * np.exp(-rand * 1.6) + g.normal(0, 0.16, len(q))) > 0.75][:13000]
    k = len(q)
    w, r = g.uniform(0, 2 * np.pi, k), g.uniform(0.011, 0.022, k)
    y = WASSER + 0.035 + g.uniform(0, 0.004, k)
    e = lambda t, f=1.0: np.c_[q[:, 0] + r * f * np.cos(w + t), y, q[:, 1] + r * f * np.sin(w + t)]
    A, B, C, D = e(0), e(-1.5, 0.8), e(-3.0), e(-4.6, 0.8)
    P = np.stack([A, B, C, A, C, D], 1).reshape(-1, 3)
    P1 = np.stack([A, C, B, A, D, C], 1).reshape(-1, 3)
    n = np.cross(P[1] - P[0], P[2] - P[0])
    f = np.array([srgb(c) for c in ('#7f9a3c', '#8fa94a', '#6c8a34', '#a3b75c')])[g.integers(4, size=k)] * g.uniform(0.8, 1.1, (k, 1))
    m.tris('stoff', P if n[1] > 0 else P1, (0, 1, 0), P[:, [0, 2]], np.repeat(f, 6, 0))


def frosch(m: Model):
    if m.lod != 0:
        return
    with m.at((3.0, grund(3.0) + 0.03, -1.62), 118):
        feld = lambda P: weich([
            ellipsoid(P, (0, 0.026, -0.004), (0.021, 0.018, 0.034)), ellipsoid(P, (0, 0.036, 0.028), (0.018, 0.0125, 0.021)),
            *[ellipsoid(P, (s * 0.0105, 0.0475, 0.027), (0.0062, 0.0062, 0.0062)) for s in (-1, 1)],
            *[kapsel(P, (s * 0.014, 0.016, -0.026), (s * 0.03, 0.015, 0.002), 0.0095, 0.0068) for s in (-1, 1)],
            *[kapsel(P, (s * 0.03, 0.013, 0.002), (s * 0.024, 0.005, -0.028), 0.005, 0.0036) for s in (-1, 1)],
            *[kapsel(P, (s * 0.024, 0.004, -0.028), (s * 0.036, 0.003, 0.006), 0.0036, 0.0026) for s in (-1, 1)],
            *[kapsel(P, (s * 0.016, 0.022, 0.018), (s * 0.026, 0.004, 0.026), 0.0048, 0.003) for s in (-1, 1)],
            *[kapsel(P, (s * 0.026, 0.0035, 0.026), (s * 0.031, 0.003, 0.038), 0.0026, 0.002) for s in (-1, 1)]], 0.005)
        figur(m, feld, (-0.05, -0.004, -0.05), (0.05, 0.062, 0.058), 0.0019, '#4d5729', 'stein', 0.5, 0.0003)
        g = np.random.default_rng(450)
        for k in range(26):                                        # dunkle Flecken auf dem Rücken, heller Streif
            u, w = g.uniform(-0.9, 0.75), g.uniform(-1.25, 1.25)
            q = np.sqrt(max(0, 1 - u * u))
            r = g.uniform(0.0016, 0.0036)
            m.ball('stein', (0.0208 * q * np.sin(w), 0.0262 + 0.0178 * q * np.cos(w) - r * 0.45, -0.004 + 0.034 * u), r, g.choice(['#2b3217', '#363c1c', '#3f3a20']), 7)
        for s in (-1, 1):
            m.ball('lack', (s * 0.0142, 0.0485, 0.0285), 0.0038, '#14120c', 10)


def bauen(m: Model):
    weg(m)
    bottich(m)
    rinne(m)
    pumpe(m)
    linsen(m)
    frosch(m)
