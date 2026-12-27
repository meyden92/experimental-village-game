"""Innenraum von St. Ludwig: Schiff mit Holzdecke, Chor mit Rosette, drei Altäre, Bänke, Kanzel, Leuchter, Orgelempore.

Schiff, Chorbogen, Altäre, Leuchter, Figuren und Kanzelstiege nach einem Foto von Helmlechner (CC BY-SA 3.0, nur angesehen).
Aus dem Foto gemessen: Bildmaßstab am Chorbogen 57,9 Pixel je Meter, Kamera 19,9 m davor. Orgelempore, Rückwand und
Vorraum zeigt kein Foto, sie sind ergänzt. Wandmalerei und Altarbilder sind eigene, vereinfachte Figuren, keine Kopien.
Achsen und Lage wie in st_ludwig.py: x nach rechts, z zum Vorplatz.
"""
import numpy as np
from shapely import affinity
from shapely.geometry import LineString, Point, Polygon, box as rect
from shapely.ops import unary_union

from bau import Model, cross, opening, ring, srgb
from innen import Raum, an, ecken_dunkel, flaeche, stoff, tuerblatt
from plastik import ellipsoid, figur, kapsel, weich
from bauten.st_ludwig import M as BAU, ORT as KIRCHE

IDS = []
ORT = KIRCHE
B = BAU['sockel']                                   # Boden des Schiffs
INNEN = [[-6.5, 6.5, -35.8, -0.9, B - 0.2, 14.4]]
X, VORN, BOGEN, HINTEN = 6.5, -5.9, -31.4, -35.85     # halbe Breite, Rückwand, Chorbogen, Chorschluss
CX, KAEMPFER = 3.15, 10.1                            # Chorbogen: Radius, Kämpferhöhe
SIMS, DECKE = 13.6, 14.3
PODEST_Z, PODEST = -27.7, B + 0.48                    # Altarraum, drei Stufen
ACHSEN = (9.9, 14.6, 19.3, 24.0, 28.7)
WEISS, GRUEN, HOLZ, BANK, ROT, GOLD = '#e8e8e4', '#99a294', '#a8743f', '#76543a', '#8f2f2a', '#c99d40'
ALTAR, ALTAR2 = '#5b4032', '#765541'

SCHIFF = Raum(-X, X, VORN, BOGEN, B, SIMS, WEISS, wolken=0.05, saat=61)


def bogenform(x, y, r, unten, seg=28):
    """Rundbogenöffnung mit Radius r, Kämpfer bei y"""
    return opening('arch', x, unten, 2 * r, y - unten + r, seg=seg)


class Gemaelde:
    """Farbflächen ohne Überlappung: Was später kommt, schneidet das Frühere aus. So flimmert nichts übereinander."""

    def __init__(self, form):
        self.form, self.teile = form, []

    def add(self, q, farbe):
        q = q.buffer(0).intersection(self.form)
        if q.area < 2e-4:
            return
        self.teile = [(p.difference(q), c) for p, c in self.teile]
        self.teile.append((q, srgb(farbe) if isinstance(farbe, str) else farbe))

    def malen(self, m, z=0.0, mat='putzglatt', fein=0.004):
        for p, c in self.teile:
            m.plate(mat, p.simplify(fein) if fein else p, z, z, c, sides=False)


def rund(pts, r=0.05):
    return Polygon(pts).buffer(0).buffer(r, quad_segs=3).buffer(-1.6 * r, quad_segs=3).buffer(0.6 * r, quad_segs=3)


def gestalt(g, x, y, h, bild, gewand='#a3705c', mantel='#c3b79c', haut='#c9a78c', haar='#6d5b47', blick=1, arm=(0.5, 0.75), schein=None, knien=False):
    """Stehende oder kniende Figur im Faltengewand, Füße bei (x, y)"""
    s = blick
    if knien:
        h = h * 1.25
    k = 0.72 if knien else 1.0                       # Schulterhöhe rutscht beim Knien nach unten
    P = lambda u, v: (x + s * u * h, y + v * h)
    top = 0.8 * k
    saum = [P(-0.17 - 0.1 * knien, 0.0), P(-0.05, -0.012), P(0.08, 0.01), P(0.2 + 0.08 * knien, 0.0)]
    koerper = rund([*saum, P(0.15, 0.3 * k), P(0.12, 0.52 * k), P(0.135, top - 0.03), P(0.05, top + 0.035), P(-0.06, top + 0.03), P(-0.135, top - 0.05),
                    P(-0.12, 0.45 * k), P(-0.19, 0.22 * k)], 0.02 * h)
    c = srgb(gewand)
    bild.add(koerper, c)
    # Arme: der vordere greift aus, der hintere liegt an
    for (u, v), t in ((arm, 1.06), ((0.12, 0.42 * k), 0.82)):
        ell = P(u * 0.45 + 0.05, (top + v * k) / 2 - 0.05)
        aermel = LineString([P(0.02 if t > 1 else -0.09, top - 0.05), ell, P(u * 0.86, v * k)]).buffer(0.042 * h, quad_segs=3)
        bild.add(aermel, c * t)
        bild.add(Point(P(u, v * k)).buffer(0.026 * h, quad_segs=4), haut)
    # Mantel über einer Schulter
    mc = srgb(mantel)
    bild.add(rund([P(-0.14, top - 0.04), P(-0.02, top + 0.02), P(0.02, 0.6 * k), P(0.14, 0.34 * k), P(0.1, 0.16 * k), P(-0.06, 0.2 * k), P(-0.21, 0.05), P(-0.18, 0.4 * k)], 0.015 * h), mc)
    for _ in range(9):                               # Falten: schmale Linsen
        u0, u1 = g.uniform(-0.12, 0.11), g.uniform(-0.17, 0.17)
        v0, v1 = g.uniform(0.35, top - 0.08), g.uniform(0.02, 0.22)
        if knien:
            v0 *= 0.8
        a, b = np.array(P(u0, v0)), np.array(P(u1, v1))
        q = np.array([-(b - a)[1], (b - a)[0]]) / np.linalg.norm(b - a) * h * g.uniform(0.006, 0.014)
        mitte = (a + b) / 2 + q * g.uniform(-2, 2)
        falte = Polygon([a, mitte + q, b, mitte - q]).intersection(koerper)
        bild.add(falte, (mc if u0 < 0 else c) * (0.7 if g.random() < 0.65 else 1.25))
    kopf = P(0.02, top + 0.105)
    if schein:
        bild.add(Point(kopf).buffer(0.1 * h, quad_segs=5), schein)
    bild.add(affinity.translate(affinity.scale(Point(0, 0).buffer(1, quad_segs=5), 0.062 * h, 0.075 * h), kopf[0] - s * 0.012 * h, kopf[1] + 0.012 * h), haar)
    bild.add(affinity.translate(affinity.scale(Point(0, 0).buffer(1, quad_segs=4), 0.042 * h, 0.058 * h), kopf[0] + s * 0.012 * h, kopf[1] - 0.004 * h), haut)
    bild.add(rect(kopf[0] - 0.02 * h, kopf[1] - 0.085 * h, kopf[0] + 0.02 * h, kopf[1] - 0.05 * h), srgb(haut) * 0.8)


def fresko(m: Model, form, saat, figuren):
    """Wandbild in gedämpften Tönen: ziehende Wolken, Bodenwelle, Figuren"""
    if not m.full:
        m.plate('putzglatt', form, 0.004, 0.004, '#8b8f86', sides=False)
        return
    g = np.random.default_rng(saat)
    x0, y0, x1, y1 = form.bounds
    b = Gemaelde(form)
    b.add(form, '#8c9188')
    for _ in range(int((x1 - x0) * 4)):
        x, y, l, d = g.uniform(x0, x1), g.uniform(y0 + 0.3, y1), g.uniform(0.7, 2.6), g.uniform(0.03, 0.13)
        t = np.linspace(-1, 1, 7)
        o = y + 0.08 * np.sin(t * 2 + g.uniform(0, 6))
        q = Polygon([*zip(x + t * l, o + d * (1 - t * t)), *zip(x + t[::-1] * l, o[::-1] - d * 0.6 * (1 - t * t))])
        b.add(q, srgb(['#a9aa9c', '#777e79', '#9ba199', '#b3ad98', '#848a86', '#a39c86'][g.integers(6)]) * g.uniform(0.9, 1.08))
    t = np.linspace(x0, x1, 24)
    for k, c in ((0.62, '#7d7f6f'), (0.3, '#6d6b5c')):
        o = y0 + k + 0.16 * np.sin(t * 1.3 + g.uniform(0, 6)) + 0.07 * np.sin(t * 3.1)
        b.add(Polygon([(x0, y0), (x1, y0), *zip(t[::-1], o[::-1])]), c)
    for f in figuren:
        gestalt(g, bild=b, **f)
    m.plate('putzglatt', form, -0.012, -0.012, '#83877e', sides=False)
    b.malen(m, 0.0)


