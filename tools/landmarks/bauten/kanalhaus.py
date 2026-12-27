"""Kanalhaus im Freilichtmuseum "Haus im Moos": Tagelöhnerhaus aus Grillheim, um 1860.

Grundriss und First nach den amtlichen Daten, alle Fassaden außer der Rückseite nach Fotos von Calistemon (CC BY-SA 4.0, nur angesehen).
"""
import numpy as np
from shapely import affinity
from shapely.geometry import Polygon, box as rect
from shapely.ops import unary_union
from skimage.measure import find_contours

from bau import Model, downpipe, gutter, opening, panel_door, window
from moos import abplatzer, bretter, fenster, fensterblock, first, infotafel, kern, risse, ziegel
from ort import Ort

IDS = ['DEBY_LOD2_4111897', 'DEBY_LOD2_4111911']
NUR_NAH = True
# Vorderseite: Traufseite mit der Haustür am Weg
ORT = Ort((3631.059, 817.319), (3633.672, 824.201), -2.58)
B, T = 3.68, 4.17                       # halbe Länge, Tiefe
TRAUFE, FIRST, UE = 2.52, 5.0, 0.24
KALK, SOCKEL, GRUEN = '#f6f5f1', '#7d8288', '#2f7565'
TON = ['#69483a', '#5b3d34', '#765040', '#4f3831', '#67503f']
SACK = 0.05


