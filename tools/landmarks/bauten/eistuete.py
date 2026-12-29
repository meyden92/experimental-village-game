"""Eisdiele Eistüte, Augsburger Straße 120 in Grasheim. Umriss und Dach: LoD2, Dachfarben und Tische im Hof nach dem Luftbild.
Fassade, Schilder, Markise und die große Eistüte sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening
from kleinladen import *
from ort import Ort

IDS = {'DEBY_LOD2_3883818': 'Eistüte', 'DEBY_LOD2_3883870': 'Eistüte, Stadel'}
ORT = Ort((-2313.08, 457.75), (-2303.74, 454.07), 1.44)
NUR_NAH = True
WAND, ROSA, BRAUN = '#eee3cc', '#c9486a', '#6b4a34'


def regel(w):
    L, h = w.laenge, w.haus[-4:]
    if not w.gelaende or L < 3:
        return []
    if h == '3870':
        return [(opening('rect', x, y, 1.0, 1.2), gardine, 0.15) for x in reihe(w, 3.0) for y in (1.0, 4.0) if w.blick == 'r' or (w.blick == 'l' and y < 2)]
    if w.blick == 'r' and L > 10:
        return [(rect(0.8, 0.5, 4.2, 2.45), schaufenster('#f0efea', 3, 1.95, saat=341, art='gast'), 0.16), (rect(5.0, 0.04, 9.6, 2.45), schaufenster('#f0efea', 4, 1.95, saat=342, art='theke', tuer=1), 0.18)]
    if w.blick == 'r' and L > 6:
        return [(rect(0.9, 0.9, 3.7, 2.4), schaufenster('#f0efea', 2, saat=343, art='theke'), 0.16), (opening('rect', 5.2, 0.03, 1.1, 2.25), tuer(BRAUN), 0.2)]
    if w.blick in 'vh' and L > 9:
        return [(opening('rect', x, y, 1.15, 1.35), gardine, 0.15) for x, y in ((2.0, 1.0), (5.0, 1.0), (8.0, 1.0), (3.5, 4.4), (6.5, 4.4))]
    return [(opening('rect', x, 1.0, 1.15, 1.35), gardine, 0.15) for x in reihe(w, 3.2)]


def zier(m, w, loecher):
    if not sockel(m, w, loecher, '#a3957c', '#f8f1e0') or w.haus.endswith('3870'):
        return
    if w.blick == 'r' and w.laenge > 10:
        markise(m, 0.6, 9.8, 3.05, 2.2, ROSA, '#f8f1e6')
        schild(m, 3.0, 3.35, 8.2, 4.05, '#f8f1e6', 'Eistüte', ROSA, 0.6, 0.1, '#b89f8a', 'DejaVu Serif', 2.6, True)
    if w.blick == 'v' and w.laenge > 9:
        schild(m, 2.6, 3.0, 7.4, 3.75, '#f8f1e6', 'Eistüte', ROSA, 0.6, 0.1, '#b89f8a', 'DejaVu Serif', 2.6, True)


def bauen(m: Model):
    bau = laden('eistuete', ORT)
    waende_bauen(m, bau, lambda w: '#d8ccb2' if w.haus.endswith('3870') else WAND, regel, zier)
    daecher_bauen(m, bau, lambda haus, P, neigung: ziegeldach('#b0663f' if haus.endswith('3870') else '#8b7a6c'))
    schornstein(m, 1.4, -6.2, 7.6, 9.9)
    for i, (x, z, c) in enumerate(((8.2, -11.2, None), (8.4, -14.6, None), (13.2, -14.4, '#f8f1e6'), (13.6, -18.2, ROSA), (17.4, -17.0, '#f8f1e6'), (17.6, -21.4, ROSA), (18.2, -10.8, '#b5402c'))):
        tischgruppe(m, x, z, 90 + 7 * (i % 3 - 1), 4, c, 345 + i)
    eistuete(m, 11.6, 1.6)
    aufsteller(m, 9.9, 0.4, 25, (ROSA, '#f8f1e6'), 352)
    pflanzenstand(m, 6.3, -18.6, 90, 1.4, 353)
    abfalleimer(m, 5.6, -17.2)
    fahrradstaender(m, 10.6, -5.4, 90, 6)
