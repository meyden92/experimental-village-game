"""Schule mit Pavillon, Turnhalle und Mehrzweckhalle. Umriss und Dächer: LoD2.

Von den Fassaden gibt es kein freies Foto: Putzfarbe und Fenster sind nach Bauart und Geschosshöhe ergänzt.
"""
import numpy as np
from shapely.geometry import Polygon, box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, bars, louvre, opening, panel_door, railing, ring, sill, window
from ort import Ort
from teile import platte

_P = 'DEBY_LOD2_'
IDS = {_P + '3961683': 'Schule', _P + '3961685': 'Schule, Pavillon', _P + '107932858': 'Schule, Verbindungsgang', _P + '3961684': 'Mehrzweckhalle',
       _P + '3961782': 'Mehrzweckhalle, Anbau', _P + '101751600': 'Mehrzweckhalle, Überdachung', _P + '101751602': 'Mehrzweckhalle, Vordach'}
ORT = Ort((-349.88, 63.23), (-318.78, 31.85), 0.3, mitte=(-325, 50))
CREME, WEISS, SOCKEL, ROT, ZIEGEL, GRAU = '#f1e6cb', '#f3f2ed', '#b9b3a4', '#955a4b', '#a5674d', '#8d9599'
ANBAU = '#766a5f'                        # Dach des Hallenanbaus, graubraun
#: Mitten der Lichtkuppeln auf dem Hallenanbau, am amtlichen Luftbild vom Mai 2026 gemessen
KUPPELN = ((24.0, -76.1), (24.0, -71.5), (23.9, -66.3), (20.9, -66.3), (20.9, -62.9), (20.8, -59.25), (20.8, -55.9), (23.8, -55.9), (20.8, -53.8), (23.8, -53.8))
PYRAMIDE = ((19.1, 7.4, 27.1), (23.4, 7.4, 31.4), (27.7, 7.4, 27.0), (23.5, 7.4, 22.7)), (23.4, 9.3, 27.0)

VORDACH = ('101751602', '101751600')
klein = window(WEISS, (0.5,), (), fw=0.055)


def klassenzimmer(rahmen, blind):
    """Blick in den Raum: Rückwand, Decke mit Leuchten, Schrank oder Pinnwand, gebastelte Papierformen an der Scheibe"""
    bunt = ('#b5433a', '#d8a53a', '#4d7fa8', '#5c8f57', '#c9703a', '#e6e2d6')

    def build(m: Model, shape):
        rahmen(m, shape)
        if not m.full:
            return
        x0, y0, x1, y1 = shape.bounds
        # jedes Fenster anders, gleiches Fenster immer gleich
        r = np.random.default_rng([round(abs(v) * 100) for v in (*(m.frame @ (x0, y0, 0, 1))[:3], x1 - x0)])
        zu = y1 - (y1 - y0) * (blind or 0)
        s = lambda a, b, c, d, farbe, k: m.plate('schaufenster', rect(max(a, x0), b, min(c, x1), d), -0.03 + k * 0.007, -0.03 + k * 0.007, farbe, sides=False)
        s(x0, y0, x1, y1 - 0.42, ['#7d786a', '#70766c', '#857a64'][r.integers(3)], 1)
        s(x0, y1 - 0.42, x1, y1, '#5c5a52', 1)
        a = x0 + r.uniform(0.1, 0.5)
        while a < x1 - 0.5 and not blind:
            s(a, y1 - 0.27, a + 0.55, y1 - 0.2, '#d9d6c8', 2)
            a += r.uniform(1.0, 1.5)
        a = x0 + r.uniform(0.1, 1.2)
        if r.random() < 0.6:
            s(a, y0, a + r.uniform(0.5, 0.9), y0 + r.uniform(0.5, 0.95), ['#6d5a43', '#77756c', '#4d5a50'][r.integers(3)], 2)
        if r.random() < 0.55:
            for _ in range(r.integers(3, 8)):
                g, w = r.uniform(0.05, 0.1), r.uniform(0, 6.3)
                n = [3, 4, 5, 8][r.integers(4)]
                q = [(np.cos(w + k * 2 * np.pi / n), np.sin(w + k * 2 * np.pi / n)) for k in range(n)]
                cx, cy = r.uniform(x0 + 0.2, x1 - 0.2), r.uniform(y0 + 0.2, max(y0 + 0.3, min(zu, y1) - 0.2))
                m.plate('stoff', Polygon([(cx + g * u, cy + g * v) for u, v in q]), -0.016, -0.016, bunt[r.integers(6)], sides=False)

    return build


fenster = [klassenzimmer(window(WEISS, (0.33, 0.67), (0.72,), mullion=0.1, sprosse=0.07, blind=b, fw=0.055, glass='schaufenster'), b)
           for b in (None, 0.28, 0.6, None, 0.4)]


