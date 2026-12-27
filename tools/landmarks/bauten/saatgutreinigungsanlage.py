"""Ehemalige Saatgutreinigungsanlage. Umriss und Dach: LoD2, Hofseite nach zwei Fotos, Rückseiten ergänzt."""
import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon, box as rect
from shapely.ops import unary_union

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, gutter, lettering, opening, panel_door, polygons, ring, roof, sill, srgb, window
from innen import rauschen
from ort import Ort

IDS = {'DEBY_LOD2_3961870': 'Saatgutreinigungsanlage', 'DEBY_LOD2_105321091': 'Saatgutreinigungsanlage, Vordach',
       'DEBY_LOD2_53370': 'Saatgutreinigungsanlage, Vorderhaus'}
ORT = Ort((-35.07, -93.76), (-55.73, -73.03), 1.0)
RAU, WEISS, GRUEN, DACH, BALKEN, ZIEGEL = '#eeebe1', '#f8f7f3', '#2f4a35', '#a5bd9e', '#3a2a20', '#e3d8cb'
GELB = '#c9c79f'
BLECH, ZINK = '#54805a', '#a3aaac'
FIRST_X, FIRST_Y = 24.24, 12.0      # Giebelspitze der Hofseite in Wandachsen
SCHNITT = 4.25                     # hier beginnt der Giebelteil der Hofseite

gitter = lambda c, r: window('#7d8076', (), tuple(np.arange(1, r) / r), thin_cols=tuple(np.arange(1, c) / c), fw=0.045, sprosse=0.024)


def bogen(x, y, b=1.0, h=1.75):
    return opening('segment', x, y, b, h, 0.16, 10)


def regel(w):
    L = w.laenge
    if w.haus.endswith('105321091'):
        return []
    if w.unten > 8:                    # Lichtband auf dem Dach
        return [(opening('rect', a, 11.95, 1.25, 0.95), gitter(4, 2), 0.06) for a in reihe(w, 1.75)]
    if w.blick == 'v' and L > 20:
        X = lambda x: x + 15.0
        r = []
        for a in (-13.2, -9.6, -8.0, -4.4, -2.8, 0.8, 2.4):
            r += [(opening('rect', X(a), 5.5, 1.1, 1.75), gitter(4, 5), 0.14), (opening('rect', X(a), 8.15, 0.62, 0.85), gitter(2, 3), 0.14)]
        for a in (6.0, 7.25, 11.3, 12.55):
            r.append((opening('rect', X(a), 5.45, 0.9, 1.3), gitter(3, 4), 0.14))
        for a in (7.75, 11.1):
            r.append((opening('arch', X(a), 8.85, 0.72, 1.45, seg=12), gitter(3, 5), 0.16))
        for a in (-13.4, -11.4, -5.6, -4.0, 11.4):
            r.append((bogen(X(a), 1.0), gitter(4, 5), 0.16))
        r.append((opening('rect', X(0.6), 1.35, 2.5, 1.35), laden_gruen, 0.1))
        r.append((opening('segment', X(6.9), 0.03, 1.9, 3.15, 0.75, 14), tor, 0.25))
        r.append((opening('rect', X(-8.6), 0.05, 2.3, 2.7), tor, 0.2))
        return r
    if w.blick == 'r' and L > 20:      # Straßenseite: drei Geschosse, acht Achsen
        r = []
        for i, a in enumerate(np.linspace(1.9, L - 1.9, 8)):
            r += [(bogen(a, 0.95, 1.05, 1.95), gitter(4, 5), 0.2)] if i != 5 else [(opening('rect', a, 0.12, 1.15, 2.4), panel_door('#5d6a60', 1), 0.25)]
            r += [(opening('rect', a, 4.4, 1.05, 1.75), fenster, 0.2), (opening('rect', a, 7.55, 1.05, 1.5), fenster, 0.2)]
        return r
    if L < 2.5:
        return []
    r = []
    for a in reihe(w, 3.2, 0.9):
        r += [(bogen(a, 1.0), gitter(4, 5), 0.18), (opening('rect', a, 4.5, 1.05, 1.6), fenster, 0.18), (opening('rect', a, 7.6, 1.05, 1.35), fenster, 0.18)]
    return r


fenster = window('#f1f0ea', (0.5,), (0.36, 0.7))


