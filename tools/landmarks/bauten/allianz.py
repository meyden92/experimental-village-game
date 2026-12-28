"""Versicherungsbüro Allianz, Hauptstraße 40. Umriss, Erker und Dach: LoD2, Dachfarbe nach dem Luftbild, Beet auf niedriger Mauer und Aufsteller
nach Straßenfotos von 2025, Name aus Overture Maps. Fassade und Schilder sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening, railing
from kleinladen import *
from ort import Ort

IDS = {'DEBY_LOD2_27372781': 'Versicherungsbüro Allianz'}
ORT = Ort((46.38, 69.56), (43.21, 66.44), 1.16)
NUR_NAH = True
WAND, BLAU, DACH = '#efe6d2', '#1b4a8a', '#a8593c'


def regel(w):
    L, vorn = w.laenge, w.blick == 'v'
    if L < 2:
        return []
    if vorn and w.p0[1] > 1:
        return [(rect(0.35, 0.55, L - 0.35, 2.55), schaufenster('#eceae4', 2, 2.1, saat=531 + int(w.p0[0] > 0), art='buero'), 0.16), (opening('rect', L / 2, 3.9, 1.7, 1.4), gardine, 0.15)]
    if vorn and not w.gelaende:
        return [(opening('rect', L / 2, 5.95, 1.5, 2.1), gardine, 0.15)]
    if vorn and L > 5:
        return [(rect(0.7, 0.55, 2.3, 2.55), schaufenster('#eceae4', 1, 2.1, saat=533, art='buero', plakate=1, farben=(BLAU, '#ffffff')), 0.16), (opening('rect', 3.7, 0.03, 1.3, 2.45), tuer('#eceae4'), 0.22)] + \
            [(opening('rect', x, y, 1.2, 1.4), gardine, 0.15) for x in (1.5, 4.1) for y in (3.9, 6.7)]
    return [(opening('rect', x, y, 1.15, 1.35), gardine, 0.15) for x in reihe(w, 3.1) for y in (0.95, 3.9, 6.7)]


def zier(m, w, loecher):
    if not sockel(m, w, loecher, '#a09686', '#faf6ea'):
        return
    if w.blick == 'v' and 5 < w.laenge < 6:
        schild(m, 0.5, 2.85, 5.1, 3.4, BLAU, 'Allianz · Michael Walther', '#ffffff', 0.4, 0.08, '#143765', breite=4.1)


def bauen(m: Model):
    bau = laden('allianz', ORT)
    waende_bauen(m, bau, lambda w: WAND, regel, zier)
    daecher_bauen(m, bau, lambda haus, P, neigung: ziegeldach(DACH) if P[:, 1].max() > 8 else dict(farbe='#c9c2b2', mat='stein', traufe=0.06, ortgang=0.06, t=0.12))
    for x in (-6.4, 2.2):
        railing(m, [(x + 0.06, 5.78, 0.0), (x + 0.06, 5.78, 1.44), (x + 2.92, 5.78, 1.44), (x + 2.92, 5.78, 0.0)], 0.95, '#d8d9d4')
    schornstein(m, 1.4, -6.6, 9.8, 12.0)
    # niedrige Mauer um das Beet vor dem Haus
    for a, b, c, d in ((-4.8, 5.5, 1.5, 5.75), (-5.0, 2.5, -4.75, 5.75), (1.3, 2.9, 1.55, 5.75)):
        m.box('stein', (a, -0.5, b), (c, 0.45, d), '#b3aca0', bevel=0.02)
    aufsteller(m, 2.6, 6.0, 20, (BLAU, '#ffffff'), 534)