def wand_mit_bild(m: Model, wand, frei, saat, figuren, unten=KAEMPFER):
    """Unten weiß, darüber das Wandbild bis zum Gesims. In der Wandebene geteilt, nichts liegt übereinander"""
    x0, _, x1, y1 = frei.bounds
    weiss, oben = frei.intersection(rect(x0, 0, x1, unten)), frei.intersection(rect(x0, unten, x1, y1))
    flaeche(m, 'putzglatt', weiss, 0, WEISS, saat, zelle=0.6, wolken=0.05, licht=ecken_dunkel(x1, 20, B))
    fresko(m, oben, saat, figuren)


# ---------------------------------------------------------------- Raumhülle


def fenster(m: Model, u):
    """Schräge Laibung bis zur Scheibe des Außenbaus, Bleifelder und farbiger Randstreifen"""
    innen, aussen = opening('arch', u, 4.45, 2.12, 8.35, seg=16), opening('arch', u, 4.85, 1.35, 7.55, seg=16)
    a, b = (np.array(q.exterior.coords)[:-1] for q in (innen, aussen))
    t = 0.47
    for i in range(len(a)):
        j = (i + 1) % len(a)
        m.quad('putzglatt', (*a[i], 0), (*a[j], 0), (*b[j], -t), (*b[i], -t), '#edeeec' if a[i][1] > 4.5 or a[j][1] > 4.5 else '#dddcd6')
    if not m.full:
        return
    x0, y0, x1, y1 = aussen.bounds
    rand = aussen.difference(aussen.buffer(-0.13, join_style='mitre'))
    g = np.random.default_rng(int(u * 10))
    farben = ['#4f7d5c', '#b98a35', '#7d9f86', '#d8d2b0', '#8c4a3a', '#5a7f96']
    # Buntglas bekommt sein Licht von draußen: Normale nach oben statt in den Raum
    zeilen = np.arange(y0, y1, 0.17)
    for k, y in enumerate(zeilen):
        for s in (rect(x0, y, u, y + 0.16), rect(u, y, x1, y + 0.16)):
            scheibe(m, rand.intersection(s), farben[(k + int(g.integers(2))) % 6], -t + 0.004)
    blei = [ring(aussen.buffer(-0.145, join_style='mitre'), 0.02), ring(aussen.buffer(-0.03, join_style='mitre'), 0.03)]
    blei += [rect(x0, y, x1, y + (0.035 if k % 3 == 0 else 0.012)) for k, y in enumerate(np.arange(y0 + 0.2, y1, 0.31))]
    blei += [rect(x - 0.007, y0, x + 0.007, y1) for x in np.linspace(x0, x1, 6)[1:-1]]
    m.plate('metall', unary_union(blei).intersection(aussen), -t + 0.01, -t + 0.01, '#23262a', sides=False)


def scheibe(m: Model, form, farbe, z):
    from bau import polygons, triangulate
    c = srgb(farbe) if isinstance(farbe, str) else farbe
    for q in polygons(form):
        pts, idx = triangulate(q)
        f = pts[idx].reshape(-1, 2)
        m.tris('lack', np.c_[f, np.full(len(f), z)], m.frame[:3, :3].T @ np.array((0, 1.0, 0)), f, c * 1.15)


def rosette(m: Model, y, z):
    """Sechspass wie außen, von innen bunt"""
    c = Point(0, y)
    pass_ = [Point(0.94 * np.sin(a), y + 0.94 * np.cos(a)).buffer(0.47, quad_segs=8) for a in np.arange(6) * np.pi / 3]
    innen = c.buffer(0.7, quad_segs=10)
    offen = unary_union([*pass_, innen])
    zwickel = [Polygon([(1.3 * np.sin(a - 0.22), y + 1.3 * np.cos(a - 0.22)), (1.36 * np.sin(a), y + 1.36 * np.cos(a)), (1.3 * np.sin(a + 0.22), y + 1.3 * np.cos(a + 0.22)),
                        (1.04 * np.sin(a), y + 1.04 * np.cos(a))]).difference(offen.buffer(0.06)) for a in np.arange(6) * np.pi / 3 + np.pi / 6]
    kreis = lambda r: c.buffer(r, quad_segs=14)
    if not m.full:
        m.plate('putzglatt', kreis(1.6), z + 0.02, z + 0.02, '#8fa3b8', sides=False)
        return
    steg = kreis(1.62).difference(offen).difference(unary_union(zwickel))
    m.plate('putzglatt', steg, z - 0.12, z, WEISS)
    g = np.random.default_rng(5)
    zg = z - 0.1
    strahl = ['#2f56a8', '#e6e3d2', '#b8322e', '#e9c85a', '#3a7fbd', '#e9e6da', '#2c8a72', '#d9d4e4']
    n = 24
    for i in range(n):
        a0, a1 = 2 * np.pi * i / n + 0.012, 2 * np.pi * (i + 1) / n - 0.012
        for r0, r1, off in ((0.2, 0.44, 0), (0.45, 0.69, 3)):
            q = Polygon([(r * np.sin(a), y + r * np.cos(a)) for r, a in ((r0, a0), (r1, a0), (r1, a1), (r0, a1))])
            scheibe(m, q, strahl[(i + off) % 8], zg)
    scheibe(m, c.buffer(0.18), '#e8c44e', zg)
    for i, p in enumerate(pass_):
        feld = p.difference(innen.buffer(0.02)).buffer(-0.02)
        b = Gemaelde(feld)
        b.add(feld, ['#dfe4ea', '#e8e2d2'][i % 2])
        cx, cy = p.centroid.coords[0]
        for _ in range(9):
            q = Point(cx + g.normal(0, 0.2), cy + g.normal(0, 0.2)).buffer(g.uniform(0.06, 0.15), quad_segs=2)
            b.add(affinity.rotate(affinity.scale(q, 1.5, 0.7), g.uniform(0, 180)), ['#c43b32', '#e3b13c', '#3d68b5', '#3f8f64', '#f1efe8', '#c98a5b'][g.integers(6)])
        for q, f in b.teile:
            scheibe(m, q.buffer(-0.006), f, zg)
    for q in zwickel:
        scheibe(m, q, '#eef0f2', zg)
    m.plate('metall', offen, zg - 0.01, zg - 0.01, '#15171a', sides=False)


