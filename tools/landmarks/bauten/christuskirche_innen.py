"""Innenraum der Christuskirche: rosa Quadermalerei, bemalte Decke, grauer Altar, Orgelempore, Bänke, Laternen.

Nach drei Fotos von Mtag (CC BY-SA 4.0, nur angesehen). Aus dem Altarfoto gemessen: 77,7 Pixel je Meter an der Chorschulter.
Breite, Länge und Fenster gibt der Außenbau vor. Altarbild, Seitenbilder und Deckenmedaillons sind eigene, vereinfachte
Figuren. Vereinfacht: Die Emporentreppe läuft gerade statt gewendelt.
Achsen und Lage wie in christuskirche.py: x nach rechts, z zum Vorplatz.
"""
import numpy as np
from shapely import affinity
from shapely.geometry import LineString, Point, Polygon, box as rect
from shapely.ops import unary_union

from bau import Model, cross, opening, polygons, ring, srgb, triangulate
from innen import ecken_dunkel, flaeche, kissen, stoff, tuerblatt
from bauten.christuskirche import ORT as KIRCHE, S as B
from bauten.st_ludwig_innen import Gemaelde, gestalt, kerze, rund, strauss

IDS = []
ORT = KIRCHE
X, VORN, SCHULTER, CX, HINTEN, DECKE = 4.14, -1.0, -17.0, 2.3, -22.3, 8.2
INNEN = [[-X, X, SCHULTER, -0.7, B - 0.2, DECKE + 0.1], [-CX, CX, HINTEN, -14.5, B - 0.2, DECKE + 0.1]]
PODEST_Z, PODEST = -14.7, B + 0.3
EMP, EMP_Z = 4.55, -4.4                              # Empore: Boden, Brüstung
ACHSEN = (2.6, 6.7, 10.8, 14.9)
ROSA, FUGE, WEISS, GRAU, GOLD = '#dacbc1', '#f0e8e0', '#e9e7e1', '#b4bfbd', '#cfa040'
EICHE, BANK, ALTARGRAU = '#8a6640', '#8f7450', '#6f7468'
GRUNDRISS = unary_union([rect(-X, -VORN, X, -SCHULTER), rect(-CX, -SCHULTER - 0.01, CX, -HINTEN)])       # (x, -z)


def flach(m: Model, form, z, farbe, normale, mat='putzglatt'):
    """Fläche mit frei gewählter Normale, für Decken: Das Licht vom Boden zurück rechnet das Spiel nicht"""
    for q in polygons(form):
        pts, idx = triangulate(q)
        f = pts[idx].reshape(-1, 2)
        m.tris(mat, np.c_[f, np.full(len(f), z)], normale, f, srgb(farbe) if isinstance(farbe, str) else farbe)


# ---------------------------------------------------------------- Hülle


def quader(m: Model, L, frei, unten, versatz=0.0):
    """Gemalte Quaderfugen: Lagen von 0,56 m, Stoßfugen versetzt"""
    if not m.full:
        return
    lagen = np.arange(unten + 0.5, DECKE - 0.3, 0.56)
    linien = [rect(0, y - 0.009, L, y + 0.009) for y in lagen]
    for i, (a, b) in enumerate(zip([unten, *lagen], [*lagen, DECKE])):
        for x in np.arange(versatz + 0.45 + 0.62 * (i % 2), L, 1.24):
            linien.append(rect(x - 0.007, a, x + 0.007, b))
    m.plate('putzglatt', unary_union(linien).intersection(frei), 0.003, 0.003, FUGE, sides=False)


def fenster(m: Model, u, t=0.36):
    """Weiße, schräge Laibung mit Rahmen, Scheibe im Außenbau, dunkle Sprossen"""
    innen, aussen = opening('arch', u, 3.85, 1.5, 3.5, seg=14), opening('arch', u, 4.05, 1.06, 3.05, seg=14)
    a, b = (np.array(q.exterior.coords)[:-1] for q in (innen, aussen))
    for i in range(len(a)):
        j = (i + 1) % len(a)
        m.quad('putzglatt', (*a[i], 0), (*a[j], 0), (*b[j], -t), (*b[i], -t), '#e6e5e0')
    if m.full:
        x0, y0, x1, y1 = aussen.bounds
        m.plate('putzglatt', innen.buffer(0.13, join_style='mitre').difference(innen), 0, 0.02, WEISS)
        m.box('putzglatt', (u - 0.92, 3.68, 0), (u + 0.92, 3.76, 0.05), WEISS, bevel=0.01)
        blei = [ring(aussen.buffer(-0.04, join_style='mitre'), 0.04), *[rect(x - 0.008, y0, x + 0.008, y1) for x in np.linspace(x0, x1, 5)[1:-1]],
                *[rect(x0, y - (0.02 if k % 2 else 0.007), x1, y + (0.02 if k % 2 else 0.007)) for k, y in enumerate(np.linspace(y0, y1, 9)[1:-1])]]
        m.plate('metall', unary_union(blei).intersection(aussen), -t + 0.01, -t + 0.01, '#2a2c2e', sides=False)


def wand(m: Model, p0, p1, unten=B, us=(), loch=None, saat=1, versatz=0.0):
    with m.facing(p0, p1) as L:
        frei = rect(0, unten, L, DECKE)
        if m.visible and us:
            frei = frei.difference(unary_union([opening('arch', u, 3.85, 1.5, 3.5, seg=14) for u in us]))
        if loch is not None:
            frei = frei.difference(loch)
        flaeche(m, 'putzglatt', frei, 0, ROSA, saat, zelle=0.5, wolken=0.05, licht=ecken_dunkel(L, DECKE, unten))
        rand = unary_union([opening('arch', u, 3.7, 1.76, 3.78, seg=14) for u in us]) if us else Polygon()
        quader(m, L, frei.difference(rand), unten, versatz)
        if m.visible:
            for u in us:
                fenster(m, u)