def bauen(m: Model):
    f = lambda x, y, w, h: opening('rect', x, y, w, h)
    # Giebelwände laufen bis unter die Ziegel und stehen an der Traufe etwas vor
    schraege = (FIRST - TRAUFE) / (T / 2 + UE)
    giebel = Polygon([(0, -0.8), (T, -0.8), (T, TRAUFE - 0.02), (T + UE - 0.03, TRAUFE - 0.02), (T + UE - 0.03, TRAUFE + 0.02), (T / 2, FIRST - 0.03), (-UE + 0.03, TRAUFE + 0.02), (-UE + 0.03, TRAUFE - 0.02), (0, TRAUFE - 0.02)])

    def seite(a, b, loecher, oben, saat, umriss=None, lade=GRUEN):
        with m.facing(a, b) as L:
            m.wall(umriss or (0, L, -0.8, oben), loecher, KALK, 'putzglatt')
            if not m.visible:
                return
            tueren = [l[0] for l in loecher if l[0].bounds[1] < 0.4]
            s = rect(0, -0.5, L, 0.58)
            for t in tueren:
                s = s.difference(t.buffer(0.001))
            m.plate('putzglatt', s, 0, 0.004, SOCKEL)
            for i, l in enumerate(loecher):
                if l[0].bounds[1] > 0.5:
                    fensterblock(m, l[0], lade, saat * 10 + i)
            frei = (umriss or rect(0, 0, L, oben)).buffer(-0.05).difference(unary_union([l[0].buffer(0.09) for l in loecher]))
            risse(m, 0.1, L - 0.1, 0.7, oben - 0.1 if not umriss else TRAUFE, 9, saat, nur=frei)
            abplatzer(m, 0.05, L - 0.05, 0.1, 1.15, 7, saat, nur=frei)

    glas = fenster()
    tuer = f(3.36, 0.14, 0.92, 2.28)

    def haustuer(m, s):
        x0, y0, x1, y1 = s.bounds
        gruen = '#23907c'
        panel_door(gruen, 1, ((0.03, 0.2), (0.24, 0.55), (0.6, 0.96)), mat='lack')(m, rect(x0 + 0.05, y0, x1 - 0.05, y1 - 0.3))
        window(gruen, (), (), fw=0.05)(m, rect(x0 + 0.05, y1 - 0.29, x1 - 0.05, y1))
        if m.full:
            m.plate('lack', s.difference(rect(x0 + 0.05, y0, x1 - 0.05, y1 - 0.02)), -0.02, 0.06, '#2a6b5c')

    seite((-B, 0), (B, 0), [(f(1.4, 1.28, 0.68, 0.84), glas, 0.1), (tuer, haustuer, 0.2), (f(5.66, 1.32, 0.64, 0.8), glas, 0.1)], TRAUFE + 0.12, 1)
    seite((B, 0), (B, -T), [(f(1.38, 1.33, 0.72, 0.83), glas, 0.1), (f(2.92, 1.33, 0.72, 0.83), glas, 0.1), (f(2.17, 3.42, 0.62, 0.74), fenster(sprossen=(0.5,)), 0.1)], 0, 2, giebel)
    seite((B, -T), (-B, -T), [(f(2.0, 1.45, 0.5, 0.6), fenster(sprossen=(0.5,)), 0.1), (f(5.2, 1.45, 0.5, 0.6), fenster(sprossen=(0.5,)), 0.1)], TRAUFE + 0.12, 3, lade=None)
    seite((-B, -T), (-B, 0), [], 0, 4, giebel)

    # Dach: vorn und hinten, Rinne nur vorn
    zv, zh, zm = UE, -T - UE, -T / 2
    d = 0.015
    ziegel(m, [(-B - d, TRAUFE, zv), (B + d, TRAUFE, zv), (B + d, FIRST, zm), (-B - d, FIRST, zm)], TON, sack=SACK, saat=1, flechte=0.3, rand='#dcd8cd')
    ziegel(m, [(B + d, TRAUFE, zh), (-B - d, TRAUFE, zh), (-B - d, FIRST, zm), (B + d, FIRST, zm)], TON, sack=SACK, saat=2, flechte=0.4, rand='#dcd8cd')
    first(m, (-B - d, FIRST + 0.03, zm), (B + d, FIRST + 0.03, zm), TON, SACK)
    if m.visible:
        for z0, z1 in ((0.0, zv - 0.02), (-T, zh + 0.02)):
            # Traufkasten aus hellen Brettern
            m.box('holz', (-B, TRAUFE - 0.07, z0), (B, TRAUFE - 0.03, z1), '#c9c4b6')
        gutter(m, (-B - 0.1, TRAUFE - 0.02, zv + 0.08), (B + 0.1, TRAUFE - 0.02, zv + 0.08), '#5f676d', r=0.06)
        downpipe(m, (-B + 0.1, TRAUFE - 0.08, zv + 0.08), (0, 0, 1), 0.27, 0.05, '#5f676d', 0.04)
        # niedriger Kamin hinten
        m.box('stein', (0.6, 4.0, -2.75), (1.0, 5.12, -2.35), '#4d4a48', bevel=0.01, skip='y-')
    # Trittstein
    m.box('stein', (-0.8, -0.5, 0), (0.18, 0.1, 0.42), '#a7a195', bevel=0.03, skip='y-z-')
    kern(m, -B, -T, B, 0, 2.9)
    schuppen(m)
    brunnen(m, B + 1.55, -1.05)
    infotafel(m, B + 3.1, 0.6, 20, 'Kanalhaus')


