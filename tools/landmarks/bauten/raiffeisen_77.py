"""Raiffeisenbank im Donautal, Hauptstraße 77, mit Lagerhalle. Umriss und Dach: LoD2, Dachfarbe und Giebelgauben nach dem Luftbild,
orange Fassade, grünes Banner, Fahnenmasten und weiße Tafel nach Straßenfotos von 2025. Fenster und Schrift sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening
from geschaeft import fahnenmast
from kleinladen import *
from markt import rolltor, werbemast
from ort import Ort
from teile import gaube

IDS = {'DEBY_LOD2_3996189': 'Raiffeisenbank im Donautal'}
ORT = Ort((491.56, 462.57), (499.30, 469.85), 0.68)
NUR_NAH = True
ORANGE, GRUEN, BLAU, DACH = '#cf8a58', '#1f6f45', '#1b4a8a', '#77736e'


def regel(w):
    L = w.laenge
    if not w.gelaende or L < 3:
        return []
    if w.blick == 'v' and L > 10:
        return [(opening('rect', x, y, 1.3, 1.45), gewerbe, 0.15) for x in reihe(w, 3.2) for y in (1.0, 4.3)]
    if w.blick == 'v' and w.oben < 4:         # Schalterhalle zur Straße
        return [(rect(0.4, 0.04, L - 0.4, 2.7), schaufenster('#5b6266', max(2, round(L / 1.5)), 2.2, saat=441 + round(L), art='buero', tuer=1 if L > 5 else None, plakate=1, farben=(BLAU, '#e8842a')), 0.12)]
    if w.blick in 'lr' and L > 30:             # Lagerhalle
        return [(rect(x, 0.04, x + 3.4, 3.4), rolltor(), 0.15) for x in ((8.0, 19.0, 30.0) if w.blick == 'r' else ())] + \
            [(opening('rect', x, 4.9, 1.8, 0.9), gewerbe, 0.12) for x in reihe(w, 5.0)]
    if L < 4 and w.blick != 'v':
        return []
    hoch = (1.0, 4.2) if w.oben > 6 else (1.0,)
    return [(opening('rect', x, y, 1.2, 1.4), gewerbe, 0.15) for x in reihe(w, 3.2) for y in hoch]


def zier(m, w, loecher):
    if not sockel(m, w, loecher, '#8d8478', None if w.laenge > 30 else '#efe3d2'):
        return
    if w.blick == 'v' and w.laenge > 10:
        schild(m, 1.2, 2.95, 9.4, 3.7, '#f5f4ef', 'Raiffeisenbank im Donautal', BLAU, 0.42, 0.1, breite=6.8)
    if w.blick == 'v' and w.oben < 4 and w.laenge > 5:
        schild(m, 0.5, 2.78, 6.4, 3.06, GRUEN, 'Raiffeisen', '#f6f4ea', 0.62, 0.06, GRUEN, breite=1.5)
    if w.blick == 'r' and w.laenge > 30:
        schild(m, 1.0, 4.3, 7.0, 5.6, GRUEN, 'Raiffeisen Lager', '#f6f4ea', 0.36, 0.05, GRUEN, breite=4.6)


def bauen(m: Model):
    bau = laden('raiffeisen-77', ORT)
    waende_bauen(m, bau, lambda w: '#ddd3c0' if w.laenge > 30 else ORANGE, regel, zier)

    def stil(haus, P, neigung):
        if P[:, 2].min() < -30:
            return dict(farbe='#8d8a86', mat='trapez', traufe=0.4, ortgang=0.25, unter='#b9ab98', rinne='#7d8082')
        if neigung < 8:
            return dict(farbe='#9a9891', mat='boden', traufe=0.1, ortgang=0.05, unter='#9a9891')
        return ziegeldach(DACH, traufe=0.45, rinne='#7d8082')

    daecher_bauen(m, bau, stil)
    for x in (12.2, 17.2):
        gaube(m, x, -0.5, 5.0, 2.8, 5.7, 7.2, 3.4, ORANGE, DACH, gewerbe)
    gaube(m, 7.0, -0.5, 7.4, 2.8, 8.2, 9.6, 3.4, ORANGE, DACH, gewerbe)
    schornstein(m, 1.5, -5.4, 9.6, 12.0)
    for i, x in enumerate((8.6, 10.4, 12.2)):
        fahnenmast(m, x, 8.4, (BLAU, '#f5f4ef') if i != 1 else (GRUEN, '#f5f4ef'), 451 + i, 7.2, neigung=(0.01, -0.015, 0.01)[i])
    werbemast(m, 17.0, 7.6, 90, 1.5, 0.4, 3.0, '#f5f4ef', (('Raiffeisenbank', BLAU, 0.17, 2.6), ('EC', BLAU, 0.34, 2.0), ('Geldautomat', '#5c6264', 0.13, 1.45)))
    abfalleimer(m, 7.4, 4.9)
