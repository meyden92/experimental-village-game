"""Schreibwaren Kreitmeier mit Postfiliale, Hauptstraße 21. Umriss und Dach: LoD2, Dachfarbe und gelbe Markise nach dem Luftbild.
Fenster, Farben und Schilder sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening
from kleinladen import *
from markt import werbemast
from ort import Ort

IDS = {'DEBY_LOD2_3961739': 'Schreibwaren Kreitmeier'}
ORT = Ort((-132.64, -159.08), (-121.83, -148.66), 1.11)
NUR_NAH = True
WAND = '#e9e1cf'
BUNT = ('#2f6fb0', '#f2c417')


def regel(w):
    L = w.laenge
    if not w.gelaende or L < 4 or w.oben < 5:
        return [(opening('rect', x, 1.1, 1.1, 1.0), gewerbe, 0.12) for x in reihe(w, 3.0)] if w.gelaende and L > 4 else []
    r = [(opening('rect', x, y, 1.15, 1.4), gardine, 0.15) for x in reihe(w, 2.9) for y in (4.1, 7.0)]
    if w.blick == 'v':
        return r + [(rect(0.8, 0.5, 5.2, 2.7), schaufenster('#c9cbc9', 3, 2.2, saat=301, plakate=2, farben=BUNT), 0.16),
                    (rect(5.8, 0.5, 8.0, 2.7), schaufenster('#c9cbc9', 2, 2.2, saat=302), 0.16),
                    (rect(8.6, 0.03, 10.8, 2.7), schaufenster('#c9cbc9', 2, 2.2, saat=305, art='buero', tuer=1), 0.2),
                    (rect(11.4, 0.5, 14.2, 2.7), schaufenster('#c9cbc9', 2, 2.2, saat=303, plakate=1, farben=BUNT), 0.16)]
    if w.blick == 'r':
        return r + [(rect(0.8, 0.5, 4.0, 2.7), schaufenster('#c9cbc9', 2, 2.2, saat=304, plakate=1, farben=BUNT), 0.16)] + \
            [(opening('rect', x, 1.0, 1.15, 1.4), gardine, 0.15) for x in (6.6, 9.4, 12.2)]
    return r + [(opening('rect', x, 1.0, 1.15, 1.4), gardine, 0.15) for x in reihe(w, 2.9)]


def zier(m, w, loecher):
    if not sockel(m, w, loecher, '#94897a', '#f5efe0') or w.laenge < 14:
        return
    if w.blick == 'v':
        schild(m, 0.8, 2.95, 8.0, 3.6, '#f5f4ef', 'Schreibwaren Kreitmeier', '#1f4f86', 0.44, 0.12, breite=6.0)
        schild(m, 8.6, 3.2, 11.8, 3.85, '#f2c417', 'Postfiliale', '#1d1d1b', 0.42, 0.12, '#b8941a', breite=2.1)
        markise(m, 8.4, 13.4, 3.1, 1.8)


def bauen(m: Model):
    bau = laden('kreitmeier', ORT)
    waende_bauen(m, bau, lambda w: WAND, regel, zier)
    daecher_bauen(m, bau, lambda haus, P, neigung: ziegeldach('#8d4a35'))
    schornstein(m, 1.6, -8.6, 10.6, 13.0)
    # Briefkasten, Ständer mit Karten, Rad vor der Tür
    m.box('lack', (6.7, 0.55, 0.5), (7.4, 1.35, 0.9), '#f2c417', bevel=0.03)
    m.box('metall', (7.0, -0.1, 0.65), (7.1, 0.6, 0.75), '#5c6264')
    aufsteller(m, 4.0, 2.6, 10, ('#1f4f86', '#f5f4ef'), 305)
    pflanzenstand(m, -5.6, 0.7, 0, 1.4, 306, 'obst')
    abfalleimer(m, 0.9, 0.7)
    fahrradstaender(m, -5.0, 2.6, 0, 4)
    # gelbes Lotto-Schild an der Straße, nach Straßenfotos von 2025
    werbemast(m, 5.8, 16.2, 90, 1.1, 1.7, 2.8, '#f2c417', (('LOTTO', '#c3281f', 0.3, 2.35), ('Post', '#1d1d1b', 0.18, 1.95)))
