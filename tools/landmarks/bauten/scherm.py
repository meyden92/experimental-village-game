"""Lackiererei Scherm, Hauptstraße 46. Umriss und Dach: LoD2, Dachfarbe nach dem Luftbild, offener Hof und Lackschild nach Straßenfotos von 2025.
Fassade, Tore und Schrift sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening
from kleinladen import *
from ort import Ort

from markt import rolltor

IDS = {'DEBY_LOD2_3996154': 'Lackiererei Scherm, Wohnhaus', 'DEBY_LOD2_3996273': 'Lackiererei Scherm, Werkstatt'}
ORT = Ort((98.16, 114.36), (91.71, 107.76), 0.8)
NUR_NAH = True
WAND, BLAU = '#e9e2d2', '#1d3f78'


def regel(w):
    L, h = w.laenge, w.haus[-4:]
    if not w.gelaende or L < 5:
        return []
    if h == '6154':
        r = [(opening('rect', x, y, 1.2, 1.4), gardine, 0.15) for x in reihe(w, 2.9) for y in (1.0, 4.0)]
        if w.blick == 'l':
            r = [q for q in r if q[0].bounds[1] > 3 or q[0].bounds[0] < 6] + [(opening('rect', 8.6, 0.03, 1.2, 2.3), tuer('#5a6064'), 0.2)]
        return r
    if w.blick == 'l' and L > 9:
        return [(rect(0.5, 0.04, 4.3, 3.3), rolltor('#c9cccb'), 0.15), (rect(5.2, 0.04, 9.0, 3.3), rolltor('#c9cccb'), 0.15)]
    if w.blick == 'l':
        return [(opening('rect', 1.6, 1.3, 1.6, 1.1), gewerbe, 0.12), (opening('rect', 4.4, 1.3, 1.6, 1.1), gewerbe, 0.12)] if L > 5.8 else []
    return [(opening('rect', x, 1.4, 1.5, 0.8), gewerbe, 0.12) for x in reihe(w, 4.2)] if w.blick == 'r' else []


def zier(m, w, loecher):
    if not sockel(m, w, loecher, '#8d877b', '#f6f1e4' if w.haus.endswith('6154') else None):
        return
    if w.haus.endswith('6273') and w.blick == 'l' and w.laenge > 9:
        schild(m, 1.2, 3.38, 8.2, 3.92, BLAU, 'Lackiererei Scherm', '#ffffff', 0.56, 0.08, '#142c55', breite=4.6)
    if w.haus.endswith('6154') and w.blick == 'v':
        schild(m, 2.6, 2.95, 6.6, 3.5, '#f5f4ef', 'Lackiererei Scherm', BLAU, 0.42, 0.06, breite=3.4)


def bauen(m: Model):
    bau = laden('scherm', ORT)
    waende_bauen(m, bau, lambda w: WAND if w.haus.endswith('6154') else '#ddd6c6', regel, zier)
    daecher_bauen(m, bau, lambda haus, P, neigung: ziegeldach('#b0603f') if haus.endswith('6154') else dict(farbe='#d3dbda' if P[:, 0].mean() < 0 and P[:, 2].mean() > -21 else '#9b7d70', mat='trapez', traufe=0.3, ortgang=0.2, unter='#b9ab98', rinne='#7d8082'))
    schornstein(m, 0.6, -6.6, 9.6, 12.0)
    mastschild(m, -7.6, 1.6, 90, 1.5, 1.7, 2.9, '#f5f4ef', (('SCHERM', 0.2), ('Lackiererei', 0.15), ('Standox', 0.2)), BLAU)
    if m.visible:           # Fässer und Reifen neben den Toren
        for i, (x, z) in enumerate(((-5.4, -20.6), (-6.1, -20.4))):
            m.lathe('lack', [(0.0, 0), (0.29, 0), (0.29, 0.87), (0.0, 0.87)], (x, 0, z), ('#2f5a94', '#7d8082')[i], 14 if m.full else 6)
        for k in range(4):
            m.lathe('stoff', [(0.18, 0.2 * k), (0.32, 0.2 * k + 0.02), (0.32, 0.2 * k + 0.18), (0.18, 0.2 * k + 0.19)], (-5.5, 0, -11.9), '#26272a', 16 if m.full else 7)
