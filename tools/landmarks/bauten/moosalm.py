"""Gasthaus Moosalm, Neuburger Straße 5. Umriss und Dächer: LoD2. Straßengiebel, Balkon und Schilder nach Straßenfotos vom
11. April 2025 (Mapillary, CC BY-SA, nur angesehen), Dachfenster nach dem Luftbild. Saal und Rückseite sind ergänzt."""
import numpy as np
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening, sill, window
from geschaeft import aufsteller, flaeche, mastschild, pflanzenstand, schaufenster, schild, tischgruppe, tuer, vordach
from ort import Ort

IDS = {'DEBY_LOD2_3961910': 'Gasthaus Moosalm'}
ORT = Ort((-433.9, -405.7), (-441.1, -413.1), 0.55)
NUR_NAH = True
ORANGE, SAAL, HOLZ = '#d08a5e', '#cfc8ba', '#4b3a2f'

fenster = window('#f0efeb', (0.5,), (), leben='gardine')


def regel(w):
    L = w.laenge
    if w.blick == 'v' and L > 9:
        return [(opening('rect', 3.4, 4.2, 1.15, 1.45), fenster, 0.15), (opening('rect', 7.0, 4.2, 1.15, 1.45), fenster, 0.15),
                (rect(0.9, 0.75, 3.9, 2.6), schaufenster('#3b2c24', 3, 2.05, saat=61, art='gast'), 0.14), (opening('rect', 5.15, 0.02, 1.2, 2.3), tuer(HOLZ), 0.35), (rect(6.4, 0.75, 9.4, 2.6), schaufenster('#3b2c24', 3, 2.05, saat=62, art='gast'), 0.14)]
    if w.blick == 'l' and 12 < L < 13:
        return [(opening('rect', a, 3.35, 1.3, 2.1), fenster, 0.14) for a in (2.4, 5.4, 9.2)] + \
               [(rect(1.45, 0.9, 2.95, 2.3), schaufenster('#3b2c24', 2, saat=63, art='gast'), 0.14), (opening('rect', 5.4, 0.02, 1.1, 2.2), tuer(HOLZ), 0.16), (rect(8.05, 0.9, 9.55, 2.3), schaufenster('#3b2c24', 2, saat=64, art='gast'), 0.14)]
    if w.gelaende and L > 5:
        return [(opening('rect', a, 1.5, 1.7, 1.3), fenster, 0.14) for a in reihe(w, 4.6)]
    return []


def zier(m, w, loecher):
    if not m.visible or not w.gelaende:
        return
    for f in loecher:
        if f.bounds[1] > 0.4:
            sill(m, f, '#d8d5cc', out=0.06)
    s = rect(0, -1.0, w.laenge, 0.35)
    for f in loecher:
        s = s.difference(f)
    m.plate('putz', s, 0, 0.02, '#8a7566', sides=m.full)
    if w.blick == 'v' and w.laenge > 9:
        vordach(m, 0.2, 10.1, 2.78, 0.9, 0.12, '#4b3a2f', '#3a2d25')
        schild(m, 6.0, 3.02, 9.9, 3.72, '#1f2226', 'MOOSALM', '#f1ede0', 0.52, 0.12, '#2a2c2f', 'DejaVu Serif', 2.9)
        if m.full:            # Laterne neben der Tür
            for x in (4.35, 5.95):
                m.box('lack', (x - 0.07, 1.85, 0.05), (x + 0.07, 2.12, 0.2), '#26282a')
                flaeche(m, 'schaufenster', x - 0.05, 1.88, x + 0.05, 2.08, 0.204, '#ffdf9e')
    if w.blick == 'l' and 12 < w.laenge < 13:
        L = w.laenge
        band = rect(0, 3.1, L, 6.6).intersection(w.umriss)
        for f in loecher:
            band = band.difference(f)
        m.plate('holz', band, 0, 0.03, HOLZ, sides=m.full)
        m.box('holz', (0.1, 2.9, 0), (L - 0.1, 3.08, 1.3), '#8f7a5e')
        m.box('holz', (0.1, 3.98, 1.22), (L - 0.1, 4.06, 1.34), '#b9a47f')
        for q in np.arange(0.12, L - 0.2, 0.15 if m.full else 0.6):
            m.box('holz', (q, 3.14, 1.26), (q + (0.13 if m.full else 0.58), 3.98, 1.285), '#c2ad88')
        for q in (0.2, L / 2, L - 0.3):
            m.box('holz', (q, 0, 1.14), (q + 0.14, 2.9, 1.28), '#8f7a5e')


def bauen(m: Model):
    bau = laden('moosalm', ORT)
    waende_bauen(m, bau, lambda w: ORANGE if abs(np.mean([w.p0[1], w.p1[1]])) < 7 else SAAL, regel, zier)

    def stil(haus, P, neigung):
        if max(p[1] for p in P) > 8:
            return dict(farbe='#5f4d44', mat='pfanne', traufe=0.5, ortgang=0.6, rinne='#6b5b50', unter='#6a5242', grat=True)
        rechts = np.mean([p[0] for p in P]) > -2
        return dict(farbe='#7d7a74' if rechts else '#7a655a', mat='trapez', traufe=0.25, ortgang=0.2, rinne='#7d8285', unter='#a49c90')

    daecher_bauen(m, bau, stil)
    if m.visible:                       # drei Dachfenster
        n = np.array((-2.7, 5.2, 0)) / np.hypot(2.7, 5.2)
        for i in range(3):
            z = -2.6 - i * 0.75
            with m.at((-2.8, 7.86, z), axes=((0, 0, 1), (5.2, 2.7, 0), tuple(n))):
                m.box('metall', (-0.3, -0.5, 0.02), (0.3, 0.5, 0.14), '#8d9092', skip='z-')
                m.box('glas', (-0.24, -0.44, 0.14), (0.24, 0.44, 0.15), '#ffffff', skip='z-')
    # blaue Tafel am Pflanzstreifen zur Einfahrt, lesbar aus beiden Fahrtrichtungen
    mastschild(m, -11.4, 3.7, 90, 2.3, 1.15, 2.75, '#27408c', (('MOOSALM', 0.23), ('GASTHAUS', 0.12), ('gutbürgerliche Küche', 0.075), ('gepflegter Biergarten', 0.075)), familie='DejaVu Serif')
    # Biergarten an der Seite unter dem Balkon
    for i, z in enumerate((-3.2, -6.3, -9.4)):
        tischgruppe(m, -8.0, z, 12 * i, 4, '#e3d9b8' if i != 1 else None, 5 + i)
    pflanzenstand(m, 4.6, 0.75, 0, 1.2, 14)
    aufsteller(m, 1.6, 2.2, -12, ('#27408c', '#f1ede0'), 15)