def tor(m: Model, f):
    x0, y0, x1, y1 = f.bounds
    m.plate('holz', f, -0.03, 0, GRUEN, sides=False)
    if m.full:
        n = round((x1 - x0) / 0.16)
        fugen = [rect(x0 + (x1 - x0) * i / n - 0.006, y0, x0 + (x1 - x0) * i / n + 0.006, y1) for i in range(1, n)]
        for q in fugen:
            m.plate('lack', q.intersection(f), 0.001, 0.001, '#18251b', sides=False)
        m.plate('lack', rect((x0 + x1) / 2 - 0.012, y0, (x0 + x1) / 2 + 0.012, y1).intersection(f), 0.004, 0.004, '#0e150f', sides=False)
        for s in (-1, 1):
            for y in (0.5, 1.5, 2.4):
                xa = x0 + 0.03 if s < 0 else x1 - 0.03
                m.box('metall', (xa, y0 + y, 0), (xa - s * 0.62, y0 + y + 0.05, 0.012), '#23211f')
        m.box('metall', ((x0 + x1) / 2 + 0.06, y0 + 1.05, 0), ((x0 + x1) / 2 + 0.1, y0 + 1.25, 0.05), '#23211f')


def laden_gruen(m: Model, f):
    x0, y0, x1, y1 = f.bounds
    m.plate('lack', f, 0, 0, '#3b5641', sides=False)
    if m.full:
        n = 4
        for i in range(n):
            a, b = x0 + (x1 - x0) * i / n + 0.03, x0 + (x1 - x0) * (i + 1) / n - 0.03
            m.plate('lack', rect(a, y0 + 0.04, b, y1 - 0.04).difference(rect(a + 0.08, y0 + 0.13, b - 0.08, y1 - 0.13)), 0, 0.03, '#46654d')


def rauputz(m: Model, form, saat):
    """Angeworfener Kalkputz: ein Relief aus Buckeln, fleckig verwittert, unter der Traufe und den Fenstern grauer"""
    g = np.random.default_rng(saat)
    d = 0.066
    x0, y0, x1, y1 = form.bounds
    X, Y = np.meshgrid(np.arange(x0, x1 + d, d), np.arange(y0, y1 + d, d))
    X = X + g.normal(0, 0.011, X.shape)
    Y = Y + g.normal(0, 0.011, Y.shape)
    punkte = shapely.points(X, Y)
    rand = shapely.distance(shapely.boundary(form), punkte)
    drin = shapely.contains(form, punkte)
    grob = rauschen(saat + 1)(np.stack([X * 2.2, Y * 2.2], -1))
    H = (0.018 + 0.013 * g.normal(0, 1, X.shape).clip(-1.6, 2.4) + 0.004 * grob).clip(0.003) * np.clip(rand / 0.12, 0.2, 1)
    P = np.stack([X, Y, H], -1)
    dx, dy = np.gradient(P, axis=1), np.gradient(P, axis=0)
    N = np.cross(dx, dy)
    N /= np.linalg.norm(N, axis=-1, keepdims=True)
    # Schmutz: große Wolken, dazu senkrechte Läufer
    wolke = rauschen(saat + 2)(np.stack([X * 0.7, Y * 0.9], -1)) * 0.5 + rauschen(saat + 3)(np.stack([X * 3.5, Y * 0.35], -1)) * 0.35
    grau = np.clip(0.3 + 0.42 * wolke + g.normal(0, 0.1, X.shape), 0, 1)[..., None]
    F = srgb('#e5e3da') * (1 - grau) + srgb('#aca899') * grau
    F = F * (0.95 + 9.0 * (H[..., None] - 0.017)).clip(0.74, 1.08)
    ok = drin[:-1, :-1] & drin[:-1, 1:] & drin[1:, 1:] & drin[1:, :-1]
    ecken = lambda A: np.stack([A[:-1, :-1], A[:-1, 1:], A[1:, 1:], A[:-1, :-1], A[1:, 1:], A[1:, :-1]], 2)[ok].reshape(-1, 3)
    Q = ecken(P)
    m.tris('putzglatt', Q, ecken(N), Q[:, :2], ecken(F))


