"""Fußboden Vollmeier, Neuburger Straße 39. Umriss und Dach: LoD2, Dachfarbe und Glasdächer nach dem Luftbild. 
Dunkelrote Fassade und graue Kübel nach Straßenfotos von 2025, Fenster und Schilder sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening
from kleinladen import *
from ort import Ort

IDS = {'DEBY_LOD2_3961938': 'Fußboden Vollmeier'}
ORT = Ort((-810.0, -754.71), (-804.06, -760.77), 0.78)
NUR_NAH = True
WAND, BLAU = '#7f3b34', '#24507a'


def regel(w):
    L = w.laenge
    if not w.gelaende or L < 4:
        return []
    if w.blick == 'r' and w.oben < 5 and L > 15:        # Ausstellung an der Straße
        return [(rect(x, 0.35, x + 4.3, 2.75), schaufenster('#3f4346', 3, saat=381 + i, art='mode', plakate=i % 2, tuer=1 if i == 1 else None), 0.16) for i, x in enumerate((0.8, 5.7, 10.6, 15.5))]
    hoch = (0.95, 3.7) if w.oben > 6 else (0.95,)
    r = [(opening('rect', x, y, 1.2, 1.4), gardine, 0.15) for x in reihe(w, 3.1) for y in hoch]
    return r + ([(opening('rect', x, 7.6, 1.1, 1.3), gardine, 0.15) for x in (6.4, 9.6)] if w.blick == 'v' and w.oben > 10 else [])


def zier(m, w, loecher):
    if not sockel(m, w, loecher, '#8c877d', '#f6f2e8'):
        return
    if w.blick == 'r' and w.oben < 5 and w.laenge > 15:
        schild(m, 1.2, 3.1, 12.6, 3.95, BLAU, 'Fußboden Vollmeier', '#ffffff', 0.54, 0.12, '#1a3a58', breite=6.6)
        schild(m, 13.4, 3.1, 19.6, 3.95, '#f5f4ef', 'Parkett   Teppich   Estrich', BLAU, 0.32, 0.12, breite=5.2)


def bauen(m: Model):
    bau = laden('vollmeier', ORT)
    waende_bauen(m, bau, lambda w: WAND, regel, zier)
    daecher_bauen(m, bau, lambda haus, P, neigung: dict(farbe='#8b8a86', mat='boden', traufe=0.12, ortgang=0.05, unter='#8b8a86') if neigung < 4 else ziegeldach('#5d5a58', rinne='#7d8082'))
    schornstein(m, 2.6, -8.0, 10.2, 12.8)
    aufsteller(m, 12.6, -21.0, 90, (BLAU, '#f5f4ef'), 386)
    abfalleimer(m, 11.6, -20.0)
    for i, z in enumerate((-14.6, -25.4, -33.2)):
        kuebel(m, 12.1, z, 90, 391 + i)
    mastschild(m, 14.0, -12.6, 90, 2.0, 1.2, 2.8, BLAU, (('VOLLMEIER', 0.26), ('Fußböden', 0.18)), '#ffffff')