def huelle(m: Model):
    wand(m, (-X, VORN), (-X, SCHULTER), us=[a + VORN for a in ACHSEN], saat=11)
    wand(m, (X, SCHULTER), (X, VORN), us=[-a - SCHULTER for a in ACHSEN], saat=12, versatz=0.3)
    wand(m, (-X, SCHULTER), (-CX, SCHULTER), saat=13)
    wand(m, (CX, SCHULTER), (X, SCHULTER), saat=14)
    wand(m, (-CX, SCHULTER), (-CX, HINTEN), us=[20.78 + SCHULTER], saat=15)
    wand(m, (CX, HINTEN), (CX, SCHULTER), us=[-20.78 - HINTEN], saat=16)
    wand(m, (-CX, HINTEN), (CX, HINTEN), saat=17, versatz=0.2)
    tuer = rect(X - 0.7, 0, X + 0.7, 3.98)
    wand(m, (X, VORN), (-X, VORN), loch=tuer, saat=18)
    if m.visible:
        with m.facing((X, VORN), (-X, VORN)):
            m.rim('putzglatt', tuer.intersection(rect(0, B, 99, 99)), 0, 0.42, WEISS)
        # Laibung der Tür nach außen
        for s in (-1, 1):
            a, b = (s * 0.7, -0.4), (s * 0.7, VORN)
            with m.facing(*((a, b) if s < 0 else (b, a))) as l:
                m.plate('putzglatt', rect(0, B, l, 3.98), 0, 0, WEISS, sides=False)
        m.quad('putzglatt', (-0.7, 3.98, VORN), (0.7, 3.98, VORN), (0.7, 3.98, -0.4), (-0.7, 3.98, -0.4), WEISS)
        weg = [(-X, VORN), (-X, SCHULTER), (-CX, SCHULTER), (-CX, HINTEN), (CX, HINTEN), (CX, SCHULTER), (X, SCHULTER), (X, VORN)]
        h = DECKE
        m.sweep('putzglatt', weg, [(0, h - 0.42), (0.05, h - 0.4), (0.05, h - 0.32), (0.09, h - 0.3), (0.12, h - 0.2), (0.12, h - 0.15), (0.24, h - 0.06), (0.24, h)], '#e3e1da', closed=True)
        decke(m)
    for s in (-1, 1):
        tuerblatt(m, (s * 0.68, -0.42), 90 + s * 6, 0.66, 2.4, B, '#4b2f22', ((0.03, 0.3), (0.34, 0.62), (0.66, 0.96)))
    boden(m)


def decke(m: Model):
    n = (-0.75, 0.0, -0.66)
    with m.at((0, DECKE, 0), axes=((1, 0, 0), (0, 0, 1), (0, -1, 0))):       # y der Fläche = z im Bau
        form = affinity.scale(GRUNDRISS, 1, -1, origin=(0, 0))
        if not m.full:
            m.plate('putzglatt', form, 0, 0, WEISS, sides=False)
            return
        cy = -9.4
        b = Gemaelde(form)
        b.add(form, '#dfe0db')
        c = Point(0, cy)
        # Strahlen, dann Ring und Kreuz, dann Medaillons
        g = np.random.default_rng(4)
        for i in range(72):
            a = 2 * np.pi * i / 72
            weit = 2.55 + 0.75 * abs(np.sin(2 * a)) + g.uniform(-0.12, 0.12)
            d, q = np.array((np.cos(a), np.sin(a))), np.array((-np.sin(a), np.cos(a)))
            p = np.array((0, cy))
            b.add(Polygon([p + d * 0.5 - q * 0.02, p + d * weit - q * 0.045, p + d * weit + q * 0.045, p + d * 0.5 + q * 0.02]), srgb('#d8b98a') * g.uniform(0.92, 1.1))
        b.add(c.buffer(1.72, quad_segs=16).difference(c.buffer(1.58, quad_segs=16)), '#b9bfb8')
        for a in range(4):
            w = lambda f: affinity.rotate(f, 90 * a, origin=(0, cy))
            b.add(w(rect(0.3, cy - 0.17, 1.6, cy + 0.17)), '#aeb8c4')
            b.add(w(rect(0.3, cy - 0.11, 1.6, cy + 0.11)), '#e2cfa8')
            for x in np.arange(0.62, 1.3, 0.2):
                b.add(w(LineString([(x, cy - 0.09), (x + 0.1, cy), (x, cy + 0.09)]).buffer(0.014)), '#a98d5e')
            b.add(affinity.rotate(affinity.scale(Point(0.42, cy).buffer(0.2, quad_segs=5), 1, 1.6), 90 * a + 45, origin=(0, cy)), '#c3ccd4')
            m1 = w(Point(1.68, cy).buffer(0.52, quad_segs=9))
            b.add(m1, '#7f8a96')
            for k in range(24):
                e = 2 * np.pi * k / 24
                b.add(Point(m1.centroid.x + 0.475 * np.cos(e), m1.centroid.y + 0.475 * np.sin(e)).buffer(0.022, quad_segs=2), '#e8dfc4')
            b.add(w(Point(1.68, cy).buffer(0.42, quad_segs=8)), ['#6f86a3', '#8a9bab', '#7a90a0', '#6b8093'][a])
            # geflügelte Gestalt: Schwingen, Leib, Kopf
            for s in (-1, 1):
                b.add(w(Polygon([(1.62, cy), (1.86, cy + s * 0.12), (1.94, cy + s * 0.3), (1.72, cy + s * 0.36), (1.52, cy + s * 0.2)])), '#b27a4c')
                b.add(w(Polygon([(1.6, cy + s * 0.05), (1.5, cy + s * 0.25), (1.38, cy + s * 0.16)])), '#c99a63')
            b.add(w(Point(1.56, cy).buffer(0.14, quad_segs=4)), '#5d7598')
            b.add(w(Point(1.78, cy).buffer(0.105, quad_segs=5)), '#a5673f')
            b.add(w(Point(1.75, cy).buffer(0.075, quad_segs=5)), '#e2bf9d')
        b.add(c.buffer(0.42, quad_segs=9), '#c9ced2')
        for k in range(8):
            b.add(Point(0.32 * np.cos(k * np.pi / 4), cy + 0.32 * np.sin(k * np.pi / 4)).buffer(0.085, quad_segs=3), '#edeae0')
        b.add(Polygon([(0.3, cy), (0, cy + 0.3), (-0.3, cy), (0, cy - 0.3)]), '#34435f')
        b.add(Polygon([(-0.17, cy + 0.03), (0, cy - 0.03), (0.17, cy + 0.05), (0.03, cy + 0.06), (0, cy + 0.15), (-0.04, cy + 0.05)]), '#eeeae0')
        # Randband: blaue Welle mit Rauten und ockerfarbenen Blüten
        inset = form.buffer(-0.62, join_style='mitre')
        ringe = np.array(polygons(inset)[0].exterior.coords)
        for p, q in zip(ringe, ringe[1:]):
            L = np.hypot(*(q - p))
            if L < 0.7:
                continue
            k = max(1, round(L / 0.6))
            w = np.degrees(np.arctan2(*(q - p)[::-1]))
            for i in range(k):
                o = p + (q - p) * (i + 0.5) / k
                setz = lambda f: affinity.translate(affinity.rotate(f, w, origin=(0, 0)), *o)
                l = L / k
                t = np.linspace(-l / 2, l / 2, 9)
                welle = 0.075 * np.cos(t * 2 * np.pi / l)
                b.add(setz(LineString([*zip(t, welle)]).buffer(0.032, quad_segs=1, cap_style='flat')), '#8492ad')
                b.add(setz(LineString([*zip(t, -welle)]).buffer(0.032, quad_segs=1, cap_style='flat')), '#a4aec2')
                b.add(setz(Polygon([(0.13, 0), (0, 0.075), (-0.13, 0), (0, -0.075)])), '#c9cfda')
                b.add(setz(Point(0, 0).buffer(0.035, quad_segs=2)), '#a5493b')
                for s in (-1, 1):
                    b.add(setz(affinity.scale(Point(l / 2 - 0.01, s * 0.12).buffer(0.06, quad_segs=3), 1.5, 0.7)), '#d49c58')
        for q, f in b.teile:
            flach(m, q.simplify(0.004), 0, f, n)
        flach(m, form, -0.012, '#d5d5cf', n)