def schuppen(m: Model):
    """angebauter Bretterschuppen unter einem Pultdach"""
    b, zv, zh = 2.55, 0.3, -T + 0.15
    hoch, tief = 2.62, 1.62
    x0 = -B - b
    grau = '#83868a'
    h = lambda x: tief + (hoch - tief) * (x / b)
    front = Polygon([(0, -0.3), (b, -0.3), (b, h(b)), (0, h(0))])
    t = rect(0.95, 0.06, 2.02, 1.86)
    with m.facing((x0, zv), (-B, zv)):
        if m.lod == 2:
            m.plate('holz', front, 0, 0, grau, sides=False)
        else:
            bretter(m, front, grau, saat=11, unten=0.35)
            if m.full:
                # Brettertür
                bretter(m, t, '#787b7e', (0.15, 0.2), 12, vor=0.034, fuge=0.008)
                for y in (0.32, 1.42):
                    m.box('metall', (0.97, y - 0.02, 0.066), (1.45, y + 0.02, 0.072), '#5b3c2a')
                m.box('holz', (1.72, 1.03, 0.066), (2.18, 1.08, 0.09), '#4a3d33')
                # Honigkasten mit Giebeldach, ohne Schrift
                m.box('holz', (0.3, 0.95, 0.03), (0.76, 1.55, 0.26), '#b39a75', bevel=0.008)
                m.box('lack', (0.36, 1.2, 0.26), (0.68, 1.5, 0.268), '#e8e5dc')
                for y in (1.0, 1.42):
                    m.box('metall', (0.68, y, 0.262), (0.755, y + 0.09, 0.27), '#26282a')
                for s in (-1, 1):
                    p = [(0.53, 1.74, 0.0), (0.53, 1.74, 0.31), (0.53 + s * 0.3, 1.52, 0.31), (0.53 + s * 0.3, 1.52, 0.0)]
                    m.quad('holz', *(p if s > 0 else p[::-1]), '#a08560')
                    m.quad('holz', *[(x, y - 0.02, z) for x, y, z in (p[::-1] if s > 0 else p)], '#7d684a')
                m.plate('holz', Polygon([(0.3, 1.55), (0.76, 1.55), (0.53, 1.72)]), 0.0, 0.24, '#b39a75')
                # Nistkasten oben rechts
                m.box('lack', (2.18, 2.0, 0.03), (2.46, 2.3, 0.2), '#dcd6c8', bevel=0.006)
                m.box('holz', (2.14, 2.3, 0.0), (2.5, 2.325, 0.25), '#c9c2b2')
                m.lathe('lack', [(0.0, 0), (0.018, 0)], (2.32, 2.16, 0.204), '#1a1a1a', 10)
    with m.facing((x0, zh), (x0, zv)) as L:
        s = rect(0, -0.3, L, h(0))
        loch = rect(L - 1.35, 0.95, L - 1.08, 1.5)
        if m.lod == 2:
            m.plate('holz', s, 0, 0, grau, sides=False)
        else:
            bretter(m, s, grau, saat=13, unten=0.3)
            if m.full:
                m.plate('lack', loch, 0.034, 0.036, '#0c0b0a', sides=False)
                m.box('holz', (loch.bounds[0] - 0.08, 0.88, 0.03), (loch.bounds[2] + 0.06, 0.95, 0.09), '#8b8071')
    with m.facing((-B, zh), (x0, zh)) as L:
        s = Polygon([(0, -0.3), (L, -0.3), (L, h(0)), (0, h(b))])
        m.plate('holz', s, 0, 0, grau, sides=False) if m.lod == 2 else bretter(m, s, grau, saat=14)
    a, c = x0 - 0.22, -B
    ya, yc = h(-0.22) + 0.07, h(b) + 0.07
    ziegel(m, [(a, ya, zh - 0.15), (a, ya, zv + 0.16), (c, yc, zv + 0.16), (c, yc, zh - 0.15)], ['#6a4334', '#5c3a30', '#774c38', '#54382f'], saat=5, flechte=0.15)
    if m.visible:
        # graues Ortgangbrett
        with m.at((0, 0, zv + 0.17)):
            m.plate('holz', Polygon([(a, ya - 0.14), (c + 0.02, yc - 0.14), (c + 0.02, yc + 0.05), (a, ya + 0.05)]), 0, 0.025, '#aaa294')


