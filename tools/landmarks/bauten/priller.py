"""EP Priller, Hauptstraße 53. Umriss und Dach: LoD2, Dachfarbe und Gauben nach dem Luftbild. 
Gelbe Fassade, drei Fahnen und weiße Tafel nach Straßenfotos von 2025, Aufteilung und Schaufenster sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening
from kleinladen import *
from ort import Ort

from geschaeft import fahnenmast
from markt import werbemast
from teile import gaube

IDS = {'DEBY_LOD2_3996166': 'EP Priller'}
ORT = Ort((217.38, 190.26), (225.25, 197.93), 0.9)
NUR_NAH = True
WAND, DACH, BLAU = '#e2c36a', '#a9583a', '#1f3f7a'


def regel(w):
    L = w.laenge
    if not w.gelaende or L < 4:
        return []
    r = [(opening('rect', x, 3.85, 1.2, 1.4), gardine, 0.15) for x in reihe(w, 2.9)]
    if w.blick == 'v':
        n = 4 if L < 12 else 5
        r.append((rect(0.7, 0.04, L - 0.7, 2.75), schaufenster('#3a3d40', n, 2.25, saat=310 + n, tuer=1 if n == 4 else None, plakate=2, farben=('#1f3f7a', '#e8542a')), 0.16))
        return r + ([(opening('rect', x, 7.2, 1.1, 1.3), gardine, 0.15) for x in (3.9, 7.1)] if L < 12 else [])
    if w.blick == 'r':
        r.append((rect(0.7, 0.45, 5.6, 2.75), schaufenster('#3a3d40', 3, 2.25, saat=316, plakate=1, farben=('#1f3f7a', '#e8542a')), 0.16))
        return r + [(opening('rect', x, 1.0, 1.2, 1.4), gardine, 0.15) for x in (8.0, 10.8, 16.8)] + [(opening('rect', 13.6, 0.03, 1.2, 2.3), tuer('#5a6064'), 0.2)]
    return r + [(opening('rect', x, 1.0, 1.2, 1.4), gardine, 0.15) for x in reihe(w, 2.9)]


def zier(m, w, loecher):
    if not sockel(m, w, loecher, '#8f897c'):
        return
    if w.blick == 'v' and w.laenge < 12:
        vordach(m, 0.3, w.laenge - 0.3, 2.95, 1.1, 0.16, '#d9d6cc', BLAU)
        schild(m, 0.7, 3.12, w.laenge - 0.7, 3.72, BLAU, 'EP:Priller', '#ffffff', 0.56, 0.1, '#16305e', breite=3.2)
    if w.blick == 'v' and w.laenge > 12:
        schild(m, 0.7, 2.95, w.laenge - 0.7, 3.5, '#f5f4ef', 'Fernsehen   Haushaltsgeräte   Service', BLAU, 0.38, 0.1, breite=8.4)


def bauen(m: Model):
    bau = laden('priller', ORT)
    waende_bauen(m, bau, lambda w: WAND, regel, zier)
    daecher_bauen(m, bau, lambda haus, P, neigung: ziegeldach(DACH))
    for x in (-16.9, -11.7, -7.1):
        gaube(m, x, -1.9, 7.1, 1.9, 7.9, 8.9, 2.8, WAND, DACH, gardine)
    with m.at((5.5, 0, 0), 90):
        for z in (2.0, 8.2, 13.0, 18.0):
            gaube(m, z, -0.9, 7.1, 1.9, 7.9, 8.9, 2.6, WAND, DACH, gardine)
    schornstein(m, -4.6, -6.4, 9.6, 12.0)
    aufsteller(m, 3.4, 2.4, -12, (BLAU, '#f5f4ef'), 318)
    abfalleimer(m, -5.0, 0.6)
    werbemast(m, -8.0, 8.0, 90, 1.5, 0.35, 3.6, '#f5f4ef', (('EP:', BLAU, 0.5, 2.85), ('Priller', BLAU, 0.24, 2.2), ('Service', '#6d7276', 0.13, 1.7)))
    for i, x in enumerate((6.6, 8.2, 9.8)):
        fahnenmast(m, x, 8.2, (BLAU, '#f5f4ef') if i != 1 else ('#f5f4ef', BLAU), 319 + i, 7.0, neigung=(0.01, -0.01, 0.02)[i])
