"""Maximum Food, Hauptstraße 84. Umriss und Dach: LoD2, Dachfarbe, Module und Vordach zum Hof nach dem Luftbild. Fassade und Schilder sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening
from kleinladen import *
from ort import Ort

from teile import solarfeld

IDS = {'DEBY_LOD2_3996127': 'Maximum Food'}
ORT = Ort((519.31, 529.09), (511.2, 520.15), 0.61)
NUR_NAH = True
WAND, ROT = '#e6e2d8', '#b3261e'


def regel(w):
    L = w.laenge
    if not w.gelaende or L < 3:
        return []
    if w.blick == 'v':
        return [(rect(1.0, 0.7, 5.0, 2.5), schaufenster('#3a3a3c', 3, saat=331, art='gast', plakate=1), 0.16), (rect(7.0, 0.7, 11.0, 2.5), schaufenster('#3a3a3c', 3, saat=332, art='theke'), 0.16),
                (opening('rect', 4.3, 4.9, 1.15, 1.35), gardine, 0.15), (opening('rect', 7.6, 4.9, 1.15, 1.35), gardine, 0.15)]
    if w.blick == 'l':
        return [(rect(1.2, 0.04, 5.8, 2.4), schaufenster('#3a3a3c', 3, saat=333, art='theke', tuer=1), 0.18), (rect(7.6, 0.8, 9.8, 2.4), schaufenster('#3a3a3c', 2, saat=334, art='gast'), 0.16)]
    return [(opening('rect', x, 1.0, 1.2, 1.3), gardine, 0.15) for x in reihe(w, 3.2)]


def zier(m, w, loecher):
    if not sockel(m, w, loecher, '#77736b'):
        return
    if w.blick == 'v':
        schild(m, 1.8, 3.0, 10.2, 3.85, ROT, 'Maximum Food', '#fff6df', 0.52, 0.12, '#801a14', breite=5.4)
    if w.blick == 'l':
        schild(m, 7.0, 2.75, 11.6, 3.35, ROT, 'Maximum Food', '#fff6df', 0.48, 0.12, '#801a14', breite=3.2)


def bauen(m: Model):
    bau = laden('maximum-food', ORT)
    waende_bauen(m, bau, lambda w: WAND, regel, zier)
    daecher_bauen(m, bau, lambda haus, P, neigung: ziegeldach('#55565a', rinne='#8d9091'))
    # Module auf der Hofseite: Dachneigung aus dem LoD2, 3,8 m Anstieg auf 6 m
    solarfeld(m, (-5.7, 4.92, -11.2), (-5.7, 4.92, -0.7), 0, (4.3, 2.75, 0), 3, 11)
    schornstein(m, 1.2, -9.4, 7.0, 9.4)
    # Vordach vor dem Eingang zum Hof
    m.box('metall', (-7.5, 2.62, -12.2), (-6.0, 2.72, -6.4), '#e4e4de')
    for z in (-12.1, -6.5):
        m.tube('metall', [(-7.4, -0.1, z), (-7.4, 2.62, z)], 0.045, '#d9dad5', 8)
    tischgruppe(m, -9.4, -4.4, 90, 4, ROT, 335)
    tischgruppe(m, -9.4, -1.2, 90, 4, None, 336)
    aufsteller(m, -7.2, 1.4, -30, (ROT, '#fff6df'), 337)
    abfalleimer(m, -6.6, -5.6)
