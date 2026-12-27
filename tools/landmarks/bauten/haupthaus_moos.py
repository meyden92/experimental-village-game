"""Hauptgebäude im „Haus im Moos“ in Kleinhohenried: Holzständerbau mit zwei Flügeln, Museum und Umweltbildung.

Umriss, Trauf- und Firsthöhen: LoD2. Westseite und Westgiebel nach einem Foto vom Mai 2025, Gauben, Solarmodule,
Glasfirst und Vordach nach dem Luftbild. Hofseite, Nordseite und die beiden anderen Giebel zeigt kein Foto: Sie folgen
demselben Raster aus Stützen, Oberlichtband und weißen Wandfeldern.
Lokale Achsen: x entlang des Südflügels nach Süden, z aus seiner Westseite heraus.
"""
import numpy as np
from shapely.geometry import Polygon, box as rect
from shapely.ops import unary_union

from bau import Model, downpipe, gutter, panel_door, ridge, roof, srgb, unit, window
from moos import bretter, kern
from ort import Ort
from teile import platte, solarfeld

IDS = {'DEBY_LOD2_4111944': 'Hauptgebäude (Haus im Moos)'}
NUR_NAH = True
ORT = Ort((3573.27, 597.02), (3585.62, 623.05), -2.6)
# Der Bau ragt im Norden in die Aufschüttung: Boden vor der Eingangsseite auf Fußbodenhöhe senken
EBEN = [[-37.5, -31.2, -53.0, 2.0, 0.66]]
BODEN = 0.68                                   # Fußboden; das Gelände liegt im Westen 40 cm tiefer
SOCKEL = 0.3                                   # LoD2 misst ab -2.3, das Modell steht 30 cm tiefer
HOLZ, STUETZE, WEISS, ZINK, ZIEGEL = '#6a5c50', '#4d3a2f', '#eeefec', '#7b858a', '#674738'

TRAUFE = 4.46 + SOCKEL
S_X0, S_X1, S_T, S_FIRST = -14.4, 14.4, 14.45, 10.3 + SOCKEL           # Südflügel
H_L, H_B, H_FIRST = 52.9, 8.42, 11.29 + SOCKEL                         # Hauptflügel: Länge, halbe Breite
N_S = (S_FIRST - TRAUFE) / (S_T / 2)
N_H = (H_FIRST - TRAUFE) / H_B
UE, UEG = 0.75, 1.25                                                   # Überstand an Traufe und Giebel
RASTER = 3.6
OL0, OL1 = 3.08, 3.86                                                  # Oberlichtband
WAND = 2.96                                                            # Oberkante der weißen Felder

oberlicht = window(STUETZE, (0.333, 0.667), (), mullion=0.07, fw=0.05, curtain=0.93)


def mit_raum(cols, mullion):
    """Verglasung bis zum Boden, dahinter ein dunkler Museumsraum: Dielen, Rückwand, Schautafeln, Vitrinen, Strahler"""
    rahmen = window(STUETZE, cols, (), mullion=mullion, fw=0.08, glass='schaufenster')
    glas = window(STUETZE, cols, (), mullion=mullion, fw=0.08)

    def bauen(m: Model, f):
        if not m.full:
            glas(m, f)
            return
        rahmen(m, f)
        x0, y0, x1, y1 = f.bounds
        r = np.random.default_rng(round(x0 * 100) * 7 + round(x1 * 31))
        s = lambda a, b, c, d, farbe, k: m.plate('schaufenster', rect(max(a, x0), b, min(c, x1), d), -0.03 + k * 0.007, -0.03 + k * 0.007, farbe, sides=False)
        s(x0, y0, x1, y0 + 0.42, '#3d3127', 1)
        s(x0, y0 + 0.42, x1, y1 - 0.45, '#5b5850', 1)
        s(x0, y1 - 0.45, x1, y1, '#37342f', 1)
        x = x0 + r.uniform(0, 0.4)
        while x < x1 - 0.3:
            art, w = r.integers(3), r.uniform(0.45, 0.9)
            if art == 0:
                s(x, y0 + 0.75, x + w, y0 + 1.75, ['#8d8a7c', '#6f7d6a', '#7f6f58'][r.integers(3)], 2)
                s(x + 0.06, y0 + 1.2, x + w - 0.06, y0 + 1.68, ['#4c5a48', '#6a5a43', '#54626b'][r.integers(3)], 3)
            elif art == 1:
                s(x, y0 + 0.3, x + w, y0 + 0.85, '#4a3b2e', 2)
                s(x + 0.03, y0 + 0.85, x + w - 0.03, y0 + 1.3, '#7a8482', 2)
            else:
                s(x, y0 + 0.3, x + w * 0.35, y1 - 0.5, '#443a31', 2)
            x += w + r.uniform(0.2, 0.7)
        for x in np.arange(x0 + r.uniform(0.2, 0.6), x1 - 0.2, 0.9):
            s(x, y1 - 0.3, x + 0.16, y1 - 0.22, '#e8dcc0', 2)

    return bauen


