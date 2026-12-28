"""Metzgerei Prüfer, Augsburger Straße 45. Umriss und Dach: LoD2, Dachfarben nach dem Luftbild. Fassade, Tore und Schilder sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening
from kleinladen import *
from ort import Ort

from markt import rolltor

IDS = {'DEBY_LOD2_3921576': 'Metzgerei Prüfer'}
ORT = Ort((-1205.09, 24.32), (-1221.19, 32.16), 1.05)
NUR_NAH = True
WAND, ROT = '#ede5d3', '#9c2420'


def regel(w):
    L = w.laenge
    if not w.gelaende:
        return []
    if w.blick == 'v':
        r = [(opening('rect', x, 4.4, 1.2, 1.4), gardine, 0.15) for x in reihe(w, 2.95)]
        return r + [(rect(0.8, 0.5, 5.6, 2.75), schaufenster('#c9cbc9', 3, 2.25, saat=371, art='theke', plakate=1), 0.16), (rect(6.2, 0.04, 8.0, 2.75), schaufenster('#c9cbc9', 1, 2.25, saat=372, art='theke', tuer=0), 0.2),
                    (rect(8.6, 0.5, 12.2, 2.75), schaufenster('#c9cbc9', 2, 2.25, saat=373, art='theke'), 0.16), (opening('rect', 14.0, 1.0, 1.2, 1.4), gardine, 0.15), (opening('rect', 16.4, 0.03, 1.2, 2.3), tuer('#6a4a38'), 0.2)]
    if w.blick == 'l':          # von hinten nach vorn: Betrieb, vorn das Wohnhaus
        return [(rect(3.0, 0.04, 6.4, 3.3), rolltor(), 0.15), (rect(9.0, 0.04, 12.4, 3.3), rolltor(), 0.15)] + [(opening('rect', x, 1.8, 1.4, 0.9), gewerbe, 0.12) for x in (15.5, 18.5)] + \
            [(opening('rect', x, y, 1.2, 1.4), gardine, 0.15) for x in (23.6, 27.4) for y in (1.0, 4.4)]
    return [(opening('rect', x, 1.8, 1.4, 0.9), gewerbe, 0.12) for x in reihe(w, 3.8)]


def zier(m, w, loecher):
    if not sockel(m, w, loecher, '#938a7b'):
        return
    if w.blick == 'v':
        vordach(m, 0.5, 12.5, 2.95, 1.2, 0.16, '#ddd8cc', ROT)
        schild(m, 1.0, 3.12, 9.8, 3.85, '#f6f0e0', 'Metzgerei Prüfer', ROT, 0.52, 0.1, '#b0a48c', 'DejaVu Serif', 5.6)
    if w.blick == 'l':
        klimageraet(m, 14.0, 2.9)


def bauen(m: Model):
    bau = laden('pruefer', ORT)
    waende_bauen(m, bau, lambda w: WAND, regel, zier)
    daecher_bauen(m, bau, lambda haus, P, neigung: ziegeldach('#4d4a4a', rinne='#6d7072') if P[:, 2].max() > -4 or P[:, 1].max() > 9 else dict(farbe='#a9583a', mat='trapez', traufe=0.3, ortgang=0.2, unter='#b9ab98', rinne='#7d8082'))
    schornstein(m, 5.2, -6.0, 9.0, 11.0)
    aufsteller(m, -0.6, 2.4, 10, (ROT, '#f6f0e0'), 375)
    pflanzenstand(m, 4.6, 0.8, 0, 1.2, 376)
    abfalleimer(m, -0.4, 0.7)
    mastschild(m, -10.6, 5.6, 40, 2.1, 1.3, 2.9, '#f6f0e0', (('PRÜFER', 0.26), ('Metzgerei', 0.18)), ROT, '#6a4a38', 'DejaVu Serif')