def kalkziegel(m: Model, form, z, saat, rot=0.12, dicke=0.05):
    """Ziegel unter dicker Kalkfarbe, wo sie abblättert, kommt das Rot heraus"""
    m.plate('putzglatt', form, 0, z, '#d2cdc1')
    if not m.full:
        return
    g = np.random.default_rng(saat)
    n = rauschen(saat + 1)
    x0, y0, x1, y1 = form.bounds
    b, h, f = 0.25, 0.077, 0.009
    for j in range(int((y1 - y0) / h) + 1):
        for i in range(-1, int((x1 - x0) / b) + 1):
            x, y = x0 + (i + 0.5 * (j % 2)) * b, y0 + j * h
            blank = n(np.array([[x * 1.7, y * 1.1]]))[0] + g.normal(0, 0.35) > 1.35 - 3.0 * rot
            c = srgb(['#a37360', '#966453', '#b78d79'][g.integers(3)]) if blank else srgb('#f2efe7') * g.uniform(0.86, 1.02)
            for q in polygons(rect(x + f / 2, y + f / 2, x + b - f / 2, y + h - f / 2).intersection(form)):
                if q.area > 1e-3:
                    m.plate('putzglatt', q, z + 0.007, z + 0.007, c, sides=False)


def sturz(m: Model, f, saat):
    """Stehende Ziegel über dem Fenster, leicht gefächert und oben ungleich"""
    x0, _, x1, y1 = f.bounds
    a, b, h = x0 - 0.13, x1 + 0.13, 0.3
    if not m.full:
        m.plate('putzglatt', rect(a, y1, b, y1 + h), 0, 0.03, '#eeebe2', sides=False)
        return
    g = np.random.default_rng(saat)
    n = round((b - a) / 0.083)
    kante = lambda t, y: a + (b - a) * t + (t - 0.5) * 0.13 * y / h
    for i in range(n):
        t0, t1, o = i / n, (i + 1) / n, h + g.uniform(-0.025, 0.025)
        q = Polygon([(kante(t0, 0) + 0.004, y1), (kante(t1, 0) - 0.004, y1), (kante(t1, o) - 0.004, y1 + o), (kante(t0, o) + 0.004, y1 + o)])
        m.plate('putzglatt', q, 0, 0.034 + g.uniform(0, 0.012), srgb('#f3f0e8') * g.uniform(0.86, 1.02))