def boden(m: Model):
    if m.lod == 2:
        m.box('stein', (-X, B - 0.2, SCHULTER), (X, B, -0.3), '#ffffff')
        m.box('stein', (-X, B, SCHULTER), (X, B + 0.15, PODEST_Z), '#ffffff')
        m.box('stein', (-X, B, SCHULTER), (X, PODEST, PODEST_Z - 0.34), '#ffffff')
        m.box('stein', (-CX, B, HINTEN), (CX, PODEST, SCHULTER), '#ffffff')
        return
    g = np.random.default_rng(2)

    def platten(x0, x1, z0, z1, y, a, farbe):
        if not m.full:
            m.quad('stein', (x0, y, z1), (x1, y, z1), (x1, y, z0), (x0, y, z0), farbe)
            return
        nx, nz = max(1, round((x1 - x0) / a)), max(1, round((z1 - z0) / a))
        U, V = np.linspace(x0, x1, nx + 1), np.linspace(z0, z1, nz + 1)
        m.quad('putzglatt', (x0, y - 0.003, z1), (x1, y - 0.003, z1), (x1, y - 0.003, z0), (x0, y - 0.003, z0), '#9b9282')
        for i in range(nx):
            for j in range(nz):
                m.quad('stein', (U[i] + 0.002, y, V[j + 1] - 0.002), (U[i + 1] - 0.002, y, V[j + 1] - 0.002), (U[i + 1] - 0.002, y, V[j] + 0.002), (U[i] + 0.002, y, V[j] + 0.002), srgb(farbe) * g.uniform(0.9, 1.08))

    platten(-X, X, PODEST_Z, VORN, B, 0.42, '#cbc0ab')
    platten(-0.7, 0.7, VORN, -0.3, B, 0.35, '#cbc0ab')
    for i in range(2):
        z = PODEST_Z - 0.34 * i
        m.box('stein', (-X, B + 0.15 * i - 0.01, z - 0.4), (X, B + 0.15 * (i + 1) - 0.004 * i, z), '#d2c8b5', bevel=0.008, skip='y-z-')
    platten(-X, X, SCHULTER, PODEST_Z - 0.6, PODEST, 0.45, '#cfc5b2')
    platten(-CX, CX, HINTEN, SCHULTER, PODEST, 0.45, '#cfc5b2')
    m.box('stoff', (-0.6, B, PODEST_Z + 0.2), (0.6, B + 0.012, -4.2), '#85807a', skip='y-')
    m.box('stoff', (-1.5, PODEST, -20.4), (1.5, PODEST + 0.01, -17.6), '#c9bfae', skip='y-')


# ---------------------------------------------------------------- Ausstattung


def baenke(m: Model):
    c = srgb(BANK)
    wange = rund([(-0.02, 0), (0.44, 0), (0.42, 0.12), (0.36, 0.3), (0.45, 0.4), (0.47, 0.5), (0.36, 0.56), (0.18, 0.6), (0.12, 0.72), (0.15, 0.86), (0.08, 0.95), (-0.04, 0.92), (-0.07, 0.78), (0.0, 0.5)], 0.02).simplify(0.004)
    for z in np.arange(-3.6, PODEST_Z + 0.9, -0.92):
        for s in (-1, 1):
            if z > -4.0 and s > 0:
                continue                             # dort beginnt die Treppe
            a, b = (0.78, 3.86) if s > 0 else (-3.86, -0.78)
            with m.at((0, B, z)):
                if m.lod == 2:
                    m.box('holz', (a, 0.36, -0.4), (b, 0.44, -0.02), c)
                    m.box('holz', (a, 0.44, -0.02), (b, 0.94, 0.05), c)
                    continue
                if m.lod == 1:
                    m.box('holz', (a, 0.1, -0.4), (b, 0.44, 0.02), c, skip='y-')
                    m.box('holz', (a, 0.44, -0.02), (b, 0.92, 0.04), c, skip='y-')
                    continue
                m.box('holz', (a, 0.4, -0.4), (b, 0.435, -0.02), c)
                m.box('holz', (a, 0.42, -0.01), (b, 0.9, 0.018), c * 0.95)
                m.box('holz', (a, 0.9, -0.03), (b, 0.925, 0.13), c * 1.08)
                m.box('holz', (a, 0.1, 0.2), (b, 0.13, 0.32), c * 0.85)
                for x in (a, b):
                    with m.at((x - 0.03, 0, 0.05), axes=((0, 0, -1), (0, 1, 0), (1, 0, 0))):
                        m.plate('holz', wange, 0, 0.06, c * 1.1, back=True)