def huelle(m: Model):
    r = SCHIFF
    fig = [
        # linke Wand, von hinten nach vorn erzählt
        [dict(x=0.9 + 4.7 * i + d, y=KAEMPFER + 0.12, h=h, gewand=c, mantel=k, blick=s, arm=a, schein=e) for i in range(5) for d, h, c, k, s, a, e in (
            (0.0, 2.75, ['#8d6a58', '#7f7a68', '#94624f', '#7c6f74', '#8f7a5a'][i], '#b9ae95', 1, (0.24, 0.66), None),
            (0.95, 2.9, ['#a89d84', '#8c5f4f', '#a49a86', '#93866c', '#8a5e52'][i], '#8a8f85', -1, (0.2, 0.55 + 0.06 * i), '#c2b27c' if i % 2 else None))],
        [dict(x=0.7 + 4.7 * i + d, y=KAEMPFER + 0.12, h=h, gewand=c, mantel=k, blick=s, arm=a, schein=e) for i in range(5) for d, h, c, k, s, a, e in (
            (0.0, 2.85, ['#7f7466', '#95604c', '#8a8272', '#8b5a4b', '#7d7768'][i], '#aba48f', 1, (0.2, 0.6), '#c2b27c' if i % 2 == 0 else None),
            (0.95, 2.7, ['#99654f', '#a0957d', '#8f6552', '#9b927d', '#94604d'][i], '#7c827c', -1, (0.26, 0.72), None))],
    ]
    for w, saat, figuren in (('l', 71, fig[0]), ('r', 72, fig[1])):
        a, b = r.wand(w)
        with m.facing(a, b) as L:
            ort = (lambda t: t + VORN) if w == 'l' else (lambda t: -t - BOGEN)
            us = [ort(t) for t in ACHSEN]
            loch = unary_union([opening('arch', u, 4.45, 2.12, 8.35, seg=16) for u in us])
            tuer = rect(ort(6.75) - 0.6, 0, ort(6.75) + 0.6, B + 2.3)
            frei = rect(0, B, L, SIMS).difference(loch) if m.visible else rect(0, B, L, SIMS)
            if m.visible and w == 'r':
                frei = frei.difference(tuer)
            # Figuren stehen in den Wandfeldern zwischen den Fenstern
            pfeiler = sorted([0.0, *[u for u in us], L])
            felder = [(p + q) / 2 for p, q in zip(pfeiler, pfeiler[1:])]
            for i, f in enumerate(figuren):
                f['x'] = felder[min(i // 2, len(felder) - 1)] + (-0.62 if i % 2 == 0 else 0.62)
            wand_mit_bild(m, w, frei, saat, figuren)
            if m.visible:
                for u in us:
                    fenster(m, u)
                if w == 'r':
                    u = ort(6.75)
                    m.box('holz', (u - 0.6, B, -0.12), (u + 0.6, B + 2.3, -0.06), '#6d4529')
                    m.rim('putzglatt', tuer, -0.12, 0, WEISS, inward=True)
    # Chorbogenwand
    with m.at((0, 0, BOGEN)):
        loch = bogenform(0, KAEMPFER, CX, B)
        frei = rect(-X, B, X, SIMS).difference(loch)
        y = KAEMPFER
        figuren = [dict(x=-5.75, y=y + 0.1, h=2.2, gewand='#8c8570', mantel='#a6a08c', blick=1, arm=(0.22, 0.6)),
                   dict(x=-5.1, y=y + 0.1, h=1.7, gewand='#9b8d72', mantel='#837f70', blick=1, arm=(0.3, 0.8), knien=True),
                   dict(x=-4.35, y=y + 0.06, h=1.6, gewand='#7f7b6c', mantel='#b0a68c', blick=-1, arm=(0.24, 0.7), knien=True),
                   dict(x=-3.85, y=y + 0.35, h=2.75, gewand='#b7a488', mantel='#9c5546', blick=1, arm=(0.5, 0.86), schein='#c9b87e'),
                   dict(x=3.95, y=y + 0.4, h=2.75, gewand='#a45c4c', mantel='#8e8f86', blick=-1, arm=(0.36, 0.88), schein='#c9b87e'),
                   dict(x=4.75, y=y + 0.08, h=1.75, gewand='#aaa089', mantel='#80796a', blick=-1, arm=(0.24, 0.75), knien=True),
                   dict(x=5.3, y=y + 0.05, h=1.55, gewand='#8a7a64', mantel='#a39a84', blick=-1, arm=(0.2, 0.7), knien=True),
                   dict(x=5.95, y=y + 0.12, h=2.15, gewand='#7c5548', mantel='#8f8b7c', blick=-1, arm=(0.24, 0.62))]
        if m.visible:
            wand_mit_bild(m, 'h', frei, 73, figuren)
        else:
            m.plate('putzglatt', frei, 0, 0, WEISS, sides=False)
        if m.visible:
            # Bogenlauf: olivgoldener Wulst mit hellem Rand, endet am Kämpfer
            halb = rect(-9, KAEMPFER, 9, 20)
            m.plate('putzglatt', bogenform(0, KAEMPFER, CX + 0.34, B).difference(bogenform(0, KAEMPFER, CX + 0.1, B)).intersection(halb), 0, 0.05, '#8f8a63')
            m.plate('putzglatt', bogenform(0, KAEMPFER, CX + 0.1, B).difference(loch).intersection(halb), 0, 0.08, '#dcd8c4')
    # Chor: Seitenwände, Tonne, Chorschluss
    for s in (-1, 1):
        a, b = ((-CX, BOGEN), (-CX, HINTEN)) if s < 0 else ((CX, HINTEN), (CX, BOGEN))
        with m.facing(a, b) as L:
            flaeche(m, 'putzglatt', rect(0, B, L, KAEMPFER), 0, '#dcdedf', 74 + s, zelle=0.6, wolken=0.04)
    with m.at((0, 0, HINTEN)):
        q = bogenform(0, KAEMPFER, CX, B)
        rose = Point(0, BAU['chor_rose']).buffer(1.62, quad_segs=14)
        flaeche(m, 'putzglatt', q.difference(rose) if m.visible else q, 0, '#d9dbdd', 77, zelle=0.6, wolken=0.04)
        if m.visible:
            m.rim('putzglatt', rose, -0.3, 0, WEISS, inward=True)
            m.plate('putzglatt', Point(0, BAU['chor_rose']).buffer(2.42, quad_segs=14).difference(Point(0, BAU['chor_rose']).buffer(2.3, quad_segs=14)), 0, 0.05, '#e4e5e3')
            rosette(m, BAU['chor_rose'], -0.2)
    if m.visible:
        t = np.linspace(0, np.pi, 25 if m.full else 9)
        zs = np.linspace(BOGEN, HINTEN, 5)
        P = np.array([[(CX * np.cos(a), KAEMPFER + CX * np.sin(a), z) for a in t] for z in zs])
        N = np.array([[(-np.cos(a), 0.15, 0.6) for a in t] for _ in zs])
        N /= np.linalg.norm(N, axis=-1, keepdims=True)
        m.grid('putzglatt', P, N, '#d2d5d8', t * CX, zs)
        decke(m)
    boden(m)


def decke(m: Model):
    weg = [(-X, VORN), (-X, BOGEN), (X, BOGEN), (X, VORN)]
    # Gesims, Kehle, Rahmen der Holzdecke
    m.sweep('putzglatt', weg, [(0, SIMS - 0.12), (0.07, SIMS - 0.1), (0.07, SIMS - 0.03), (0.14, SIMS), (0.14, SIMS + 0.05)], '#e6e6df', closed=True)
    m.sweep('putzglatt', weg, [(0.14, SIMS + 0.05), (0.3, SIMS + 0.32), (0.62, SIMS + 0.56), (1.0, DECKE - 0.06)], GRUEN, closed=True)
    m.sweep('putzglatt', weg, [(1.0, DECKE - 0.06), (1.0, DECKE - 0.09), (1.08, DECKE - 0.09), (1.08, DECKE + 0.02)], '#e6e6df', closed=True)
    b, t = 2 * X - 2.16, VORN - BOGEN - 2.16
    with m.at((-X + 1.08, DECKE, BOGEN + 1.08), axes=((1, 0, 0), (0, 0, 1), (0, -1, 0))):
        if not m.full:
            m.plate('holz', rect(0, 0, b, t), 0, 0, HOLZ, sides=False)
            return
        nx, nz = 5, 10
        g = np.random.default_rng(9)
        for i in range(nx):
            for j in range(nz):
                q = rect(b * i / nx + 0.012, t * j / nz + 0.012, b * (i + 1) / nx - 0.012, t * (j + 1) / nz - 0.012)
                # Normale zur Seite: Das Licht vom Boden zurück rechnet das Spiel nicht
                flaeche(m, 'holz', q, 0, srgb_hex(HOLZ, g.uniform(0.93, 1.07)), int(g.integers(99)), zelle=1.2, wolken=0.05, normale=(-0.8, 0.6, 0))
        m.plate('holz', rect(0, 0, b, t), -0.02, -0.02, '#3c2716', sides=False)
        for i in range(nx):
            for j in range(1, nz, 3):
                for d in (-0.35, 0.35):
                    m.plate('metall', Point(b * (i + 0.5) / nx + d, t * (j + 0.5) / nz).buffer(0.05, quad_segs=3), 0.004, 0.004, '#f2efe4', sides=False)


def srgb_hex(code, k):
    return '#%02x%02x%02x' % tuple(int(min(255, int(code[i:i + 2], 16) * k)) for i in (1, 3, 5))


def boden(m: Model):
    if m.lod == 2:
        m.box('stein', (-X, B - 0.25, BOGEN), (X, B, VORN), '#ffffff')
        m.box('stein', (-2.1, B - 0.25, VORN), (2.1, B, -0.3), '#ffffff')
        for i in range(3):
            m.box('stein', (-X, B - 0.2, BOGEN), (X, B + 0.16 * (i + 1), PODEST_Z - 0.32 * i), '#ffffff', skip='y-z-')
        m.box('stein', (-CX, B, HINTEN), (CX, PODEST, BOGEN + 0.1), '#ffffff', skip='y-z+')
        return
    g = np.random.default_rng(3)

    def platten(x0, x1, z0, z1, y, a=0.5, farbe='#bdb6a6'):
        if not m.full:
            m.quad('stein', (x0, y, z1), (x1, y, z1), (x1, y, z0), (x0, y, z0), farbe)
            return
        nx, nz = max(1, round((x1 - x0) / a)), max(1, round((z1 - z0) / a))
        X_, Z_ = np.linspace(x0, x1, nx + 1), np.linspace(z0, z1, nz + 1)
        m.quad('putzglatt', (x0, y - 0.004, z1), (x1, y - 0.004, z1), (x1, y - 0.004, z0), (x0, y - 0.004, z0), '#7e786c')
        for i in range(nx):
            for j in range(nz):
                p, q, u, v = X_[i] + 0.004, X_[i + 1] - 0.004, Z_[j] + 0.004, Z_[j + 1] - 0.004
                m.quad('stein', (p, y, v), (q, y, v), (q, y, u), (p, y, u), srgb(farbe) * g.uniform(0.88, 1.08))

    platten(-X, X, PODEST_Z, VORN, B)
    platten(-2.1, 2.1, VORN, -0.72, B)
    for i in range(3):
        z = PODEST_Z - 0.32 * i
        m.box('stein', (-X, B + 0.16 * i - 0.01, BOGEN if i == 2 else z - 0.36), (X, B + 0.16 * (i + 1) - (0.006 if i == 2 else 0), z), '#d3cdbf', bevel=0.01, skip='y-z-')
    platten(-X, X, BOGEN, PODEST_Z - 0.7, PODEST, 0.45, '#c9c2b2')
    platten(-CX, CX, HINTEN, BOGEN, PODEST, 0.45, '#c9c2b2')
    # Läufer im Mittelgang, Teppich vor dem Altar
    m.box('stoff', (-0.7, B, PODEST_Z + 0.25), (0.7, B + 0.012, VORN - 0.6), '#8a3b2c', skip='y-')
    m.box('stoff', (-1.9, PODEST, -31.2), (1.9, PODEST + 0.012, -28.7), '#7a2a2a', skip='y-')


def vorraum(m: Model):
    """Unter dem Turm: vom Portal ins Schiff"""
    b, h, tuer = 2.1, 6.25, 1.05
    for a, c in (((-b, -0.72), (-b, VORN)), ((b, VORN), (b, -0.72))):
        with m.facing(a, c) as L:
            flaeche(m, 'putzglatt', rect(0, B, L, h), 0, WEISS, 81, zelle=0.7, licht=ecken_dunkel(L, h, B))
    o = opening('arch', 0, B, 2 * tuer, 3.0, seg=16)
    wand = rect(-b, B, b, h).difference(o)
    with m.at((0, 0, VORN + 0.22)):
        m.plate('putzglatt', wand, 0, 0, WEISS, sides=False)
        m.rim('putzglatt', o, -0.22, 0, WEISS, inward=True, skip_bottom=B)
    with m.at((0, 0, VORN), 180):
        m.plate('putzglatt', rect(-X, B, X, SIMS).difference(o), 0, 0, WEISS, sides=False)
    with m.at((0, 0, -0.72), 180):                      # Innenseite der Portalwand
        t, top = BAU['tuer'], BAU['tuer_oben']
        m.plate('putzglatt', rect(-b, B, b, h).difference(rect(-t, B - 1, t, top)), 0, 0, WEISS, sides=False)
    if m.visible:
        with m.at((-b, h, VORN), axes=((1, 0, 0), (0, 0, 1), (0, -1, 0))):
            flaeche(m, 'putzglatt', rect(0, 0, 2 * b, -0.72 - VORN), 0, WEISS, 83, zelle=0.8, normale=(0, 1, 0))
    # Portal und Innentür stehen offen
    t = BAU['tuer']
    for s in (-1, 1):
        tuerblatt(m, (s * t, -0.76), 90 + s * 8, t - 0.03, 3.05, B, '#4a3123', ((0.03, 0.2), (0.24, 0.5), (0.54, 0.72), (0.76, 0.95)))
        tuerblatt(m, (s * tuer, VORN - 0.02), 90 - s * 78 if s > 0 else 168, 0.98, 2.15, B, '#7b5231')


# ---------------------------------------------------------------- Ausstattung


def baenke(m: Model):
    c, d = srgb(BANK), srgb('#4f3826')
    wange = rund([(-0.02, 0), (0.46, 0), (0.44, 0.34), (0.5, 0.42), (0.44, 0.5), (0.2, 0.56), (0.13, 0.7), (0.16, 0.84), (0.09, 0.93), (-0.03, 0.9), (-0.06, 0.75), (0.0, 0.5)], 0.02).simplify(0.004)
    for z in np.arange(-10.2, PODEST_Z + 1.2, -0.95):
        for s in (-1, 1):
            a, b = (0.95, 5.75) if s > 0 else (-5.75, -0.95)
            with m.at((0, B, z)):
                if m.lod == 2:
                    m.box('holz', (a, 0.36, -0.42), (b, 0.44, -0.02), c)
                    m.box('holz', (a, 0.44, -0.02), (b, 0.94, 0.05), c)
                    k = a if s > 0 else b
                    m.box('holz', (k - 0.04, 0, -0.46), (k + 0.04, 0.9, 0.05), c)
                    continue
                if m.lod == 1:
                    m.box('holz', (a, 0.1, -0.4), (b, 0.44, 0.02), c, skip='y-')
                    m.box('holz', (a, 0.44, -0.02), (b, 0.92, 0.04), c, skip='y-')
                    continue
                m.box('holz', (a, 0.4, -0.42), (b, 0.435, -0.02), c * 1.05)
                m.box('holz', (a, 0.46, -0.01), (b, 0.88, 0.018), c * 0.9)
                m.box('holz', (a, 0.88, -0.03), (b, 0.915, 0.14), d)           # Buchablage der nächsten Reihe
                m.box('holz', (a, 0.12, 0.22), (b, 0.16, 0.36), d)             # Kniebrett
                for x in (a, b):
                    with m.at((x - 0.03, 0, 0.05), axes=((0, 0, -1), (0, 1, 0), (1, 0, 0))):
                        m.plate('holz', wange, 0, 0.06, c * 1.12, back=True)


def heilige(m: Model, h, farbe, mat='lack', saat=0, stab=False, fluegel=False, akzent=None, anteil=0.22):
    """Schnitzfigur im Faltengewand, Füße bei y = 0, Blick nach +z"""
    if m.lod == 1:
        m.box(mat, (-0.14 * h, 0, -0.1 * h), (0.14 * h, h, 0.1 * h), farbe)
        return
    if m.lod == 2:
        return
    g = np.random.default_rng(saat)
    ph = g.uniform(0, 6.3, 3)
    s = 1 if saat % 2 else -1

    def feld(P):
        q = P / h
        x, y, z = q[..., 0], q[..., 1], q[..., 2]
        w = np.arctan2(z, x)
        falten = 0.009 * np.sin(w * 9 + ph[0] + 2.2 * np.sin(y * 5 + ph[1])) * np.clip(1 - y / 0.8, 0.15, 1)
        rock = kapsel(q, (0.015 * s, 0.05, 0), (0, 0.55, 0), 0.155, 0.1) + falten
        brust = ellipsoid(q, (0, 0.68, 0), (0.13, 0.16, 0.09))
        kopf = ellipsoid(q, (0.012 * s, 0.915, 0.015), (0.052, 0.07, 0.058))
        hals = kapsel(q, (0, 0.8, 0), (0, 0.88, 0.01), 0.032)
        haar = ellipsoid(q, (0.01 * s, 0.925, -0.012), (0.062, 0.072, 0.056))
        a1 = weich([kapsel(q, (0.12 * s, 0.76, 0), (0.17 * s, 0.6, 0.05), 0.043), kapsel(q, (0.17 * s, 0.6, 0.05), (0.06 * s, 0.63, 0.13), 0.035)], 0.02)
        a2 = weich([kapsel(q, (-0.12 * s, 0.76, 0), (-0.16 * s, 0.58, 0.04), 0.043), kapsel(q, (-0.16 * s, 0.58, 0.04), (-0.12 * s, 0.5, 0.13), 0.034)], 0.02)
        mantel = kapsel(q, (-0.06 * s, 0.72, 0.045), (0.09 * s, 0.33, 0.07), 0.07, 0.085) + falten * 0.8
        teile = [rock, brust, a1, a2, mantel, hals, kopf, haar]
        if fluegel:
            for k in (-1, 1):
                teile.append(ellipsoid(q, (k * 0.17, 0.72, -0.08), (0.075, 0.25, 0.028)))
        d = weich(teile, 0.022)
        return np.maximum(d, 0.006 - y) * h

    r = 0.27 * h
    figur(m, feld, (-r, -0.01, -0.22 * h), (r, 1.03 * h, 0.24 * h), h / 62, farbe, mat, anteil, schmutz=0.6)
    if stab:
        m.tube('gold', [(-0.13 * s * h, 0, 0.14 * h), (-0.12 * s * h, 1.02 * h, 0.13 * h)], 0.009 * h, akzent or GOLD, 6)


def fiale(m: Model, x, y, z, h, b=0.07, farbe=ALTAR2):
    """Türmchen mit Krabben und Kreuzblume"""
    m.box('holz', (x - b, y, z - b), (x + b, y + h * 0.42, z + b), farbe, skip='y-')
    if not m.full:
        return
    m.box('gold', (x - b * 1.25, y + h * 0.4, z - b * 1.25), (x + b * 1.25, y + h * 0.45, z + b * 1.25), GOLD)
    with m.at((x, y, z), 45):
        m.lathe('holz', [(b * 1.25, h * 0.45), (0.012, h * 0.93)], (0, 0, 0), farbe, 4)
    for k in (0.55, 0.68, 0.8):
        r = b * 1.0 * (0.95 - k) / 0.5 + 0.012
        for a in range(4):
            m.ball('gold', (x + r * np.cos(a * np.pi / 2), y + h * k, z + r * np.sin(a * np.pi / 2)), 0.02, GOLD, 5)
    m.ball('gold', (x, y + h * 0.95, z), 0.032, GOLD, 6)


def saeule(m: Model, x, y0, y1, z, r=0.055, farbe='#66392c'):
    if not m.full:
        m.box('holz', (x - r, y0, z - r), (x + r, y1, z + r), farbe)
        return
    h = y1 - y0
    m.lathe('gold', [(r * 1.7, 0), (r * 1.7, 0.03), (r * 1.2, 0.06), (r * 1.4, 0.09), (r, 0.12)], (x, y0, z), GOLD, 10)
    m.lathe('lack', [(r, 0.12), (r * 0.94, h - 0.16)], (x, y0, z), farbe, 10)
    m.lathe('gold', [(r * 1.15, 0), (r * 1.25, 0.04), (r * 1.15, 0.05)], (x, y0 + h * 0.42, z), GOLD, 10)
    m.lathe('gold', [(r, h - 0.16), (r * 1.2, h - 0.13), (r * 1.15, h - 0.09), (r * 1.9, h - 0.03), (r * 1.9, h)], (x, y0, z), GOLD, 10)


def wimperg(m: Model, x, y, b, h, z, farbe=ALTAR2, tiefe=0.12):
    """Spitzgiebel mit Goldrand und Krabben, Mitte unten bei (x, y)"""
    q = Polygon([(x - b / 2, y), (x + b / 2, y), (x, y + h)])
    m.plate('holz', q, z - tiefe, z, farbe, back=True)
    if not m.full:
        return
    m.plate('gold', q.difference(q.buffer(-0.045, join_style='mitre')), z, z + 0.03, GOLD)
    m.plate('gold', Point(x, y + h * 0.33).buffer(b * 0.1, quad_segs=5).difference(Point(x, y + h * 0.33).buffer(b * 0.065, quad_segs=5)), z, z + 0.02, GOLD)
    for s in (-1, 1):
        for k in np.linspace(0.12, 0.88, max(3, int(h / 0.13))):
            m.ball('gold', (x + s * (b / 2) * (1 - k) + s * 0.02, y + h * k + 0.02, z - tiefe / 2), 0.03, GOLD, 5)
    m.lathe('gold', [(0.02, 0), (0.06, 0.05), (0.02, 0.09), (0.045, 0.13), (0.004, 0.2)], (x, y + h - 0.02, z - tiefe / 2), GOLD, 8)


def bildtafel(m: Model, x, y, b, h, z, saat, gewand, mantel, grund, kind=False):
    """Altarblatt im Rundbogen mit Goldrahmen: Heiliger vor Landschaft"""
    q = opening('arch', x, y, b, h, seg=14)
    if not m.full:
        m.plate('lack', q, z, z, grund, sides=False)
        return
    m.plate('gold', q.buffer(0.07, quad_segs=3).difference(q), z - 0.02, z + 0.05, GOLD)
    g = np.random.default_rng(saat)
    t = Gemaelde(q)
    t.add(q, grund)
    c = srgb(grund)
    for k in range(5):
        t.add(affinity.scale(Point(x + g.uniform(-b, b) * 0.4, y + h * g.uniform(0.45, 0.95)).buffer(0.22, quad_segs=4), 1.6, 0.7), c * g.uniform(0.7, 1.7))
    t.add(affinity.scale(Point(x, y + h * 0.8).buffer(b * 0.36, quad_segs=6), 1, 1.1), c * 2.2)
    t.add(rect(x - b, y, x + b, y + h * 0.16), '#4c4433')
    gestalt(g, x, y + h * 0.07, h * 0.82, t, gewand, mantel, '#d8b094', '#5a3c28', 1, (0.2, 0.62), '#e2c15c')
    if kind:
        gestalt(g, x - b * 0.2, y + h * 0.07, h * 0.45, t, '#b9423a', '#e8dcc0', '#dfb99c', '#7a5534', 1, (0.2, 0.7), '#e2c15c')
    t.malen(m, z, 'lack', 0.004)


def kerze(m: Model, x, y, z, h=0.45, halter=0.22):
    if not m.full:
        return
    m.lathe('gold', [(0.055, 0), (0.05, 0.02), (0.016, 0.05), (0.022, halter * 0.5), (0.014, halter * 0.8), (0.045, halter)], (x, y, z), GOLD, 8)
    m.tube('stoff', [(x, y + halter, z), (x, y + halter + h, z)], 0.016, '#f3eedd', 7)


def strauss(m: Model, x, y, z, farben, r=0.13, topf='#e9e6de', saat=1):
    if not m.full:
        return
    g = np.random.default_rng(saat)
    m.lathe('lack', [(r * 0.45, 0), (r * 0.6, r * 1.1), (r * 0.55, r * 1.1)], (x, y, z), topf, 10)
    for _ in range(26):
        d = g.normal(0, 1, 3)
        d /= np.linalg.norm(d)
        p = np.array((x, y + r * 1.9, z)) + d * r * np.array((1, 0.85, 1)) * g.uniform(0.6, 1.05)
        gruen = g.random() < 0.45
        m.ball('stoff', p, r * g.uniform(0.17, 0.27), '#3f5f30' if gruen else farben[g.integers(len(farben))], 5)


def mensa(m: Model, b, t, h, felder=3, rosette_=False):
    """Altartisch mit Goldfeldern, Leinentuch und Spitze. Rückseite bei z = 0"""
    m.box('holz', (-b / 2 + 0.12, 0, 0), (b / 2 - 0.12, h - 0.07, t - 0.08), '#7b5a40', bevel=0.01, skip='y-')
    m.box('holz', (-b / 2, h - 0.07, 0), (b / 2, h, t), '#5a3a2a', bevel=0.01)
    if not m.visible:
        return
    m.box('stoff', (-b / 2 - 0.01, h, 0.05), (b / 2 + 0.01, h + 0.008, t + 0.012), '#efede6', skip='y-')
    if not m.full:
        return
    # Tuch hängt vorn über, unten Spitze aus kleinen Bögen
    n = int(b / 0.09)
    y0 = h - 0.17
    m.quad('stoff', (-b / 2, y0, t + 0.012), (b / 2, y0, t + 0.012), (b / 2, h + 0.008, t + 0.012), (-b / 2, h + 0.008, t + 0.012), '#efede6')
    for i in range(n):
        x = -b / 2 + b * (i + 0.5) / n
        q = Point(x, y0).buffer(b / n / 2, quad_segs=4).intersection(rect(-9, 0, 9, y0)).difference(Point(x, y0 - 0.015).buffer(0.012, quad_segs=3))
        m.plate('stoff', q, t + 0.012, t + 0.012, '#e4e2da', sides=False)
    w = (b - 0.4) / felder
    for i in range(felder):
        x = -b / 2 + 0.2 + w * (i + 0.5)
        q = rect(x - w * 0.42, 0.16, x + w * 0.42, h - 0.24)
        m.plate('gold', ring(q.buffer(-0.03, join_style='mitre'), 0.03), t - 0.08, t - 0.05, GOLD)
        c = Point(x, (0.16 + h - 0.24) / 2)
        r = min(w * 0.3, (h - 0.4) * 0.42)
        pass_ = unary_union([Point(c.x + r * 0.55 * np.cos(a), c.y + r * 0.55 * np.sin(a)).buffer(r * 0.42, quad_segs=4) for a in np.arange(8 if rosette_ else 4) * (np.pi / 4 if rosette_ else np.pi / 2)])
        m.plate('gold', pass_.difference(c.buffer(r * 0.4, quad_segs=4)), t - 0.08, t - 0.055, GOLD)
        m.plate('gold', c.buffer(r * 0.25, quad_segs=5), t - 0.08, t - 0.045, GOLD)


def feldreihe(m: Model, x0, x1, y0, y1, z, n):
    """Blendbögen in Gold auf einem Sockelstreifen"""
    if not m.full:
        return
    w = (x1 - x0) / n
    for i in range(n):
        q = opening('arch', x0 + w * (i + 0.5), y0, w * 0.7, y1 - y0, seg=6)
        m.plate('gold', q.difference(q.buffer(-0.022, join_style='mitre')), z, z + 0.02, GOLD)
        m.plate('lack', q.buffer(-0.022, join_style='mitre'), z + 0.004, z + 0.004, '#3b211a', sides=False)


def nebenaltar(m: Model, saat, gewand, mantel, grund, kind, blumen):
    mensa(m, 2.85, 1.0, 1.12, 5)
    c = ALTAR
    m.box('holz', (-1.25, 1.12, 0), (1.25, 2.05, 0.46), c, bevel=0.01, skip='z-')
    feldreihe(m, -1.18, -0.38, 1.25, 1.95, 0.46, 3)
    feldreihe(m, 0.38, 1.18, 1.25, 1.95, 0.46, 3)
    m.box('holz', (-1.3, 2.05, 0), (1.3, 2.13, 0.52), ALTAR2, bevel=0.015, skip='z-')
    # Mittelteil mit Altarblatt, schmale Seitenteile
    m.box('holz', (-0.78, 2.13, 0), (0.78, 4.35, 0.3), c, skip='z-y-')
    for s in (-1, 1):
        m.box('holz', (min(s * 0.78, s * 1.2), 2.13, 0), (max(s * 0.78, s * 1.2), 3.75, 0.22), c, skip='z-y-')
        feldreihe(m, min(s * 0.82, s * 1.16), max(s * 0.82, s * 1.16), 2.3, 3.55, 0.22, 1)
        saeule(m, s * 0.68, 2.13, 3.7, 0.38)
        saeule(m, s * 1.16, 2.13, 3.6, 0.32, 0.045)
        fiale(m, s * 1.16, 3.6, 0.24, 1.0, 0.065)
        fiale(m, s * 0.72, 4.1, 0.24, 1.05, 0.065)
        m.box('gold', (min(s * 0.6, s * 0.78), 3.7, 0.28), (max(s * 0.6, s * 0.78), 3.78, 0.48), GOLD)
        wimperg(m, s * 0.97, 3.75, 0.4, 0.42, 0.24)
    bildtafel(m, 0, 2.3, 0.96, 2.0, 0.31, saat, gewand, mantel, grund, kind)
    wimperg(m, 0, 4.35, 1.62, 0.78, 0.34)
    if m.visible:
        cross(m, (0, 5.25, 0.26), 0.5, 0.3, GOLD, 0.02)
    # Tabernakel mit eigenem Giebel
    m.box('holz', (-0.34, 1.12, 0.2), (0.34, 2.0, 0.62), ALTAR2, bevel=0.01)
    if m.full:
        q = opening('arch', 0, 1.24, 0.4, 0.66, seg=8)
        m.plate('gold', q, 0.62, 0.635, '#e0b850')
        m.plate('gold', q.buffer(0.04).difference(q), 0.62, 0.66, GOLD)
    wimperg(m, 0, 2.0, 0.76, 0.5, 0.64, ALTAR2, 0.1)
    for s in (-1, 1):
        for x in (0.52, 0.86, 1.2):
            kerze(m, s * x, 1.13, 0.72, 0.42)
        strauss(m, s * 1.04, 1.13, 0.8, blumen, 0.12, saat=saat + s)


def hochaltar(m: Model):
    mensa(m, 3.5, 1.1, 1.2, 5)
    m.box('holz', (-1.55, 1.2, 0), (1.55, 2.95, 0.55), ALTAR, bevel=0.01, skip='z-')
    for s in (-1, 1):
        feldreihe(m, min(s * 0.52, s * 1.48), max(s * 0.52, s * 1.48), 1.95, 2.8, 0.55, 3)
        feldreihe(m, min(s * 0.52, s * 1.48), max(s * 0.52, s * 1.48), 1.32, 1.8, 0.55, 3)
    # auskragender Schrein
    m.box('holz', (-1.98, 2.95, 0), (1.98, 3.08, 0.68), ALTAR2, bevel=0.03, skip='z-')
    if m.full:
        m.box('gold', (-2.0, 3.08, 0), (2.0, 3.12, 0.7), GOLD, skip='z-')
    m.box('holz', (-0.86, 3.12, 0), (0.86, 6.0, 0.42), ALTAR, skip='z-y-')
    bildtafel(m, 0, 3.28, 1.28, 2.62, 0.43, 91, '#8e2f33', '#5c2331', '#4d5a52')
    wimperg(m, 0, 6.0, 1.85, 0.75, 0.46)
    for s in (-1, 1):
        # Nischen mit Heiligen
        a, b = min(s * 0.86, s * 1.9), max(s * 0.86, s * 1.9)
        m.box('holz', (a, 3.12, 0), (b, 5.35, 0.12), '#4c2a20', skip='z-y-')
        m.box('holz', (a, 3.12, 0.12), (a + 0.1, 5.35, 0.45), ALTAR, skip='z-y-')
        m.box('holz', (b - 0.1, 3.12, 0.12), (b, 5.35, 0.45), ALTAR, skip='z-y-')
        q = rect(a, 4.7, b, 5.35).difference(opening('arch', (a + b) / 2, 4.0, 0.72, 1.18, seg=10))
        m.plate('holz', q, 0.12, 0.46, ALTAR)
        if m.full:
            n = opening('arch', (a + b) / 2, 4.6, 0.72, 0.58, seg=10)
            m.plate('gold', n.buffer(0.04).difference(n).intersection(rect(-9, 4.7, 9, 9)), 0.46, 0.49, GOLD)
        with m.at((s * 1.38, 3.12, 0.3)):
            m.box('gold', (-0.2, 0, -0.14), (0.2, 0.12, 0.16), GOLD)
            with m.at((0, 0.12, 0)):
                heilige(m, 1.36, '#e0ddd3', saat=20 + s, stab=True)
        wimperg(m, s * 1.38, 5.35, 1.02, 0.6, 0.48)
        saeule(m, s * 0.8, 3.12, 5.2, 0.5, 0.06)
        saeule(m, s * 0.98, 3.12, 4.9, 0.52, 0.05)
        saeule(m, s * 1.84, 3.12, 4.9, 0.52, 0.05)
        fiale(m, s * 1.9, 5.35, 0.32, 1.1, 0.07)
        fiale(m, s * 0.88, 5.75, 0.32, 1.35, 0.08)
        # Ranken an den Flanken
        if m.full:
            for k in range(6):
                y = 3.35 + 0.33 * k
                m.tube('gold', [(s * 1.98, y, 0.3), (s * (2.1 + 0.05 * (k % 2)), y + 0.1, 0.3), (s * 2.06, y + 0.24, 0.3), (s * 1.98, y + 0.3, 0.3)], 0.022, GOLD, 5)
        m.box('holz', (s * 1.12 - 0.13, 5.3, 0.08), (s * 1.12 + 0.13, 6.0, 0.44), ALTAR2, skip='y-')
        m.box('gold', (s * 1.12 - 0.17, 6.0, 0.04), (s * 1.12 + 0.17, 6.06, 0.48), GOLD)
        with m.at((s * 1.12, 6.05, 0.28)):
            heilige(m, 0.95, '#d8c08a', saat=30 + s, fluegel=True, anteil=0.18)
    # Aufsatz mit Figur unter dem Baldachin, die Rosette bleibt darüber und daneben sichtbar
    m.box('holz', (-0.42, 6.15, 0.02), (0.42, 6.45, 0.4), ALTAR2)
    m.box('holz', (-0.42, 6.45, 0.02), (0.42, 7.5, 0.1), '#4c2a20')
    for s in (-1, 1):
        saeule(m, s * 0.36, 6.45, 7.42, 0.34, 0.045)
        fiale(m, s * 0.42, 7.4, 0.25, 0.6, 0.05)
    with m.at((0, 6.45, 0.24)):
        heilige(m, 0.88, '#d9d3c4', saat=41, anteil=0.18)
    wimperg(m, 0, 7.4, 0.92, 0.6, 0.4)
    # Tabernakel mit Kreuz in der Mitte
    m.box('holz', (-0.44, 1.2, 0.3), (0.44, 2.1, 0.82), ALTAR2, bevel=0.015)
    if m.full:
        q = rect(-0.26, 1.32, 0.26, 1.98)
        m.plate('gold', q, 0.82, 0.84, '#e2bb55')
        for a, b in ((0, 0.18), (0.18, 0.0)):
            m.plate('gold', LineString([(-a * 0.7, 1.68 - b), (a * 0.7, 1.68 + b)]).buffer(0.02), 0.84, 0.86, '#8f6a1f')
        for s in (-1, 1):
            m.plate('gold', opening('arch', s * 0.36, 1.35, 0.1, 0.62, seg=6), 0.82, 0.835, GOLD)
    m.box('holz', (-0.4, 2.1, 0.3), (0.4, 2.2, 0.8), ALTAR2)
    for s in (-1, 1):
        saeule(m, s * 0.33, 2.2, 3.05, 0.7, 0.04)
    if m.full:
        m.plate('holz', rect(-0.4, 2.2, 0.4, 3.1), 0.56, 0.57, '#3d211a', sides=False)
        cross(m, (0, 2.22, 0.68), 0.7, 0.4, GOLD, 0.018)
    wimperg(m, 0, 3.05, 0.95, 0.62, 0.78)
    for s in (-1, 1):
        for i, x in enumerate((0.72, 1.05, 1.38)):
            kerze(m, s * x, 1.21, 0.78, 0.55, 0.32)
        for x in (0.88, 1.22, 1.56):
            strauss(m, s * x, 1.21, 0.95, ['#e8c43c', '#f0ede0', '#d99a2e'], 0.11, saat=int(50 + s * x * 10))


def leuchter(m: Model, x, z, unten):
    """Schmiedeeiserner Leuchter mit sechs Armen an langer Kette"""
    if not m.visible:
        return
    e = '#2b2a28'
    if not m.full:
        m.lathe('metall', [(0.5, 0), (0.5, 0.06)], (x, unten, z), e, 8)
        return
    m.tube('metall', [(x, unten + 0.45, z), (x, DECKE, z)], 0.009, e, 5)
    for y in np.arange(unten + 0.6, DECKE, 0.35):
        m.ball('metall', (x, y, z), 0.018, e, 5)
    m.lathe('metall', [(0.004, -0.16), (0.03, -0.1), (0.075, -0.02), (0.06, 0.06), (0.025, 0.12), (0.05, 0.2), (0.02, 0.3), (0.03, 0.4), (0.008, 0.46)], (x, unten, z), e, 10)
    for k in range(6):
        a = k * np.pi / 3 + 0.3
        d = np.array((np.cos(a), 0, np.sin(a)))
        o = np.array((x, unten, z))
        m.tube('metall', [o + d * 0.05, o + d * 0.2 + (0, -0.09, 0), o + d * 0.38 + (0, -0.07, 0), o + d * 0.52 + (0, 0.05, 0)], 0.011, e, 5)
        p = o + d * 0.52
        m.lathe('metall', [(0.012, 0.04), (0.06, 0.07), (0.062, 0.08)], p, e, 8)
        m.tube('stoff', [p + (0, 0.08, 0), p + (0, 0.2, 0)], 0.015, '#efe9d6', 6)
        m.lathe('stoff', [(0.008, 0.2), (0.022, 0.24), (0.016, 0.28), (0.003, 0.32)], p, '#fff6dc', 6)


def kanzel(m: Model):
    """Kanzel an der rechten Wand zwischen drittem und viertem Fenster: Korb, Schalldeckel, Stiege"""
    z, h, x = -21.65, B + 2.25, X - 0.72
    c, d = '#7d583c', '#5c4230'
    t8 = np.arange(9) * np.pi / 4 + np.pi / 8
    if m.lod == 2:
        m.box('holz', (x - 0.6, h - 0.1, z - 0.66), (X, h, z + 0.6), c)          # Boden, zur Stiege offen
        m.box('holz', (x - 0.68, h - 0.5, z - 0.3), (x - 0.58, h + 1.0, z + 0.6), c)
        m.box('holz', (x - 0.6, h - 0.5, z + 0.56), (X, h + 1.0, z + 0.66), c)
        for i in range(12):
            y = B + (i + 1) * 2.2 / 12
            m.box('holz', (X - 1.0, y - 0.05, z - 3.1 + 0.21 * i), (X, y, z - 2.87 + 0.21 * i), c)
        return
    seg = 8 if m.full else 6
    with m.at((x, h, z), 22.5):
        m.lathe('holz', [(0.05, -0.95), (0.12, -0.8), (0.3, -0.5), (0.55, -0.14), (0.68, -0.1), (0.68, 0)], (0, 0, 0), d, seg)
    # Brüstung aus sieben Seiten eines Achtecks, zur Stiege offen
    rund_ = dict(center=(x, h, z), sweep=(202.5, 517.5))
    m.lathe('holz', [(0.62, 0), (0.62, 0.92)], color=c, seg=7, **rund_)
    if m.full:
        m.lathe('holz', [(0.56, 0.93), (0.56, 0)], color=d, seg=7, **rund_)
        m.lathe('holz', [(0.72, 0.92), (0.72, 1.02), (0.55, 1.03), (0.55, 0.92)], color=d, seg=7, **rund_)
        m.lathe('holz', [(0.62, 0.004), (0.01, 0.004)], (x, h, z), c, 8)
        for k in range(8):
            if k == 3:
                continue
            a = t8[k] + np.pi / 8
            with m.at((x, h, z), np.degrees(a)):
                f = 0.62 * np.cos(np.pi / 8)
                q = opening('arch', 0, 0.12, 0.34, 0.68, seg=8)
                m.plate('holz', q.buffer(0.025).difference(q), f, f + 0.02, d)
                m.plate('gold', q.buffer(-0.06, join_style='mitre').difference(q.buffer(-0.075, join_style='mitre')), f, f + 0.012, GOLD)
    # Schalldeckel mit Goldgesims
    y = B + 5.55
    with m.at((x - 0.05, y, z), 22.5):
        m.lathe('holz', [(0.02, 0.05), (0.8, 0.05), (0.86, 0.0), (0.95, 0.03)], (0, 0, 0), c, seg)
        m.lathe('gold', [(0.95, 0.03), (0.98, 0.1), (0.95, 0.14)], (0, 0, 0), GOLD, seg)
        m.lathe('holz', [(0.95, 0.14), (0.9, 0.3), (0.55, 0.42), (0.35, 0.8), (0.12, 1.05), (0.03, 1.3)], (0, 0, 0), c, seg)
    if m.full:
        cross(m, (x - 0.05, y + 1.28, z), 0.4, 0.24, GOLD, 0.018)
        m.box('holz', (X - 0.06, h, z - 0.5), (X - 0.01, y + 0.1, z + 0.5), d)
    # Stiege von hinten herauf, Wange und Geländer
    n = 12
    for i in range(n):
        yy = B + (i + 1) * 2.2 / n
        m.box('holz', (X - 1.0, yy - 0.04, z - 3.1 + 0.21 * i), (X - 0.02, yy, z - 2.84 + 0.21 * i), c)
    a, b = np.array((X - 1.0, B, z - 3.1)), np.array((X - 1.0, h - 0.05, z - 0.58))
    for off in ((-0.02, 0.0),):
        m.quad('holz', a + (off[0], 0, 0), b + (off[0], 0, 0), b + (off[0], 0.24, 0), a + (off[0], 0.24, 0), d)
        m.quad('holz', a + (0.02, 0.24, 0), b + (0.02, 0.24, 0), b + (0.02, 0, 0), a + (0.02, 0, 0), d)
    if m.full:
        m.tube('holz', [a + (0, 1.0, 0), b + (0, 1.0, 0)], 0.028, d, 8)
        for k in np.linspace(0.03, 0.97, 9):
            p = a + (b - a) * k
            m.tube('metall', [p + (0, 0.2, 0), p + (0, 1.0, 0)], 0.009, '#2b2a28', 5)
    m.box('holz', (X - 1.05, B, z - 3.16), (X - 0.95, B + 1.12, z - 3.06), d, bevel=0.01)


def empore(m: Model):
    """Orgelempore über dem Eingang. Kein Foto zeigt sie: Aufbau nach Bauart der Kirche ergänzt"""
    y, z = B + 3.75, -8.55
    c, d = '#7d583c', '#5c4230'
    m.box('holz', (-X, y, z), (X, y + 0.22, VORN), '#a98258')
    m.box('holz', (-X, y + 0.22, z), (X, y + 1.2, z + 0.08), c)
    for s in (-1, 1):
        x = s * 2.3
        if m.lod == 2:
            m.box('stein', (x - 0.16, B, z + 0.12), (x + 0.16, y, z + 0.44), WEISS)
        else:
            m.lathe('stein', [(0.24, 0), (0.24, 0.1), (0.17, 0.2), (0.155, 3.35), (0.17, 3.4), (0.27, 3.62), (0.27, 3.75)], (x, B, z + 0.28), '#d6d2c6', 16)
    if m.full:
        with m.at((0, 0, z), 180):
            m.box('holz', (-X, y + 1.2, -0.12), (X, y + 1.28, 0.05), d, bevel=0.015)
            m.box('holz', (-X, y - 0.04, -0.02), (X, y + 0.3, 0.04), d, bevel=0.012)
            for i in range(9):
                x = -X + 2 * X * (i + 0.5) / 9
                q = rect(x - 0.56, y + 0.42, x + 0.56, y + 1.08)
                m.plate('holz', ring(q.buffer(-0.03, join_style='mitre'), 0.03), 0, 0.025, d)
                m.plate('gold', ring(q.buffer(-0.09, join_style='mitre'), 0.012), 0, 0.01, GOLD)
    # Orgelprospekt: drei Pfeifentürme, die Mitte niedriger, damit die Rosette Licht gibt
    if m.lod == 2:
        return
    with m.at((0, y + 0.22, VORN - 1.25), 180):
        m.box('holz', (-2.6, 0, -1.1), (2.6, 1.3, 0), c, bevel=0.015)
        for x, b, h in ((-1.95, 1.2, 4.0), (0, 2.5, 3.0), (1.95, 1.2, 4.0)):
            m.box('holz', (x - b / 2, 1.3, -1.0), (x + b / 2, h + 0.35, -0.22), '#5e3b24')
            for s in (-1, 1):
                m.box('holz', (x + s * b / 2 - 0.06, 1.3, -0.4), (x + s * b / 2 + 0.06, h + 0.35, 0.02), c, bevel=0.01)
            m.box('holz', (x - b / 2 - 0.1, h + 0.35, -0.6), (x + b / 2 + 0.1, h + 0.5, 0.08), d, bevel=0.02)
            if not m.full:
                continue
            n = int(b / 0.105)
            for i in range(n):
                u = x - b / 2 + 0.09 + (b - 0.18) * (i + 0.5) / n
                k = abs((i + 0.5) / n - 0.5) * 2
                l = (h - 1.45) * (1 - 0.22 * (k if x else 1 - k))
                r = 0.04
                m.lathe('metall', [(0.012, 0), (r, 0.3), (r, l), (r * 0.8, l + 0.005)], (u, 1.34, -0.1), '#c9ccce', 8)
                m.plate('metall', rect(u - 0.02, 1.68, u + 0.02, 1.74), -0.058, -0.056, '#33363a', sides=False)
            q = Polygon([(x - b / 2, h + 0.36), (x + b / 2, h + 0.36), (x + b / 2, h - 0.1), (x + b * 0.2, h + 0.16), (x, h + 0.2), (x - b * 0.2, h + 0.16), (x - b / 2, h - 0.1)])
            m.plate('gold', q, -0.02, 0.01, '#b98d38')


def altarraum(m: Model):
    y = PODEST
    with m.at((0, y, HINTEN + 0.75)):
        if m.lod == 2:
            m.box('holz', (-1.75, 0, 0), (1.75, 1.2, 1.1), ALTAR)
            m.box('holz', (-1.98, 1.2, 0), (1.98, 6.0, 0.55), ALTAR)
        else:
            hochaltar(m)
    for s in (-1, 1):
        with m.at((s * 4.85, y, BOGEN + 0.02)):
            if m.lod == 2:
                m.box('holz', (-1.42, 0, 0), (1.42, 1.12, 1.0), ALTAR)
                m.box('holz', (-1.25, 1.12, 0), (1.25, 4.3, 0.46), ALTAR)
                continue
            nebenaltar(m, 60 + s, *(('#9db0c4', '#e9e6df', '#8e9aa0', False) if s < 0 else ('#6b4a34', '#7e3b32', '#5b6a63', True)), ['#f0eee6', '#e7d9b0', '#d7e0c4'])
        # Vorhang neben dem Hochaltar
        if m.visible:
            a, b = sorted((s * 1.85, s * (CX - 0.03)))
            with m.at((0, 0, HINTEN + 0.9)):
                stoff(m, a, b, y, y + 2.15, 0, '#4d5a34', 7 + s, falten=7, tief=0.05)
                m.tube('metall', [(a, y + 2.17, 0), (b, y + 2.17, 0)], 0.014, '#8a7440', 6)
    # Volksaltar mit Goldrosette
    with m.at((0, y, -30.25)):
        m.box('stein', (-0.78, 0, -0.42), (0.78, 0.12, 0.42), '#a58f78', bevel=0.012)
        m.box('stein', (-0.8, 0.92, -0.45), (0.8, 1.04, 0.45), '#a58f78', bevel=0.02)
        m.box('stein', (-0.42, 0.12, -0.3), (0.42, 0.92, 0.3), '#b49e86')
        if m.visible:
            for sx in (-1, 1):
                for sz in (-1, 1):
                    m.lathe('stein', [(0.09, 0), (0.06, 0.08), (0.055, 0.68), (0.095, 0.8)], (sx * 0.62, 0.12, sz * 0.3), '#c9b79f', 10)
            m.box('stoff', (-0.82, 1.04, -0.47), (0.82, 1.048, 0.47), '#f0eee8', skip='y-')
        if m.full:
            c = Point(0, 0.52)
            blatt = unary_union([Point(0.17 * np.cos(a), 0.52 + 0.17 * np.sin(a)).buffer(0.075, quad_segs=4) for a in np.arange(8) * np.pi / 4])
            m.plate('gold', c.buffer(0.3).difference(c.buffer(0.265)).union(blatt.difference(c.buffer(0.11))).union(c.buffer(0.07)), 0.3, 0.33, GOLD)
            cross(m, (0.05, 1.05, 0.1), 0.34, 0.2, GOLD, 0.012)
        for s in (-1, 1):
            if m.full:
                m.lathe('gold', [(0.17, 0), (0.15, 0.04), (0.04, 0.1), (0.05, 0.3), (0.03, 0.4), (0.055, 0.55), (0.028, 0.7), (0.035, 0.95), (0.11, 1.05), (0.02, 1.08)], (s * 1.25, 0, 0.3), GOLD, 14)
                m.tube('stoff', [(s * 1.25, 1.05, 0.3), (s * 1.25, 1.62, 0.3)], 0.035, '#f4efdf', 10)
    # Ambo mit Blumen, Priestersitze, rote Hocker
    with m.at((-2.35, y, -29.55), 12):
        m.box('stein', (-0.26, 0, -0.2), (0.26, 1.05, 0.2), '#b49e86', bevel=0.02)
        m.box('holz', (-0.33, 1.05, -0.26), (0.33, 1.1, 0.26), '#8a6a48', bevel=0.01)
        if m.full:
            m.quad('holz', (-0.32, 1.1, 0.22), (0.32, 1.1, 0.22), (0.32, 1.32, -0.2), (-0.32, 1.32, -0.2), '#8a6a48')
            m.quad('holz', (-0.32, 1.32, -0.2), (0.32, 1.32, -0.2), (0.32, 1.1, -0.2), (-0.32, 1.1, -0.2), '#6b4f34')
            m.quad('stoff', (-0.2, 1.145, 0.19), (0.2, 1.145, 0.19), (0.2, 1.3, -0.1), (-0.2, 1.3, -0.1), '#f3f0e6')
            m.plate('gold', rect(-0.05, 0.4, 0.05, 0.9).union(rect(-0.16, 0.66, 0.16, 0.76)), 0.2, 0.215, GOLD)
    strauss(m, -1.75, y, -29.35, ['#edc23a', '#f2d15c', '#e3a92c'], 0.24, '#e8e5dd', 88)
    for x in (2.15, 2.6, 3.05):
        with m.at((x, y, -30.55)):
            m.box('stoff', (-0.21, 0.4, -0.18), (0.21, 0.48, 0.18), '#9c2f2c', bevel=0.02)
            if m.visible:
                for sx in (-1, 1):
                    for sz in (-1, 1):
                        m.box('holz', (sx * 0.17 - 0.018, 0, sz * 0.14 - 0.018), (sx * 0.17 + 0.018, 0.4, sz * 0.14 + 0.018), '#6b432a')
    with m.at((-3.05, y, -30.6), 20):
        m.box('holz', (-0.6, 0, -0.22), (0.6, 0.45, 0.22), '#9a6238', bevel=0.012)
        m.box('holz', (-0.6, 0.45, -0.25), (0.6, 1.0, -0.19), '#9a6238', bevel=0.012)


def seitenwaende(m: Model):
    """Figuren auf Konsolen, Kreuzwegtafeln, Taufbecken, Laternenstangen, Gotteslobtafel"""
    for w, s in (('l', -1), ('r', 1)):
        ort = (lambda t: t + VORN) if w == 'l' else (lambda t: -t - BOGEN)
        with an(m, SCHIFF, w, ort(26.35)):
            m.box('stein', (-0.2, 3.2, 0), (0.2, 3.32, 0.36), '#cfcabd', bevel=0.02)
            with m.at((0, 3.32, 0.19)):
                heilige(m, 1.35, '#6b4937', 'holz', saat=70 + s)
        if not m.full:
            continue
        g = np.random.default_rng(12 + s)
        plaetze = [t + d for t in (12.25, 16.95, 26.35) for d in (-0.62, 0, 0.62)]
        if w == 'l':
            plaetze += [21.65 - 0.62, 21.65, 21.65 + 0.62]
        for t in plaetze:
            u = ort(t)
            q = rect(u - 0.21, B + 1.35, u + 0.21, B + 2.05)
            a, b = SCHIFF.wand(w)
            with m.facing(a, b):
                m.plate('holz', q, 0, 0.03, '#5a4638')
                bild = Gemaelde(q.buffer(-0.03, join_style='mitre'))
                bild.add(q, '#a89f8d')
                for k in range(3):
                    gestalt(g, u + (-0.12, 0.0, 0.12)[k], B + 1.4, g.uniform(0.42, 0.56), bild, ['#8e8474', '#79593f', '#94806a'][k], '#b5a78f', '#b99b7e', '#4c3c2e', 1 if k < 2 else -1, (0.3, 0.7))
                bild.add(LineString([(u - 0.14, B + 1.5), (u + 0.16, B + 1.95)]).buffer(0.014), '#4a3423')
                bild.malen(m, 0.034, 'lack', 0.002)
                m.plate('holz', opening('arch', u, B + 2.05, 0.12, 0.12, seg=6).union(rect(u - 0.012, B + 2.1, u + 0.012, B + 2.26)).union(rect(u - 0.045, B + 2.18, u + 0.045, B + 2.2)), 0, 0.025, '#5a4638')
    # Taufbecken links mit Kupferdeckel
    x, z = -X + 0.75, -26.9
    if m.lod == 2:
        m.box('stein', (x - 0.4, B, z - 0.4), (x + 0.4, B + 1.05, z + 0.4), WEISS)
    else:
        m.lathe('stein', [(0.32, 0), (0.32, 0.12), (0.2, 0.2), (0.16, 0.5), (0.22, 0.62), (0.44, 0.78), (0.46, 0.98), (0.4, 1.0)], (x, B, z), '#c2bbad', 12)
        m.lathe('metall', [(0.43, 1.0), (0.43, 1.05), (0.36, 1.14), (0.18, 1.24), (0.03, 1.28)], (x, B, z), '#a5623c', 16)
        m.ball('metall', (x, B + 1.32, z), 0.045, '#a5623c', 10)
    # Laternen- und Fahnenstangen an den Bankenden
    if m.full:
        for s in (-1, 1):
            for z in (-15.6, -25.2):
                p = (s * 5.95, B, z)
                m.tube('lack', [p, (p[0], B + 0.6, z)], 0.02, '#a5342e', 8)
                m.tube('lack', [(p[0], B + 0.6, z), (p[0], B + 2.3, z)], 0.02, '#ece8dc', 8)
                m.lathe('metall', [(0.03, 2.3), (0.09, 2.36), (0.1, 2.38)], p, '#3a3126', 6)
                m.lathe('stoff', [(0.075, 2.38), (0.1, 2.68)], p, '#e8dcb4', 6)
                m.lathe('metall', [(0.125, 2.68), (0.1, 2.74), (0.03, 2.86), (0.004, 2.98)], p, '#3a3126', 6)


def bauen(m: Model):
    huelle(m)
    vorraum(m)
    baenke(m)
    seitenwaende(m)
    kanzel(m)
    empore(m)
    for z in (-12.6, -18.3, -24.1, -29.6):
        for s in (-1, 1):
            leuchter(m, s * 4.0, z, B + 4.4)
