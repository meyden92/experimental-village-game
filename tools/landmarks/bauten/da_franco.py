"""Pizzeria Da Franco, Hauptstraße 53a. Umriss und Dach: LoD2, Dachfarbe und Sonnenschirme nach dem Luftbild. 
Snackautomat nach Straßenfotos von 2025, Fassade und Schild sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, lettering, opening
from kleinladen import *
from ort import Ort

IDS = {'DEBY_LOD2_3996164': 'Pizzeria Da Franco'}
ORT = Ort((233.53, 209.67), (237.07, 213.27), 0.64)
NUR_NAH = True
WAND, GRUEN, HOLZ = '#ead9b4', '#1f5a3a', '#5a4030'


def regel(w):
    L = w.laenge
    if not w.gelaende or L < 4 or w.oben < 5:
        return []
    r = [(opening('rect', x, 3.8, 1.15, 1.4), gardine, 0.15) for x in reihe(w, 3.1)]
    if w.blick == 'v':
        return r + [(rect(0.9, 0.55, 3.7, 2.55), schaufenster(HOLZ, 2, 2.0, saat=321, art='gast'), 0.16), (opening('rect', 5.05, 0.03, 1.3, 2.35), tuer(GRUEN), 0.25),
                    (rect(6.4, 0.55, 9.2, 2.55), schaufenster(HOLZ, 2, 2.0, saat=322, art='gast'), 0.16), (opening('rect', 5.05, 6.9, 1.1, 1.3), gardine, 0.15)]
    if w.blick == 'l':
        return r + [(rect(1.0, 0.55, 3.4, 2.55), schaufenster(HOLZ, 2, 2.0, saat=323, art='gast'), 0.16), (rect(4.4, 0.04, 7.0, 2.55), schaufenster(HOLZ, 2, 2.0, saat=324, art='gast', tuer=1), 0.2)]
    return r + [(opening('rect', x, 1.0, 1.15, 1.35), gardine, 0.15) for x in reihe(w, 3.1)]


def zier(m, w, loecher):
    if not sockel(m, w, loecher, '#9b7f5e', '#f3e8cf') or w.oben < 5:
        return
    if w.blick == 'v':
        schild(m, 1.6, 2.85, 8.5, 3.55, GRUEN, 'Pizzeria Da Franco', '#f4f0e2', 0.44, 0.1, '#174129', 'DejaVu Serif', 5.2, True)
        leuchten(m, 4.1, 6.0)
    if w.blick == 'l':
        markise(m, 0.8, 7.4, 3.2, 2.0, '#2f7a4c', '#f1ede0')


def bauen(m: Model):
    bau = laden('da-franco', ORT)
    waende_bauen(m, bau, lambda w: WAND, regel, zier)
    daecher_bauen(m, bau, lambda haus, P, neigung: ziegeldach('#3f444a', rinne='#6d7072'))
    for x, z in ((-2.9, -4.3), (-2.0, -8.1), (-5.7, -10.0)):
        schornstein(m, x, z, 7.6, 10.4, '#7d5444', 0.28)
    for i, (x, z, c) in enumerate(((-10.6, -7.5, '#f4f1e8'), (-9.8, -4.0, '#f4f1e8'))):
        tischgruppe(m, x, z, 90, 4, c, 325 + i)
    aufsteller(m, 0.6, 1.9, -8, (GRUEN, '#f4f0e2'), 328)
    pflanzenstand(m, -5.8, 0.7, 0, 1.2, 329)
    # schwarzer Snackautomat an der Hauswand
    m.box('lack', (1.75, 0, 0.05), (2.45, 1.85, 0.8), '#1b1c1e', bevel=0.02)
    m.box('schaufenster', (1.8, 0.5, 0.8), (2.25, 1.55, 0.806), '#4a5a68')
    if m.full:
        with m.at((0, 0, 0.81)):
            lettering(m, 'Snacks Drinks', 2.1, 1.64, 0.09, '#f2f0ea', 0.002, mat='schaufenster', width=0.6)
            for i in range(20):
                x, y = 1.86 + (i % 5) * 0.08, 0.56 + (i // 5) * 0.25
                m.quad('schaufenster', (x, y, 0), (x + 0.06, y, 0), (x + 0.06, y + 0.16, 0), (x, y + 0.16, 0), ('#d9382c', '#f2c417', '#2f6fb0', '#7fae4a', '#e8542a')[(i * 3 + i // 5) % 5])
