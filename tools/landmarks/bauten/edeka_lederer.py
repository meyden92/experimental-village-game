"""Lebensmittelmarkt mit Bäckerei und Metzgerei an der Neuburger Straße 44. Umriss und Dach: LoD2, Vorderseite nach Straßenfotos vom
11. April 2025 (Mapillary, CC BY-SA, nur angesehen), Dachaufbauten nach dem Luftbild. Seiten, Rückseite und Auslagen sind ergänzt."""
import numpy as np
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, downpipe, lettering, opening, railing, ring, sill, window
from geschaeft import (abfalleimer, aufsteller, einkaufswagen, fahrradstaender, flaeche, glasbausteine, klimageraet, pflanzenstand,
                       rollo, schaufenster, schild, tuer, vordach)
from ort import Ort
from teile import solarfeld

# Der Umriss 101752276 vor dem Haus ist ein altes Vordach, das auf Luftbild und Fotos fehlt.
IDS = {'DEBY_LOD2_3962005': 'Edeka Lederer, Metzgerei', 'DEBY_LOD2_3962548': 'Edeka Lederer, Markt', 'DEBY_LOD2_101752276': 'Edeka Lederer, altes Vordach'}
ORT = Ort((-832.6, -836.5), (-803.7, -810.5), 1.12)
NUR_NAH = True
HAUS, MARKT = '05', '48'
UNTEN, OBEN, SEITE = '#8a5e4e', '#cba08a', '#d3a68c'
BRAUN = '#5e4238'

fenster = window('#f0efeb', (), (0.0,), leben='gardine')
zwei = window('#f0efeb', (0.5,), (), leben='gardine')


def regel(w):
    L, h = w.laenge, w.haus[-2:]
    if h == HAUS and w.blick == 'v':
        r = [(opening('rect', x, 3.95, 1.05, 1.45), rollo(stand=s, fenster=fenster), 0.14)
             for x, s in zip(np.linspace(1.75, 23.2, 8), (0.1, 0.0, 0.95, 0.0, 0.2, 0.0, 0.12, 0.0))]
        r += [(opening('rect', 1.2, 0.02, 1.0, 2.25), tuer('#4a3a34'), 0.16), (opening('rect', 3.1, 0.95, 1.0, 1.2), fenster, 0.14),
              (opening('rect', 5.6, 0.45, 1.9, 1.9), rollo('#dcd9d0', 1.0), 0.1), (opening('rect', 7.9, 0.02, 1.05, 2.3), tuer('#6b4a3c'), 0.16)]
        # Metzgerei: Tür und breites Schaufenster unter dem Vordach
        r += [(rect(16.0, 0.04, 17.3, 2.7), schaufenster('#8a8f91', 1, saat=3, art='theke', tuer=0), 0.14),
              (rect(17.6, 0.55, 21.6, 2.7), schaufenster('#8a8f91', 2, saat=4, art='theke', plakate=2), 0.14)]
        return r
    if h == MARKT and w.blick == 'v' and L > 12:
        return [(rect(0.5, 0.9, 2.9, 2.2), schaufenster('#7d5a48', 2, saat=8, art='brot'), 0.12),
                (rect(3.15, 0.04, 4.2, 2.3), schaufenster('#7d5a48', 1, saat=9, art='brot', tuer=0), 0.14),
                (rect(6.5, 0.75, 9.7, 2.75), schaufenster('#4a4d50', 3, saat=11, plakate=3), 0.12),
                (rect(10.0, 0.04, 13.4, 2.8), schaufenster('#4a4d50', 3, 0.82, saat=12, tuer=(1, 2), tiefe=0.66), 0.2)]
    if h == MARKT and w.blick == 'r':
        r = [(rect(x, 2.85, x + 3.4, 3.4), glasbausteine, 0.06) for x in np.arange(3.6, L - 3.8, 5.2)]
        return r
    if h == MARKT:
        return [(rect(3.0, 0.02, 6.2, 3.1), tor, 0.2), (opening('rect', 8.2, 0.02, 1.0, 2.1), tuer(), 0.15)] if w.blick == 'h' else []
    if w.blick == 'l':
        r = [(opening('rect', x, 3.95, 1.05, 1.4), zwei, 0.14) for x in (6.6, 9.6)]
        r += [(opening('rect', x, 8.0, 1.0, 1.2), fenster, 0.14) for x in (9.0, 11.4)]
        return r + [(opening('rect', x, 0.95, 1.1, 1.2), fenster, 0.14) for x in (7.0, 11.0)]
    if w.blick == 'r' and w.spitze > 10:
        return [(opening('rect', x, 8.1, 0.95, 1.25), fenster, 0.14) for x in (4.6, 7.2)]
    if w.blick == 'h' and w.gelaende and L > 5:
        return [(opening('rect', a, y, 1.05, 1.3), zwei, 0.14) for a in reihe(w, 3.2) for y in (0.95, 3.95)]
    return []