def hell(c, r):
    """Verglasung mit hellem Raum dahinter"""
    def build(m: Model, shape):
        x0, y0, x1, y1 = shape.bounds
        m.plate('schaufenster', shape, -0.03 if m.full else 0, -0.03 if m.full else 0, '#7a776e', sides=False)
        if m.full and y1 - y0 > 2.2:                            # Flur: Boden, helle Decke mit Leuchten, Türen und Garderobe
            s = lambda a, b, u, o, farbe, k: m.plate('schaufenster', rect(max(a, x0), b, min(u, x1), o), -0.03 + k * 0.007, -0.03 + k * 0.007, farbe, sides=False)
            s(x0, y0, x1, y0 + 0.5, '#4a423a', 1)
            s(x0, y1 - 0.4, x1, y1, '#8c8a82', 1)
            for i, a in enumerate(np.arange(x0 + 0.7, x1 - 0.6, 1.9)):
                s(a, y1 - 0.26, a + 0.9, y1 - 0.17, '#e4e0d0', 2)
                if i % 3 == 1:
                    s(a - 0.2, y0 + 0.5, a + 0.75, y0 + 2.2, '#8a5f3c', 1)
                elif i % 3 == 2:
                    for j, f in enumerate(('#a5463c', '#4d6f8f', '#c79a3c', '#5d7f55')):
                        s(a + j * 0.28, y0 + 0.75, a + j * 0.28 + 0.2, y0 + 1.35, f, 1)
        m.plate('lack', shape.difference(shape.buffer(-0.07, join_style='mitre')).union(bars(shape, tuple(np.arange(1, c) / c), tuple(np.arange(1, r) / r), 0.07)),
                -0.02 if m.full else 0.01, 0.03 if m.full else 0.01, GRAU, sides=m.full)

    return build


def hoch(w):
    return w.umriss.area / w.laenge


def regel(w):
    L, h, nr = w.laenge, w.oben, w.nr
    x = (w.p0[0] + w.p1[0]) / 2
    z = (w.p0[1] + w.p1[1]) / 2
    if w.haus.endswith('107932858'):                            # gläserner Gang
        return [(rect(0.15, y, L - 0.15, y + 2.9), hell(max(2, round(L / 1.2)), 2), 0.08) for y in (0.2, 3.5, 6.9)]
    if w.haus.endswith('3961684'):                              # Mehrzweckhalle
        if w.unten > 2:
            return [(opening('rect', a, 5.2, 3.0, 1.8), hell(3, 1), 0.15) for a in reihe(w, 3.6)]
        if hoch(w) < 4.5:
            return [(opening('rect', a, 0.9, 2.0, 1.4), klein, 0.15) for a in reihe(w, 3.4)]
        if w.blick == 'v':
            if 49 < x < 56:
                return [(rect(0.4, 0.08, L - 0.4, 2.9), hell(5, 1), 0.2)]
            return [(opening('rect', a, 0.9, 2.6, 1.7), fenster[nr % 5], 0.18) for a in reihe(w, 4.0)] + \
                [(opening('rect', a, 5.2, 3.0, 1.9), hell(3, 1), 0.18) for a in reihe(w, 4.0)]
        return [(opening('rect', a, 5.2, 3.4, 1.9), hell(3, 1), 0.18) for a in reihe(w, 4.6)]
    if w.haus.endswith('3961782'):
        return [(opening('rect', a, 1.0, 1.6, 1.2), klein, 0.15) for a in reihe(w, 3.0)]
    if w.unten > 2.5 and hoch(w) < 3.2:
        return []
    if x < -44 and z > 21 and h > 6:                            # Turnhalle
        if w.unten > 2:
            return [(opening('rect', a, 4.4, 2.9, 1.7), hell(3, 1), 0.15) for a in reihe(w, 3.5)]
        return [(opening('rect', a, 3.6, 2.9, 2.4), hell(3, 2), 0.18) for a in reihe(w, 3.5)] if L > 20 else []
    if hoch(w) < 4.5:
        if 50 < x < 66 and w.blick == 'v':                      # Eingang am Hof
            return [(rect(0.4, 0.08, L - 0.4, 2.8), hell(8, 1), 0.2)]
        return [(opening('rect', a, 0.95, 2.0, 1.6), klein, 0.16) for a in reihe(w, 3.0)] if L > 2.5 else []
    treppe = w.blick == 'h' and 7 < L < 7.8 and h > 10
    if treppe:                                                  # Treppenhaus mit hohem Glasband
        return [(rect(L / 2 - 1.5, 0.1, L / 2 + 1.5, 9.4), hell(3, 7), 0.2)]
    if L < 3.3:
        return []
    n = 3 if h > 9.3 else 2
    r = []
    giebel = w.spitze - w.oben > 1.2
    axen = reihe(w, 4.4 if giebel else 3.25, 0.45)
    for i in range(n):
        for k, a in enumerate(axen):
            r.append((opening('rect', a, 1.0 + i * 3.6, 1.6 if giebel else 2.55, 1.95), fenster[(nr * 7 + i * 3 + k * 5) % 5] if not giebel else klein, 0.2))
    return r


