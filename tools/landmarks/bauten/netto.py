"""Netto, Am Kreuzweg 2. Umriss und Höhen: LoD2, Dach, Eingang an der Südostecke, Laderampe und Wagenunterstand nach dem Luftbild.
Von der Front gibt es kein freies Foto: Fenster, Schilder und Farben folgen dem üblichen Bau dieser Läden."""
import numpy as np
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening, window
from geschaeft import abfalleimer, aufsteller, fahrradstaender, klimageraet, pflanzenstand, schaufenster, schild, tuer
from markt import attika, plakatrahmen, rampe, rolltor, wagenbox, werbemast
from ort import Ort

IDS = {'DEBY_LOD2_107933093': 'Netto', 'DEBY_LOD2_107933094': 'Netto, Lager', 'DEBY_LOD2_105319952': 'Netto, Wagenunterstand'}
ORT = Ort((-1398.8, -1284.9), (-1425.9, -1332.8), 0.95)
NUR_NAH = True
WEISS, GELB, ROT, DUNKEL = '#e6e3da', '#f4cf1f', '#c9282d', '#26272a'

fenster = window('#5a5e61', (0.5,), ())


def regel(w):
    L, h = w.laenge, w.haus[-2:]
    if h == '93' and w.blick == 'v' and w.gelaende:
        if L < 20:              # Südecke mit dem Eingang
            return [(rect(0.7, 0.03, 4.5, 2.7), schaufenster('#c9cbc9', 4, 2.2, saat=90, tuer=(1, 2)), 0.28),
                    (rect(5.4, 0.45, 10.8, 2.7), schaufenster('#c9cbc9', 5, saat=91, plakate=3, farben=(ROT, GELB)), 0.14),
                    (rect(11.4, 0.45, 16.8, 2.7), schaufenster('#c9cbc9', 5, saat=92, plakate=3, farben=(ROT, GELB)), 0.14)]
        return [(rect(a - 1.4, 2.0, a + 1.4, 2.65), fenster, 0.12) for a in reihe(w, 5.3)]
    if h == '93' and w.blick == 'l' and L > 25:
        return [(rect(L - 5.6, 0.45, L - 0.8, 2.7), schaufenster('#c9cbc9', 4, saat=93, plakate=2, farben=(ROT, GELB)), 0.14)] + \
               [(rect(a - 1.3, 2.0, a + 1.3, 2.65), fenster, 0.12) for a in (3.5, 9.0, 14.5)]
    if h == '94' and w.blick == 'v' and L > 4:
        return [(rect(0.9, 0.95, 3.9, 2.85), rolltor(), 0.2)]
    if w.gelaende and w.blick == 'h' and L > 20:
        return [(opening('rect', a, 0.02, 1.0, 2.1), tuer('#8b8f8e', False), 0.15) for a in (11, 36)]
    return []


def zier(m, w, loecher):
    if not m.visible:
        return
    if not w.gelaende:
        if w.oben > 4.5:
            attika(m, w, '#d5d2c9', 0.2, 0.3)
        return
    s = rect(0, -1.0, w.laenge, 0.35)
    for f in loecher:
        s = s.difference(f)
    m.plate('putz', s, 0, 0.02, '#85827b', sides=m.full)
    attika(m, w, '#d5d2c9', 0.2, 0.6)
    vorn = w.haus[-2:] == '93' and (w.blick == 'v' or w.blick == 'l' and w.laenge > 25)
    if not vorn:
        return
    m.box('lack', (0, w.oben - 0.6, 0.05), (w.laenge, w.oben - 0.46, 0.075), ROT)
    m.box('lack', (0, w.oben - 0.46, 0.05), (w.laenge, w.oben - 0.1, 0.075), GELB)
    if w.blick == 'v' and w.laenge < 20:
        schild(m, 0.6, 2.95, 8.8, 4.2, GELB, 'Netto Marken-Discount', DUNKEL, 0.42, 0.3, '#b9a53f', breite=7.4)
    if w.blick == 'l':
        schild(m, w.laenge - 8.4, 2.95, w.laenge - 0.6, 4.2, GELB, 'Netto Marken-Discount', DUNKEL, 0.42, 0.3, '#b9a53f', breite=7.0)
        for i, a in enumerate((17.4, 19.2)):
            plakatrahmen(m, a, 0.8, 1.25, 1.8, 95 + i, (ROT, GELB))
    if w.blick == 'v' and w.laenge > 20:
        for i, a in enumerate((1.4, 3.2, 21.0, 22.8)):
            plakatrahmen(m, a, 0.8, 1.25, 1.1, 98 + i, (ROT, GELB))


def bauen(m: Model):
    bau = laden('netto', ORT)
    bau.waende[:] = [w for w in bau.waende if w.haus[-2:] != '52']
    bau.daecher[:] = [d for d in bau.daecher if d[0][-2:] != '52']
    waende_bauen(m, bau, WEISS, regel, zier)
    daecher_bauen(m, bau, lambda *_: dict(farbe='#dad7cf', mat='boden', traufe=0, ortgang=0, unter='#dad7cf'))
    if m.visible:
        for x, z in ((17.0, -17.5), (2.0, -22.0), (-9.0, -14.0)):
            m.box('metall', (x - 0.6, 5.0, z - 0.6), (x + 0.6, 6.5, z + 0.6), '#a9adad', bevel=0.02)
    # Vordach über der Ecke mit dem Eingang
    m.box('lack', (-28.6, 2.82, -4.0), (-22.4, 2.94, 2.0), ROT)
    m.tube('metall', [(-28.2, -0.3, 1.6), (-28.2, 2.82, 1.6)], 0.07, '#c9cccb', 12)
    if m.visible:
        m.quad('schaufenster', (-27.0, 2.815, 0.3), (-23.0, 2.815, 0.3), (-23.0, 2.815, 1.4), (-27.0, 2.815, 1.4), '#f4efdf')
    rampe(m, 28.0, 32.4, -8.6, -6.4, 0.95)
    wagenbox(m, -8.5, 15.9, 180, 2.8, 5.0, 2, ROT, giebel=False)
    fahrradstaender(m, -8.2, 1.0, 0, 6)
    pflanzenstand(m, -20.4, 0.75, 0, 2.2, 28)
    pflanzenstand(m, -17.8, 0.75, 0, 2.2, 29, 'obst')
    abfalleimer(m, -22.0, 0.7)
    aufsteller(m, -21.4, 2.6, -14, (ROT, '#f7f0dc'), 29)
    werbemast(m, *ORT.lokal(-1385.5, -1262.5), 30, 2.6, 2.6, 6.4, GELB, (('Netto', DUNKEL, 0.66, 5.3), ('Marken-Discount', DUNKEL, 0.2, 4.6), ('>', ROT, 0, 3.8), ('Mo – Sa 7 – 20 Uhr', DUNKEL, 0.16, 3.0)))
