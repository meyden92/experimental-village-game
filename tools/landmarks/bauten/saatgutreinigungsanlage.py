"""Ehemalige Saatgutreinigungsanlage. Umriss und Dach: LoD2, Hofseite nach zwei Fotos, Rückseiten ergänzt."""
import numpy as np
from shapely.geometry import Point, Polygon, box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, bars, downpipe, gutter, lettering, opening, panel_door, ring, roof, sill, window
from ort import Ort

IDS = {'DEBY_LOD2_3961870': 'Saatgutreinigungsanlage', 'DEBY_LOD2_105321091': 'Saatgutreinigungsanlage, Vordach',
       'DEBY_LOD2_53370': 'Saatgutreinigungsanlage, Vorderhaus'}
ORT = Ort((-35.07, -93.76), (-55.73, -73.03), 1.0)
RAU, WEISS, GRUEN, DACH, BALKEN, ZIEGEL = '#eeebe1', '#f8f7f3', '#2f4a35', '#a5bd9e', '#3a2a20', '#e3d8cb'
GELB = '#c9c79f'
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
            # Ziegelsturz und Sohlbank, vom Putz halb frei
            m.plate('stein', rect(x0 - 0.12, y0 - 0.1, x1 + 0.12, y0), 0, 0.05, '#cfc6b4')
            m.plate('stein', ring(f, 0.12, bottom=False).difference(rect(x0 - 1, y0 - 1, x0, y1 - 0.02)).difference(rect(x1, y0 - 1, x1 + 1, y1 - 0.02)), 0, 0.012, '#c9a78f')
        elif rund:
            m.plate('putz', ring(f, 0.12), 0, 0.03, GELB)
        else:
            sill(m, f, '#d3cec0', out=0.06)
    if not hof:
        m.box('putz', (0, -0.8, 0), (L, 0.4, 0.05), '#cdc8b8', skip='z-')
        return
    X = lambda x: x + 15.0
    # Mauerpfeiler in Ziegel, der die beiden Hausteile trennt, und Ziegelecke rechts
    for a, b, t in ((X(SCHNITT) - 0.22, X(SCHNITT) + 0.22, 9.9), (L - 0.45, L, 9.8)):
        m.plate('stein', rect(a, 0, b, t), 0, 0.07, '#ddd6c8')
        if m.full:
            r = np.random.default_rng(int(a * 10))
            for i, y in enumerate(np.arange(0.05, t - 0.1, 0.16)):
                if r.random() < 0.22:
                    x = a + 0.02 + r.random() * 0.2
                    m.plate('stein', rect(x, y, min(b, x + 0.24), y + 0.07), 0.071, 0.071, ['#cdb09c', '#d3c7b6', '#bd9480'][r.integers(3)], sides=False)
    # abgeplatzter Putz mit Ziegeln
    if m.full:
        r = np.random.default_rng(4)
        flecken = [(X(9.4), 10.2, 0.3, 1.2), (X(12.9), 8.6, 0.28, 0.2), (X(-6.2), 5.0, 0.5, 0.25), (X(13.6), 0.9, 0.35, 0.5), (X(9.0), 0.6, 0.6, 0.35)]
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
    # Inschrift
    for text, y, h, b in (('Saatgutreinigungsanlage', 7.95, 0.42, 5.9), ('„Moorversuchsgut“', 7.5, 0.26, 3.3), ('Karlshuld', 6.95, 0.42, 2.45)):
        lettering(m, text.replace('„', '').replace('“', ''), X(9.55), y, h, '#4b4a46', 0.012, family='DejaVu Sans', style='oblique', width=b)
    if m.full:
        # Lüftungsöffnung, Fahrradständer
        m.plate('metall', Point(X(3.2), 2.55).buffer(0.2), 0, 0.03, '#4a4a48')
        for i in range(9):
            t = np.linspace(0, np.pi, 9)
            x = X(8.7) + i * 0.38
            m.tube('metall', np.c_[x + 0.13 * np.cos(t), 0.12 + 0.3 * np.sin(t), np.full(9, 0.55)], 0.011, '#7b7f80', 5)
        m.tube('metall', [(X(8.5), 0.12, 0.55), (X(12.0), 0.12, 0.55)], 0.018, '#7b7f80', 5)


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
    gutter(m, (x0, y1 - 0.05, z1 + 0.07), (x1, y1 - 0.05, z1 + 0.07), '#dcdeda')
    if m.visible:
        downpipe(m, (x1 - 0.1, y1 - 0.12, z1 + 0.05), (0, 0, 1), 3.55, 0.1, '#dcdeda', 0.05)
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
        return dict(farbe='#8e8a6c' if oben else DACH, mat='trapez', traufe=0.35, ortgang=0.22, t=0.08, rinne='#dcdeda', unter='#5a4a3c', fallrohr=not oben)

    daecher_bauen(m, bau, stil)
    vordach(m)
    # Aufschrift am Weg, leer
    if m.visible:
        for x, z in ((9.4, -9.0), (8.4, -20.0)):
            m.box('blech', (x - 0.35, 10.6, z - 0.35), (x + 0.35, 12.1, z + 0.35), '#8f9a90')
            m.lathe('blech', [(0.32, 12.1), (0.32, 12.45), (0.42, 12.5), (0.0, 12.75)], (x, 0, z), '#8f9a90', 14)
