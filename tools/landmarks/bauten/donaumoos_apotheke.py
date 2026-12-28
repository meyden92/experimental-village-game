"""Donaumoos-Apotheke, Ingolstädter Straße 12. Umriss, Dach und Vorbau: LoD2, Dachfarbe und Module nach dem Luftbild. Fassade und Schild sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening
from kleinladen import *
from ort import Ort

from teile import solarfeld

IDS = {'DEBY_LOD2_3962157': 'Donaumoos-Apotheke', 'DEBY_LOD2_105320901': 'Donaumoos-Apotheke, Eingang'}
ORT = Ort((-190.45, -541.94), (-192.19, -538.9), 0.94)
NUR_NAH = True
WAND, ROT = '#ede6d6', '#c3262c'


def regel(w):
    L = w.laenge
    if w.haus.endswith('0901'):
        return []
    if w.blick == 'v' and L > 8:
        if w.unten > 2:
            return [(opening('rect', x, 4.3, 1.2, 1.35), gardine, 0.15) for x in (1.6, 4.4, 7.2)]
        return [(rect(0.3, 0.04, 3.3, 2.3), schaufenster('#c9cbc9', 2, saat=362, plakate=1, tuer=1, farben=(ROT, '#7fae4a')), 0.12), (rect(6.5, 0.4, 8.1, 2.3), schaufenster('#c9cbc9', 1, saat=363), 0.12)]
    if not w.gelaende or L < 4:
        return []
    return [(opening('rect', x, y, 1.2, 1.35), gardine, 0.15) for x in reihe(w, 3.1) for y in (0.9, 3.9)]


def zier(m, w, loecher):
    if w.haus.endswith('0901') or not sockel(m, w, loecher, '#938a7b', '#f7f2e6', 0.3):
        return


def bauen(m: Model):
    bau = laden('donaumoos-apotheke', ORT)
    waende_bauen(m, bau, lambda w: WAND, regel, zier)

    def stil(haus, P, neigung):
        if haus.endswith('0901') or P[:, 1].max() < 4:
            return dict(farbe='#6d7377', mat='trapez', traufe=0.12, ortgang=0.05, unter='#d9d6cc')
        return ziegeldach('#a9583a')

    daecher_bauen(m, bau, stil)
    # Module auf der Südwestseite
    solarfeld(m, (0.9, 6.96, -14.71), (-1.35, 6.96, -4.06), 0, (4.1, 2.8, 0.88), 3, 9)
    schornstein(m, 5.0, -8.6, 8.8, 11.2)
    # Schild an der Wand über dem Vorbau, mit rotem Ausleger zur Straße
    with m.at((2.4, 0, -1.42), -12):
        schild(m, -3.4, 3.62, 3.4, 4.2, '#f5f4ef', 'Donaumoos-Apotheke', ROT, 0.48, 0.12, breite=5.4)
    aufsteller(m, -1.4, 2.2, 10, (ROT, '#f5f4ef'), 365)
    pflanzenstand(m, 6.0, 0.8, 0, 1.2, 366)
    fahrradstaender(m, -3.4, 0.6, 90, 3)
