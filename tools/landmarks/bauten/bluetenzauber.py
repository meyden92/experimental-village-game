"""Irene's Blütenzauber, Hauptstraße 33: Blumenladen mit offenem Pflasterhof. Umriss und Dach: LoD2, Dachfarben nach dem Luftbild,
Laden und Hof nach Straßenfotos von 2025. Fassade, Fenster und Schilder sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening
from kleinladen import *
from ort import Ort

IDS = {'DEBY_LOD2_3961740': "Irene's Blütenzauber", 'DEBY_LOD2_8606533': "Irene's Blütenzauber, Anbau"}
ORT = Ort((-15.54, -33.78), (-3.13, -21.43), 0.91)
NUR_NAH = True
WAND, GRUEN, ROSA = '#ece4d2', '#4d6b3c', '#a83a63'


def regel(w):
    L = w.laenge
    if not w.gelaende or L < 4:
        return []
    if w.haus.endswith('6533'):
        return [(rect(0.5, 0.04, L - 0.5, 2.6), schaufenster('#e6e6e1', 4, 2.1, saat=421, art='regal', tuer=1, plakate=1, farben=(ROSA, GRUEN)), 0.14)] if w.blick in 'vr' else []
    r = [(opening('rect', x, 4.0, 1.15, 1.4), gardine, 0.15) for x in reihe(w, 2.9)]
    if w.blick == 'v':
        return r + [(rect(10.6, 0.5, 13.4, 2.6), schaufenster('#e6e6e1', 2, 2.1, saat=422, plakate=1, farben=(ROSA, GRUEN)), 0.16), (rect(14.0, 0.04, 16.8, 2.6), schaufenster('#e6e6e1', 2, 2.1, saat=423, tuer=0), 0.18),
                    (opening('rect', 8.4, 0.03, 1.2, 2.3), tuer('#6a4a38'), 0.2)] + [(opening('rect', x, 1.0, 1.15, 1.4), gardine, 0.15) for x in (1.8, 4.8)]
    return r + [(opening('rect', x, 1.0, 1.15, 1.4), gardine, 0.15) for x in reihe(w, 2.9)]


def zier(m, w, loecher):
    if not sockel(m, w, loecher, '#938a7b', '#f7f2e6'):
        return
    if w.blick == 'v' and w.laenge > 15:
        schild(m, 10.4, 2.85, 17.0, 3.5, '#f7f3e8', "Irene's Blütenzauber", ROSA, 0.5, 0.1, '#b9ad97', 'DejaVu Serif', 5.0, True)


def bauen(m: Model):
    bau = laden('bluetenzauber', ORT)
    waende_bauen(m, bau, lambda w: '#f1eee4' if w.haus.endswith('6533') else WAND, regel, zier)

    def stil(haus, P, neigung):
        if haus.endswith('6533') or neigung < 5:
            return dict(farbe='#dcdad2', mat='trapez', traufe=0.25, ortgang=0.1, unter='#d9d6cc')
        return ziegeldach('#96503a')

    daecher_bauen(m, bau, stil)
    schornstein(m, -1.4, -5.6, 10.8, 13.2)
    # Töpfe, Stauden und Kisten vor den Fenstern
    for i, (x, z, l, a) in enumerate(((3.1, 0.8, 2.0, 'blumen'), (3.4, 2.4, 2.2, 'blumen'), (6.6, 2.5, 2.0, 'blumen'), (-3.0, 0.7, 1.6, 'blumen'))):
        pflanzenstand(m, x, z, 0, l, 425 + i, a)
    kuebel(m, 0.9, 1.0, 0, 431, 1.1)
    aufsteller(m, 8.2, 3.4, -10, (GRUEN, '#f7f3e8'), 433)