def gemaelde(m: Model, x, y, b, h, z, motiv):
    """Bild im Rundbogen mit breitem Goldrahmen"""
    q = opening('arch', x, y, b, h, seg=14)
    if not m.full:
        m.plate('lack', q, z, z, '#6b6a5c', sides=False)
        return
    m.plate('gold', q.buffer(0.07, quad_segs=3).difference(q), z - 0.02, z + 0.045, GOLD)
    m.plate('gold', q.buffer(0.012, quad_segs=3).difference(q.buffer(-0.012, quad_segs=3)), z, z + 0.03, '#8f6a25')
    g = np.random.default_rng({'kreuz': 5, 'geburt': 6, 'ostern': 7}[motiv])
    t = Gemaelde(q)
    P = lambda u, v: (x + u * b / 2, y + v * h)

    def streifen(farben, v0, v1, n):
        for _ in range(n):
            u, v, l, d = g.uniform(-1, 1), g.uniform(v0, v1), g.uniform(0.25, 0.8), g.uniform(0.012, 0.035)
            e = affinity.scale(Point(P(u, v)).buffer(1, quad_segs=4), l * b / 2, d * h)
            t.add(e, srgb(farben[g.integers(len(farben))]) * g.uniform(0.85, 1.12))

    if motiv == 'kreuz':
        t.add(q, '#46697f')
        streifen(['#5d8293', '#b98a86', '#7f97a0', '#c7a79c', '#35556e'], 0.3, 1.0, 34)
        t.add(Polygon([P(-1, 0), P(1, 0), P(1, 0.26), P(0.5, 0.31), P(0.1, 0.25), P(-0.4, 0.33), P(-1, 0.27)]), '#5b6170')
        t.add(Polygon([P(-1, 0), P(1, 0), P(1, 0.18), P(0.3, 0.2), P(-0.3, 0.16), P(-1, 0.2)]), '#6d5a3c')
        streifen(['#4c452f', '#80694a', '#57603c'], 0.01, 0.15, 12)
        holz = '#4a2f1f'
        t.add(rect(*P(-0.075, 0.1), *P(0.075, 0.96)), holz)
        t.add(rect(*P(-0.72, 0.82), *P(0.72, 0.875)), holz)
        t.add(rect(*P(-0.16, 0.92), *P(0.16, 0.955)), '#d9cfb0')
        haut, dunkel = '#d2a583', '#a87a5b'
        for s in (-1, 1):
            t.add(LineString([P(s * 0.12, 0.76), P(s * 0.38, 0.805), P(s * 0.66, 0.85)]).buffer(0.027 * h / 2), haut)
        t.add(rund([P(-0.17, 0.77), P(0.17, 0.77), P(0.13, 0.62), P(0.12, 0.52), P(-0.12, 0.52), P(-0.13, 0.62)], 0.02), haut)
        t.add(LineString([P(0.05, 0.75), P(0.06, 0.55)]).buffer(0.008), dunkel)
        for s in (-1, 1):
            t.add(LineString([P(s * 0.06, 0.5), P(s * 0.075, 0.36), P(s * 0.03, 0.2)]).buffer(0.029 * h / 2), haut if s < 0 else dunkel)
        t.add(rund([P(-0.15, 0.54), P(0.16, 0.55), P(0.2, 0.43), P(0.02, 0.46), P(-0.13, 0.45)], 0.015), '#e9e2d2')
        t.add(Point(P(0, 0.845)).buffer(0.075 * h / 2, quad_segs=5), '#d8b45a')
        t.add(Point(P(-0.01, 0.845)).buffer(0.05 * h / 2, quad_segs=5), '#4d3423')
        t.add(Point(P(-0.02, 0.835)).buffer(0.033 * h / 2, quad_segs=4), haut)
    elif motiv == 'geburt':
        t.add(q, '#2b2621')
        streifen(['#3b332a', '#1f1c1a', '#4a3d2e'], 0, 1, 24)
        t.add(affinity.scale(Point(P(0.1, 0.3)).buffer(1, quad_segs=6), b * 0.42, h * 0.2), '#6d5836')
        t.add(affinity.scale(Point(P(0.15, 0.27)).buffer(1, quad_segs=6), b * 0.28, h * 0.12), '#b0925a')
        gestalt(g, *P(0.45, 0.12), h * 0.72, t, '#5a2f28', '#3b3029', '#b98f6e', '#2f221a', -1, (0.2, 0.6))
        gestalt(g, *P(-0.42, 0.06), h * 0.58, t, '#7f2f2c', '#2f4e78', '#d8b08d', '#3f2b1e', 1, (0.3, 0.6), None, True)
        t.add(rund([P(-0.1, 0.12), P(0.6, 0.12), P(0.5, 0.24), P(0.0, 0.24)], 0.03), '#6b4a2c')
        t.add(affinity.scale(Point(P(0.24, 0.27)).buffer(1, quad_segs=5), b * 0.17, h * 0.035), '#ece4d0')
        t.add(Point(P(0.42, 0.295)).buffer(h * 0.026, quad_segs=4), '#e3bd98')
    else:
        t.add(q, '#d9a63e')
        streifen(['#e8c05a', '#c98d2f', '#efd484', '#b87a2a'], 0.25, 1, 26)
        t.add(affinity.scale(Point(P(0.0, 0.66)).buffer(1, quad_segs=7), b * 0.32, h * 0.24), '#f2dc95')
        t.add(Polygon([P(-1, 0), P(1, 0), P(1, 0.2), P(0.3, 0.14), P(-0.3, 0.2), P(-1, 0.3)]), '#7a5a32')
        streifen(['#5e4427', '#94713e'], 0.0, 0.14, 9)
        for s, v in ((-0.8, 0.95), (0.82, 0.85)):
            t.add(LineString([P(s, 0.15), P(s * 0.86, 0.5), P(s * 1.02, v)]).buffer(0.045), '#6d4b28')
        gestalt(g, *P(0.0, 0.12), h * 0.72, t, '#efe9dc', '#dcd4c2', '#d6ab86', '#5b3d28', 1, (0.24, 0.7), '#f7edc4')
    t.malen(m, z, 'lack', 0.003)