def tor(m, f):
    x0, y0, x1, y1 = f.bounds
    m.plate('lack', f, 0, 0, '#8d9396', sides=False)
    if m.full:
        for y in np.arange(y0, y1, 0.13):
            m.box('metall', (x0, y, 0), (x1, y + 0.11, 0.018), '#9aa1a4', skip='z-x-x+')


def zier(m, w, loecher):
    h = w.haus[-2:]
    if not m.visible:
        return
    if h == HAUS:
        # Fensterfaschen in hellem Grau, darunter der dunklere Anstrich des Erdgeschosses
        for f in loecher:
            x0, y0, x1, y1 = f.bounds
            if y0 > 3.5 and x1 - x0 < 2:
                m.plate('putzglatt', ring(f, 0.13), 0, 0.025, '#d3cec6')
                sill(m, f, '#c9c5bc', out=0.08)
        if w.gelaende and w.umriss.bounds[3] > 5:
            band = w.umriss.union(rect(0, -1.2, w.laenge, 0.1)).intersection(rect(0, -1.2, w.laenge, 3.22))
            for f in loecher:
                band = band.difference(f)
            m.plate('putz', band, 0, 0.012, UNTEN, sides=False)
            m.plate('putz', rect(0, -1.0, w.laenge, 0.32).difference(_vereint(loecher)), 0.012, 0.03, '#6f5a50', sides=m.full)
    if h == HAUS and w.blick == 'v':
        metzgerei(m, w)
    if h == MARKT and w.blick == 'v' and w.laenge > 12:
        markt(m, w)
    if h == MARKT and w.blick == 'r':
        m.plate('putz', rect(0, -1.0, w.laenge, 0.35), 0, 0.02, '#8d6a58', sides=m.full)


def _vereint(f):
    from shapely.ops import unary_union

    return unary_union(list(f))


