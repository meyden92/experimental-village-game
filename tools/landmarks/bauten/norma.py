"""Norma, Augsburger Straße 13. Umriss und Dach: LoD2, Dachfarben, Flachdachstreifen, Wagenunterstand und Ladehof nach dem Luftbild.
Von der Front gibt es kein freies Foto: Fenster, Schilder und Farben folgen dem üblichen Bau dieser Läden."""
import numpy as np
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening, window
from geschaeft import abfalleimer, aufsteller, fahrradstaender, klimageraet, pflanzenstand, schaufenster, schild, tuer
from markt import attika, plakatrahmen, rampe, rolltor, wagenbox, werbemast
from ort import Ort

IDS = {'DEBY_LOD2_3961809': 'Norma', 'DEBY_LOD2_108334698': 'Norma, Wagenunterstand', 'DEBY_LOD2_105320144': 'Norma, Nebenbau'}
ORT = Ort((-554.8, -211.6), (-588.6, -191.5), 0.7)
NUR_NAH = True
WEISS, ROT, ORANGE = '#e5e2d9', '#c3262c', '#ee8a1d'

fenster = window('#5a5e61', (0.5,), ())


def regel(w):
    L, h = w.laenge, w.haus[-2:]
    if h == '98':
        return []
    if h == '44':
        return [(opening('rect', L / 2, 0.02, 1.0, 2.0), tuer('#8b8f8e', False), 0.14)] if w.blick == 'v' and L > 4 else []
    if w.blick == 'v' and L > 35:
        r = [(rect(a, 0.5, a + 4.6, 2.85), schaufenster('#c9cbc9', 4, saat=70 + i, plakate=2, farben=(ROT, ORANGE)), 0.14) for i, a in enumerate((8.0, 13.4, 18.8, 24.2))]
        return r + [(rect(29.4, 0.03, 33.0, 2.85), schaufenster(ROT, 4, 2.3, saat=75, tuer=(1, 2)), 0.28)]
    if w.blick == 'v' and 9 < L < 10:
        return [(rect(3.2, 0.95, 6.4, 3.4), rolltor(), 0.25), (opening('rect', 8.4, 0.02, 1.0, 2.1), tuer('#8b8f8e', False), 0.15)]
    if w.blick == 'r' and L > 20:
        return [(rect(a - 1.3, 2.3, a + 1.3, 3.1), fenster, 0.12) for a in reihe(w, 5.6)]
    if w.blick == 'h' and L > 20:
        return [(opening('rect', a, 0.02, 1.0, 2.1), tuer('#8b8f8e', False), 0.15) for a in (9, 33)]
    return []


def zier(m, w, loecher):
    if not w.gelaende or not m.visible:
        return
    s = rect(0, -1.0, w.laenge, 0.35)
    for f in loecher:
        s = s.difference(f)
    m.plate('putz', s, 0, 0.02, '#8d8a82', sides=m.full)
    if w.haus[-2:] != '09':
        return
    if w.blick == 'v' and w.laenge > 35:
        attika(m, w, '#d9d6cd', 0.25, 0.75)
        m.box('lack', (0, w.oben - 0.62, 0.05), (w.laenge, w.oben - 0.42, 0.075), ROT)
        schild(m, 27.6, 2.98, 34.8, 4.45, '#f4f1e8', 'NORMA', ROT, 0.56, 0.3, '#c9c6bd', breite=5.2)
        for i, a in enumerate((1.6, 3.4, 5.2, 6.9)):
            plakatrahmen(m, a, 0.8, 1.25, 1.8, 80 + i, (ROT, ORANGE))
        for a in np.arange(2.2, 39, 5.4):
            m.box('schaufenster', (a - 0.3, 2.96, 0.02), (a + 0.3, 3.02, 0.14), '#fff6dc')
    if w.blick == 'v' and 9 < w.laenge < 10:
        klimageraet(m, 1.4, 2.4)


def bauen(m: Model):
    bau = laden('norma', ORT)
    bau.waende[:] = [w for w in bau.waende if w.haus[-2:] != '98']
    bau.daecher[:] = [d for d in bau.daecher if d[0][-2:] != '98']
    waende_bauen(m, bau, WEISS, regel, zier)

    def stil(haus, P, neigung):
        if neigung < 5:
            return dict(farbe='#dcd8d0', mat='boden', traufe=0, ortgang=0, unter='#dcd8d0')
        vorn = np.mean([p[2] for p in P]) > -18.6
        return dict(farbe='#83503f' if vorn else '#b5704d', mat='pfanne', traufe=0.5, ortgang=0.45, t=0.18, rinne='#6f5a50', unter='#b9ab98', grat=True)

    daecher_bauen(m, bau, stil)
    m.box('metall', (-24.6, 5.4, -10.6), (-23.9, 7.0, -9.9), '#a9adad')
    # Vordach über dem Eingang
    m.box('lack', (9.0, 2.95 - 0.02, 0), (14.4, 3.05, 1.5), ROT)
    if m.visible:
        m.quad('schaufenster', (9.6, 2.925, 0.3), (13.4, 2.925, 0.3), (13.4, 2.925, 1.1), (9.6, 2.925, 1.1), '#f4efdf')
    rampe(m, -27.0, -22.4, -7.0, -4.9, 0.95)
    wagenbox(m, 17.0, 1.3, 90, 2.3, 5.4, 2, ROT, giebel=False)
    fahrradstaender(m, 6.4, 1.0, 0, 6)
    pflanzenstand(m, 1.4, 0.75, 0, 2.2, 26)
    abfalleimer(m, 8.4, 0.7)
    aufsteller(m, 8.6, 2.4, -14, (ROT, '#f7f0dc'), 27)
    werbemast(m, *ORT.lokal(-600.5, -243.5), -20, 2.4, 2.6, 6.2, '#f4f1e8', (('NORMA', ROT, 0.62, 5.2), ('>', ORANGE, 0, 4.1), ('Mo – Sa 7 – 20 Uhr', '#3a3528', 0.16, 3.2)))