def hofseite(m: Model, w, loecher):
    L, X = w.laenge, lambda x: x + 15.0
    links, rechts = SCHNITT + 15 - 0.2, SCHNITT + 15 + 0.2
    mitte = rect(FIRST_X - 0.31, 9.0, FIRST_X + 0.31, 13).intersection(w.umriss.buffer(-0.02))
    schraege = LineString([(rechts - 0.3, 9.86), (FIRST_X, FIRST_Y), (L + 0.1, 9.88)])
    gesims = schraege.buffer(0.3, cap_style='flat', join_style='mitre').intersection(w.umriss)
    pfeiler = [(rect(links, 0, rechts, 9.75), 0.05, 41, 0.03), (rect(L - 0.5, 0, L, 9.72), 0.07, 42, 0.17), (mitte, 0.09, 43, 0.3)]
    for form, z, saat, rot in pfeiler:
        kalkziegel(m, form, z, saat, rot)
    # Konsole unter dem mittleren Pfeiler
    for i, (b, y) in enumerate(((0.4, 8.9), (0.36, 8.78))):
        m.box('putzglatt', (FIRST_X - b, y, 0), (FIRST_X + b, y + 0.12, 0.17 - i * 0.04), '#ece9e0', bevel=0.012, skip='z-')
    for s in (-1, 1):
        m.box('putzglatt', (FIRST_X + s * 0.2 - 0.06, 8.6, 0), (FIRST_X + s * 0.2 + 0.06, 8.78, 0.1), '#ece9e0', bevel=0.012, skip='z-')
    # Gesims unter der Dachschräge, zwei Stufen
    m.plate('putzglatt', gesims, 0, 0.05, '#efece3')
    m.plate('putzglatt', schraege.buffer(0.15, cap_style='flat', join_style='mitre').intersection(w.umriss), 0.05, 0.1, '#f3f0e8')
    m.box('putzglatt', (0, 9.5, 0), (links, 9.8, 0.05), '#efece3', skip='z-x+')
    # grüne Blechkante am Ortgang
    m.plate('blech', LineString([(18.7, 9.86), (FIRST_X, FIRST_Y + 0.05), (L + 0.2, 9.9)]).buffer(0.1, cap_style='flat', join_style='mitre'), 0.2, 0.245, BLECH)
    frei = [f.buffer(0.15) for f in loecher] + [p[0].buffer(0.01) for p in pfeiler] + [gesims.buffer(0.01), rect(-1, 9.49, links, 10), rect(FIRST_X - 0.42, 8.58, FIRST_X + 0.42, 9.05)]
    for i, f in enumerate(loecher):
        x0, y0, x1, y1 = f.bounds
        if y0 < 5:
            continue
        rund = len(f.exterior.coords) > 6
        m.plate('putzglatt', ring(f, 0.1 if not rund else 0.13).difference(rect(x0 - 1, y1, x1 + 1, y1 + 1) if not rund else Polygon()), 0, 0.018, '#f1eee6')
        m.box('putzglatt', (x0 - 0.15, y0 - 0.1, 0), (x1 + 0.15, y0 - 0.01, 0.07), '#ebe8de', bevel=0.012, skip='z-')
        if rund:
            for s, x in ((-1, x0), (1, x1)):
                m.box('putzglatt', (min(x, x + s * 0.24), y1 - 0.42, 0), (max(x, x + s * 0.24), y1 - 0.3, 0.05), '#ebe8de', bevel=0.01, skip='z-')
        elif y0 < 7:
            sturz(m, f, 60 + i)
            frei.append(rect(x0 - 0.22, y1, x1 + 0.22, y1 + 0.33))
    if m.full:
        oben = w.umriss.intersection(rect(0, 5.28, L, 13)).difference(unary_union(frei))
        for i, q in enumerate(polygons(oben)):
            if q.area > 0.05:
                rauputz(m, q, 70 + i)
    # Schrift, von Hand aufgemalt: Sie liegt auf den Buckeln
    for text, y, h, b in (('Saatgutreinigungsanlage', 7.92, 0.36, 5.9), ('Moorversuchsgut', 7.5, 0.24, 3.0), ('Karlshuld', 6.98, 0.38, 2.5)):
        lettering(m, text, X(9.35), y, h, '#12110f', 0.05, family='DejaVu Sans', weight='bold', width=b, mat='putzglatt')
    # bemooster Fuß
    m.box('putzglatt', (0, -0.8, 0), (L - 0.5, 0.1, 0.03), '#77745f', skip='z-')


def zier(m: Model, w, loecher):
    L = w.laenge
    if w.unten > 8:
        if m.full:
            for y in np.arange(11.25, 13.55, 0.21):
                m.box('holz', (0, y, 0), (L, y + 0.012, 0.012), '#4a4742', skip='z-')
        return
    hof = w.blick == 'v' and L > 20
    for f in loecher:
        x0, y0, x1, y1 = f.bounds
        rund = len(f.exterior.coords) > 6
        if y0 < 0.3:
            continue
        if hof and y0 < 2:
            m.plate('putz', ring(f, 0.13), 0, 0.035, GELB)
        elif hof:
            continue
        elif rund:
            m.plate('putz', ring(f, 0.12), 0, 0.03, GELB)
        else:
            sill(m, f, '#d3cec0', out=0.06)
    if not hof:
        m.box('putz', (0, -0.8, 0), (L, 0.4, 0.05), '#cdc8b8', skip='z-')
        if w.blick == 'r' and L > 10:
            if w.p0[1] > -1:                                        # Ecke zum Hof
                kalkziegel(m, rect(0, 0, 0.5, 9.45), 0.07, 44, 0.12)
            if m.full:                                              # Zahnfries unter der Traufe
                m.box('putzglatt', (0, 9.62, 0), (L, 9.8, 0.09), '#f1eee6', skip='z-')
                for x in np.arange(0.1, L - 0.1, 0.27):
                    m.box('putzglatt', (x, 9.47, 0), (x + 0.13, 9.62, 0.08), '#efece3', skip='z-y+')
        return
    X = lambda x: x + 15.0
    hofseite(m, w, loecher)
    # abgeplatzter Putz mit Ziegeln
    if m.full:
        r = np.random.default_rng(4)
        flecken = [(X(12.6), 0.75, 0.4, 0.18), (X(9.0), 0.5, 0.45, 0.2), (X(-2.0), 0.45, 0.5, 0.16)]
        for cx, cy, rx, ry in flecken:
            t = np.linspace(0, 2 * np.pi, 26)[:-1]
            q = 1 + 0.28 * np.sin(t * 3 + cx) + 0.16 * r.uniform(-1, 1, 25)
            fl = Polygon(np.c_[cx + rx * q * np.cos(t), cy + ry * q * np.sin(t)]).buffer(0).intersection(w.umriss)
            m.plate('stein', fl, 0.003, 0.003, '#c4bbab', sides=False)
            x0, y0, x1, y1 = fl.bounds
            for i, y in enumerate(np.arange(y0, y1, 0.082)):
                for x in np.arange(x0 - (i % 2) * 0.13, x1, 0.26):
                    s = rect(x, y, x + 0.245, y + 0.068).intersection(fl.buffer(-0.01))
                    if s.area > 0.002:
                        m.plate('stein', s, 0.006, 0.006, [ZIEGEL, '#c9ad9b', '#ece5da', '#dccfc0'][r.integers(4)], sides=False)
    if m.full:
        # Lüftungsöffnung, Fahrradständer
        m.plate('metall', Point(X(3.2), 2.55).buffer(0.2), 0, 0.03, '#4a4a48')
        for i in range(9):
            t = np.linspace(0, np.pi, 9)
            x = X(8.7) + i * 0.38
            m.tube('metall', np.c_[x + 0.13 * np.cos(t), 0.12 + 0.3 * np.sin(t), np.full(9, 0.55)], 0.011, '#75604f', 5)
        m.tube('metall', [(X(8.5), 0.12, 0.55), (X(12.0), 0.12, 0.55)], 0.018, '#75604f', 5)


