"""Halle Augsburger Straße 8: Getränkemarkt Hörl, Gaststätte Zum Wiggerl und Bar Octagon. Umriss und Dach: LoD2, Dachfarbe nach dem Luftbild.
Ein freies Foto gibt es nicht: Aufteilung, Fenster und Schilder sind angenommen."""
import numpy as np
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening, window
from geschaeft import abfalleimer, aufsteller, farbe, fahrradstaender, schaufenster, schild, tischgruppe, tuer, vordach
from markt import plakatrahmen, rolltor
from ort import Ort

IDS = {'DEBY_LOD2_3961912': 'Getränkemarkt Hörl'}
ORT = Ort((-557.3, -306.3), (-526.5, -337.3), 0.65)
NUR_NAH = True
WAND, GRUEN = '#dcd5c5', '#2f6b3c'

fenster = window('#5a5e61', (0.5,), ())
stube = window('#efeee9', (0.5,), (), leben='gardine')


def regel(w):
    L = w.laenge
    if w.blick == 'v' and L > 15:                          # Mitte: Getränkemarkt
        return [(rect(1.2, 0.45, 5.6, 2.75), schaufenster('#8d9294', 3, saat=161, plakate=2, farben=(GRUEN, '#f0c22a')), 0.14),
                (rect(6.4, 0.03, 10.6, 2.85), schaufenster('#8d9294', 4, 2.3, saat=162, tuer=(1, 2)), 0.22),
                (rect(11.4, 0.45, 15.8, 2.75), schaufenster('#8d9294', 3, saat=163, plakate=2, farben=(GRUEN, '#f0c22a')), 0.14)]
    if w.blick == 'v' and w.p0[0] < 0:                     # links: Gaststätte
        r = [(rect(1.0, 0.75, 3.8, 2.4), schaufenster('#4a3626', 3, saat=164, art='gast'), 0.14), (rect(8.6, 0.75, 11.4, 2.4), schaufenster('#4a3626', 3, saat=165, art='gast'), 0.14),
             (opening('rect', 6.2, 0.03, 1.3, 2.3), tuer('#5a4030'), 0.2)]
        return r + [(opening('rect', x, 4.4, 1.2, 1.3), stube, 0.14) for x in (3.0, 6.2, 9.4)]
    if w.blick == 'v' and L > 5:                           # rechts: Bar mit dunkler Front
        return [(rect(4.9, 0.03, 7.5, 2.6), schaufenster('#1f2124', 2, 2.2, saat=166, art='gast', tuer=(0, 1)), 0.25),
                (rect(1.0, 1.3, 3.9, 2.2), fenster, 0.12), (rect(8.6, 1.3, 11.5, 2.2), fenster, 0.12)]
    if w.blick == 'r' and L > 15:
        return [(rect(4.0, 0.03, 7.6, 3.5), rolltor(), 0.2), (rect(12.0, 0.03, 15.6, 3.5), rolltor(), 0.2)]
    if L > 15:
        return [(rect(a - 1.2, 4.6, a + 1.2, 5.4), fenster, 0.12) for a in reihe(w, 5.4)]
    return []


def zier(m, w, loecher):
    if not m.visible:
        return
    s = rect(0, -1.0, w.laenge, 0.4)
    for f in loecher:
        s = s.difference(f)
    m.plate('putz', s, 0, 0.02, '#837d72', sides=m.full)
    if w.blick != 'v' or w.laenge < 5:
        return
    if w.laenge > 15:
        vordach(m, 0.3, 18.7, 3.05, 1.8, 0.2, '#7c8183')
        schild(m, 4.2, 3.6, 14.8, 4.9, GRUEN, 'Getränkemarkt Hörl', '#f6f1de', 0.7, 0.18, '#214b2a', breite=9.0)
        plakatrahmen(m, 16.6, 0.9, 1.2, 1.7, 167, (GRUEN, '#f0c22a'))
    elif w.p0[0] < 0:
        schild(m, 3.6, 3.0, 8.8, 3.75, '#4a3322', 'Zum Wiggerl', '#f0dfb4', 0.46, 0.1, '#33231a', 'DejaVu Serif', 3.8)
        for x in (5.2, 7.2):
            m.box('schaufenster', (x - 0.08, 2.0, 0.02), (x + 0.08, 2.3, 0.18), '#ffe2a0')
    else:
        band = rect(0.0, 0.0, w.laenge, 3.9)
        for f in loecher:
            band = band.difference(f)
        m.plate('putz', band, 0, 0.015, '#3a3d43', sides=False)
        schild(m, 3.6, 2.95, 8.8, 3.7, '#17181c', 'BAR OCTAGON', '#d9a7f0', 0.42, 0.1, '#0f1013', breite=4.0)


def kisten(m: Model, x, z, yaw, saat):
    """Stapel Getränkekisten"""
    r = np.random.default_rng(saat)
    with m.at((x, 0, z), yaw):
        for i in range(4):
            c = ('#8a2a22', '#23508a', '#2f6b3c', '#d9a528', '#6b4a2c')[r.integers(5)]
            for k in range(int(r.integers(2, 6))):
                if not m.full and k:
                    continue
                m.box('lack', (i * 0.43, k * 0.29, 0), (i * 0.43 + 0.4, k * 0.29 + 0.27, 0.3), farbe(c, r.uniform(0.85, 1.1)), bevel=0.01 if m.full else 0)


def bauen(m: Model):
    bau = laden('hoerl', ORT)
    waende_bauen(m, bau, WAND, regel, zier)
    daecher_bauen(m, bau, lambda haus, P, neigung: dict(farbe='#77756f', mat='trapez', traufe=0.8, ortgang=0.6, t=0.16, rinne='#7d8082', unter='#a8977c', grat=True))
    if m.visible:
        for x, z in ((-6.0, -14.0), (7.0, -9.0)):
            m.box('metall', (x - 0.35, 8.8, z - 0.35), (x + 0.35, 10.7, z + 0.35), '#9da2a3')
    kisten(m, -8.6, -0.65, 0, 171)
    kisten(m, 6.9, -0.65, 0, 172)
    kisten(m, -8.6, 0.25, 0, 173)
    tischgruppe(m, -19.2, 2.4, 0, 6, '#2f6b3c', 174)
    tischgruppe(m, -12.6, 2.4, 0, 6, '#e9e2d0', 175)
    aufsteller(m, -14.3, 1.9, -12, ('#4a3322', '#f0dfb4'), 176)
    aufsteller(m, -2.2, 3.0, 14, (GRUEN, '#f6f1de'), 177)
    abfalleimer(m, 1.6, 0.0)
    fahrradstaender(m, 12.2, 1.6, 0, 5)
