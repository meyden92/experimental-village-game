"""Bankgebäude an der Hauptstraße mit Lagerhalle. Umriss und Dach: LoD2, Vorderseite nach einem Foto. Ohne Schriftzug und Logo."""
import numpy as np
from shapely.geometry import Polygon, box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, bars, opening, panel_door, ridge, ring, roof, sill, unit, window
from ort import Ort
from teile import gaube, platte, solarfeld

IDS = {'DEBY_LOD2_3996189': 'Raiffeisenbank mit Halle'}
ORT = Ort((491.06, 462.57), (506.7, 477.46), 0.63)
ORANGE, WEISS, BRAUN, DUNKEL = '#e27f42', '#ffffff', '#756a62', '#4c555a'

dreiteilig = window(WEISS, (0.33, 0.67), (), mullion=0.12, leben='lamellen')
einfach = window(WEISS, (), (), leben='lamellen')
zwei = window(WEISS, (0.5,), (), leben='lamellen')


def rollladen(m, f):
    m.plate('lack', f, 0, 0, '#ecebe5', sides=False)
    if m.full:
        x0, y0, x1, y1 = f.bounds
        for y in np.arange(y0 + 0.05, y1, 0.055):
            m.plate('lack', rect(x0, y, x1, y + 0.008), 0.002, 0.002, '#c4c3bd', sides=False)


def regel(w):
    L = w.laenge
    halle = w.p0[1] < -13 and w.p1[1] < -13 and w.spitze > 8.5
    if halle:
        if w.blick == 'r' and L > 20:
            r = [(opening('rect', a, 0.05, 3.6, 4.0), rolltor, 0.2) for a in (24.5, 30.5)]
            return r + [(opening('rect', a, 5.6, 2.2, 1.0), zwei, 0.15) for a in reihe(w, 4.2)]
        return [(opening('rect', a, 5.6, 2.2, 1.0), zwei, 0.15) for a in reihe(w, 4.6)]
    if w.blick == 'v' and L > 9 and w.unten < 1:       # Vorderseite links
        X = lambda x: x + 10.4
        return [(rect(X(-8.4), 0.95, X(-4.6), 2.65), dreiteilig, 0.16), (rect(X(-3.6), 0.95, X(-0.6), 2.65), dreiteilig, 0.16),
                (rect(X(-8.5), 4.35, X(-5.7), 6.05), dreiteilig, 0.16), (rect(X(-4.0), 4.35, X(-2.9), 6.05), rollladen, 0.1),
                (rect(X(-1.3), 4.7, X(-0.2), 6.05), einfach, 0.16)]
    if w.unten > 3.5:
        if w.blick == 'v' and L > 9:
            return [(rect(1.1, 4.95, 3.9, 6.3), dreiteilig, 0.16)]
        return []
    if w.oben < 3.7 or w.spitze < 4.6:
        return []
    r = [(opening('rect', a, 0.95, 1.5, 1.35), zwei, 0.16) for a in reihe(w, 2.9, 0.7)]
    if w.oben > 6.5:
        r += [(opening('rect', a, 4.4, 1.3, 1.35), zwei, 0.16) for a in reihe(w, 2.9, 0.7)]
    return r


def rolltor(m, f):
    m.plate('lack', f, 0, 0, '#8f979b', sides=False)
    if m.full:
        x0, y0, x1, y1 = f.bounds
        for y in np.arange(y0, y1, 0.12):
            m.box('metall', (x0, y, 0), (x1, y + 0.1, 0.018), '#9aa3a7', skip='z-x-x+')


def zier(m, w, loecher):
    for f in loecher:
        x0, y0, x1, y1 = f.bounds
        if y0 < 0.3:
            continue
        m.plate('putzglatt', ring(f, 0.12), 0, 0.03, WEISS)
        sill(m, f, '#d9d7d0', out=0.07)
        if m.visible and y0 < 1.5 and x1 - x0 > 1.4:     # Kasten für den Rollladen
            m.box('lack', (x0 - 0.16, y1 + 0.02, 0), (x1 + 0.16, y1 + 0.24, 0.17), '#eceae4', bevel=0.02, skip='z-')
    if w.unten < 1:
        m.box('putz', (0, -0.8, 0), (w.laenge, 0.35, 0.03), '#8f8a82', skip='z-')


