"""Größere Bauteile: Häuserwände ringsum, Sattel- und Walmdächer, Zäune, Bänke, Pflaster."""
import numpy as np

from bau import Model, downpipe, gutter, ridge, roof, srgb, unit


def rechteck(x0, x1, zv, zh):
    """Ecken gegen den Uhrzeigersinn von oben: vorn links, vorn rechts, hinten rechts, hinten links"""
    return [(x0, zv), (x1, zv), (x1, zh), (x0, zh)]


def waende(m: Model, ecken, unten, oben, farbe, loecher=None, mat='putz', davor=None):
    """Wände um einen Grundriss. loecher[i] = Funktion(Länge) -> Lochliste der Seite i; davor[i] = Funktion(m, Länge)"""
    n = len(ecken)
    for i in range(n):
        with m.facing(ecken[i], ecken[(i + 1) % n]) as laenge:
            h = loecher[i](laenge) if loecher and i in loecher else ()
            m.wall((0, laenge, unten, oben), h, farbe, mat)
            if davor and i in davor:
                davor[i](m, laenge)


def dach(m: Model, x0, x1, zh, zv, traufe, first, farbe, mat='pfanne', walm=(0, 0), t=0.16, unter='#8a7a66', rinne='#7d8078',
         fallrohr=(), wand=0.45, boden=0.0, grate=True, mitte=None, traufe_hinten=None):
    """Dach mit First entlang x. traufe = Höhe der Dachkante; walm = Länge der Walme links und rechts (0 = Giebel).

    fallrohr: Liste aus ('v' oder 'h', x). wand = Abstand der Rinne von der Mauer.
    """
    zm = (zv + zh) / 2 if mitte is None else mitte
    yh = traufe if traufe_hinten is None else traufe_hinten
    A, B, C, D = (x0, traufe, zv), (x1, traufe, zv), (x1, yh, zh), (x0, yh, zh)
    F, G = (x0 + walm[0], first, zm), (x1 - walm[1], first, zm)
    spitz = np.allclose(F, G)
    kw = dict(mat=mat, t=t, soffit=unter)
    roof(m, [A, B, G] if spitz else [A, B, G, F], farbe, **kw)
    roof(m, [C, D, F] if spitz else [C, D, F, G], farbe, **kw)
    if walm[0]:
        roof(m, [D, A, F], farbe, **kw)
    if walm[1]:
        roof(m, [B, C, G], farbe, **kw)
    if grate:
        up = np.array((0, 0.04, 0))
        if not spitz:
            ridge(m, F + up, G + up, farbe)
        for lang, p, q, f in ((walm[0], A, D, F), (walm[1], B, C, G)):
            if lang:
                ridge(m, p + up, f + up, farbe)
                ridge(m, q + up, f + up, farbe)
    if rinne:
        d = 0.05
        gutter(m, (x0, traufe - d, zv + 0.07), (x1, traufe - d, zv + 0.07), rinne)
        gutter(m, (x1, yh - d, zh - 0.07), (x0, yh - d, zh - 0.07), rinne)
        if walm[0]:
            gutter(m, (x0 - 0.07, traufe - d, zh), (x0 - 0.07, traufe - d, zv), rinne)
        if walm[1]:
            gutter(m, (x1 + 0.07, traufe - d, zv), (x1 + 0.07, traufe - d, zh), rinne)
        for seite, x in fallrohr:
            s = 1 if seite == 'v' else -1
            z = zv + 0.07 if s > 0 else zh - 0.07
            if m.visible:
                downpipe(m, (x, (traufe if s > 0 else yh) - 0.12, z), (0, 0, s), wand, boden, rinne)


def giebel(m: Model, b0, b1, traufe, first, farbe, mitte=None, mat='putz'):
    """Giebeldreieck in der aktuellen Fassadenebene"""
    from shapely.geometry import Polygon

    c = (b0 + b1) / 2 if mitte is None else mitte
    m.wall(Polygon([(b0, traufe), (b1, traufe), (c, first)]), (), farbe, mat)


def pfeiler(m: Model, x, z, h, b=0.45, farbe='#f1eee6', deckel='#a39d90'):
    m.box('putz', (x - b / 2, -0.8, z - b / 2), (x + b / 2, h, z + b / 2), farbe, bevel=0.01, skip='y-')
    if m.visible:
        m.box('stein', (x - b / 2 - 0.05, h, z - b / 2 - 0.05), (x + b / 2 + 0.05, h + 0.07, z + b / 2 + 0.05), deckel, bevel=0.015)
        e = b / 2 + 0.05
        for i in range(4):
            p = [(-e, e), (e, e), (e, -e), (-e, -e)]
            a, c = p[i], p[(i + 1) % 4]
            n = unit((a[0] + c[0], 2 * e * e / 0.09, a[1] + c[1]))
            m.tris('stein', [(x + a[0], h + 0.07, z + a[1]), (x + c[0], h + 0.07, z + c[1]), (x, h + 0.16, z)], n, np.zeros((3, 2)), deckel)