def metzgerei(m: Model, w):
    vordach(m, 9.1, 22.4, 3.02, 1.35, 0.2, '#b5b1a8')
    with m.at((0, 0, 1.2)):         # Buchstaben auf der Vorderkante des Vordachs
        lettering(m, 'METZGEREI', 15.2, 3.3, 0.38, '#9c2a20', 0.05)
        lettering(m, 'Lederer', 18.6, 3.27, 0.5, '#9c2a20', 0.05, family='DejaVu Serif', style='italic')
        if m.full:
            m.box('metall', (13.6, 3.24, 0.0), (20.2, 3.28, 0.04), '#8d8f8e')
    # zwei dunkle Werbeflächen des Nachbarladens
    for x in (9.5, 12.5):
        m.box('lack', (x, 0.75, 0), (x + 2.7, 2.6, 0.05), '#8b8d8c', skip='z-')
        flaeche(m, 'schaufenster', x + 0.06, 0.81, x + 2.64, 2.54, 0.058, '#1c1e20')
        if m.full:
            with m.at((0, 0, 0.066)):
                lettering(m, 'Fahrzeugpflege', x + 1.35, 1.85, 0.2, '#d8dada', 0.003, mat='schaufenster', width=2.0)
            for q in range(3):
                flaeche(m, 'schaufenster', x + 0.5, 1.5 - q * 0.17, x + 2.2 - q * 0.3, 1.55 - q * 0.17, 0.066, '#8f9494')
    # Automat und gelber Briefkasten an der Hausecke
    m.box('lack', (22.35, 0.35, 0), (23.15, 1.95, 0.42), '#c9ccca', bevel=0.02, skip='z-')
    if m.full:
        flaeche(m, 'schaufenster', 22.42, 0.75, 22.95, 1.85, 0.426, '#5b6a72')
        for q in range(5):
            for p in range(4):
                flaeche(m, 'schaufenster', 22.45 + p * 0.12, 0.8 + q * 0.21, 22.54 + p * 0.12, 0.94 + q * 0.21, 0.434, ('#b8372a', '#d9a528', '#3f7a45', '#3d5f96')[(p * 3 + q) % 4])
        flaeche(m, 'lack', 23.0, 1.2, 23.1, 1.4, 0.428, '#2a2c2e')
    m.box('lack', (23.55, 0.55, 0), (24.35, 1.6, 0.38), '#e3b21c', bevel=0.03, skip='z-')
    m.tube('metall', [(23.95, 0, 0.2), (23.95, 0.6, 0.2)], 0.05, '#7d8082', 8)
    if m.full:
        flaeche(m, 'lack', 23.68, 1.3, 24.22, 1.34, 0.39, '#2a2620')
        flaeche(m, 'stoff', 23.8, 0.85, 24.1, 1.15, 0.388, '#f1efe6')


def markt(m: Model, w):
    vordach(m, 0.05, 13.2, 2.95, 1.75, 0.24, '#8f8a82')
    # Schild der Bäckerei auf der Kante des Vordachs
    schild(m, 0.25, 3.3, 5.3, 4.02, '#6b231d', 'Bäckerei · Konditorei', '#efe6d6', 0.4, 0.1, '#52211c', 'DejaVu Serif', 4.2, True)
    schild(m, 5.95, 3.38, 11.9, 4.28, '#f0c71e', 'EDEKA Lederer', '#1f4591', 0.52, 0.16, '#a8a9a4', breite=4.7)
    if not m.full:
        return
    # Markise über dem Fenster der Bäckerei
    for i in range(12):
        a, b = 0.35 + i * 0.225, 0.35 + (i + 1) * 0.225
        c = '#e8e4d8' if i % 2 else '#a5432f'
        m.quad('stoff', (a, 2.42, 0.85), (b, 2.42, 0.85), (b, 2.78, 0.02), (a, 2.78, 0.02), c)
        m.quad('stoff', (a, 2.78, 0.015), (b, 2.78, 0.015), (b, 2.41, 0.85), (a, 2.41, 0.85), c)
        m.quad('stoff', (a, 2.24, 0.86), (b, 2.24, 0.86), (b, 2.42, 0.85), (a, 2.42, 0.85), c)
    # Tafel mit den Öffnungszeiten
    m.box('holz', (4.55, 0.95, 0), (6.15, 2.5, 0.05), '#4a3a2c', skip='z-')
    flaeche(m, 'stoff', 4.62, 1.02, 6.08, 2.43, 0.055, '#22302c')
    with m.at((0, 0, 0.062)):
        lettering(m, 'Offen', 5.35, 2.16, 0.15, '#e9e4d6', 0.002, mat='stoff')
        for i, t in enumerate(('Mo – Fr  6.30 – 19.00', 'Sa  6.30 – 15.00', 'So  7.30 – 10.30')):
            lettering(m, t, 5.35, 1.85 - i * 0.24, 0.085, '#e9e4d6', 0.002, mat='stoff')
    # Leuchten unter dem Vordach
    for x in np.arange(1.5, 13, 2.6):
        m.box('schaufenster', (x - 0.3, 2.9, 0.8), (x + 0.3, 2.95, 0.95), '#f4f1e6')
    m.plate('stein', rect(0, -0.8, 13.97, 0.03), 0, 0.03, '#77706a')