def schalterraum(m: Model, l, oben, saat):
    """was man durch die Scheiben sieht: Boden, Rückwand, Tresen, Leuchten, Pflanzen"""
    s = lambda a, b, c, d, farbe, k: m.plate('schaufenster', rect(max(a, 0), b, min(c, l), d), -0.03 + k * 0.007, -0.03 + k * 0.007, farbe, sides=False)
    if not m.full:
        s(0, 0.12, l, oben, '#5d5b55', 0)
        return
    r = np.random.default_rng(60 + saat)
    s(0, 0.12, l, 0.75, '#4a4640', 0)
    s(0, 0.75, l, 2.45, '#77746b', 0)
    s(0, 2.45, l, oben, '#55534e', 0)
    x = r.uniform(0.2, 0.6)
    while x < l - 0.5:
        art, w = r.integers(4), r.uniform(0.5, 1.3)
        if art == 0:
            s(x, 0.6, x + w, 1.25, '#6b4a34', 1)
            s(x - 0.03, 1.25, x + w + 0.03, 1.31, '#c9c4b8', 1)
        elif art == 1:
            s(x, 0.6, x + w * 0.7, 2.25, '#3a3835', 1)
        elif art == 2:
            s(x, 1.35, x + w * 0.6, 2.1, ['#a9b7c4', '#c8bfa4', '#b98a5a'][r.integers(3)], 1)
        else:
            s(x + 0.1, 0.55, x + 0.4, 0.85, '#9b9a94', 1)
            for _ in range(14):
                q = Polygon([(x + 0.25, 0.85), (x + 0.25 + r.uniform(-0.4, 0.4), 1.0 + r.uniform(0.1, 0.9)), (x + 0.3 + r.uniform(-0.4, 0.4), 1.0 + r.uniform(0.1, 0.8))])
                if q.area > 0.003 and q.bounds[0] > 0 and q.bounds[2] < l:
                    m.plate('schaufenster', q.buffer(0), -0.014, -0.014, ['#33472e', '#40563a', '#2a3b26'][r.integers(3)], sides=False)
        x += w + r.uniform(0.1, 0.7)
    for x in np.arange(0.5, l - 0.6, 1.3):
        s(x, 2.75, x + 0.7, 2.82, '#e9e4d2', 1)


def windfang(m: Model):
    """verglaster Vorbau unter dem flachen Blechdach"""
    pts = [(0.05, -0.1), (0.05, 2.75), (3.6, 2.75), (10.45, 3.95), (11.05, -0.3)]
    f = '#cfd2cf'
    if m.lod == 2:
        for a, b in zip(pts, pts[1:]):
            with m.facing(a, b) as l:
                m.plate('putz', rect(0, -1, l, 3.3), 0, 0, f, sides=False)
        return
    for i, (a, b) in enumerate(zip(pts, pts[1:])):
        with m.facing(a, b) as l:
            oben = 3.3
            m.box('stein', (0, -0.8, -0.1), (l, 0.12, 0.02), '#a7a39a')
            schalterraum(m, l, oben, i)
            n = max(2, round(l / 1.15))
            rahmen = bars(rect(0, 0.12, l, oben), tuple(np.linspace(0.03 / l, 1 - 0.03 / l, n + 1)), (0.02, 0.7, 0.98), 0.07)
            m.plate('lack', rahmen, -0.05, 0.03, f)
            if i == 1 and m.full:
                for s in (-1, 1):
                    m.tube('metall', [(1.78 + s * 0.1, 1.0, 0.03), (1.78 + s * 0.1, 1.0, 0.09), (1.78 + s * 0.1, 1.5, 0.09), (1.78 + s * 0.1, 1.5, 0.03)], 0.014, '#c8cccc', 6)
    platte(m, [(-0.1, -0.2), (-0.1, 4.6), (4, 4.6), (10.6, 5.2), (11.3, -0.3)], 0.2, '#a9a59b', 0.6)