def vordach(m: Model):
    """Blechdach auf Holzkonsolen über der Laderampe"""
    x0, x1, z0, z1 = -14.95, 14.35, -0.35, 3.5
    y0, y1 = 5.2, 4.5
    f = lambda z: y0 + (y1 - y0) * (z - z0) / (z1 - z0)
    roof(m, [(x0, y1, z1), (x1, y1, z1), (x1, y0, z0), (x0, y0, z0)], '#5f7a63', 'trapez', t=0.05, soffit='#4a382b')
    if m.lod == 1:
        for x in np.linspace(x0 + 0.6, x1 - 0.6, 9):
            m.box('holz', (x - 0.08, f(3) - 0.35, 0), (x + 0.08, f(3) - 0.15, 3.2), BALKEN)
        return
    gutter(m, (x0, y1 - 0.05, z1 + 0.07), (x1, y1 - 0.05, z1 + 0.07), ZINK)
    if m.visible:
        # schräges Rohr von der Rinne zurück an die Hausecke
        m.tube('blech', [(x1 - 0.2, y1 - 0.08, z1 + 0.07), (x1 - 0.2, y1 - 0.25, z1 + 0.05), (x1 - 0.22, 2.85, 0.02), (x1 - 0.22, 2.6, -0.17), (x1 - 0.22, 0.02, -0.17)], 0.055, ZINK, 10)
        for x, y in ((4.02, 9.72), (14.12, 9.72)):
            m.tube('blech', [(x, y, 0.1), (x, y - 0.16, 0.08), (x, y - 0.5, -0.2), (x, 5.12, -0.2)], 0.05, ZINK, 10)
            if m.full:
                for k in (8.2, 6.6):
                    m.lathe('blech', [(0.058, k), (0.062, k + 0.01), (0.062, k + 0.05), (0.058, k + 0.06)], (x, 0, -0.2), ZINK, 10)
        for x, s in ((x1, 1), (x0, -1)):                           # grüne Blechkante an den Stirnseiten
            with m.at((x, 0, 0), axes=((0, 0, -1), (0, 1, 0), (1, 0, 0))):
                m.plate('blech', Polygon([(-z1 - 0.05, y1 - 0.14), (0.3, f(-0.3) - 0.14), (0.3, f(-0.3) + 0.12), (-z1 - 0.05, y1 + 0.12)]), 0 if s > 0 else -0.05, 0.05 if s > 0 else 0, BLECH, back=True)
    # Pfetten
    for z in (0.12, 1.75, 3.2):
        m.box('holz', (x0 + 0.05, f(z) - 0.22, z - 0.07), (x1 - 0.05, f(z) - 0.06, z + 0.07), BALKEN)
    for i, x in enumerate(np.linspace(x0 + 0.55, x1 - 0.45, 10)):
        with m.at((x, 0, 0), axes=((0, 0, -1), (0, 1, 0), (1, 0, 0))):     # Seitenansicht: x läuft zur Wand
            t = 0.075
            balken = [Polygon([(0, f(0) - 0.4), (-3.3, f(3.3) - 0.36), (-3.3, f(3.3) - 0.2), (0, f(0) - 0.22)][::-1]),
                      Polygon([(0, 2.0), (-0.16, 2.0), (-0.16, 4.7), (0, 4.7)][::-1]),
                      Polygon([(-0.1, 2.55), (-0.1, 2.78), (-2.35, f(2.35) - 0.36), (-2.55, f(2.55) - 0.36)]),
                      Polygon([(-0.12, 3.75), (-0.12, 3.92), (-0.95, f(0.95) - 0.38), (-1.12, f(1.12) - 0.38)])]
            for q in balken:
                m.plate('holz', q, -t, t, BALKEN, back=True)
        if m.visible:
            m.box('stein', (x - 0.13, 1.72, 0), (x + 0.13, 2.02, 0.24), '#e4e0d4', bevel=0.02)
            # Kopfbänder längs
            for s in (-1, 1):
                z = 1.75
                yk = f(z) - 0.24
                m.tube('holz', [(x, yk - 0.75, z - 0.25), (x + s * 0.8, yk, z)], 0.055, BALKEN, 4)