def bauen(m: Model):
    bau = laden('edeka-lederer', ORT)

    def farbe(w):
        if w.haus[-2:] == HAUS:
            return OBEN
        return SEITE if w.blick == 'r' else UNTEN if w.blick == 'v' and w.laenge > 12 else '#cf9676'

    waende_bauen(m, bau, farbe, regel, zier)

    def stil(haus, P, neigung):
        if haus.endswith(HAUS):
            if neigung < 5:
                return dict(farbe='#a9a49a', mat='boden', traufe=0, ortgang=0)
            return dict(farbe='#6d4c3f', mat='biber', traufe=0.45, ortgang=0.18, rinne='#6f5a4c', unter='#ece8df', grat=True)
        return dict(farbe='#66483f', mat='pfanne', traufe=0.45, ortgang=0.4, t=0.2, rinne='#5a4a42', unter='#6a5146', grat=True)

    daecher_bauen(m, bau, stil)
    # Fallrohr an der Hausecke neben dem Markt, weiße Eckkante am Giebel
    if m.visible:
        m.box('putzglatt', (5.2, 4.9, 0.62), (5.5, 6.7, 0.95), '#ece8df')
    # Schornstein und Antenne
    m.box('stein', (2.6, 12.4, -5.6), (3.3, 14.5, -4.9), '#6f4a3c')
    m.box('stein', (2.52, 14.5, -5.68), (3.38, 14.6, -4.82), '#8d8a84')
    if m.visible:
        m.tube('metall', [(0.6, 13.2, -5.2), (0.6, 16.0, -5.2)], 0.025, '#7d8285', 6)
        for y, l in ((15.0, 0.9), (15.35, 0.7), (15.7, 0.5)):
            m.tube('metall', [(0.6 - l, y, -5.2), (0.6 + l, y, -5.2)], 0.012, '#8d9295', 4)
    # Module auf der Südostseite des Markts
    quer = np.array((0.0405, 0.0, -0.9992))
    a = np.array((19.35, 4.93, -0.9))
    solarfeld(m, a, a + quer * 37.6, 0, (-4.75, 1.9, -0.19), 5, 23, '#c9ced1', 0.06)
    # Rampe mit Geländer an der Seitenwand
    m.box('stein', (19.62, -0.6, -9.2), (21.35, 0.34, -0.35), '#a7a298')
    railing(m, [(21.25, 0.34, -9.1), (21.25, 0.34, -0.45), (19.8, 0.34, -0.45)], 0.95, '#b5423a')
    if m.visible:
        with m.facing((21.33, -4.2), (21.33, -8.4)) as l:            # Banner am Geländer
            flaeche(m, 'stoff', 0, 0.5, l, 1.2, 0, '#ece9e0')
            if m.full:
                flaeche(m, 'stoff', 0, 0.5, l, 0.68, 0.006, '#c43a2d')
                with m.at((0, 0, 0.006)):
                    lettering(m, 'Frische aus der Region', l / 2, 0.86, 0.2, '#35538c', 0.002, mat='stoff', width=3.5)
    # Vor der Front
    einkaufswagen(m, 12.6, 1.05, 90, 8)
    pflanzenstand(m, 20.6, 1.5, 12, 1.9, 5)
    aufsteller(m, 9.7, 2.6, 25, ('#23322d', '#e9e4d6'), 4)
    aufsteller(m, 1.6, 2.5, -20, ('#8e2a22', '#f0e8d8'), 5)
    abfalleimer(m, 19.1, 0.9)
    fahrradstaender(m, -8.2, 1.0, 0, 5)