def altar(m: Model):
    """Grauer Altaraufbau mit Goldkapitellen und kleinen Kreuzen auf dem Giebel"""
    c, d = ALTARGRAU, '#5d6257'
    with m.at((0, PODEST, HINTEN)):
        if m.lod == 2:
            m.box('putzglatt', (-1.05, 0, 0), (1.05, 4.0, 0.5), c)
        else:
            m.box('putzglatt', (-1.02, 0, 0), (1.02, 1.3, 0.45), c, bevel=0.012, skip='y-z-')
            m.box('putzglatt', (-1.08, 1.3, 0), (1.08, 1.42, 0.5), d, bevel=0.02, skip='z-')
            umriss = Polygon([(-1.0, 1.42), (1.0, 1.42), (1.0, 4.0), (0, 4.62), (-1.0, 4.0)])
            feld = opening('arch', 0, 1.62, 1.44, 2.42, seg=16)
            m.plate('putzglatt', umriss.difference(feld) if m.full else umriss, 0.0, 0.34, c)
            if m.full:
                m.plate('putzglatt', feld, 0.2, 0.21, d, sides=False)
                m.rim('putzglatt', feld, 0.2, 0.34, d, inward=True)
            gemaelde(m, 0, 1.68, 1.28, 2.28, 0.23, 'kreuz')
            for s in (-1, 1):
                m.box('putzglatt', (min(s * 0.8, s * 1.0), 1.42, 0.34), (max(s * 0.8, s * 1.0), 3.3, 0.4), c, bevel=0.01)
                m.box('gold', (min(s * 0.77, s * 1.03), 3.3, 0.3), (max(s * 0.77, s * 1.03), 3.38, 0.44), GOLD, bevel=0.012)
                if m.full:
                    for k in range(3):
                        m.box('gold', (s * 0.9 - 0.08 + 0.055 * k, 3.38, 0.36), (s * 0.9 - 0.045 + 0.055 * k, 3.52, 0.42), GOLD)
                    m.box('gold', (min(s * 0.77, s * 1.03), 3.52, 0.3), (max(s * 0.77, s * 1.03), 3.56, 0.45), GOLD)
                    m.plate('gold', ring(rect(min(s * 0.55, s * 0.95), 0.2, max(s * 0.55, s * 0.95), 1.15), 0.02), 0.45, 0.462, GOLD)
                # Giebelgesims, darauf kleine Kreuze
                a, e = (s * 1.12, 3.94), (0, 4.64)
                g = Polygon([a, e, (0, e[1] + 0.14), (a[0], a[1] + 0.14)])
                m.plate('putzglatt', g, 0, 0.44, '#7d8276')
                if m.full:
                    m.plate('gold', Polygon([a, e, (0, e[1] + 0.025), (a[0], a[1] + 0.025)]), 0.44, 0.452, GOLD)
                    for k in np.linspace(0.06, 0.82, 6):
                        x, y = a[0] * (1 - k), a[1] + (e[1] - a[1]) * k + 0.13
                        cross(m, (x, y, 0.36), 0.17, 0.11, GOLD, 0.012)
            m.lathe('gold', [(0.12, 0), (0.17, 0.05), (0.13, 0.12), (0.06, 0.17), (0.05, 0.22)], (0, 4.76, 0.3), GOLD, 12)
            cross(m, (0, 4.95, 0.3), 0.55, 0.34, GOLD, 0.024)
        # zwei Bogentüren zur Sakristei
        for s in (-1, 1):
            if m.visible:
                q = opening('arch', s * 1.7, 0, 0.92, 2.15, seg=14)
                m.plate('holz', q, 0.0, 0.03, '#7b5a38')
                if m.full:
                    m.plate('holz', q.buffer(0.045, join_style='mitre').difference(q).intersection(rect(-9, 0, 9, 9)), 0, 0.045, '#66492d')
                    m.tube('metall', [(s * 1.7 - s * 0.36, 1.02, 0.03), (s * 1.7 - s * 0.36, 1.02, 0.08), (s * 1.7 - s * 0.25, 1.02, 0.08)], 0.01, '#b59a55', 6)
    # Altartisch
    with m.at((0, PODEST, -19.6)):
        m.box('holz', (-1.0, 0.86, -0.42), (1.0, 0.93, 0.42), EICHE, bevel=0.01)
        if m.lod == 2:
            m.box('holz', (-0.72, 0, -0.3), (0.72, 0.86, 0.3), EICHE)
        else:
            for s in (-1, 1):
                fuss_ = Polygon([(s * 0.62, 0), (s * 0.78, 0), (s * 0.94, 0.86), (s * 0.7, 0.86)])
                for z in (-0.34, 0.24):
                    m.plate('holz', fuss_, z, z + 0.1, '#6f4f31', back=True)
            m.box('holz', (-0.72, 0.1, -0.05), (0.72, 0.2, 0.05), '#6f4f31')
            m.box('stoff', (-1.04, 0.93, -0.46), (1.04, 0.938, 0.46), '#f1efe9')
            m.box('stoff', (-1.04, 0.8, 0.46), (1.04, 0.938, 0.466), '#f1efe9')
        if m.full:
            q = rect(-0.42, 0.14, 0.42, 0.8)
            b = Gemaelde(q)
            b.add(q, '#e9e2cc')
            g = np.random.default_rng(3)
            for _ in range(46):
                x, y = g.uniform(-0.4, 0.4), g.uniform(0.16, 0.78)
                b.add(rect(x - 0.035, y - 0.05, x + 0.035, y + 0.05), ['#d9a53a', '#c9512e', '#e8c766', '#8f9e58', '#efe6cf'][g.integers(5)])
            b.add(rect(-0.03, 0.24, 0.03, 0.72).union(rect(-0.18, 0.5, 0.18, 0.56)), '#a8352c')
            b.malen(m, 0.47, 'stoff', 0)
            cross(m, (0.0, 0.94, -0.2), 0.62, 0.3, '#5b3c26', 0.018, 'holz')
            for x in (-0.62, -0.42, 0.42, 0.54):
                kerze(m, x, 0.94, -0.1, 0.24, 0.12)
            m.box('stoff', (-0.24, 0.94, 0.02), (0.24, 0.99, 0.32), '#f3f1ea', bevel=0.01)
            strauss(m, 0.76, 0.94, -0.05, ['#f2f0e8', '#dfe6c8'], 0.12, '#7b4a34', 5)
    # Lesepult mit Tuch, daneben blühender Zweigstrauß; Taufständer links
    with m.at((2.75, PODEST, -16.2), -10):
        m.box('holz', (-0.24, 0, -0.2), (0.24, 1.08, 0.2), '#7a5a3a', bevel=0.012)
        if m.full:
            for a, e, z in ((1.1, 1.32, 1),):
                m.quad('holz', (-0.33, a, 0.24), (0.33, a, 0.24), (0.33, e, -0.22), (-0.33, e, -0.22), EICHE)
                m.quad('holz', (0.33, a - 0.03, 0.24), (-0.33, a - 0.03, 0.24), (-0.33, e - 0.03, -0.22), (0.33, e - 0.03, -0.22), '#5c4129')
            m.box('stoff', (-0.2, 0.5, 0.2), (0.2, 1.12, 0.21), '#f1efe8')
            m.tube('metall', [(0.1, 1.28, -0.1), (0.06, 1.5, 0.02), (-0.02, 1.58, 0.14)], 0.008, '#1c1c1c', 5)
    if m.full:
        g = np.random.default_rng(8)
        x, z = 1.95, -16.0
        m.lathe('lack', [(0.13, 0), (0.17, 0.32), (0.15, 0.34)], (x, PODEST, z), '#e5e2da', 12)
        o = np.array((x, PODEST + 0.62, z))
        m.ball('stoff', o - (0, 0.06, 0), 0.17, '#33492a', 8)
        for _ in range(26):                          # Zweige aus dem Topf
            d = g.normal(0, 1, 3) * (0.2, 0.15, 0.18)
            m.tube('stoff', [(x, PODEST + 0.33, z), o + d * 0.5, o + d * 1.4], 0.004, '#4c5b34', 4, caps=False)
        for _ in range(420):                         # Blätter, von beiden Seiten sichtbar
            d = g.normal(0, 1, 3)
            d *= g.uniform(0.6, 1.0) / np.linalg.norm(d)
            c = o + d * (0.34, 0.27, 0.32)
            u = np.cross(d, g.normal(0, 1, 3))
            u /= np.linalg.norm(u)
            v = np.cross(d, u) + d * g.uniform(-0.5, 0.8)
            q = [c - v * 0.03, c + u * 0.013, c + v * 0.03, c - u * 0.013]
            f = srgb(['#56783f', '#698c4c', '#476a38'][g.integers(3)]) * g.uniform(0.8, 1.2)
            m.quad('stoff', *q, f)
            m.quad('stoff', *q[::-1], f)
        for _ in range(60):
            d = g.normal(0, 1, 3)
            m.ball('stoff', o + d / np.linalg.norm(d) * (0.35, 0.28, 0.33), g.uniform(0.014, 0.026), '#f3f1e8', 4)
    with m.at((-2.05, PODEST, -16.6)):
        m.box('holz', (-0.3, 0.0, -0.22), (0.3, 0.06, 0.22), '#5f4128')
        m.box('holz', (-0.06, 0.06, -0.06), (0.06, 0.84, 0.06), '#5f4128')
        m.box('holz', (-0.33, 0.84, -0.28), (0.33, 0.9, 0.28), '#5f4128', bevel=0.012)
        if m.full:
            m.lathe('metall', [(0.03, 0.9), (0.2, 0.96), (0.24, 1.0), (0.23, 1.0), (0.04, 0.93)], (0, 0, 0), '#c9c6bb', 16)
            m.tube('stoff', [(-0.5, 0, 0), (-0.5, 1.35, 0)], 0.045, '#efe9da', 12)
            m.lathe('gold', [(0.12, 0), (0.1, 0.06), (0.05, 0.12)], (-0.5, 0, 0), GOLD, 12)
    # Eckbänke mit blauen Polstern vor der Chorschulter
    for s in (-1, 1):
        y = PODEST
        e = s * X
        a, b = sorted((e, e - s * 0.06))
        m.box('holz', (a, y, SCHULTER), (b, y + 1.05, -15.1), EICHE, bevel=0.01)
        a, b = sorted((e, s * (CX + 0.02)))
        m.box('holz', (a, y, SCHULTER), (b, y + 1.05, SCHULTER + 0.06), EICHE, bevel=0.01)
        a, b = sorted((e - s * 0.06, e - s * 0.48))
        m.box('holz', (a, y + 0.36, SCHULTER + 0.06), (b, y + 0.42, -15.1), EICHE)
        m.box('holz', (min(e - s * 0.44, e - s * 0.48), y, -15.16), (max(e - s * 0.06, e - s * 0.48), y + 0.36, -15.1), EICHE)
        c0, c1 = sorted((e - s * 0.48, s * (CX + 0.04)))
        m.box('holz', (c0, y + 0.36, SCHULTER + 0.06), (c1, y + 0.42, SCHULTER + 0.48), EICHE)
        if m.full:
            kissen(m, a + 0.01, b - 0.01, y + 0.42, SCHULTER + 0.08, -15.12, 0.05, '#5b7288', 3)
            kissen(m, c0 + 0.01, c1 - 0.01, y + 0.42, SCHULTER + 0.08, SCHULTER + 0.47, 0.05, '#5b7288', 4)
            for k in range(3):                       # Füllungen der Rückwand
                z0 = -15.2 - 0.6 * k
                x = e - s * 0.06
                q = [(x - s * 0.004, y + 0.58, z0), (x - s * 0.004, y + 0.58, z0 - 0.5), (x - s * 0.004, y + 0.95, z0 - 0.5), (x - s * 0.004, y + 0.95, z0)]
                m.quad('holz', *(q if s < 0 else q[::-1]), '#77552f')
    with m.at((0, 0, SCHULTER)):
        for s, motiv in ((-1, 'geburt'), (1, 'ostern')):
            x = s * (X + CX) / 2
            if m.full:
                m.plate('putzglatt', opening('arch', x, B + 1.82, 1.36, 2.36, seg=14).difference(opening('arch', x, B + 1.9, 1.2, 2.2, seg=14)), 0, 0.03, WEISS)
            if m.visible:
                gemaelde(m, x, B + 1.96, 1.08, 2.06, 0.02, motiv)


