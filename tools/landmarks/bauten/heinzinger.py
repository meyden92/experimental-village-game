"""Fliesen Heinzinger, Hauptstraße 62. Umriss und Dach: LoD2, Gauben und Dachfarbe nach dem Luftbild, gelbe Fassade und offener
Pflasterhof nach Straßenfotos von 2025. Schaufenster, Fenster und Schilder sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening
from kleinladen import *
from ort import Ort

from teile import gaube

IDS = {'DEBY_LOD2_3996143': 'Fliesen Heinzinger'}
ORT = Ort((276.35, 289.43), (272.06, 285.21), 0.77)
NUR_NAH = True
GELB, ROT, DACH = '#e0c06c', '#9c3a28', '#9a5540'


def regel(w):
    L = w.laenge
    if not w.gelaende or L < 5:
        return []
    if w.blick == 'v':
        return [(rect(0.8, 0.45, 4.6, 2.7), schaufenster('#5a4b3e', 3, 2.2, saat=501, art='buero', plakate=1, farben=(ROT, '#e0a030')), 0.16), (rect(5.2, 0.04, 6.9, 2.7), schaufenster('#5a4b3e', 1, 2.2, saat=502, art='buero', tuer=0), 0.2),
                (rect(7.5, 0.45, 11.3, 2.7), schaufenster('#5a4b3e', 3, 2.2, saat=503, plakate=1, farben=(ROT, '#e0a030')), 0.16)] + [(opening('rect', x, y, 1.2, 1.35), gardine, 0.15) for x, y in ((4.4, 4.6), (7.6, 4.6), (6.0, 7.4))]
    return [(opening('rect', x, 1.0, 1.25, 1.4), gardine, 0.15) for x in reihe(w, 3.0)]


def zier(m, w, loecher):
    if not sockel(m, w, loecher, '#a08a68', '#f3ead2'):
        return
    if w.blick == 'v' and w.laenge > 10:
        schild(m, 1.8, 3.1, 10.2, 3.85, '#f5f1e4', 'Fliesen Heinzinger', ROT, 0.5, 0.1, '#b5a684', breite=6.0)


def bauen(m: Model):
    bau = laden('heinzinger', ORT)
    waende_bauen(m, bau, lambda w: GELB, regel, zier)
    daecher_bauen(m, bau, lambda haus, P, neigung: ziegeldach('#a59a88') if P[:, 1].max() < 4 else ziegeldach(DACH))
    # Quergauben nach dem Luftbild, zwei zur Zufahrt und zwei zum Garten
    with m.at((9.0, 0, 0), 90):
        for z, b in ((6.3, 2.0), (8.7, 2.0)):
            gaube(m, z, -0.9, 5.2, b, 5.9, 6.9, 2.4, GELB, DACH, gardine)
    with m.at((-3.0, 0, 0), -90):
        gaube(m, -4.6, -0.9, 5.2, 3.2, 5.9, 7.3, 2.6, GELB, DACH, gardine)
    schornstein(m, 1.2, -13.2, 8.6, 10.9)
    # Musterständer mit Fliesen im Hof
    if m.visible:
        for i, x in enumerate((-1.6, 0.2, 2.0)):
            m.box('holz', (x, 0, 1.5), (x + 1.2, 0.12, 2.1), '#a98a5f')
            for k in range(8 if m.full else 1):
                m.box('stein', (x + 0.06, 0.12, 1.55 + k * 0.065), (x + 1.14, 0.12 + (0.6, 0.8, 0.6)[i], 1.55 + k * 0.065 + (0.055 if m.full else 0.5)), ('#c9b79c', '#8f8a84', '#a96a4c')[i])
    aufsteller(m, 6.6, 2.4, 15, (ROT, '#f5f1e4'), 505)
    kuebel(m, 7.8, 0.8, 0, 506, 1.2)
