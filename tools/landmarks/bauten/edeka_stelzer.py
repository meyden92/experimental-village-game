"""Edeka Stelzer, Hauptstraße 37. Umriss und Höhen: LoD2. Weiße Wände mit braunem Band, gelber Werbemast, Fahnen und Wagenunterstand
nach Straßenfotos vom 11. April 2025 (Mapillary, CC BY-SA, nur angesehen), Module nach dem Luftbild. Die Aufteilung der
Schaufenster ist ergänzt, weil die Fotos die Front nur von weitem zeigen."""
import numpy as np
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, lettering, opening, window
from geschaeft import (abfalleimer, aufsteller, einkaufswagen, fahnenmast, fahrradstaender, klimageraet, pflanzenstand, schaufenster,
                       schild, tischgruppe, tuer)
from markt import attika, dachfelder, flachsolar, plakatrahmen, rampe, rolltor, wagenbox, werbemast
from ort import Ort

IDS = {f'DEBY_LOD2_{n}': t for n, t in {
    21239011: 'Edeka Stelzer', 27372899: 'Edeka Stelzer, Anbau', 107239493: 'Edeka Stelzer, Lager', 105320865: 'Edeka Stelzer, Eingang',
    105320872: 'Edeka Stelzer, Wagen 1', 105320873: 'Edeka Stelzer, Wagen 2', 101752354: 'Edeka Stelzer, Kühlung', 105320888: 'Edeka Stelzer, Wagenunterstand'}.items()}
ORT = Ort((37.4, -38.0), (72.8, -3.3), 1.0)
NUR_NAH = True
KLEIN = {'65', '72', '73', '54', '88'}
WEISS, BRAUN, ROT, GELB, BLAU = '#e4e1d8', '#4b3a33', '#a92c2a', '#f2c81c', '#1f4591'

fenster = window('#4a4d50', (0.5,), ())


def regel(w):
    L = w.laenge
    if w.blick == 'v' and L > 35:
        # Bäckerei links, Eingang im Windfang, rechts die Kassenzone
        return [(rect(0.8, 0.45, 5.6, 2.95), schaufenster(ROT, 4, 2.35, saat=50, art='brot'), 0.14),
                (rect(5.9, 0.04, 7.3, 2.95), schaufenster(ROT, 1, 2.35, saat=51, art='brot', tuer=0), 0.16),
                (rect(18.45, 0.03, 22.85, 2.95), schaufenster(ROT, 4, 2.35, saat=52, tuer=(1, 2)), 0.3),
                (rect(24.2, 0.45, 30.2, 2.95), schaufenster(ROT, 5, 2.35, saat=53, plakate=4), 0.14),
                (rect(30.8, 0.45, 36.8, 2.95), schaufenster(ROT, 5, 2.35, saat=54, plakate=3), 0.14)]
    if w.blick == 'v' and 7 < L < 7.4:
        return [(rect(1.4, 0.95, 5.0, 4.0), rolltor(), 0.25)]
    if w.blick == 'v' and 11 < L < 12:
        return [(opening('rect', 9.2, 0.02, 1.0, 2.15), tuer(BRAUN, False), 0.15)]
    if w.blick == 'r' and L > 20:
        return [(rect(a - 1.2, 2.9, a + 1.2, 3.6), fenster, 0.12) for a in reihe(w, 5.2)]
    if w.blick == 'h' and L > 40:
        return [(opening('rect', a, 0.02, 1.0, 2.15), tuer('#a4a7a5', False), 0.15) for a in (12, 38, 60)]
    if w.blick == 'l' and L > 12:
        return [(rect(a - 0.9, 2.6, a + 0.9, 3.4), fenster, 0.12) for a in (3.0, 7.0)]
    return []


def zier(m, w, loecher):
    if not w.gelaende or not m.visible:
        return
    attika(m, w, BRAUN, 0.3, 0.95)
    s = rect(0, -1.0, w.laenge, 0.35)
    for f in loecher:
        s = s.difference(f)
    m.plate('putz', s, 0, 0.02, '#8b867d', sides=m.full)
    if w.blick == 'v' and w.laenge > 35:
        schild(m, 12.6, 3.75, 21.0, 5.25, GELB, 'EDEKA Stelzer', BLAU, 0.5, 0.22, '#cdbb5a', breite=7.0)
        schild(m, 1.0, 3.35, 7.2, 4.05, BRAUN, 'Bäckerei · Café', '#f0e6d2', 0.5, 0.12, BRAUN, 'DejaVu Serif', 4.4, True)
        # rotes Band über der Verglasung
        for a, b in ((0.7, 7.4), (24.1, 36.9)):
            m.box('lack', (a, 2.98, 0), (b, 3.2, 0.12), ROT)
        for i, a in enumerate((9.2, 10.9, 12.6, 14.3, 38.3)):
            plakatrahmen(m, a, 0.85, 1.25, 1.8, 60 + i, (GELB, ROT, BLAU))
        for a in np.arange(2, 39, 4.6):
            m.box('lack', (a - 0.12, 3.55, 0), (a + 0.12, 3.68, 0.28), '#3a3d3f')
            m.box('schaufenster', (a - 0.1, 3.53, 0.03), (a + 0.1, 3.55, 0.26), '#fff6dc')
    if w.blick == 'v' and 7 < w.laenge < 7.4 or w.blick == 'r' and w.laenge > 20:
        klimageraet(m, 6.2 if w.laenge < 8 else 2.0, 3.0)