def empore(m: Model):
    y, c = EMP, GRAU
    ecken = [(X, EMP_Z), (1.2, EMP_Z), (0.86, EMP_Z - 0.55), (-0.86, EMP_Z - 0.55), (-1.2, EMP_Z), (-X, EMP_Z)]
    loch = rect(1.02, -VORN, X, -VORN + 0.86)                     # Treppe an der Rückwand
    platte = Polygon([(x, -z) for x, z in ecken] + [(-X, -VORN), (X, -VORN)]).buffer(0).difference(loch)
    if m.lod == 2:
        for q in (rect(-X, 1.0, 1.02, 4.95), rect(1.02, 1.86, X, 4.4)):
            x0, a, x1, b = q.bounds
            m.box('stein', (x0, y - 0.3, -b), (x1, y, -a), c)
    else:
        with m.at((0, 0, 0), axes=((1, 0, 0), (0, 0, -1), (0, 1, 0))):
            m.plate('putzglatt', platte, y - 0.3, y - 0.02, '#d9dad3', back=True)
            m.plate('stoff', platte, y, y, '#827e79', sides=False)
    for p0, p1 in zip(ecken, ecken[1:]):
        with m.facing(p0, p1) as l:
            m.box('putzglatt', (0, y - 0.36, -0.1), (l, y + 0.95, 0), c, skip='x-x+')
            if not m.visible:
                continue
            m.box('putzglatt', (-0.02, y + 0.95, -0.16), (l + 0.02, y + 1.03, 0.07), '#aab6b5', bevel=0.015)
            m.box('putzglatt', (-0.01, y - 0.4, -0.02), (l + 0.01, y - 0.28, 0.05), '#aab6b5', bevel=0.012)
            if m.full:
                m.box('putzglatt', (0, y - 0.04, -0.01), (l, y + 0.02, 0.025), '#aab6b5', bevel=0.008)
                m.plate('putzglatt', ring(rect(0.16 if l < 1 else 0.4, y + 0.16, l - (0.16 if l < 1 else 0.4), y + 0.82), 0.018), 0, 0.012, '#97a4a4')
    # Achteckige Stützen unten, oben neben der Orgel bis zur Decke
    acht = lambda x, z, y0, y1, r: (m.box('stein', (x - r * 0.9, y0, z - r * 0.9), (x + r * 0.9, y1, z + r * 0.9), WEISS) if m.lod == 2 else [
        m.lathe('stein', [(r, 0), (r, y1 - y0 - 0.26), (r * 1.12, y1 - y0 - 0.25), (r * 1.12, y1 - y0 - 0.2), (r * 1.5, y1 - y0 - 0.08), (r * 1.5, y1 - y0)], (x, y0, z), '#d4d6d2', 8),
        m.full and [m.lathe('lack', [(r * 1.006, k), (r * 1.006, k + 0.012)], (x, y0, z), '#f1f1ee', 8) for k in np.arange(0.75, y1 - y0 - 0.4, 0.75)]])
    for s in (-1, 1):
        acht(s * 1.03, EMP_Z - 0.18, B, y - 0.36, 0.15)
        acht(s * 1.08, -2.2, y, DECKE, 0.2)
        acht(s * 1.08, -2.2, B, y - 0.3, 0.2)
    treppe(m)
    orgel(m)