def brunnen(m: Model, x, z):
    """alter Ziegelbrunnen mit abgeplatztem Putz und Bohlendeckel"""
    r, h = 0.6, 0.6
    if not m.visible:
        m.lathe('stein', [(r, -0.5), (r, h), (0, h + 0.05)], (x, 0, z), '#ffffff', 10)
        return
    rng = np.random.default_rng(8)
    if not m.full:
        m.lathe('stein', [(r, -0.3), (r, h)], (x, 0, z), '#c9c1b2', 16)
    else:
        # Ziegelschar innen, darüber Putz mit Löchern
        k, lagen = 22, 8
        hoehe = (h + 0.1) / lagen
        for j in range(lagen):
            for i in range(k):
                a0, a1 = 2 * np.pi * (i + j % 2 * 0.5 + 0.03) / k, 2 * np.pi * (i + j % 2 * 0.5 + 0.97) / k
                y0, y1 = -0.1 + j * hoehe + 0.006, -0.1 + (j + 1) * hoehe - 0.006
                c = srgb_mix('#a8573a', '#c98a5e', rng.random()) * rng.uniform(0.7, 1.1)
                p = [(x + (r - 0.02) * np.sin(a), y, z + (r - 0.02) * np.cos(a)) for a, y in ((a0, y0), (a1, y0), (a1, y1), (a0, y1))]
                m.quad('stein', *p, c)
        m.lathe('putzglatt', [(r - 0.032, -0.3), (r - 0.032, h)], (x, 0, z), '#a59d8e', 24)
        # Putzschale mit weich umrissenen Löchern, abgewickelt berechnet und in schmalen Feldern um den Ring gelegt
        n = 32
        ang, yy = np.linspace(0, 2 * np.pi, 289), np.linspace(-0.15, h, 65)
        wellen = sum(np.sin(ang[:, None] * f + rng.uniform(0, 6)) * np.cos(yy[None] * g + rng.uniform(0, 6)) for f, g in ((3, 9), (5, 6), (8, 17), (13, 11), (29, 40)))
        # am oberen Rand ist am meisten abgebrochen
        wellen = wellen + np.clip((yy[None] - 0.4) / 0.2, 0, 1) * 0.5
        flaeche = lambda grenze: loecher(wellen, grenze, h)
        weg, duenn = flaeche(1.05), flaeche(0.7)
        b = 2 * np.pi / n
        for i in range(n):
            feld = rect(i * b, -0.15, (i + 1) * b, h)
            with m.at((x, 0, z), np.degrees((i + 0.5) * b)):
                innen = r * np.cos(b / 2)
                for s, c, t in ((feld.difference(duenn), '#e9e6dc', 0.0), (feld.intersection(duenn).difference(weg), '#bcb5a6', -0.008)):
                    if s.area > 1e-5:
                        m.plate('putzglatt', affinity.scale(affinity.translate(s, -(i + 0.5) * b, 0), 2 * r * np.sin(b / 2) / b, 1, origin=(0, 0)), innen - 0.022, innen + t, c)
    # Bohlendeckel
    y = h
    kreis = Polygon([(np.cos(a) * (r + 0.04), np.sin(a) * (r + 0.04)) for a in np.linspace(0, 2 * np.pi, 33)[:-1]])
    with m.at((x, y, z), axes=((1, 0, 0), (0, 0, -1), (0, 1, 0))):
        if not m.full:
            m.plate('holz', kreis, 0, 0.07, '#7d766b')
        else:
            u = -r - 0.04
            i = 0
            while u < r:
                w = rng.uniform(0.15, 0.2)
                m.plate('holz', kreis.intersection(rect(u + 0.004, -2, u + w - 0.004, 2)), rng.uniform(0, 0.01), 0.065 + rng.uniform(0, 0.012), srgb_mix('#847d72', '#5f574c', rng.random()))
                u += w
                i += 1
            m.plate('holz', rect(-0.4, -0.08, 0.36, 0.06).intersection(kreis), 0.07, 0.11, '#4b423a')


def loecher(werte, grenze, h):
    """Umrisse der Stellen über der Grenze, in (Winkel, Höhe)"""
    w, q = werte.shape
    teile = [Polygon(np.c_[(c[:, 0] - 1) * 2 * np.pi / (w - 1), -0.15 + (c[:, 1] - 1) * (h + 0.15) / (q - 1)]).buffer(0)
             for c in find_contours(np.pad(werte, 1, constant_values=-9.0), grenze) if len(c) > 6]
    return unary_union(teile).simplify(0.008)


def srgb_mix(a, b, t):
    from bau import srgb
    return srgb(a) * (1 - t) + srgb(b) * t