def zier(m: Model, w, loecher):
    L = w.laenge
    if w.haus.endswith('107932858'):
        return
    for f in loecher:
        if f.bounds[1] > 0.5 and f.area < 9:
            sill(m, f, '#c9cccb', out=0.06, mat='metall', t=0.03)
    if w.gelaende:
        m.box('putz', (0, -1.0, 0), (L, 0.42, 0.03), SOCKEL, skip='z-')
    if m.full and w.haus.endswith('3961683') and w.oben > 11 and w.unten < 1 and L > 4:
        # Putzbänder in Höhe der Geschossdecken
        for y in (4.0, 7.6):
            if all(not (f.bounds[1] < y < f.bounds[3]) for f in loecher):
                m.box('putz', (0, y, 0), (L, y + 0.14, 0.025), '#dccfae', skip='z-')


def kuppel(m: Model, x, y, z, a, b):
    """Lichtkuppel: heller Aufsatzkranz, darauf eine gewölbte milchige Haube"""
    m.box('putzglatt', (x - a, y - 0.25, z - b), (x + a, y + 0.34, z + b), '#c9ccca', skip='y-')
    n = 6 if m.full else 1
    t = np.linspace(-1, 1, n + 1)
    h = lambda u, v: y + 0.36 + (0.3 * (1 - u ** 4) * (1 - v ** 4) if n > 1 else 0.2)
    for u0, u1 in zip(t, t[1:]):
        for v0, v1 in zip(t, t[1:]):
            m.quad('lack', *[(x + u * (a - 0.04), h(u, v), z + v * (b - 0.04)) for u, v in ((u0, v0), (u0, v1), (u1, v1), (u1, v0))], '#e4e8e8')


def hallendach(m: Model):
    """Lichtband, Lüftungsgerät und Abluftrohr auf dem Hauptdach der Halle, Lage nach dem Luftbild"""
    y = lambda z: 11.62 - abs(z + 64.8) * 0.2
    z0, z1, n = -56.75, -55.3, 8
    for i in range(n):
        x0, x1 = 28.1 + i * 7 / n, 28.1 + (i + 1) * 7 / n - 0.06
        m.quad('lack', (x0, y(z0) + 0.16, z0), (x0, y(z1) + 0.16, z1), (x1, y(z1) + 0.16, z1), (x1, y(z0) + 0.16, z0), '#d3d8d8')
    m.box('metall', (28.0, y(z1) - 0.3, z1), (35.2, y(z1) + 0.17, z1 + 0.06), '#a9afb0')
    m.box('metall', (28.0, y(z0) - 0.3, z0 - 0.06), (35.2, y(z0) + 0.17, z0), '#a9afb0')
    for x in (28.04, 35.12):
        m.box('metall', (x - 0.05, y(z1) - 0.2, z0), (x + 0.05, y(z1) + 0.13, z1), '#a9afb0')
    m.box('metall', (41.1, 11.2, -64.6), (42.7, 12.5, -62.2), '#c3c8c8', bevel=0.03)
    m.box('metall', (42.7, 11.3, -65.0), (44.0, 12.9, -63.2), '#b4babb', bevel=0.03)
    if m.full:
        for i in range(7):
            m.box('metall', (42.85, 11.75 + i * 0.15, -63.2), (43.85, 11.8 + i * 0.15, -63.17), '#6f7677')
        m.lathe('metall', [(0.42, 12.5), (0.42, 12.62), (0.0, 12.66)], (41.9, 0, -63.4), '#8d9495', 20)
    m.tube('metall', [(27.0, 9.9, -58.0), (27.0, 11.2, -58.0)], 0.2, '#9aa1a2', 14)
    m.lathe('metall', [(0.34, 11.28), (0.0, 11.42)], (27.0, 0, -58.0), '#8d9495', 14)


