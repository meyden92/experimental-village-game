"""Vestito-Mode, Hauptstraße 3. Umriss und Dach: LoD2, Dachfarben und Dachterrasse nach dem Luftbild, rote Pfeiler an der Ladenfront nach
Straßenfotos von 2025, Name aus Overture Maps. Aufteilung und Schriftbild sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening, railing
from kleinladen import *
from ort import Ort

IDS = {'DEBY_LOD2_3962161': 'Vestito-Mode'}
ORT = Ort((-319.21, -330.79), (-312.01, -323.92), -0.19)
NUR_NAH = True
WAND, ROT = '#ece8df', '#a5281f'


def regel(w):
    L = w.laenge
    if not w.gelaende:
        return []
    if w.blick == 'v' and w.p0[1] > -1:
        return [(rect(0.7, 0.3, 3.4, 2.75), schaufenster('#2f3234', 2, 2.25, saat=541, plakate=1, farben=(ROT, '#f4efe4')), 0.2), (rect(3.95, 0.04, 6.05, 2.75), schaufenster('#2f3234', 2, 2.25, saat=542, tuer=1), 0.24),
                (rect(6.6, 0.3, 9.3, 2.75), schaufenster('#2f3234', 2, 2.25, saat=543, plakate=1, farben=(ROT, '#f4efe4')), 0.2)] + [(opening('rect', x, 5.2, 1.3, 1.45), gardine, 0.15) for x in (3.2, 6.8)]
    if w.blick == 'l' and L > 20:       # Hofseite, läuft von hinten nach vorn
        return [(rect(x, 0.5, x + 2.6, 2.6), schaufenster('#2f3234', 2, 2.1, saat=545 + i, art='regal' if i else 'buero'), 0.18) for i, x in enumerate((14.4, 17.9, 21.4))] + \
            [(opening('rect', x, 1.2, 1.2, 1.2), gewerbe, 0.14) for x in (2.6, 6.2, 9.8)]
    hoch = w.spitze > 10
    return [(opening('rect', x, y, 1.2, 1.35), gardine, 0.15) for x in reihe(w, 3.3) for y in ((1.0, 4.2, 7.4) if hoch and L < 16 else (1.0,))]


def zier(m, w, loecher):
    if not sockel(m, w, loecher, '#7d7a75', None):
        return
    if w.blick == 'v' and w.p0[1] > -1:
        vordach(m, 0.0, w.laenge, 2.95, 1.3, 0.2, '#e9e5dc', ROT)
        schild(m, 2.2, 3.35, 7.8, 4.15, '#f6f3ec', 'Vestito-Mode', ROT, 0.62, 0.1, '#b9b2a6', 'DejaVu Serif', 4.6)


def bauen(m: Model):
    bau = laden('vestito', ORT)
    waende_bauen(m, bau, lambda w: WAND, regel, zier)

    def dach(haus, P, neigung):
        if P[:, 1].max() < 6:
            return dict(farbe='#d9cfbf', mat='stein', traufe=0.05, ortgang=0.05, t=0.15)
        return ziegeldach('#7d8286' if P[:, 0].mean() > 2 and P[:, 1].max() < 12 else '#565c62', rinne='#7d8082')
    daecher_bauen(m, bau, dach)
    # rote Pfeiler unter dem Vordach
    for x in (-4.8, -1.6, 1.6, 4.8):
        m.box('putzglatt', (x - 0.17, -0.5, 1.0), (x + 0.17, 2.95, 1.3), ROT, bevel=0.01)
    # Dachterrasse mit Geländer und Glasdach zwischen den Häusern
    railing(m, [(-4.95, 5.2, -20.4), (-4.95, 5.2, -24.8)], 1.0, '#8e9494')
    if m.visible:
        g = [(0.6, 5.75, -20.45), (0.6, 5.75, -24.85), (4.8, 5.45, -24.85), (4.8, 5.45, -20.45)]
        m.quad('glas', *g[::-1], '#ffffff')
        m.quad('glas', *g, '#ffffff')
        for i in range(5 if m.full else 0):
            z = -20.5 - 1.08 * i
            m.tube('lack', [(0.6, 5.78, z), (4.8, 5.48, z)], 0.035, '#e4e4de', 6)
    schornstein(m, -2.0, -30.0, 13.2, 15.2)
    # Kleiderständer vor dem Laden
    if m.visible:
        for k, x in enumerate((-3.3, 3.3)):
            m.tube('metall', [(x - 0.7, 0, 1.7), (x - 0.7, 1.45, 1.7), (x + 0.7, 1.45, 1.7), (x + 0.7, 0, 1.7)], 0.018, '#c8cccd', 6)
            for i in range(11 if m.full else 4):
                q = x - 0.6 + 1.2 * i / (10 if m.full else 3)
                m.box('stoff', (q - 0.03, 0.62 + 0.06 * (i % 3), 1.48), (q + 0.03, 1.38, 1.92), ('#7a2f3a', '#34506b', '#c9b48c', '#3a3a3e', '#7f8f6a', '#d8d2c6')[(i + 2 * k) % 6])
    aufsteller(m, 0.0, 2.6, 8, (ROT, '#f6f3ec'), 549)
