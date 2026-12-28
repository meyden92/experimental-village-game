"""Geschäftshaus Augsburger Straße 5: Bäckerei, Apotheke, Pizzeria und Kebaphaus, darüber Praxen. Umriss und Dach: LoD2, Farben nach dem
Luftbild. Ein freies Foto gibt es nicht: Welcher Laden wo liegt, Fenster und Schilder sind angenommen."""
from shapely.geometry import box as rect
import numpy as np

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening, ring, sill, window
from geschaeft import abfalleimer, aufsteller, fahrradstaender, klimageraet, pflanzenstand, plakat, schaufenster, schild, tischgruppe, tuer, vordach
from ort import Ort
from teile import gaube, solarfeld

IDS = {'DEBY_LOD2_3961901': 'Augsburger Straße 5', 'DEBY_LOD2_3963014': 'Augsburger Straße 5, Rückgebäude', 'DEBY_LOD2_101751654': 'Augsburger Straße 5, Anbau',
       'DEBY_LOD2_101751656': 'Augsburger Straße 5, Schuppen'}
ORT = Ort((-447.6, -285.3), (-462.5, -279.3), 0.9)
NUR_NAH = True
GELB, HELL, BRAUN = '#d9c08a', '#e6dfcf', '#5b4437'

zwei = window('#efeee9', (0.5,), (), leben='gardine')
praxis = window('#efeee9', (0.34, 0.67), ())


def regel(w):
    L, h = w.laenge, w.haus[-4:]
    if h == '1901' and w.blick == 'v':
        r = [(rect(0.7, 0.04, 7.3, 2.75), schaufenster('#6b4a34', 4, 2.25, saat=121, art='brot', tuer=3), 0.16),
             (rect(8.75, 0.04, 15.35, 2.75), schaufenster('#c9cbc9', 4, 2.25, saat=122, tuer=0, plakate=2, farben=('#c3262c', '#7fae4a')), 0.16)]
        r += [(opening('rect', x, 4.35, 1.5, 1.4), praxis, 0.14) for x in (2.2, 5.4, 10.6, 13.8)]
        return r + [(opening('rect', x, 8.0, 1.1, 1.3), zwei, 0.14) for x in (6.4, 9.6)]
    if h == '1901' and w.blick == 'r':
        r = [(rect(0.8, 0.04, 5.6, 2.75), schaufenster('#3b3f3d', 3, 2.25, saat=123, art='gast', tuer=1), 0.16),
             (rect(6.6, 0.04, 11.4, 2.75), schaufenster('#3a3a3c', 3, 2.25, saat=124, art='theke', tuer=2), 0.16),
             (opening('rect', 13.2, 0.03, 1.3, 2.3), tuer('#6b7376'), 0.2)]
        return r + [(opening('rect', x, 4.35, 1.5, 1.4), praxis, 0.14) for x in (1.9, 5.3, 8.8, 12.3, 15.7)]
    if h == '1901':
        r = [(opening('rect', x, y, 1.3, 1.35), zwei, 0.14) for x in reihe(w, 3.4) for y in (0.95, 4.35)]
        return r + ([(opening('rect', x, 8.0, 1.1, 1.3), zwei, 0.14) for x in (6.4, 9.6)] if w.blick == 'h' else [])
    if h == '3014' and L > 4:
        return [(opening('rect', x, y, 1.05, 1.2), zwei, 0.14) for x in reihe(w, 3.1) for y in (0.95, 3.6)]
    if h == '1654' and w.blick != 'v':
        return [(opening('rect', x, 1.0, 1.0, 1.1), zwei, 0.12) for x in reihe(w, 3.0)]
    return []


