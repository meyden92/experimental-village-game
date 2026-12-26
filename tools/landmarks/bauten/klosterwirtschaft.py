"""Klosterwirtschaft. Umriss und Dach: LoD2, Vorderseite nach zwei Fotos. Firmenschriften fehlen mit Absicht."""
import numpy as np
from shapely.geometry import Polygon, box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, downpipe, gutter, louvre, opening, panel_door, ring, sill, window
from ort import Ort
from plastik import ellipsoid, figur, kapsel, weich

IDS = {'DEBY_LOD2_3961735': 'Klosterwirtschaft'}
ORT = Ort((-118.19, -134.62), (-103.4, -120.39), 1.19)
WEISS, OLIV, BLECH = '#f8f7f2', '#848a3c', '#a7afb1'
FLACH = 5.0


def glatt(P):
    """der Windfang ist im Umriss bis unter das Dach gezogen, tatsächlich reicht er bis zum Gurtgesims"""
    return np.array([p for p in P if not (-1.6 < p[2] < -1.0 and -1.2 < p[0] < 1.0)])


sprossig = window('#f4f3ee', (0.5,), (0.33, 0.66), curtain=0.0)
glatte = window('#f4f3ee', (), ())
gardine = window('#f4f3ee', (), ())


def flach(w):
    """eingeschossiger Anbau auf der Südostseite"""
    return w.umriss.area / w.laenge < FLACH


def rahmen(m, f, b=0.13):
    m.plate('putz', ring(f, b), 0, 0.035, OLIV)
    m.plate('lack', f.difference(f.buffer(-0.001)), 0, 0, OLIV)
    sill(m, f, '#e9e6dc', out=0.06, over=0.0, t=0.04)


def fassade(x, breite=0.95, paar=None):
    """drei Geschosse mit Fenstern an den Stellen x"""
    r = []
    for a in x:
        r += [(opening('rect', a, 0.95, breite, 1.9), glatte, 0.2), (opening('rect', a, 4.55, breite, 2.0), glatte, 0.2),
              (opening('rect', a, 7.75, breite, 1.45), sprossig, 0.2)]
    return r


def regel(w):
    L = w.laenge
    if flach(w):
        if w.blick == 'v':
            return [(opening('rect', L / 2, 1.45, 2.6, 1.15), window('#33463c', (0.5,), ()), 0.15)]
        return [(opening('rect', a, 1.3, 1.6, 1.2), window('#e9e7e0', (0.5,), ()), 0.15) for a in reihe(w, 3.4)]
    if w.unten > 2:
        return []
    if w.blick == 'v' and L > 5:
        return fassade((L / 2 - 0.66, L / 2 + 0.66))
    if L < 2.6:
        return []
    return fassade(reihe(w, 2.3, 0.9), 0.9)


def zier(m, w, loecher):
    L = w.laenge
    for f in loecher:
        rahmen(m, f)
    if flach(w):
        m.box('putz', (-0.06, 3.3, 0), (L + 0.06, 3.81, 0.05), '#a3a34e', skip='z-')
        return
    if w.unten > 2:
        return
    gurt = (-0.02, 3.5), (L + 0.02, 3.75)
    m.box('putz', (*gurt[0], 0), (gurt[1][0], 3.62, 0.09), OLIV, skip='z-')
    m.box('putz', (-0.02, 3.62, 0), (L + 0.02, 3.75, 0.16), '#6e6e34', bevel=0.02, skip='z-')
    m.box('stein', (0, -0.4, 0), (L, 0.14, 0.04), '#8a8a55', skip='z-')
    giebel = L < 7.5 and w.spitze - w.oben > 1.0 and w.umriss.area > 40
    if giebel:
        # Ecklisenen, Kapitelle, Ortgang mit Schultern und Aufsatz
        u = w.umriss.buffer(0)
        yt = 9.7
        for a, b, s in ((0, 0.55, -1), (L - 0.55, L, 1)):
            m.plate('putz', rect(a, 0, b, yt - 0.05), 0, 0.06, OLIV)
            c, d = (a - 0.14, b + 0.12) if s < 0 else (a - 0.12, b + 0.14)
            m.box('putz', (c, yt - 0.05, -0.3), (d, yt + 0.1, 0.2), OLIV, bevel=0.03)
            m.box('putz', (c - 0.08, yt + 0.1, -0.3), (d + 0.08, yt + 0.26, 0.3), '#6e6e34', bevel=0.03)
            m.box('putz', (a, yt + 0.26, -0.3), (b, yt + 0.62, 0.1), OLIV)
            m.box('blech', (a - 0.06, yt + 0.62, -0.36), (b + 0.06, yt + 0.68, 0.18), '#5d5e42')
        first = w.spitze
        n = (first - 9.75) / (L / 2)
        f = lambda x: first - n * abs(x - L / 2)
        band = Polygon([(0.3, f(0.3) + 0.3), (L / 2, first + 0.3), (L - 0.3, f(0.3) + 0.3), (L - 0.3, f(0.3) - 0.42), (L / 2, first - 0.45), (0.3, f(0.3) - 0.42)])
        m.plate('putz', band, -0.28, 0.06, OLIV, back=True)
        for s in (-1, 1):
            p = [(L / 2, first + 0.3), (L / 2 + s * (L / 2 - 0.3), f(0.3) + 0.3)]
            q = Polygon([p[0], p[1], (p[1][0], p[1][1] + 0.07), (p[0][0], p[0][1] + 0.07)])
            m.plate('blech', q, -0.36, 0.16, '#5d5e42', back=True)
        m.box('putz', (L / 2 - 0.5, first - 0.2, -0.3), (L / 2 + 0.5, first + 0.85, 0.08), OLIV, bevel=0.02)
        m.box('putz', (L / 2 - 0.6, first + 0.85, -0.38), (L / 2 + 0.6, first + 0.97, 0.18), '#6e6e34', bevel=0.03)
        m.box('blech', (L / 2 - 0.68, first + 0.97, -0.44), (L / 2 + 0.68, first + 1.03, 0.25), '#5d5e42')
    else:
        # Traufgesims
        m.box('putz', (0, 9.42, 0), (L, 9.62, 0.14), OLIV, skip='z-')
        m.box('putz', (0, 9.62, 0), (L, 9.74, 0.26), '#6e6e34', bevel=0.03, skip='z-')