glastuer = mit_raum((0.5,), 0.11)
glaswand = mit_raum((0.25, 0.5, 0.75), 0.1)
einzeln = mit_raum((), 0.1)
giebelfenster = window(STUETZE, (0.2, 0.4, 0.6, 0.8), (0.3,), mullion=0.08, sprosse=0.07, fw=0.06)
klein = window('#5f5148', (), (), fw=0.06)
gaubenfenster = window('#5b6468', (), (), fw=0.07, leben='gardine')


def hof(m: Model):
    """Achsen des Hauptflügels: x vom Westgiebel nach Osten, z zur Hofseite"""
    return m.at((S_X0 - H_B, 0, 1.19), axes=((0, 0, -1), (0, 1, 0), (1, 0, 0)))


def seite(m: Model, L, oeffnungen=(), oben=TRAUFE, saat=1, giebel=None, loecher=()):
    """Fassade in der aktuellen Ebene: Betonsockel, weiße Felder, Oberlichtband, Balken; Stützen im Raster.

    oeffnungen: (Mitte, Breite, Füllung) bis zum Boden. giebel: Umriss der Bretterwand darüber mit `loecher`.
    """
    n = max(1, round(L / RASTER))
    achse = L / n
    unten = [(rect(a - b / 2, BODEN, a + b / 2, WAND - 0.03), f, 0.13) for a, b, f in oeffnungen]
    band = [(rect(i * achse + 0.09, OL0, (i + 1) * achse - 0.09, OL1), oberlicht, 0.06) for i in range(n)]
    if m.lod == 2:
        m.plate('putz', rect(0, -0.6, L, WAND), 0, 0, WEISS, sides=False)
        m.plate('glas', rect(0, WAND, L, OL1), 0, 0, '#ffffff', sides=False)
        m.plate('holz', rect(0, OL1, L, oben), 0, 0, STUETZE, sides=False)
        for q, *_ in unten:
            m.plate('glas', q, 0.02, 0.02, '#ffffff', sides=False)
    else:
        m.wall((0, L, -0.6, WAND), unten, WEISS, 'putzglatt')
        with m.at((0, 0, -0.04)):
            m.wall((0, L, WAND, oben), band, STUETZE, 'holz')
        # Betonsockel, unterbrochen vor den Türen
        x = 0.0
        for a, b, _ in sorted(oeffnungen, key=lambda o: o[0]) + [(L + 1, 2, None)]:
            if a - b / 2 - x > 0.05:
                m.box('stein', (x, -0.6, 0), (min(a - b / 2, L), BODEN - 0.06, 0.025), '#a5a39c', skip='z-y-')
            if b and _ is not None:
                m.box('stein', (a - b / 2 - 0.05, -0.6, 0), (a + b / 2 + 0.05, BODEN - 0.02, 0.06), '#8f8d87', skip='z-y-')
            x = a + b / 2
        # Blechkante über den weißen Feldern, Balken unter und über dem Band, Stützen
        m.box('metall', (0, WAND, -0.04), (L, WAND + 0.035, 0.045), '#8d8f8d', skip='z-')
        m.box('holz', (0, OL1 + 0.06, -0.04), (L, OL1 + 0.32, 0.03), STUETZE, bevel=0.01, skip='z-')
        for i in range(n + 1):
            a = np.clip(i * achse, 0.08, L - 0.08)
            m.box('holz', (a - 0.08, WAND + 0.035, -0.04), (a + 0.08, oben - 0.02, 0.05), STUETZE, bevel=0.01, skip='z-y-')
        # feine Fugen zwischen den Wandtafeln
        if m.full:
            for i in range(1, n):
                a = i * achse
                if all(abs(a - q) > b / 2 + 0.05 for q, b, _ in oeffnungen):
                    m.plate('lack', rect(a - 0.006, BODEN - 0.06, a + 0.006, WAND), 0.006, 0.006, '#b9bab6', sides=False)
    if giebel is None:
        return
    if m.lod == 2:
        m.plate('holz', giebel, 0, 0, HOLZ, sides=False)
        for q in loecher:
            m.plate('glas', q[0], 0.02, 0.02, '#ffffff', sides=False)
        return
    m.wall(giebel, loecher, '#3a3029', 'holz')
    rahmen = [q[0].buffer(0.07, join_style='mitre') for q in loecher]
    frei = giebel.difference(unary_union(rahmen))
    bretter(m, frei, HOLZ, (0.16, 0.24), saat, dicke=0.03, fuge=0.012, streu=0.34)
    for q, r in zip(loecher, rahmen):
        m.plate('holz', r.difference(q[0]), 0, 0.055, '#574a40')


