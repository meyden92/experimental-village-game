"""Optik und Akustik Förg, Hauptstraße 38. Umriss und Dach: LoD2, Gauben, Dachfenster und Dachfarbe nach dem Luftbild, Name aus Overture Maps.
Schaufenster, Fassade und Schilder sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening, railing
from kleinladen import *
from ort import Ort

from teile import gaube

IDS = {'DEBY_LOD2_3961676': 'Optik und Akustik Förg'}
ORT = Ort((28.59, 51.47), (23.57, 46.48), 0.71)
NUR_NAH = True
WAND, BLAU, DACH = '#efe9dc', '#1f5c78', '#b9663f'


def regel(w):
    L = w.laenge
    if not w.gelaende or L < 2.9:
        return []
    if w.blick == 'v' and w.p0[1] > -1:
        if L > 7:
            return [(rect(0.4, 0.45, 2.75, 2.65), schaufenster('#f0efea', 2, 2.2, saat=521, plakate=1, farben=(BLAU, '#e8e4d8')), 0.16), (rect(2.95, 0.04, 4.15, 2.65), schaufenster('#f0efea', 1, 2.2, saat=522, art='buero', tuer=0), 0.2),
                    (rect(4.35, 0.45, 6.7, 2.65), schaufenster('#f0efea', 2, 2.2, saat=523, plakate=1, farben=(BLAU, '#e8e4d8')), 0.16)]
        return [(rect(1.2, 0.6, L - 1.2, 2.5), schaufenster('#f0efea', 3, 2.1, saat=524 + int(w.p0[0] > 0), art='buero'), 0.16)]
    return [(opening('rect', x, 0.95, 1.2, 1.35), gardine, 0.15) for x in reihe(w, 3.0)] + ([(opening('rect', x, 5.6, 1.1, 1.3), gardine, 0.15) for x in (3.8, 8.4)] if L > 12.3 and w.p0[1] > -13.5 and w.spitze > 9 else [])


def zier(m, w, loecher):
    if not sockel(m, w, loecher, '#9a9285', '#fbf8ef'):
        return
    if w.blick == 'v' and 7 < w.laenge < 7.3:
        schild(m, 0.5, 2.95, 6.6, 3.6, '#f7f6f1', 'Optik & Akustik Förg', BLAU, 0.44, 0.1, '#a9b4b8', breite=5.3)
        leuchten(m, 0.18, 6.9)


def bauen(m: Model):
    bau = laden('foerg', ORT)
    waende_bauen(m, bau, lambda w: WAND, regel, zier)
    daecher_bauen(m, bau, lambda haus, P, neigung: ziegeldach(DACH))
    # Zwerchgiebel über dem Vorbau und Gauben nach dem Luftbild
    gaube(m, 0, 0.0, 4.6, 5.6, 5.3, 8.0, 4.2, WAND, DACH, gardine, loch=opening('rect', 0, 5.0, 1.8, 1.4))
    for x, b in ((-5.4, 2.4), (6.0, 2.0)):
        gaube(m, x, -0.9, 5.1, b, 5.96, 7.15, 2.6, WAND, DACH, gardine)
    with m.at((5.0, 0, 0), 90):
        for z, b in ((29.8, 2.4), (24.7, 2.8), (20.0, 2.4)):
            gaube(m, z, -0.3, 4.9, b, 5.8, 7.0, 2.6, WAND, DACH, gardine)
    with m.at((-6.0, 0, 0), -90):
        for z, b in ((-19.9, 2.8), (-25.9, 2.6)):
            gaube(m, z, 0.4 - 0.8, 5.0, b, 5.9, 7.1, 2.6, WAND, DACH, gardine)
    schornstein(m, 0.0, -24.6, 8.4, 10.4)
    aufsteller(m, -2.6, 1.7, -12, (BLAU, '#f7f6f1'), 526)
    kuebel(m, 1.6, 0.7, 0, 527, 1.2)