def bauen(m: Model):
    bau = laden('edeka-stelzer', ORT)
    bau.waende[:] = [w for w in bau.waende if w.haus[-2:] not in KLEIN]
    bau.daecher[:] = [d for d in bau.daecher if d[0][-2:] not in KLEIN]
    waende_bauen(m, bau, WEISS, regel, zier)
    daecher_bauen(m, bau, lambda *_: dict(farbe='#d6d0c8', mat='boden', traufe=0, ortgang=0, unter='#d6d0c8'))
    flachsolar(m, ORT, dachfelder('edeka-stelzer'), 6.1)
    # Windfang aus Glas vor dem Eingang, Dach auf vier Stützen
    m.box('lack', (2.7, 3.15, 0), (8.6, 3.55, 2.6), ROT, bevel=0.015)
    for x, z in ((2.95, 2.4), (8.35, 2.4)):
        m.tube('metall', [(x, -0.3, z), (x, 3.15, z)], 0.07, '#c9cccb', 12)
    if m.visible:
        for x in (3.3, 8.0):
            m.box('glas', (x - 0.012, 0.1, 0), (x + 0.012, 3.1, 1.6), '#ffffff')
            for z in (0.8, 1.6):
                m.box('metall', (x - 0.03, 0, z - 0.03), (x + 0.03, 3.15, z + 0.03), '#8f9597')
        with m.at((0, 0, 2.605)):
            lettering(m, 'EINGANG', 5.65, 3.26, 0.17, '#f5f1e6', 0.01, mat='schaufenster')
        m.quad('schaufenster', (3.4, 3.14, 0.3), (7.9, 3.14, 0.3), (7.9, 3.14, 2.0), (3.4, 3.14, 2.0), '#f4efdf')
        # Lüfter auf dem Dach
        for x, z in ((-8, -10), (-5, -12), (2, -24), (19, -17), (-28, -20)):
            m.box('metall', (x - 0.7, 5.6, z - 0.5), (x + 0.7, 6.7, z + 0.5), '#b9bdbd', bevel=0.02)
    rampe(m, -31.0, -26.4, -14.5, -12.4, 0.95)
    # Verflüssiger der Kühlung hinter dem Haus
    m.box('metall', (-32.3, -0.6, -38.0), (-26.1, 0.7, -35.8), '#c3c7c5', bevel=0.02)
    # zwei Reihen Wagen vor dem Haus, der Unterstand steht mitten auf dem Parkplatz
    for x, n in ((-3.8, 12), (-2.6, 9), (-1.1, 11), (0.3, 7)):
        einkaufswagen(m, x, 1.9, 0, n, ROT)
    for q in (-4.4, -1.85, 0.95):
        m.tube('metall', [(q, -0.2, 1.2), (q, 0.8, 1.2), (q, 0.8, 5.8), (q, -0.2, 5.8)], 0.03, '#a9adaf', 8)
    wagenbox(m, -4.0, 32.75, 90, 2.3, 4.96, 2, ROT)
    # Sitzplätze der Bäckerei
    for i, (x, z) in enumerate(((-13.4, 1.6), (-11.0, 1.7), (-8.6, 1.6))):
        tischgruppe(m, x, z, 20 * i, 4, ('#e6dcc3', ROT, '#e6dcc3')[i], 20 + i)
    pflanzenstand(m, 10.2, 0.75, 0, 2.2, 21)
    pflanzenstand(m, 12.8, 0.75, 0, 2.2, 22, 'obst')
    abfalleimer(m, 9.0, 1.9)
    aufsteller(m, 2.2, 3.4, 10, (ROT, '#f7f0dc'), 24)
    fahrradstaender(m, 17.0, 1.0, 0, 7)
    # gelber Mast und Fahnen an der Einfahrt zur Hauptstraße
    werbemast(m, *MAST, 35, 3.0, 1.6, 7.2, GELB, (('EDEKA', BLAU, 0.55, 6.4), ('Stelzer', BLAU, 0.62, 5.3), ('>', BLAU, 0, 4.2), ('Parkplatz', BLAU, 0.28, 3.4), ('Mo – Sa 7 – 20 Uhr', '#3a3528', 0.17, 2.5)), 0.08)
    for i, f in enumerate(((GELB, GELB, GELB), ('#26282a', '#26282a', GELB), ('#8fc4dc', '#8fc4dc', '#f0f0ea'))):
        fahnenmast(m, MAST[0] - 3.2 - 2.3 * i, MAST[1] + 0.4 * i, f, 30 + i, 7.6, neigung=(0.04, -0.03, 0.05)[i])
    # rote Tafel der Sparkasse an der Zufahrt, nach Straßenfotos von 2025
    werbemast(m, MAST[0] + 3.4, MAST[1], 90, 1.0, 0.25, 2.6, '#d8232a', (('Sparkasse', '#ffffff', 0.16, 2.05), ('Geldautomat', '#ffffff', 0.1, 1.6)))


MAST = ORT.lokal(23.5, 14.5)