def fahne(m: Model, x, z, farben, saat):
    """Mast mit hängender Fahne: weiß-blaue Rauten oder einfarbig, ohne Zeichen"""
    m.box('stein', (x - 0.25, -0.5, z - 0.25), (x + 0.25, 0.04, z + 0.25), '#a7a39a')
    m.tube('metall', [(x, 0, z), (x, 4, z)], 0.055, '#dfe1df', 12)
    m.tube('metall', [(x, 4, z), (x, 8.3, z)], 0.042, '#dfe1df', 12, solid=True)
    if not m.visible:
        return
    m.lathe('gold', [(0.0, 8.29), (0.06, 8.33), (0.07, 8.37), (0.0, 8.44)], (x, 0, z), '#c9a24a', 12)
    r = np.random.default_rng(saat)
    ph = r.uniform(0, 6, 3)
    b, h, oben = 1.15, 3.7, 8.1
    n, k = (22, 40) if m.full else (6, 6)

    def ort(u, v):
        # oben am Ausleger, nach unten in Falten gelegt
        eng = 1 - 0.38 * v
        tief = 0.10 * (0.3 + v) * np.sin(u * 13 + ph[0] + v * 2.2) + 0.05 * np.sin(u * 23 + ph[1] - v * 3)
        return (x + 0.07 + u * b * eng, oben - v * h - 0.05 * np.sin(u * 5 + ph[2]) * v, z + tief)

    for i in range(n):
        for j in range(k):
            u0, u1, v0, v1 = i / n, (i + 1) / n, j / k, (j + 1) / k
            um, vm = (u0 + u1) / 2, (v0 + v1) / 2
            p, q = um * 4 + vm * 9, um * 4 - vm * 9
            c = farben[(int(np.floor(p)) + int(np.floor(q))) % 2 if len(farben) > 1 else 0]
            P = [ort(u0, v1), ort(u1, v1), ort(u1, v0), ort(u0, v0)]
            m.quad('stoff', *P, c)
            m.quad('stoff', *P[::-1], c)
    m.tube('metall', [(x, oben + 0.03, z), (x + b + 0.1, oben + 0.03, z)], 0.014, '#cfd2cf', 6)


def bauen(m: Model):
    bau = laden('raiffeisenbank', ORT)
    vorbau = lambda w: w.p0[1] > 0.5 or w.p1[1] > 0.5

    def farbe(w):
        return '#ece6d8' if w.p0[1] < -13 and w.p1[1] < -13 and w.spitze > 8.5 else ORANGE

    waende_bauen(m, bau, farbe, regel, zier, nur=lambda w: not vorbau(w))
    windfang(m)

    def stil(haus, P, neigung):
        z = P[:, 2].mean()
        if P[:, 2].max() > 1.5:
            return dict(farbe='#5f686c', mat='trapez', traufe=0.35, ortgang=0.3, t=0.1, rinne='#5f686c', unter='#d8d6cf')
        if z < -20:
            return dict(farbe='#b5603c', mat='pfanne', traufe=0.45, ortgang=0.3, rinne='#8f9290', unter='#d8d2c4', grat=True)
        if neigung < 5:
            return dict(farbe='#aba598', mat='putzglatt', traufe=0.15, ortgang=0.15, t=0.2)
        return dict(farbe=BRAUN, mat='pfanne', traufe=0.45, ortgang=0.35, rinne='#6f4f40', unter='#6b4a38', grat=True)

    daecher_bauen(m, bau, stil)
    # Gauben
    giebel = window('#f2f0ea', (0.33, 0.67), (0.45,))
    gaube(m, 2.75, 0.02, 7.0, 2.5, 8.1, 9.75, 4.2, BRAUN, BRAUN, giebel)
    for x in (6.3, 9.9):
        gaube(m, x, -0.9, 5.0, 1.8, 5.9, 7.1, 3.6, BRAUN, BRAUN, giebel)
    m.box('stein', (-4.0, 9.2, -5.9), (-3.45, 11.0, -5.3), '#5a4a42')
    m.box('stein', (-4.06, 11.0, -5.96), (-3.39, 11.08, -5.24), '#8b8780')
    if m.visible:
        m.tube('metall', [(-9.0, 10.3, -5.0), (-9.0, 13.2, -5.0)], 0.022, '#6b6f70', 6)
    fahne(m, 6.2, 6.0, ('#3f86c4',), 3)
    fahne(m, 8.6, 6.9, ('#f2f3f1', '#4f9bd2'), 8)
    # Solarmodule auf der Südostseite der Halle: Traufe x≈1.6 y 9.0, First x≈-4.4 y 10.8
    tr, fi = np.array((1.75, 9.02, 0)), np.array((-4.4, 10.8, 0))
    h = (fi - tr)
    s = tr + h * 0.07 + np.array((0.0, 0.03, 0))
    solarfeld(m, s + (0, 0, -15.2), s + (0, 0, -50.6), 0, h * 0.72, 3, 32)
