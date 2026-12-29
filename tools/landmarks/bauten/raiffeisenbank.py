"""Bankgebäude an der Hauptstraße mit Lagerhalle. Umriss und Dach: LoD2, Vorderseite nach einem Foto, Gauben, Glasdach, Dachterrasse und Module nach Luftbild und DOM20. Ohne Schriftzug und Logo."""
import numpy as np
from shapely.geometry import Polygon, box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, bars, opening, panel_door, ridge, ring, roof, sill, unit, window
from ort import Ort
from teile import gaube, platte, solarfeld

IDS = {'DEBY_LOD2_3996189': 'Raiffeisenbank mit Halle'}
ORT = Ort((491.06, 462.57), (506.7, 477.46), 0.63)
ORANGE, WEISS, BRAUN, DUNKEL = '#e27f42', '#ffffff', '#857b70', '#4c555a'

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


def dachfenster(m: Model, x, z):
    """Dachfenster auf der Hofseite des hohen Dachs, First bei z = -5"""
    y = lambda z: 10.5 + (z + 5.05) * 3.2 / 4.88
    hoch = np.array((0, y(z + 0.6) - y(z - 0.6), 1.2))
    hoch /= np.linalg.norm(hoch)
    quer = np.array((-1.0, 0, 0))                    # von der Hofseite gesehen nach rechts
    with m.at((x, y(z), z), axes=(tuple(quer), tuple(hoch), tuple(np.cross(quer, hoch)))):
        if not m.visible:
            return
        m.box('metall', (-0.46, -0.66, 0), (0.46, 0.66, 0.1), '#5d5f60', bevel=0.01, skip='z-')
        m.plate('glas', rect(-0.37, -0.57, 0.37, 0.57), 0.105, 0.105, '#ffffff', sides=False)


def glassprossen(m: Model):
    """Rippen auf dem Glasdach zwischen Haus und Halle"""
    if not m.full:
        return
    for z in np.arange(-13.6, -10.2, 0.62):
        for a, b in (((0.59, 7.86), (-3.05, 6.57)), ((0.59, 7.86), (4.2, 6.57))):
            m.tube('metall', [(a[0], a[1], z), (b[0], b[1], z)], 0.03, '#dfe3e2', 4)
    m.tube('metall', [(0.59, 7.88, -13.9), (0.59, 7.88, -9.95)], 0.05, '#dfe3e2', 6)