def treppe(m: Model):
    n, x0, l = 14, 1.02, 2.95
    for i in range(n):
        y = B + (EMP - B) * (i + 1) / n
        a = x0 + l * i / n
        m.box('putzglatt', (a, y - 0.05, VORN - 0.84), (a + l / n + (0.03 if i < n - 1 else 0.2), y, VORN), '#7f8a8c')
        if m.visible:
            m.quad('putzglatt', (a, y - (EMP - B) / n, VORN - 0.84), (a, y - (EMP - B) / n, VORN), (a, y, VORN), (a, y, VORN - 0.84), '#96a1a2')
    if m.lod == 2:
        return
    a, b = np.array((x0, B, VORN - 0.86)), np.array((x0 + l, EMP, VORN - 0.86))
    m.quad('putzglatt', b + (0, -0.25, 0), a + (0, -0.05, 0), a + (0, 0.24, 0), b + (0, 0.05, 0), '#96a1a2')
    m.quad('putzglatt', a + (0, -0.05, 0.02), b + (0, -0.25, 0.02), b + (0, 0.05, 0.02), a + (0, 0.24, 0.02), '#7f8a8c')
    if m.full:
        o = np.array((0, 0.95, 0))
        m.tube('putzglatt', [a + o, b + o * 0.95], 0.026, '#96a1a2', 8)
        for k in np.linspace(0.02, 0.9, 12):
            p = a + (b - a) * k
            m.tube('putzglatt', [p + (0, 0.1, 0), p + (0, 0.93, 0)], 0.014, '#96a1a2', 6)


def orgel(m: Model):
    """Graugrüner Prospekt mit zwei Bögen, Vierpass und Goldrand, davor der Spieltisch"""
    c, d = '#64665a', '#55574c'
    with m.at((0, EMP, -2.2), 180):
        if m.lod == 2:
            m.box('putzglatt', (-0.86, 0, -1.1), (0.86, 3.2, 0.1), c)
            m.box('putzglatt', (-0.66, 0, 0.1), (0.66, 0.9, 0.5), c)
            return
        um = Polygon([(-0.83, 0), (0.83, 0), (0.83, 2.98), (0.14, 3.24), (0.14, 3.34), (-0.14, 3.34), (-0.14, 3.24), (-0.83, 2.98)])
        gross = opening('arch', 0, 1.52, 1.02, 1.5, seg=18)
        m.plate('putzglatt', um.difference(gross) if m.full else um, -0.05, 0.0, c)
        m.box('putzglatt', (-0.83, 0, -1.1), (0.83, 2.98, -0.35), d, skip='y-')
        for s in (-1, 1):
            a, b = sorted((s * 0.83, s * 0.8))
            m.box('putzglatt', (a, 0, -0.35), (b, 2.98, -0.04), c, skip='y-')
        if not m.full:
            return
        m.plate('metall', gross, -0.3, -0.3, '#0f0f0e', sides=False)
        kl = [opening('arch', s * 0.255, 1.52, 0.5, 1.18, seg=12) for s in (-1, 1)]
        kr = Point(0, 2.76).buffer(0.19, quad_segs=8)
        vier = unary_union([Point(0.085 * np.cos(k), 2.76 + 0.085 * np.sin(k)).buffer(0.075, quad_segs=5) for k in np.arange(4) * np.pi / 2 + np.pi / 4])
        mass = gross.difference(unary_union([q.buffer(-0.018) for q in kl])).difference(vier)
        zw = unary_union([Polygon([(s * 0.24, 2.76), (s * 0.4, 2.62), (s * 0.27, 2.84)]) for s in (-1, 1)])
        m.plate('putzglatt', mass.difference(zw), -0.05, -0.015, c)
        gold = [gross.buffer(0.012).difference(gross.buffer(-0.012)), *[q.buffer(0.0).difference(q.buffer(-0.018)) for q in kl], kr.difference(kr.buffer(-0.016))]
        m.plate('gold', unary_union(gold), -0.01, 0.012, GOLD)
        m.plate('gold', zw.buffer(-0.02), -0.05, -0.008, GOLD)
        rahmen = Polygon([(-0.6, 1.42), (0.6, 1.42), (0.6, 2.88), (0, 3.13), (-0.6, 2.88)])
        m.plate('gold', rahmen.buffer(0.006, join_style='mitre').difference(rahmen.buffer(-0.006, join_style='mitre')).difference(gross.buffer(0.02)), 0, 0.01, GOLD)
        for s in (-1, 1):
            m.plate('gold', ring(rect(min(s * 0.68, s * 0.77), 0.45, max(s * 0.68, s * 0.77), 2.75), 0.007), 0, 0.01, GOLD)
            m.plate('putzglatt', Polygon([(s * 0.88, 2.95), (s * 0.14, 3.23), (s * 0.14, 3.31), (s * 0.88, 3.04)]), -0.06, 0.06, '#74766a')
            m.tube('gold', [(s * 0.02, 3.36, 0.0), (s * 0.13, 3.38, 0), (s * 0.12, 3.46, 0), (s * 0.05, 3.44, 0), (s * 0.03, 3.38, 0)], 0.013, GOLD, 6)
        m.box('putzglatt', (-0.18, 3.31, -0.05), (0.18, 3.36, 0.06), '#74766a', bevel=0.01)
        m.lathe('gold', [(0.015, 3.36), (0.03, 3.46), (0.008, 3.52)], (0, 0, 0), GOLD, 8)
        for s in (-1, 1):
            for k in range(7):
                x = s * 0.255 + (k - 3) * 0.068
                e = 1 - abs(k - 3) / 3
                r = 0.022 + 0.008 * e
                lab = 1.94 - 0.2 * e
                m.lathe('metall', [(0.008, 1.52), (r, lab), (r, 2.6)], (x, 0, -0.12), '#b9b6ae', 9)
                m.plate('metall', rect(x - r * 0.6, lab + 0.02, x + r * 0.6, lab + 0.035), -0.12 + r * 0.98, -0.12 + r * 0.98 + 0.002, '#1f1f1e', sides=False)
                m.plate('metall', Point(x, lab + 0.055).buffer(r * 0.75, quad_segs=3), -0.12 + r * 0.98, -0.12 + r * 1.0, '#dedbd2', sides=False)
        # Spieltisch, Manual, Bank
        e = '#a9713a'
        m.box('holz', (-0.64, 0.0, 0.0), (0.64, 1.28, 0.03), e)
        m.box('holz', (-0.6, 0.62, 0.03), (0.6, 0.72, 0.34), e, bevel=0.01)
        m.box('lack', (-0.45, 0.72, 0.12), (0.45, 0.735, 0.32), '#1d1b19')
        for k in range(32):
            if k % 7 not in (2, 6):
                m.box('lack', (-0.44 + 0.0275 * k + 0.018, 0.735, 0.12), (-0.44 + 0.0275 * k + 0.034, 0.745, 0.23), '#e9e3d2', skip='y-z-')
        for k in range(6):
            m.ball('lack', (-0.56, 0.86 + 0.065 * k, 0.045), 0.015, '#191817', 6)
        m.box('holz', (-0.7, 0.5, 0.55), (0.7, 0.55, 0.85), '#93602f', bevel=0.012)
        for s in (-1, 1):
            m.box('holz', (s * 0.66 - 0.025, 0, 0.58), (s * 0.66 + 0.025, 0.5, 0.82), '#93602f')