def zaun(m: Model, a, b, unten, oben, farbe='#1d2022', stab=0.12):
    """Eisenzaun zwischen zwei Punkten (x, z)"""
    a, b = np.array(a, float), np.array(b, float)
    L = float(np.hypot(*(b - a)))
    P = lambda s, y: (*(a + (b - a) * s / L)[[0]], y, (a + (b - a) * s / L)[1])
    if m.lod == 2:
        with m.facing(a, b) as l:
            m.box('putz', (0, unten - 0.5, -0.03), (l, oben, 0.03), farbe)
        return
    for y in (unten + 0.12, oben - 0.15):
        m.tube('metall', [P(0, y), P(L, y)], 0.03, farbe, 4, caps=False)
    if m.full:
        n = max(2, round(L / stab))
        for i in range(1, n):
            m.tube('metall', [P(L * i / n, unten), P(L * i / n, oben)], 0.009, farbe, 4)
            m.lathe('metall', [(0.016, 0), (0.0, 0.07)], P(L * i / n, oben), farbe, 5)


def bank(m: Model, x, z, yaw, laenge=1.8, holz='#a8703c', lehne=True):
    """Holzbank mit Lehne"""
    with m.at((x, 0, z), yaw):
        l = laenge / 2
        for s in (-1, 1):
            m.box('holz', (s * l, 0, -0.25), (s * (l - 0.1), 0.62, 0.25), holz, bevel=0.008)
        for i in range(3):
            m.box('holz', (-l + 0.1, 0.42, -0.23 + i * 0.16), (l - 0.1, 0.46, -0.09 + i * 0.16), holz, bevel=0.006)
        if lehne:
            for y in (0.55, 0.74):
                m.box('holz', (-l, y, -0.3), (l, y + 0.13, -0.26), holz, bevel=0.006)
            for s in (-1, 1):
                m.box('holz', (s * (l - 0.02), 0.3, -0.26), (s * (l - 0.1), 0.88, -0.2), holz)


def platte(m: Model, umriss, oben, farbe, dicke=0.5, mat='stein'):
    """Waagrechte Platte aus Punkten (x, z)"""
    from shapely.geometry import Polygon

    with m.at((0, 0, 0), axes=((1, 0, 0), (0, 0, -1), (0, 1, 0))):
        m.plate(mat, Polygon([(x, -z) for x, z in umriss]), oben - dicke, oben, farbe)


def leuchte(m: Model, x, y, farbe='#1b1b1b'):
    """Wandleuchte an der aktuellen Fassade"""
    if m.full:
        m.box('metall', (x - 0.04, y, 0), (x + 0.04, y + 0.1, 0.06), farbe)
        m.lathe('metall', [(0.05, 0), (0.05, 0.3), (0.0, 0.33)], (x, y - 0.12, 0.1), farbe, 10)
        m.lathe('stoff', [(0.045, -0.1), (0.045, 0)], (x, y - 0.12, 0.1), '#e8e0c8', 10)


def gaube(m: Model, x, z, y0, breite, wand, first, tiefe, farbe, dachfarbe, fenster, mat='pfanne', ue=0.25, rahmen='#f2f0ea', loch=None):
    """Giebelgaube: Vorderwand bei z, Mitte x, von y0 bis first; das Dach läuft `tiefe` nach hinten ins Hauptdach.

    loch: eigene Fensteröffnung statt der Scheibe über die ganze Vorderwand"""
    from shapely.geometry import Polygon

    b = breite / 2
    n = (first - wand) / b
    with m.at((x, 0, z)):
        front = Polygon([(-b, y0), (b, y0), (b, wand), (0, first), (-b, wand)])
        scheibe = Polygon([(-b + 0.22, y0 + 0.3), (b - 0.22, y0 + 0.3), (b - 0.22, wand + 0.05), (0, first - 0.32), (-b + 0.22, wand + 0.05)])
        m.wall(front, [(loch or scheibe, fenster, 0.08)], farbe)
        for s in (-1, 1):
            p = [(s * b, y0, 0), (s * b, y0, -tiefe), (s * b, wand, -tiefe), (s * b, wand, 0)]
            m.quad('putz', *(p if s > 0 else p[::-1]), farbe)
            q = [(s * (b + ue), wand - n * ue, ue), (s * (b + ue), wand - n * ue, -tiefe), (0, first, -tiefe), (0, first, ue)]
            roof(m, q if s > 0 else [q[1], q[0], q[3], q[2]], dachfarbe, mat, t=0.12)
        ridge(m, (0, first + 0.04, ue), (0, first + 0.04, -tiefe), dachfarbe)


def solarfeld(m: Model, a, b, breite, hoch, reihen, spalten, farbe='#b8bcc0', schiene=0.035):
    """Solarmodule auf einer Dachfläche. a -> b läuft entlang der Traufe, `hoch` zeigt die Dachschräge hinauf"""
    a, b, h = (np.array(q, float) for q in (a, b, hoch))
    t = unit(b - a)
    L, H = np.linalg.norm(b - a), np.linalg.norm(h)
    v = unit(h)
    n = np.cross(t, v)
    with m.at(tuple(a), axes=(t, v, n)):
        if not m.visible:
            return
        m.box('glas', (0, 0, 0.02), (L, H, 0.09), '#ffffff', skip='z-')
        from shapely.geometry import box as rect
        from shapely.ops import unary_union

        if m.full:
            w = schiene
            linien = [rect(L * i / spalten - w / 2, 0, L * i / spalten + w / 2, H) for i in range(spalten + 1)]
            linien += [rect(0, H * i / reihen - w / 2, L, H * i / reihen + w / 2) for i in range(reihen + 1)]
            m.plate('metall', unary_union(linien), 0.09, 0.095, farbe, sides=False)