def dachterrasse(m: Model):
    """Helle Platten, weiße Brüstung und ein rundes Beet auf dem niedrigen Anbau"""
    rand = [(14.6, -10.1), (14.6, -11.65), (12.9, -14.0), (10.9, -16.0), (8.75, -17.4), (1.62, -17.37)]
    for a, b in zip(rand, rand[1:]):
        with m.facing(a, b) as l:
            m.box('lack', (-0.06, 3.9, -0.12), (l + 0.06, 5.0, 0.12), '#eeebe4', skip='y-')
            m.box('lack', (-0.1, 5.0, -0.17), (l + 0.1, 5.06, 0.17), '#cfcabf', skip='y-')
    if not m.visible:
        return
    x, z = 6.45, -12.6
    m.lathe('putzglatt', [(2.1, 4.25), (2.1, 4.62), (1.95, 4.64), (1.93, 4.52), (0, 4.6)], (x, 0, z), '#d9d2c4', 28 if m.full else 10)
    m.lathe('stoff', [(1.93, 4.55), (1.0, 4.6), (0, 4.62)], (x, 0, z), '#4b3f33', 20 if m.full else 8)
    if m.full:
        r = np.random.default_rng(77)
        for i in range(300):
            w, d = r.uniform(0, 6.283), 1.75 * r.uniform(0, 1) ** 0.5
            f = np.array((x + np.cos(w) * d, 4.58, z + np.sin(w) * d))
            k = r.uniform(0, 6.283)
            oben = f + (np.cos(k) * r.uniform(0.05, 0.25), r.uniform(0.18, 0.5) * (1.25 - d / 2.2), np.sin(k) * r.uniform(0.05, 0.25))
            s = np.array((-np.sin(k), 0, np.cos(k))) * r.uniform(0.04, 0.09)
            c = ['#3f5233', '#4f6338', '#5d4a45', '#6b5a63'][r.integers(4)]
            m.quad('stoff', f - s * 0.3, f + s * 0.3, oben + s, oben - s, c)
            m.quad('stoff', oben - s, oben + s, f + s * 0.3, f - s * 0.3, c)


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

    # oben am Ausleger, nach unten in Falten gelegt
    us, vs = np.linspace(0, 1, n + 1), np.linspace(0, 1, k + 1)
    u, v = np.meshgrid(us, vs)
    eng = 1 - 0.38 * v
    tief = 0.10 * (0.3 + v) * np.sin(u * 13 + ph[0] + v * 2.2) + 0.05 * np.sin(u * 23 + ph[1] - v * 3)
    P = np.stack([x + 0.07 + u * b * eng, oben - v * h - 0.05 * np.sin(u * 5 + ph[2]) * v, z + tief], -1)
    N = np.cross(np.gradient(P, axis=1), np.gradient(P, axis=0))
    N /= np.linalg.norm(N, axis=-1, keepdims=True)
    # Das Material `fahne` schwingt im Wind und liest in u den Abstand vom Halt in m.
    T = np.stack([b * np.sqrt(u * v), v], -1)
    for i in range(n):
        for j in range(k):
            um, vm = (us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2
            p, q = um * 4 + vm * 9, um * 4 - vm * 9
            c = farben[(int(np.floor(p)) + int(np.floor(q))) % 2 if len(farben) > 1 else 0]
            f = (slice(j, j + 2), slice(i, i + 2))
            m.grid('fahne', P[f], N[f], c, us[i:i + 2], vs[j:j + 2], uv=T[f])
    m.tube('metall', [(x, oben + 0.005, z), (x + b + 0.1, oben + 0.005, z)], 0.014, '#cfd2cf', 6)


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
            return dict(farbe='#c2b6a2', mat='boden', traufe=0.0, ortgang=0.0, t=0.2)
        if z < -9.5 and P[:, 2].max() < -9.5:            # Glasdach zwischen Haus und Halle
            return dict(farbe='#8b9c98', mat='lack', traufe=0.2, ortgang=0.1, t=0.05, unter='#c9d0cd')
        return dict(farbe=BRAUN, mat='pfanne', traufe=0.45, ortgang=0.35, rinne='#6f4f40', unter='#6b4a38', grat=True)

    daecher_bauen(m, bau, stil)
    # Gauben
    giebel = window('#f2f0ea', (0.33, 0.67), (0.45,))
    gaube(m, 2.2, 0.02, 7.0, 2.7, 7.9, 9.55, 4.2, BRAUN, BRAUN, giebel)
    for x in (7.1, 12.1):
        gaube(m, x, -0.45, 4.9, 2.4, 5.55, 6.95, 4.1, BRAUN, BRAUN, giebel)
    with m.at((12.0, 0, -9.6), 180):
        gaube(m, 0, 0, 4.9, 2.3, 5.6, 6.95, 4.1, BRAUN, BRAUN, giebel)
    for x, z in ((-6.6, -6.7), (-4.0, -7.9)):
        dachfenster(m, x, z)
    glassprossen(m)
    dachterrasse(m)
    m.box('stein', (-4.0, 9.2, -5.9), (-3.45, 11.0, -5.3), '#5a4a42')
    m.box('stein', (-4.06, 11.0, -5.96), (-3.39, 11.08, -5.24), '#8b8780')
    if m.visible:
        m.tube('metall', [(-9.0, 10.3, -5.0), (-9.0, 13.2, -5.0)], 0.022, '#6b6f70', 6)
    fahne(m, 6.2, 6.0, ('#3f86c4',), 3)
    fahne(m, 8.6, 6.9, ('#f2f3f1', '#4f9bd2'), 8)
    # Solarmodule auf der Südostseite der Halle: Traufe x≈1.6 y 9.0, First x≈-4.4 y 10.8
    tr, fi = np.array((1.75, 9.02, 0)), np.array((-4.4, 10.8, 0))
    h = (fi - tr)
    s = tr + h * 0.05 + np.array((0.0, 0.03, 0))
    # Zwei Felder mit hellen Schienen, dazwischen eine Lücke
    for von, bis in ((-14.4, -18.9), (-19.9, -51.0)):
        solarfeld(m, s + (0, 0, von), s + (0, 0, bis), 0, h * 0.8, 3, spalten=round((von - bis) / 1.12), farbe='#d3d7da', schiene=0.09)