def zier(m, w, loecher):
    if not w.gelaende or not m.visible:
        return
    s = rect(0, -1.0, w.laenge, 0.35)
    for f in loecher:
        s = s.difference(f)
        x0, y0, x1, y1 = f.bounds
        if y0 > 0.5 and w.haus.endswith('1901'):
            m.plate('putzglatt', ring(f, 0.12), 0, 0.02, HELL)
            sill(m, f, '#bdb8ac', out=0.08)
    m.plate('putz', s, 0, 0.02, '#8b8376', sides=m.full)
    if not w.haus.endswith('1901'):
        return
    if w.blick == 'v':
        vordach(m, 0.2, 15.9, 3.0, 1.3, 0.18, '#6a5a4c')
        schild(m, 0.7, 3.3, 7.3, 4.05, '#f3ead6', 'Bäckerei Stahl', '#6b2f1d', 0.44, 0.14, '#8d7a62', 'DejaVu Serif', 4.4)
        schild(m, 8.75, 3.3, 15.35, 4.05, '#f5f4ef', 'Birken-Apotheke', '#c3262c', 0.44, 0.14, '#b9bcb9', breite=4.8)
        # Ausleger mit rotem A, das allgemeine Zeichen der Apotheken
        m.box('lack', (15.5, 3.35, 0.1), (15.58, 4.15, 0.95), '#f5f4ef')
    if w.blick == 'r':
        vordach(m, 0.3, 12.2, 3.0, 1.2, 0.18, '#6a5a4c')
        schild(m, 0.8, 3.3, 5.6, 4.0, '#1f5a3a', 'Dolcevita Pizzeria', '#f4f0e2', 0.36, 0.14, '#174129', 'DejaVu Serif', 4.1, True)
        schild(m, 6.6, 3.3, 11.4, 4.0, '#f0b21f', 'Selo Kebaphaus', '#a3201b', 0.36, 0.14, '#a87a14', breite=3.9)
        if m.full:
            for i, t in enumerate(('Zahnarzt', 'Kinderärztin')):
                schild(m, 14.1, 1.75 - i * 0.42, 15.1, 2.1 - i * 0.42, '#f3f3ef', t, '#33505e', 0.11, 0.03, '#a9adab', breite=0.8)
    if w.blick == 'h':
        klimageraet(m, 3.4, 3.0)


def bauen(m: Model):
    bau = laden('augsburger-5', ORT)
    waende_bauen(m, bau, lambda w: GELB if w.haus.endswith('1901') else '#d8d0bd', regel, zier)

    def stil(haus, P, neigung):
        if haus.endswith('1656'):
            return dict(farbe='#8f5a45', mat='trapez', traufe=0.15, ortgang=0.1)
        return dict(farbe='#7d4b38', mat='pfanne', traufe=0.7, ortgang=0.6, t=0.18, rinne='#6a4b3b', unter='#8a6a4c', grat=True)

    daecher_bauen(m, bau, stil)
    # Dreiecksgauben nach dem Luftbild: vier nach Osten, eine breite nach Westen
    giebel = window('#efeee9', (0.33, 0.67), ())
    ZIEGEL = '#7d4b38'
    with m.at((-8.0, 0, 0), -90):
        for z in (-2.7, -6.6, -10.5, -14.4):
            gaube(m, z, -0.25, 7.75, 3.0, 8.3, 10.3, 4.6, GELB, ZIEGEL, giebel)
    with m.at((8.0, 0, 0), 90):
        gaube(m, 10.3, -0.25, 7.75, 4.4, 8.5, 11.1, 5.8, GELB, ZIEGEL, giebel)
    # Module auf dem Rückgebäude
    solarfeld(m, (4.6, 4.36, -29.4), (4.6, 4.36, -24.4), 0, (-5.0, 2.1, 0), 5, 5)
    for x, z in ((3.1, -11.6),):
        m.box('stein', (x - 0.35, 11.0, z - 0.35), (x + 0.35, 13.9, z + 0.35), '#7b4a38')
        m.box('stein', (x - 0.42, 13.9, z - 0.42), (x + 0.42, 14.0, z + 0.42), '#8d8a84')
    tischgruppe(m, -5.6, 2.6, 0, 4, '#b8402f', 31)
    tischgruppe(m, -2.9, 2.9, 12, 4, '#e9e2d0', 32)
    tischgruppe(m, 10.6, -2.6, 90, 4, '#1f5a3a', 33)
    tischgruppe(m, 10.7, -5.4, 80, 4, None, 34)
    aufsteller(m, -0.4, 2.0, 10, ('#6b2f1d', '#f3ead6'), 35)
    aufsteller(m, 9.9, -11.6, 80, ('#a3201b', '#f7ecd0'), 36)
    pflanzenstand(m, 7.0, 0.8, 0, 1.4, 37)
    abfalleimer(m, 0.0, 0.7)
    fahrradstaender(m, 3.4, 2.4, 0, 4)