def giebelflaeche(b, first, neigung):
    """Bretterwand vom Balken bis unter die Dachhaut; links bei 0, rechts bei 2b"""
    y = TRAUFE - 0.02
    return Polygon([(0, y - 0.35), (2 * b, y - 0.35), (2 * b, y - 0.1), (b, first - 0.12), (0, y - 0.1)])


def dachflaeche(m: Model, P, saat=1, dichte=0.62):
    """Pfannendach; aus der Nähe tragen etwa zwei von drei Pfannen eine eigene Farbe: Flechten, nachgedunkelter Ton"""
    roof(m, P, ZIEGEL, 'pfanne', t=0.17, soffit='#6b5546')
    if not m.full:
        return
    P = np.asarray(P, float)
    u = unit(P[1] - P[0])
    n = unit(np.cross(P[1] - P[0], P[2] - P[1]))
    v = np.cross(n, u)
    flach = Polygon(np.c_[(P - P[0]) @ u, (P - P[0]) @ v]).buffer(-0.02)
    x0, y0, x1, y1 = flach.bounds
    rng = np.random.default_rng(saat)
    b, h = 0.30, 0.34
    toene = [srgb(c) for c in ('#7d5d4f', '#744d40', '#623a2e', '#54362c', '#6f4838', '#6b5648', '#8b7768')]
    anteil = np.array((0.13, 0.17, 0.22, 0.16, 0.2, 0.08, 0.04))
    ecken, farben = [], []
    for j in range(int(y0 // h), int(y1 // h) + 1):
        for i in range(int(x0 // b), int(x1 // b) + 1):
            if rng.random() > dichte:
                continue
            q = [(i * b + 0.012, j * h), ((i + 1) * b + 0.006, j * h), ((i + 1) * b + 0.006, (j + 1) * h - 0.01), (i * b + 0.012, (j + 1) * h - 0.01)]
            if flach.contains(Polygon(q)):
                ecken += [q[0], q[1], q[2], q[0], q[2], q[3]]
                farben += [toene[rng.choice(7, p=anteil)] * rng.uniform(0.9, 1.1)] * 6
    E = np.array(ecken)
    with m.at(P[0], axes=(u, v, n)):
        m.tris('pfanne', np.c_[E, np.full(len(E), 0.008)], (0, 0, 1), E, np.array(farben))


def sparren(m: Model, b, first, neigung, z0):
    """Pfetten und Ortgang unter dem weiten Giebelüberstand. Gezeichnet in der Fassadenebene des Giebels"""
    if not m.visible:
        return
    y = lambda u: first - 0.2 - abs(u - b) * neigung
    for u in (-UE + 0.12, 0.1, b * 0.5, b, b * 1.5, 2 * b - 0.1, 2 * b + UE - 0.12):
        o = y(u) - 0.02
        m.box('holz', (u - 0.08, o - 0.24, -0.1), (u + 0.08, o, z0 - 0.08), STUETZE, bevel=0.01, skip='z-')
    # Windbretter mit Blechkante
    for s in (-1, 1):
        a = np.array((b + s * (b + UE), first + 0.0 - (b + UE) * neigung, z0))
        c = np.array((b, first + 0.0, z0))
        l, r = (a, c) if s < 0 else (c, a)
        ab = np.array((0, -0.26, 0))
        m.quad('holz', l + ab, r + ab, r, l, '#5a4d43')
        m.quad('holz', r + ab - (0, 0, 0.04), l + ab - (0, 0, 0.04), l - (0, 0, 0.04), r - (0, 0, 0.04), '#5a4d43')
        m.quad('metall', l + (0, 0, 0.012) + ab * 0.18, r + (0, 0, 0.012) + ab * 0.18, r + (0, 0.05, 0.012), l + (0, 0.05, 0.012), '#a9acaa')


def gaube(m: Model, x, neigung, zurueck=0.95, breite=1.36, hoch=1.38):
    """Schleppgaube in Zinkblech. x: Mitte, gemessen in Achsen mit der Traufwand bei z = 0 und der Dachfläche nach -z"""
    y0 = TRAUFE + zurueck * neigung + 0.02
    k = neigung * 0.5
    b, tief = breite / 2, hoch / (neigung - k)
    with m.at((x, y0, -zurueck)):
        if m.lod == 2:
            m.quad('metall', (-b, 0, 0), (b, 0, 0), (b, hoch, 0), (-b, hoch, 0), ZINK)
            m.plate('glas', rect(-b + 0.17, 0.2, b - 0.17, hoch - 0.12), 0.02, 0.02, '#ffffff', sides=False)
        else:
            m.wall((-b, b, -0.05, hoch), [(rect(-b + 0.17, 0.2, b - 0.17, hoch - 0.14), gaubenfenster, 0.07)], ZINK, 'metall')
            m.box('metall', (-b + 0.1, 0.15, 0), (b - 0.1, 0.2, 0.06), '#8d979b', skip='z-')
            # Schürze auf den Ziegeln und Rollladenkasten
            m.quad('metall', (-b - 0.08, -0.32 * neigung + 0.05, 0.32), (b + 0.08, -0.32 * neigung + 0.05, 0.32), (b + 0.05, 0.1, 0.01), (-b - 0.05, 0.1, 0.01), '#8a9498')
            m.box('metall', (-b + 0.15, hoch - 0.15, 0), (b - 0.15, hoch - 0.04, 0.05), '#aeb4b5', skip='z-')
        for s in (-1, 1):
            t = [(s * b, 0, 0), (s * b, hoch + k * tief, -tief), (s * b, hoch, 0)]
            t = t if s > 0 else t[::-1]
            m.tris('metall', t, (s, 0, 0), [(p[2], p[1]) for p in t], ZINK)
            if m.full:                                                # Stehfalze an den Wangen
                for d in np.arange(0.45, tief - 0.3, 0.45):
                    u, o = d * neigung, hoch + d * k
                    m.box('metall', (s * b, u, -d - 0.008), (s * (b + 0.022), o, -d + 0.008), ZINK, skip='y-')
        ue = 0.12
        P = [(-b - ue, hoch - k * ue + 0.07, ue), (b + ue, hoch - k * ue + 0.07, ue), (b + ue, hoch + k * tief + 0.07, -tief), (-b - ue, hoch + k * tief + 0.07, -tief)]
        roof(m, P, ZIEGEL, 'pfanne', t=0.07, soffit=ZINK, soffit_mat='metall')
        if m.full:
            for s in (-1, 1):
                a, c = np.array((s * (b + ue), P[0][1], ue)), np.array((s * (b + ue), P[2][1], -tief))
                m.tube('metall', [a, c], 0.03, '#9aa2a4', 6)
            m.tube('metall', [np.array(P[0]) + (0, 0, 0.0), np.array(P[1])], 0.025, '#9aa2a4', 6)


def traufe(m: Model, a, b, rohre, wand=UE):
    """Rinne von a nach b (x, z) an der Außenseite und Fallrohre an den genannten Stellen (0..1)"""
    y = TRAUFE - UE * N_S - 0.06
    a3, b3 = np.array((a[0], y, a[1])), np.array((b[0], y, b[1]))
    gutter(m, a3, b3, ZINK, r=0.085)
    aus = np.cross((b3 - a3) / np.linalg.norm(b3 - a3), (0, 1, 0))
    for t in rohre if m.visible else ():
        downpipe(m, a3 + (b3 - a3) * t - (0, 0.08, 0), aus, wand - 0.12, 0.0, ZINK, 0.055)


def suedfluegel(m: Model):
    with m.facing((S_X0, 0), (S_X1, 0)) as L:             # Westseite, wie im Foto
        seite(m, L, [(0.55, 0.8, einzeln), (3 * RASTER, 2.05, glastuer), (5 * RASTER, 2.1, glastuer), (7 * RASTER + 0.1, 4.7, glaswand)], saat=3)
    with m.facing((S_X1, -S_T), (S_X0, -S_T)) as L:       # Hofseite
        seite(m, L, [(1.5 * RASTER, 2.3, glastuer), (4 * RASTER, 4.7, glaswand), (6.5 * RASTER, 2.3, glastuer)], saat=4)
    b = S_T / 2
    with m.facing((S_X1, 0), (S_X1, -S_T)) as L:          # Südgiebel
        fl = [(rect(b - 1.5, 5.4, b + 1.5, 7.9), window(STUETZE, (0.333, 0.667), (0.3,), mullion=0.08, sprosse=0.06, fw=0.06), 0.09),
              (rect(b + 2.6, 5.35, b + 3.55, 7.35), klein, 0.09)]
        seite(m, L, [(1.2, 1.0, panel_door('#7c8587', 1)), (b, 3.2, glaswand)], saat=5, giebel=giebelflaeche(b, S_FIRST, N_S), loecher=fl)
        sparren(m, b, S_FIRST, N_S, UEG)
    e = TRAUFE - UE * N_S
    x0, x1, zm = S_X0 - H_B, S_X1 + UEG, -S_T / 2
    # Die Flächen enden an den Kehlen zum Hauptdach, dahinter liegen sie nur noch unter ihm
    k = 0.35
    dachflaeche(m, [(S_X0 - UE - k, e, UE), (x1, e, UE), (x1, S_FIRST, zm), (S_X0 + zm - k, S_FIRST, zm)], 31)
    dachflaeche(m, [(x1, e, -S_T - UE), (S_X0 - UE - k, e, -S_T - UE), (S_X0 + zm - k, S_FIRST, zm), (x1, S_FIRST, zm)], 32)
    ridge(m, (S_X0 + zm, S_FIRST + 0.04, zm), (x1, S_FIRST + 0.04, zm), ZIEGEL)
    traufe(m, (S_X0 - 0.1, UE + 0.09), (x1, UE + 0.09), (0.248, 0.955))
    traufe(m, (x1, -S_T - UE - 0.09), (S_X0 + 0.7, -S_T - UE - 0.09), (0.045, 0.75))
    # Kehlbleche
    if m.visible:
        for s, za in ((1, UE), (-1, -S_T - UE)):
            a, c = np.array((S_X0 + UE, e + 0.03, za)), np.array((S_X0 + zm, S_FIRST + 0.03, zm))
            m.tube('metall', [a, c], 0.05, '#8f979a', 6)
    for i in (0.5, 1.5, 2.5, 3.5, 5.5, 6.5):
        gaube(m, S_X0 + i * RASTER, N_S)
    with m.at((0, 0, -S_T), axes=((-1, 0, 0), (0, 1, 0), (0, 0, -1))):
        for i in (0.62, 1.55, 2.5, 3.45, 4.4):
            gaube(m, -S_X1 + i * RASTER + 1.8, N_S)
    # Fluchttreppe am Südgiebel
    treppe(m)


def treppe(m: Model):
    """verzinkte Treppe vom Obergeschoss, im Luftbild ein schmaler heller Streifen vor dem Südgiebel"""
    x, zo, zu, h = S_X1 + 1.75, -10.6, -17.0, 5.0
    c = '#a3a9ab'
    if m.lod == 2:
        m.quad('metall', (x + 0.5, 0, zu), (x - 0.5, 0, zu), (x - 0.5, h, zo), (x + 0.5, h, zo), c)
        m.quad('metall', (x - 0.5, 0, zu), (x + 0.5, 0, zu), (x + 0.5, h, zo), (x - 0.5, h, zo), c)
        return
    n = 27
    for s in (-0.5, 0.5):
        a, b = np.array((x + s, 0.0, zu)), np.array((x + s, h, zo))
        m.tube('metall', [a, b], 0.07, c, 4)
        for y in (0.55, 1.0):
            m.tube('metall', [a + (0, y, 0), b + (0, y, 0), b + (0, y, 1.5)], 0.021, c, 6)
        for t in np.linspace(0, 1, 6):
            p = a + (b - a) * t
            m.tube('metall', [p, p + (0, 1.0, 0)], 0.02, c, 5)
        p = b + (0, 0, 1.5)
        m.tube('metall', [p, p + (0, 1.0, 0)], 0.02, c, 5)
        for z in (zo, zo + 1.45):
            m.tube('metall', [(x + s, -0.4, z), (x + s, h - 0.05, z)], 0.05, c, 6)
    for i in range(1, n):
        p = np.array((x, h * i / n, zu + (zo - zu) * i / n))
        m.box('metall', p - (0.47, 0.03, 0.13), p + (0.47, 0.0, 0.13), '#8f9698')
    m.box('metall', (S_X1 + 0.05, h - 0.06, zo - 0.05), (x + 0.5, h, zo + 1.5), '#8f9698')


def hauptfluegel(m: Model):
    b = H_B
    with hof(m):
        with m.facing((0, -b), (0, b)) as L:              # Westgiebel, wie im Foto
            fl = [(rect(b - 2.4, 4.75, b + 2.4, 7.75), giebelfenster, 0.1), (rect(b - 4.95, 5.65, b - 4.0, 6.95), klein, 0.09),
                  (rect(b + 4.0, 5.65, b + 4.95, 6.95), klein, 0.09),
                  (Polygon([(b, 9.45), (b + 0.42, 10.0), (b, 10.55), (b - 0.42, 10.0)]), window('#4c5558', (), (), fw=0.05), 0.08)]
            seite(m, L, [(4.6, 1.5, glastuer), (b, 3.0, glaswand), (12.3, 1.5, glastuer)], saat=7, giebel=giebelflaeche(b, H_FIRST, N_H), loecher=fl)
            if m.visible:                                 # Markisenkasten über dem großen Fenster
                m.box('lack', (b - 2.55, 7.8, 0.0), (b + 2.55, 8.12, 0.22), '#dfe2e0', bevel=0.02, skip='z-')
                m.box('metall', (b - 2.55, 7.74, 0.03), (b + 2.55, 7.8, 0.2), '#9aa0a1', skip='z-')
            sparren(m, b, H_FIRST, N_H, UEG)
        with m.facing((H_L, b), (H_L, -b)) as L:          # Ostgiebel
            fl = [(rect(b - 1.6, 4.9, b + 1.6, 7.4), window(STUETZE, (0.333, 0.667), (0.3,), mullion=0.08, sprosse=0.06, fw=0.06), 0.09)]
            fl += [(rect(b + s * 4.3 - 0.45, 5.4, b + s * 4.3 + 0.45, 6.7), klein, 0.09) for s in (-1, 1)]
            seite(m, L, [(4.2, 2.2, glastuer), (12.6, 2.2, glastuer)], saat=8, giebel=giebelflaeche(b, H_FIRST, N_H), loecher=fl)
            sparren(m, b, H_FIRST, N_H, UEG)
        with m.facing((0, b), (1.19, b)) as L:
            seite(m, L, saat=9)
        v = 1.19 + S_T
        with m.facing((v, b), (H_L, b)) as L:             # Hofseite, nach Süden
            a = L / round(L / RASTER)
            seite(m, L, [(1.5 * a, 2.3, glastuer), (3 * a, 5.2, glaswand), (5 * a, 5.2, glaswand), (7.5 * a, 2.3, glastuer), (9 * a, 2.3, glastuer)], saat=10)
        with m.facing((H_L, -b), (0, -b)) as L:           # Nordseite mit Eingang
            a = L / round(L / RASTER)
            seite(m, L, [(1.5 * a, 1.3, einzeln), (4 * a, 2.3, glastuer), (6.5 * a, 1.3, einzeln), (8.5 * a, 1.3, einzeln), (10.5 * a, 1.3, einzeln)], saat=11)
        e = TRAUFE - UE * N_H
        x0, x1 = -UEG, H_L + UEG
        dachflaeche(m, [(x0, e, b + UE), (x1, e, b + UE), (x1, H_FIRST, 0), (x0, H_FIRST, 0)], 33)
        dachflaeche(m, [(x1, e, -b - UE), (x0, e, -b - UE), (x0, H_FIRST, 0), (x1, H_FIRST, 0)], 34)
        ridge(m, (16.6, H_FIRST + 0.04, 0), (x1, H_FIRST + 0.04, 0), ZIEGEL)
        traufe(m, (v + 0.65, b + UE + 0.09), (x1, b + UE + 0.09), (0.33, 0.95))
        traufe(m, (x1, -b - UE - 0.09), (12.0, -b - UE - 0.09), (0.04, 0.45, 0.96))
        traufe(m, (5.0, -b - UE - 0.09), (x0, -b - UE - 0.09), (0.75,))
        glasfirst(m)
        eingang(m)
        # Nordseite: sechs Gauben
        with m.at((0, 0, -b), axes=((-1, 0, 0), (0, 1, 0), (0, 0, -1))):
            for i in range(6):
                gaube(m, -(28.9 + i * RASTER), N_H)
        # Südseite: Solarmodule in zwei Feldern und Kollektoren
        h = np.array((0, H_FIRST - TRAUFE, -b))
        p = lambda x, t: np.array((x, TRAUFE, b)) + h * t + np.array((0, 0.05, 0.04))
        for x, l, s in ((23.4, 8.0, 8), (32.3, 8.2, 8)):
            solarfeld(m, p(x, 0.03), p(x + l, 0.03), 0, h * 0.9, 8, s)
        solarfeld(m, p(42.4, 0.24), p(49.6, 0.24), 0, h * 0.5, 1, 6)


def glasfirst(m: Model):
    """Verglaster First über dem westlichen Teil: gläserner Sattel auf Stahlsprossen, ragt über den Giebel hinaus"""
    x0, x1, b, auf = -UEG - 0.35, 16.5, 1.35, 0.42
    y1 = H_FIRST + auf
    y0 = y1 - b * N_H
    c = '#a4adae'
    for s in (1, -1):
        a, d = (x0, y0, s * b), (x1, y0, s * b)
        P = [a, d, (x1, y1, 0), (x0, y1, 0)] if s > 0 else [d, a, (x0, y1, 0), (x1, y1, 0)]
        m.quad('schaufenster', *P, '#7e8a8c')       # Milchglas, von unten hell
        if not m.visible:
            continue
        m.quad('metall', *[np.array(q) - (0, 0.05, 0) for q in P[::-1]], '#7f8889')
        # Aufkantung zur Dachfläche
        u = np.array((0, -0.45, 0))
        m.quad('metall', np.array(P[0]) + u, np.array(P[1]) + u, P[1], P[0], c)
        r = 0.022
        for x in np.linspace(x0, x1, 19 if m.full else 7):
            m.tube('metall', [(x, y0 + 0.01, s * b), (x, y1 + 0.01, 0)], r, '#dfe3e2', 4)
        m.tube('metall', [(x0, y0, s * b), (x1, y0, s * b)], 0.035, c, 6)
    if m.visible:
        m.tube('metall', [(x0, y1 + 0.02, 0), (x1, y1 + 0.02, 0)], 0.05, c, 6)
        for x, t in ((x0, 1), (x1, -1)):
            q = [(x, y0, -b * t), (x, y0, b * t), (x, y1, 0)]
            m.tris('glas', q, (-t, 0, 0), [(p[2], p[1]) for p in q], '#ffffff')


def eingang(m: Model):
    """Vorgezogener Eingang an der Nordseite unter einem flacheren Schleppdach"""
    b, x0, x1, t = H_B, 6.0, 10.95, 1.28
    ya, k = TRAUFE + 0.35, 0.42
    z = -b - t
    with m.facing((x1, z), (x0, z)) as L:
        f = [(rect(0.55, 0.72, L - 0.55, 2.95), glaswand, 0.15),
             (rect(0.55, 3.15, L - 0.55, ya - 0.5), window('#6b4a34', (0.25, 0.5, 0.75), (), mullion=0.09, fw=0.06), 0.15)]
        m.wall((0, L, -0.6, ya), f, HOLZ, 'holz')
        if m.full:
            for x in (L / 2 - 0.09, L / 2 + 0.09):
                m.tube('metall', [(x, 1.45, -0.1), (x, 1.45, 0.0), (x, 2.1, 0.0), (x, 2.1, -0.1)], 0.015, '#c5cacb', 6)
    for p, q in (((x0, z), (x0, -b)), ((x1, -b), (x1, z))):
        with m.facing(p, q) as L:
            s = Polygon([(0, -0.6), (L, -0.6), (L, ya + (k * t if p[0] == x0 else 0)), (0, ya + (0 if p[0] == x0 else k * t))])
            m.wall(s, (), HOLZ, 'holz')
    tief = (ya + 0.1 - TRAUFE + k * t) / (N_H - k)
    P = [(x1 + 0.45, ya + 0.1 - 0.6 * k, z - 0.6), (x0 - 0.45, ya + 0.1 - 0.6 * k, z - 0.6), (x0 - 0.45, ya + 0.1 + k * (t + tief), -b + tief), (x1 + 0.45, ya + 0.1 + k * (t + tief), -b + tief)]
    roof(m, P, '#a8664f', 'pfanne', t=0.14, soffit='#6b5546')
    # Wangen zwischen Schleppdach und Hauptdach
    for x, s in ((x0 - 0.2, -1), (x1 + 0.2, 1)):
        q = [(x, TRAUFE - UE * N_H, -b - UE), (x, ya + 0.05 + k * (t + tief), -b + tief), (x, ya + 0.05 + k * (t - UE), -b - UE)]
        n = np.cross(np.subtract(q[1], q[0]), np.subtract(q[2], q[0]))
        q = q if n[0] * s > 0 else q[::-1]
        m.tris('metall', q, (s, 0, 0), [(p[2], p[1]) for p in q], ZINK)
    if m.visible:
        gutter(m, (P[0][0], P[0][1] - 0.05, z - 0.68), (P[1][0], P[1][1] - 0.05, z - 0.68), ZINK)
    platte(m, [(x0 - 0.6, z - 2.2), (x0 - 0.6, z), (x1 + 0.6, z), (x1 + 0.6, z - 2.2)], 0.7, '#b3afa5', 0.8)


def birke(m: Model):
    """Gefällte Birke als Klettergerüst auf der Wiese vor der Westseite"""
    x, z = ORT.lokal(3577.0, 620.8)
    r = np.random.default_rng(12)
    if m.lod == 2:
        m.tube('putzglatt', [(x - 3.2, 0.3, z), (x + 3.2, 0.3, z)], 0.18, '#d8d4c9', 4)
        return
    for i in range(15):
        w = i * 0.42 + r.uniform(-0.2, 0.2)
        L = r.uniform(2.2, 3.7)
        dick = r.uniform(0.09, 0.17)
        steil = r.uniform(0.02, 0.26) if i % 2 else 0.03
        P = []
        for t in np.linspace(0, 1, 6):
            P.append((x + np.cos(w) * L * t + r.uniform(-0.07, 0.07), 0.28 + L * t * steil + r.uniform(-0.03, 0.03), z + np.sin(w) * L * t * 0.8 + r.uniform(-0.07, 0.07)))
        for j in range(5):
            m.tube('putzglatt', [P[j], P[j + 1]], dick * (1 - j * 0.16), '#dedacf' if j < 4 else '#a99f90', 9 if m.full else 4, solid=False)
            if m.full:                                                # dunkle Rindenbänder
                for _ in range(3):
                    a, c = np.array(P[j]), np.array(P[j + 1])
                    q = a + (c - a) * r.uniform(0.1, 0.9)
                    m.tube('holz', [q, q + (c - a) * r.uniform(0.02, 0.06)], dick * (1 - j * 0.16) + 0.004, '#4a443c', 9, caps=False)


def bauen(m: Model):
    suedfluegel(m)
    hauptfluegel(m)
    birke(m)
    kern(m, S_X0 + 0.6, -S_T + 0.6, S_X1 - 0.6, -0.6, TRAUFE)