def mitte(m: Model):
    """zurückliegender Mittelteil mit Portal und Nische"""
    x0, x1, z = -3.8, 4.5, -1.9
    c = 0.05
    fl = [-2.95, -1.75, 1.85, 3.05]
    with m.at((0, 0, z)):
        loecher = [(opening('rect', a, 0.95, 0.88, 1.9), glatte, 0.2) for a in (-2.35, 2.45)]
        loecher += [(opening('rect', a, 4.55, 0.88, 2.0), glatte, 0.2) for a in fl]
        loecher += [(opening('rect', a, 7.75, 0.88, 1.45), sprossig, 0.2) for a in fl]
        nische = opening('arch', c, 4.5, 0.72, 1.75, seg=14)
        tuer = rect(c - 0.68, 0.05, c + 0.68, 2.85)
        m.wall((x0, x1, -1.2, 9.7), loecher + [(nische, None, 0.35), (tuer, None, 0.3)], WEISS)
        if not m.visible:
            m.box('putz', (c - 1.05, -0.5, 0), (c + 1.05, 3.4, 0.4), WEISS)
            return
        for f, *_ in loecher:
            rahmen(m, f)
        m.plate('putz', ring(nische, 0.14), 0, 0.05, OLIV)
        m.box('putz', (c - 0.55, 4.36, 0), (c + 0.55, 4.5, 0.12), OLIV, bevel=0.02)
        hinten = -0.34 if m.full else 0.01
        m.plate('putz', nische, hinten, hinten, '#dfe3e2', sides=False)
        for y0, y1, v, f in ((3.5, 3.62, 0.09, OLIV), (3.62, 3.75, 0.16, '#6e6e34'), (9.42, 9.62, 0.14, OLIV), (9.62, 9.74, 0.26, '#6e6e34'), (-0.4, 0.14, 0.04, '#8a8a55')):
            m.box('putz', (x0, y0, 0), (x1, y1, v), f, skip='z-')
        gutter(m, (x0, 9.72, 0.36), (x1, 9.72, 0.36), '#4c4a30')
        for x in (x0 + 0.14, x1 - 0.14):
            downpipe(m, (x, 9.6, 0.36), (0, 0, 1), 0.28, 0.0, '#4c4a30', 0.045)
        # Portal
        for s in (-1, 1):
            xm = c + s * 0.87
            m.box('putz', (xm - 0.19, -0.4, 0), (xm + 0.19, 0.75, 0.42), OLIV, bevel=0.02, skip='z-')
            m.box('putz', (xm - 0.16, 0.75, 0), (xm + 0.16, 2.62, 0.36), OLIV, bevel=0.015, skip='z-')
            m.box('putz', (xm - 0.2, 0.75, 0), (xm + 0.2, 0.85, 0.42), '#7c7c36', bevel=0.02, skip='z-')
            m.box('putz', (xm - 0.21, 2.62, 0), (xm + 0.21, 2.75, 0.43), '#7c7c36', bevel=0.02, skip='z-')
            m.box('putz', (min(xm, c + s * 0.6), 0, -0.3), (max(xm, c + s * 0.6), 2.85, 0.1), OLIV)
        m.box('putz', (c - 1.08, 2.75, 0), (c + 1.08, 3.2, 0.38), OLIV, bevel=0.015, skip='z-')
        m.box('putz', (c - 1.2, 3.2, 0), (c + 1.2, 3.32, 0.52), '#6e6e34', bevel=0.03, skip='z-')
        for s in (-1, 1):
            # gesprengter Giebel
            m.plate('putz', Polygon([(c + s * 1.2, 3.32), (c + s * 0.3, 3.32), (c + s * 0.3, 3.86), (c + s * 1.2, 3.42)]), 0, 0.42, OLIV)
            m.plate('putz', Polygon([(c + s * 1.26, 3.42), (c + s * 0.27, 3.9), (c + s * 0.27, 4.0), (c + s * 1.26, 3.52)]), 0, 0.52, '#6e6e34')
        m.box('putz', (c - 0.28, 3.32, 0), (c + 0.28, 4.05, 0.4), OLIV, bevel=0.03, skip='z-')
        m.box('putz', (c - 0.36, 4.05, 0), (c + 0.36, 4.16, 0.5), '#6e6e34', bevel=0.03, skip='z-')
        with m.at((0, 0, -0.26 if m.full else 0.02)):
            gruen = '#2f5b3b'
            panel_door(gruen, 2, ((0.02, 0.24), (0.27, 0.97)), glazed=(1,), mat='lack')(m, rect(c - 0.6, 0.08, c + 0.6, 2.15))
            window(gruen, (), ())(m, rect(c - 0.6, 2.2, c + 0.6, 2.8))
        m.box('stein', (c - 0.68, -0.4, -0.3), (c + 0.68, 0.07, 0.5), '#9b978c')
        # Madonna
        if m.full:
            with m.at((c, 4.52, -0.13)):
                kleid = lambda P: weich([kapsel(P, (0, 0.1, 0), (0, 0.75, 0), 0.17, 0.1), kapsel(P, (0, 0.75, 0), (0, 0.95, 0), 0.11, 0.09),
                                         kapsel(P, (-0.1, 0.92, 0.02), (-0.1, 0.72, 0.1), 0.045), kapsel(P, (0.1, 0.92, 0.02), (0.1, 0.74, 0.11), 0.045)], 0.05) \
                    + 0.008 * np.sin(np.arctan2(P[..., 0], P[..., 2]) * 11) * np.clip(1 - P[..., 1], 0, 1)
                figur(m, kleid, (-0.24, 0, -0.2), (0.24, 1.06, 0.24), 0.016, '#c79b3e', 'lack', 0.3, schmutz=0.4)
                mantel = lambda P: np.maximum(weich([kapsel(P, (0, 0.15, -0.04), (0, 0.95, -0.03), 0.19, 0.12), ellipsoid(P, (0, 1.08, -0.02), (0.085, 0.11, 0.08))], 0.05), P[..., 2] - 0.05)
                figur(m, mantel, (-0.26, 0, -0.26), (0.26, 1.24, 0.1), 0.018, '#2f4d6b', 'lack', 0.3, schmutz=0.4)
                haut = lambda P: weich([ellipsoid(P, (0, 1.07, 0.02), (0.058, 0.08, 0.062)), ellipsoid(P, (0.06, 0.86, 0.13), (0.045, 0.05, 0.045)), kapsel(P, (0.06, 0.8, 0.12), (0.04, 0.68, 0.12), 0.045)], 0.02)
                figur(m, haut, (-0.1, 0.6, -0.06), (0.14, 1.18, 0.22), 0.014, '#dcb79c', 'lack', 0.4)


