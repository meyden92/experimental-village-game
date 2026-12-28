"""Metzgerei und Gasthof Greppmair, Hauptstraße 1 am Kreisverkehr. Umriss und Dach: LoD2, Dachfarben, Gauben, Terrasse und Hof nach dem
Luftbild. Fassade, Aufteilung und Schilder sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening, railing, ring, sill, window
from geschaeft import abfalleimer, aufsteller, fahrradstaender, klimageraet, mastschild, pflanzenstand, schaufenster, schild, tischgruppe, tuer, vordach
from ort import Ort
from teile import gaube

IDS = {'DEBY_LOD2_3962155': 'Metzgerei Greppmair', 'DEBY_LOD2_3962760': 'Metzgerei Greppmair, Betrieb', 'DEBY_LOD2_3962761': 'Metzgerei Greppmair, Seitenhaus'}
ORT = Ort((-336.5, -349.5), (-322.8, -363.3), 0.7)
NUR_NAH = True
WAND, ROT, BRAUN = '#eadfc8', '#96231d', '#5a4030'

fenster = window('#f0efea', (0.5,), (), leben='gardine')
bad = window('#d9dbd8', (), ())


def regel(w):
    L, h = w.laenge, w.haus[-4:]
    if h == '2155':
        if w.blick == 'v' and w.unten < 1 and L < 21:       # Vorbau zum Hof: links Metzgerei, rechts Gaststube
            return [(rect(0.8, 0.55, 4.4, 2.75), schaufenster('#c9cbc9', 3, saat=241, art='theke', plakate=1), 0.15),
                    (rect(4.9, 0.03, 6.3, 2.75), schaufenster('#c9cbc9', 1, 2.3, saat=242, art='theke', tuer=0), 0.2),
                    (rect(6.8, 0.55, 9.6, 2.75), schaufenster('#c9cbc9', 2, saat=243, art='theke'), 0.15),
                    (opening('rect', 11.6, 0.03, 1.4, 2.35), tuer(BRAUN), 0.25)] + \
                   [(rect(x, 0.8, x + 2.0, 2.5), schaufenster(BRAUN, 2, 2.0, saat=244 + i, art='gast'), 0.15) for i, x in enumerate((13.0, 16.0))]
        if w.blick == 'v' and L < 21:
            return [(opening('rect', x, 4.75, 1.15, 1.6), fenster, 0.15) for x in reihe(w, 2.8)]
        if w.blick == 'h':
            return [(opening('rect', x, y, 1.15, 1.4), fenster, 0.15) for x in reihe(w, 3.05) for y in (1.0, 4.0) if y < 2 or x > 22.5]
        if w.blick == 'l':
            return [(opening('rect', x, y, 1.15, 1.4), fenster, 0.15) for x in (2.2, 5.6, 9.0) for y in (1.0, 4.2)] + [(opening('rect', x, 8.0, 1.0, 1.25), fenster, 0.15) for x in (4.2, 7.0)]
        if w.blick == 'v':
            return [(opening('rect', x, 1.0, 1.15, 1.35), fenster, 0.15) for x in reihe(w, 3.2)]
    if h == '2760' and w.gelaende and L > 5:
        return [(opening('rect', x, 1.4, 1.3, 1.0), bad, 0.12) for x in reihe(w, 3.4)]
    if h == '2761' and w.gelaende and L > 5:
        return [(opening('rect', x, y, 1.1, 1.35), fenster, 0.15) for x in reihe(w, 2.9) for y in (1.0, 3.7)]
    return []


def zier(m, w, loecher):
    if not w.gelaende or not m.visible:
        return
    s = rect(0, -1.0, w.laenge, 0.45)
    for f in loecher:
        s = s.difference(f)
        if f.bounds[1] > 0.8 and w.haus.endswith('2155'):
            m.plate('putzglatt', ring(f, 0.13), 0, 0.02, '#f4eee0')
            sill(m, f, '#bdb6a6', out=0.08)
    m.plate('putz', s, 0, 0.025, '#94897a', sides=m.full)
    if not w.haus.endswith('2155'):
        return
    if w.blick == 'v' and w.laenge < 21:
        vordach(m, 0.3, 10.4, 2.9, 1.3, 0.18, '#d8d2c4', ROT)
        schild(m, 0.7, 3.15, 9.6, 3.85, '#f4ecd8', 'Metzgerei Greppmair', ROT, 0.46, 0.1, '#a99f8a', 'DejaVu Serif', 6.4)
        schild(m, 12.6, 2.95, 18.3, 3.6, BRAUN, 'Gasthof', '#f4e6b8', 0.42, 0.08, '#3a281c', 'DejaVu Serif', 2.6)
        for x in (10.7, 12.5):
            m.box('schaufenster', (x - 0.08, 2.0, 0.02), (x + 0.08, 2.3, 0.18), '#ffe2a0')
    if w.blick == 'l':
        schild(m, w.laenge - 11.2, 3.0, w.laenge - 6.4, 3.55, '#f4ecd8', 'Greppmair', ROT, 0.36, 0.06, '#a99f8a', 'DejaVu Serif', 3.0)
    if w.blick == 'h':
        klimageraet(m, 14.0, 2.9)


def bauen(m: Model):
    bau = laden('greppmair', ORT)
    waende_bauen(m, bau, lambda w: '#d5cdbc' if w.haus.endswith('2760') else WAND, regel, zier)

    def stil(haus, P, neigung):
        if neigung < 4:
            return dict(farbe='#a8a297', mat='boden', traufe=0, ortgang=0, unter='#a8a297')
        if haus.endswith('2760'):
            return dict(farbe='#8d7a70', mat='trapez', traufe=0.3, ortgang=0.2, unter='#b9ab98', rinne='#7d8082')
        vorn = P[:, 2].max() > -8
        return dict(farbe='#b0663f' if vorn else '#5f4138', mat='pfanne', traufe=0.7, ortgang=0.45, t=0.18, rinne='#6f5344', unter='#8a6a4c', grat=True)

    daecher_bauen(m, bau, stil)
    giebel = window('#f0efea', (0.5,), ())
    for x in (-6.4, -1.6, 3.2, 8.0):
        gaube(m, x, -6.9, 8.0, 1.7, 9.2, 10.0, 2.4, WAND, '#b0663f', giebel)
    with m.at((0, 0, -22.5), 180):
        for x in (-8.6, -3.9, 0.8, 5.5):
            gaube(m, x, -6.9, 8.0, 1.7, 9.2, 10.0, 2.4, WAND, '#5f4138', giebel)
    # Dachterrasse über dem Vorbau
    railing(m, [(-9.6, 4.2, -5.4), (-9.6, 4.2, -0.15), (9.6, 4.2, -0.15), (9.6, 4.2, -5.4)], 1.0, '#6d5a48')
    if m.visible:
        with m.at((0, 4.16, 0)):
            tischgruppe(m, -3.0, -2.8, 0, 4, '#f0e6cc', 250)
            tischgruppe(m, 2.4, -2.8, 0, 4, None, 251)
    m.box('stein', (-2.5, 11.4, -10.6), (-1.8, 14.2, -9.9), '#8a5240')
    m.box('stein', (20.4, 8.8, -10.6), (21.1, 11.4, -9.9), '#8a5240')
    for i, x in enumerate((3.2, 6.2)):
        tischgruppe(m, x + 1.6, 2.7, 0, 4, ('#f0e6cc', ROT)[i], 252 + i)
    aufsteller(m, -4.0, 2.2, 14, (ROT, '#f4ecd8'), 254)
    aufsteller(m, 0.6, 2.2, -10, (BRAUN, '#f4e6b8'), 255)
    pflanzenstand(m, -9.0, 0.8, 0, 1.2, 256)
    abfalleimer(m, 0.4, 0.7)
    fahrradstaender(m, 10.4, 3.0, 90, 4)
    mastschild(m, -12.5, 4.0, 45, 2.2, 1.4, 3.0, '#f4ecd8', (('GREPPMAIR', 0.22), ('Metzgerei', 0.15), ('Gasthof', 0.15)), ROT, BRAUN, 'DejaVu Serif')