def laterne(m: Model, x, z, unten):
    """Sechseckige Glaslaterne an langer Stange"""
    if not m.visible:
        return
    e = '#8b9092'
    if not m.full:
        m.lathe('metall', [(0.13, 0), (0.13, 0.42)], (x, unten, z), e, 6)
        return
    m.tube('metall', [(x, unten + 0.55, z), (x, DECKE, z)], 0.006, e, 5)
    r, h = 0.15, 0.42
    P = [np.array((x + r * np.cos(k * np.pi / 3), unten, z + r * np.sin(k * np.pi / 3))) for k in range(6)]
    T = np.array((x, unten + 0.55, z))
    for k in range(6):
        a, b = P[k], P[(k + 1) % 6]
        o = np.array((0, h, 0))
        for u, v in ((a, b), (a + o, b + o), (a, a + o), (a + o, a * 0.35 + T * 0.65 - (0, 0.02, 0))):
            m.tube('metall', [u, v], 0.007, e, 4, caps=False)
        n = (a + b) / 2 - (x, unten, z)
        n = n / np.linalg.norm(n)
    for k in range(3):
        a = k * 2.1
        p = np.array((x + 0.05 * np.cos(a), unten + 0.08, z + 0.05 * np.sin(a)))
        m.tube('stoff', [p, p + (0, 0.13, 0)], 0.014, '#f2eee2', 6)
        m.ball('stoff', p + (0, 0.17, 0), 0.026, '#fff6df', 7)
    m.lathe('metall', [(0.02, 0.02), (0.09, 0.05), (0.09, 0.07)], (x, unten, z), e, 6)


def kleinteile(m: Model):
    if not m.full:
        return
    # Vorhang an der Tür
    for s in (-1, 1):
        a, b = sorted((s * 0.62, s * 0.98))
        with m.at((0, 0, -1.72)):
            stoff(m, a, b, B + 0.04, EMP - 0.42, 0, '#8d8577', 21 + s, falten=6, tief=0.045)
    # Liedtafel an der linken Wand, Gesangbücher unter der Empore
    u = -13.0
    e = '#23272a'
    x = -X + 0.05
    for z in (u, u - 0.42):
        m.tube('metall', [(x, B + 1.5, z), (x, B + 2.85, z)], 0.011, e, 6)
    for k in range(8):
        m.tube('metall', [(x, B + 1.55 + 0.175 * k, u), (x, B + 1.55 + 0.175 * k, u - 0.42)], 0.007, e, 5)
    g = np.random.default_rng(9)
    for x0 in (-3.9, -2.6):
        with m.at((x0, B, VORN - 0.3), 180), m.at((-1.0, 0, 0)):
            for y in (0.02, 0.5, 0.98, 1.46):
                m.box('holz', (0, y, -0.28), (1.0, y + 0.03, 0), EICHE)
                z = 0.03
                while y < 1.4 and z < 0.94:
                    b = g.uniform(0.02, 0.045)
                    m.box('lack', (z, y + 0.03, -0.24), (z + b, y + 0.03 + g.uniform(0.17, 0.24), -0.06), ['#27406b', '#2c4a78', '#7c2e2a', '#33507c'][g.integers(4)], skip='y-z-')
                    z += b + 0.002
            for x in (0, 0.97):
                m.box('holz', (x, 0, -0.28), (x + 0.03, 1.49, 0), EICHE)


def bauen(m: Model):
    huelle(m)
    baenke(m)
    altar(m)
    empore(m)
    kleinteile(m)
    for z in (-6.8, -10.8, -14.6):
        for s in (-1, 1):
            laterne(m, s * 2.75, z, B + 3.8)