def bauen(m: Model):
    bau = laden('saatgutreinigungsanlage', ORT, luftig=('105321091',))

    def farbe(w):
        if w.unten > 8:
            return '#7a7873'
        return RAU if w.blick == 'v' else WEISS

    waende_bauen(m, bau, farbe, regel, zier, mat=lambda w: 'holz' if w.unten > 8 else 'putz',
                 nur=lambda w: not w.haus.endswith('105321091') and not (w.haus.endswith('53370') and w.blick == 'v') and not (w.haus.endswith('3961870') and w.blick == 'h' and w.p0[0] > 10 and w.unten < 5))

    def stil(haus, P, neigung):
        if haus.endswith('105321091'):
            return None
        oben = P[:, 1].min() > 12.8
        return dict(farbe='#8e8a6c' if oben else DACH, mat='trapez', traufe=0.35, ortgang=0.22, t=0.08, rinne=ZINK, unter='#5a4a3c', fallrohr=not oben)

    daecher_bauen(m, bau, stil)
    vordach(m)
    # Kisten neben dem Tor, Hinweisschild an der Einfahrt
    for i in range(4 if m.visible else 0):
        x = 3.35 + i * 0.6
        m.box('metall', (x, 0, -0.25), (x + 0.57, 0.62, 0.3), '#6b7275', bevel=0.01, skip='y-')
        m.box('metall', (x - 0.01, 0.62, -0.26), (x + 0.58, 0.67, 0.33), '#7b8386', bevel=0.012)
    if m.lod == 2:
        m.box('metall', (3.35, 0, -0.25), (5.72, 0.67, 0.3), '#6b7275', skip='y-')
    m.tube('metall', [(14.85, -0.3, 0.9), (14.85, 1.15, 0.9)], 0.02, '#3a3c3c', 7)
    if m.visible:
        with m.at((14.85, 0, 0.92), 20):
            m.box('lack', (-0.24, 0.85, 0), (0.24, 1.17, 0.012), '#26261f')
            m.plate('lack', rect(-0.225, 0.865, 0.225, 1.155), 0.012, 0.016, '#d9d23a')
            if m.full:
                lettering(m, 'Einfahrt', 0, 1.03, 0.055, '#26261f', 0.018)
                lettering(m, 'freihalten!', 0, 0.92, 0.055, '#26261f', 0.018)
    # Aufschrift am Weg, leer
    if m.visible:
        for x, z in ((9.4, -9.0), (8.4, -20.0)):
            m.box('blech', (x - 0.35, 10.6, z - 0.35), (x + 0.35, 12.1, z + 0.35), '#8f9a90')
            m.lathe('blech', [(0.32, 12.1), (0.32, 12.45), (0.42, 12.5), (0.0, 12.75)], (x, 0, z), '#8f9a90', 14)
