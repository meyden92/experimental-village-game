"""Donaumoos Waschpark, Am Kreuzweg 3: Halle mit vier Waschplätzen und Saugern davor. Umriss und Dach: LoD2, Platz und Dachfarben nach dem
Luftbild. Ein freies Foto gibt es nicht: Waschplätze, Farben und Geräte sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, lettering, opening, window
from geschaeft import abfalleimer, aufsteller, farbe, flaeche, schild, tuer
from markt import attika, rolltor
from ort import Ort

IDS = {'DEBY_LOD2_105319988': 'Donaumoos Waschpark', 'DEBY_LOD2_3922129': 'Donaumoos Waschpark, Halle'}
ORT = Ort((-1397.9, -1241.2), (-1388.4, -1224.4), 1.16)
NUR_NAH = True
BLAU, WEISS, GELB = '#1f5f9e', '#e8e9e6', '#f0c22a'

fenster = window('#5a5e61', (0.5,), ())


def waschplatz(nr):
    def build(m: Model, f):
        """offene Box: geflieste Wände, Rinne, Lanze und Bürste, Leuchtröhre an der Decke"""
        x0, y0, x1, y1 = f.bounds
        t = -4.4
        m.quad('stein', (x0, y0, 0), (x1, y0, 0), (x1, y0, t), (x0, y0, t), '#8f918e')
        m.quad('schaufenster', (x0, y0, t), (x1, y0, t), (x1, y1, t), (x0, y1, t), '#9fb4c2')
        m.quad('schaufenster', (x0, y0, 0), (x0, y0, t), (x0, y1, t), (x0, y1, 0), '#8ea4b4')
        m.quad('schaufenster', (x1, y0, t), (x1, y0, 0), (x1, y1, 0), (x1, y1, t), '#8ea4b4')
        m.quad('lack', (x0, y1, t), (x1, y1, t), (x1, y1, 0), (x0, y1, 0), '#c9ccca')
        if not m.full:
            return
        for y in (0.9, 1.0):
            flaeche(m, 'schaufenster', x0, y, x1, y + 0.05, t + 0.01, BLAU)
        m.box('schaufenster', (x0 + 0.5, y1 - 0.1, -2.4), (x1 - 0.5, y1 - 0.03, -2.25), '#ffffff')
        m.box('metall', (x0 + 0.4, y0, -2.4), (x1 - 0.4, y0 + 0.012, -2.1), '#5a5e60')
        # Bedienkasten, Lanze und Schaumbürste
        m.box('lack', (x1 - 0.32, 1.0, -1.5), (x1 - 0.02, 1.9, -0.9), BLAU, bevel=0.02)
        with m.at((x1 - 0.33, 0, -1.2), -90):
            flaeche(m, 'schaufenster', -0.2, 1.5, 0.2, 1.75, 0.0, '#dfe8ec')
            for i in range(5):
                flaeche(m, 'schaufenster', -0.22 + i * 0.09, 1.2, -0.16 + i * 0.09, 1.26, 0.004, (GELB, '#c3262c', '#3f9a58', WEISS, '#7fb4dc')[i])
        m.tube('lack', [(x1 - 0.1, 2.3, -2.0), (x1 - 0.6, 2.7, -2.1), (x1 - 0.9, 2.2, -2.2), (x1 - 0.3, 0.9, -2.3), (x1 - 0.12, 0.5, -2.35)], 0.014, '#23262a', 6)
        m.tube('metall', [(x0 + 0.12, 0.5, -1.4), (x0 + 0.14, 1.7, -1.4)], 0.016, '#c4c8c9', 6)
        m.box('stoff', (x0 + 0.05, 0.3, -1.55), (x0 + 0.24, 0.55, -1.25), GELB, bevel=0.03)
    return build


def regel(w):
    L, h = w.laenge, w.haus[-4:]
    if h == '9988' and w.blick == 'v' and L > 15:
        b = L / 4
        return [(rect(i * b + (1.02 if i == 0 else 0.22), 0.02, (i + 1) * b - (1.02 if i == 3 else 0.22), 3.0), waschplatz(i), 0.05) for i in range(4)]
    if h == '2129' and L > 10:
        r = [(rect(1.4, 0.03, 5.0, 3.6), rolltor(), 0.2)] if w.blick in 'v' else []
        return r + [(rect(x - 1.2, 4.6, x + 1.2, 5.4), fenster, 0.12) for x in reihe(w, 4.6)]
    return []


def zier(m, w, loecher):
    if not w.gelaende or not m.visible:
        return
    if w.haus.endswith('9988'):
        attika(m, w, BLAU, 0.3, 0.55)
        if w.blick == 'v' and w.laenge > 15:
            schild(m, 5.4, w.oben - 0.62, 14.0, w.oben + 0.42, WEISS, 'Donaumoos Waschpark', BLAU, 0.6, 0.12, '#a9adab', breite=7.6)
            if m.full:
                for i in range(4):
                    with m.at((0, 0, 0.02)):
                        lettering(m, str(i + 1), (i + 1) * w.laenge / 4, 1.7, 0.34, BLAU, 0.01)
    elif w.oben > 5:
        attika(m, w, '#c9ccca', 0.2, 0.4)
        s = rect(0, -1.0, w.laenge, 0.4)
        for f in loecher:
            s = s.difference(f)
        m.plate('putz', s, 0, 0.02, '#85827b', sides=m.full)


def sauger(m: Model, x, z, yaw):
    with m.at((x, 0, z), yaw):
        m.box('stein', (-0.7, -0.4, -0.45), (0.7, 0.14, 0.45), '#a5a39b')
        m.lathe('lack', [(0.3, 0.14), (0.3, 1.35), (0.24, 1.45), (0.0, 1.5)], (0, 0, 0), BLAU, 16)
        if not m.visible:
            return
        m.box('lack', (-0.16, 0.85, 0.24), (0.16, 1.25, 0.34), GELB)
        m.tube('metall', [(0, 1.4, 0), (0, 2.5, 0), (0.7, 2.6, 0)], 0.03, '#c4c8c9', 8)
        if m.full:
            m.tube('lack', [(0.7, 2.6, 0), (0.95, 1.9, 0.1), (0.7, 0.8, 0.25), (0.36, 0.7, 0.1), (0.34, 1.1, 0.0)], 0.028, '#25282b', 8)
            with m.at((0, 0, 0.345)):
                lettering(m, 'SAUGER', 0, 1.02, 0.07, '#23262a', 0.002)


def bauen(m: Model):
    bau = laden('waschanlage', ORT)
    waende_bauen(m, bau, lambda w: WEISS if w.haus.endswith('9988') else '#dcd5c8', regel, zier)
    daecher_bauen(m, bau, lambda *_: dict(farbe='#c4c2ba', mat='boden', traufe=0, ortgang=0, unter='#c4c2ba'))
    for x in (-7.2, -2.4, 2.4, 7.2):
        sauger(m, x, 8.6, 180)
    abfalleimer(m, -9.0, 8.4)
    abfalleimer(m, 0.0, 8.4)
    m.box('lack', (-10.4, 0.0, 0.3), (-9.9, 1.6, 0.8), BLAU, bevel=0.03)              # Münzwechsler
    if m.full:
        flaeche(m, 'schaufenster', -10.33, 0.9, -9.97, 1.4, 0.806, '#dfe8ec')
    aufsteller(m, 9.6, 2.4, 14, (BLAU, WEISS), 262)