def pyramide(m: Model):
    """Weiße Rippen auf der Glaspyramide im Innenhof"""
    ecken, spitze = np.array(PYRAMIDE[0]), np.array(PYRAMIDE[1])
    weiss = '#e8ebea'
    for i in range(4):
        a, b = ecken[i], ecken[(i + 1) % 4]
        n = np.cross(b - a, spitze - a)
        n = n / np.linalg.norm(n) * np.sign(n[1]) * 0.05
        m.tube('lack', [a + n, spitze + (0, 0.06, 0)], 0.055, weiss, 6)
        m.tube('lack', [a + n, b + n], 0.05, weiss, 6)
        if not m.full:
            continue
        mitte = (a + b) / 2
        for t in (1 / 6, 1 / 3, 1 / 2, 2 / 3, 5 / 6):
            p = a + (b - a) * t
            m.tube('lack', [p + n, p + (spitze - mitte) * 2 * min(t, 1 - t) + n], 0.03, weiss, 5)
        for h in (1 / 3, 2 / 3):
            m.tube('lack', [a + (spitze - a) * h + n, b + (spitze - b) * h + n], 0.03, weiss, 5)


def bauen(m: Model):
    bau = laden('schule', ORT, luftig=VORDACH)

    def farbe(w):
        if w.haus.endswith(('3961684', '3961782')):
            return '#efece2'
        return '#e9e4d6' if w.haus.endswith('107932858') else CREME

    waende_bauen(m, bau, farbe, regel, zier, nur=lambda w: not w.haus.endswith(VORDACH))

    def stil(haus, P, neigung):
        halle = haus.endswith(('3961684', '3961782'))
        if haus.endswith(VORDACH):
            return dict(farbe='#7d8588', mat='trapez', traufe=0.1, ortgang=0.1, t=0.22, unter='#d5d6d2', untermat='putzglatt')
        if neigung < 5 and abs(P[:, 0].mean() - 23.5) < 3 and abs(P[:, 2].mean() - 24.0) < 4:       # heller Kies um die Glaspyramide
            return dict(farbe='#a59d8e', mat='putzglatt', traufe=0.2, ortgang=0.2, t=0.3)
        if neigung < 5 and not halle:
            return dict(farbe='#6f7476', mat='putzglatt', traufe=0.2, ortgang=0.2, t=0.3)
        if haus.endswith('3961782') or (haus.endswith('3961684') and P[:, 0].max() < 26):
            return dict(farbe=ANBAU, mat='putzglatt', traufe=0.15, ortgang=0.1, t=0.2, rinne='#8b9092', unter='#d8d4c8')
        if halle:
            return dict(farbe=ROT if neigung > 2 else '#8f9694', mat='trapez', traufe=0.5, ortgang=0.35, t=0.16, rinne='#8b9092', unter='#d8d4c8')
        glas = P[:, 1].max() > 9 and abs(P[:, 0].mean() - 23.5) < 6 and abs(P[:, 2].mean() - 24.7) < 6
        if glas:
            return dict(farbe='#9db4bf', mat='schaufenster', traufe=0.0, ortgang=0.0, t=0.06)
        return dict(farbe=ZIEGEL, mat='pfanne', traufe=0.55, ortgang=0.3, rinne='#7d6a5c', unter='#cbbfa8', grat=True)

    daecher_bauen(m, bau, stil)
    # Stützen der offenen Vordächer
    for ecken, h in ((((49.7, -43.7), (54.5, -43.7), (52.1, -43.7)), 3.2), (((15.9, -77.6), (17.6, -77.6)), 2.8)):
        for x, z in ecken:
            m.tube('metall', [(x, -0.3, z), (x, h, z)], 0.07, '#8b9092', 12, solid=True)
    # Lichtkuppeln auf den Flachdächern nach dem Luftbild
    if m.visible:
        for i in range(4):
            for k in range(2):
                x, z = -52.0 + k * 3.0, 25.5 + i * 5.0
                m.box('putzglatt', (x - 0.6, 3.9, z - 0.6), (x + 0.6, 4.25, z + 0.6), '#c9ccca')
                m.lathe('schaufenster', [(0.75, 4.25), (0.6, 4.42), (0.0, 4.5)], (x, 0, z), '#dfe6e8', 8)
        for x, z in KUPPELN:
            kuppel(m, x, 3.1 + (x - 17.8) * 0.21, z, 0.92, 0.82)
        hallendach(m)
        pyramide(m)
        for x, z in ((-30.0, -1.5), (12.0, -1.8), (45.0, -1.6)):
            y = 13.2
            m.box('stein', (x - 0.4, y - 1.5, z - 0.4), (x + 0.4, y + 1.6, z + 0.4), '#a8a49a')
            m.box('stein', (x - 0.48, y + 1.6, z - 0.48), (x + 0.48, y + 1.7, z + 0.48), '#8b8780')
    # Stufen und Rampe am Haupteingang
    platte(m, [(54.6, 6.7), (54.6, 9.4), (65.3, 9.4), (65.3, 6.7)], 0.05, '#aaa69b', 0.6)