def bauen(m: Model):
    bau = laden('klosterwirtschaft', ORT, punkte=glatt)
    waende_bauen(m, bau, WEISS, regel, zier, nur=lambda w: not (-2.1 < w.p0[1] < -1.0 and -4 < w.p0[0] < 4.4 and -2.1 < w.p1[1] < -1.0))
    mitte(m)

    def stil(haus, P, neigung):
        if neigung < 3:
            return dict(farbe='#c9cdcd', mat='putzglatt', traufe=0.08, ortgang=0.08, t=0.12)
        return dict(farbe=BLECH, mat='trapez', traufe=0.3, ortgang=0.0, t=0.08, rinne='#4c4a30', fallrohr=False, grat=True, unter='#6e6e34', untermat='putzglatt')

    daecher_bauen(m, bau, stil)
    for x, z in ((-0.6, -9.6), (2.6, -7.0)):
        m.box('stein', (x - 0.45, 11.5, z - 0.3), (x + 0.45, 13.4, z + 0.3), '#8f6a58')
        m.box('stein', (x - 0.52, 13.4, z - 0.37), (x + 0.52, 13.5, z + 0.37), '#8b8780')
    if m.visible:
        m.tube('metall', [(3.2, 12.4, -7.2), (3.2, 15.4, -7.2)], 0.022, '#6b6f70', 6)
        for y in (14.2, 14.6, 15.0, 15.3):
            m.tube('metall', [(2.75, y, -7.2), (3.65, y, -7.2)], 0.012, '#6b6f70', 4)
