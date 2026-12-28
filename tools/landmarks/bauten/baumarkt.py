"""Sonderpreis Baumarkt, Augsburger Straße 7. Umriss und Dach: LoD2. Den Anbau links zeigt das Luftbild vom Mai 2026 als frischen Dachstuhl,
hier ist er fertig gedeckt. Ein freies Foto gibt es nicht: Front, Schilder und Farben folgen dem üblichen Bau dieser Läden."""
import numpy as np
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening, window
from geschaeft import abfalleimer, aufsteller, einkaufswagen, pflanzenstand, schaufenster, schild, tuer, vordach
from markt import plakatrahmen, rolltor
from ort import Ort

IDS = {'DEBY_LOD2_3962371': 'Sonderpreis Baumarkt', 'DEBY_LOD2_101751660': 'Sonderpreis Baumarkt, Anbau', 'DEBY_LOD2_3961812': 'Sonderpreis Baumarkt, Neubau'}
ORT = Ort((-486.3, -271.6), (-500.5, -265.8), 0.45)
NUR_NAH = True
WAND, ROT, GELB = '#ddd6c6', '#c22a24', '#f0c22a'

fenster = window('#5a5e61', (0.5,), ())


def regel(w):
    L = w.laenge
    if w.blick == 'v' and w.haus.endswith('2371') and L > 12:
        return [(rect(5.6, 0.45, 9.4, 2.7), schaufenster('#8d9294', 3, saat=131, plakate=2, farben=(ROT, GELB)), 0.14),
                (rect(0.9, 0.03, 4.5, 2.8), schaufenster(ROT, 4, 2.3, saat=132, tuer=(1, 2)), 0.24),
                (rect(10.0, 0.45, 14.3, 2.7), schaufenster('#8d9294', 3, saat=133, plakate=2, farben=(ROT, GELB)), 0.14)]
    if w.haus.endswith('1812'):
        if w.blick == 'v' and L > 12:
            return [(rect(a, 0.45, a + 3.6, 2.7), schaufenster('#8d9294', 3, saat=134 + i, plakate=1, farben=(ROT, GELB)), 0.14) for i, a in enumerate((1.4, 5.8, 10.2))]
        if w.blick == 'l' and L > 15:
            return [(rect(6.0, 0.03, 9.6, 3.3), rolltor(), 0.2), (opening('rect', 11.6, 0.02, 1.0, 2.1), tuer('#8b8f8e', False), 0.15)]
    if w.blick == 'r' and L > 20:
        return [(rect(a - 1.2, 2.4, a + 1.2, 3.1), fenster, 0.12) for a in reihe(w, 6)]
    if w.blick == 'h' and L > 15:
        return [(rect(3.0, 0.02, 6.4, 3.2), rolltor(), 0.2), (rect(12.4, 0.02, 15.8, 3.2), rolltor(), 0.2)]
    return []


def zier(m, w, loecher):
    if not w.gelaende or not m.visible:
        return
    s = rect(0, -1.0, w.laenge, 0.35)
    for f in loecher:
        s = s.difference(f)
    m.plate('putz', s, 0, 0.02, '#8a867d', sides=m.full)
    if w.blick != 'v' or w.laenge < 12:
        return
    if w.haus.endswith('1812'):
        for i, a in enumerate((0.2, 14.0)):
            plakatrahmen(m, a, 0.9, 1.0, 1.6, 140 + i, (ROT, GELB))
        return
    # Der Eingang liegt an der Gasse, die das Luftbild zwischen den Paletten zeigt
    vordach(m, 0.3, 5.1, 2.95, 1.6, 0.18, ROT)
    schild(m, 2.4, 4.5, 12.9, 6.0, ROT, 'Sonderpreis Baumarkt', '#fbf4e2', 0.78, 0.2, '#8d1f1a', breite=9.2)
    if m.full:
        schild(m, 5.3, 6.25, 10.0, 6.75, GELB, 'Haus · Garten · Werkstatt', '#3a2a1c', 0.24, 0.06, '#b08f1f', breite=3.5)


def sackware(m: Model, x, z, yaw, farbe, saat):
    """Palette mit gestapelten Säcken"""
    r = np.random.default_rng(saat)
    with m.at((x, 0, z), yaw):
        for i in range(3):
            m.box('holz', (-0.6, 0.0, -0.4 + i * 0.36), (0.6, 0.12, -0.3 + i * 0.36), '#a98a5f')
        m.box('holz', (-0.6, 0.12, -0.42), (0.6, 0.15, 0.42), '#b3946a')
        for k in range(int(r.integers(3, 7)) if m.full else 1):
            hoch = 0.13 if m.full else 0.6
            for q in (-0.3, 0.3):
                a = r.uniform(-0.02, 0.02)
                m.box('stoff', (q - 0.29 + a, 0.15 + k * 0.13, -0.4), (q + 0.29 + a, 0.15 + k * 0.13 + hoch - 0.01, 0.4), farbe, bevel=0.03 if m.full else 0)


def bauen(m: Model):
    bau = laden('baumarkt', ORT)
    waende_bauen(m, bau, WAND, regel, zier)

    def stil(haus, P, neigung):
        if neigung < 5 or haus.endswith('1812') and P[:, 1].max() < 4.1:
            return dict(farbe='#8f4b3c', mat='trapez', traufe=0.1, ortgang=0.1)
        return dict(farbe='#a35a3c' if haus.endswith('1812') else '#7a4a3a', mat='pfanne', traufe=0.7, ortgang=0.5, t=0.18, rinne='#6f5a50', unter='#b9ab98', grat=True)

    daecher_bauen(m, bau, stil)
    # Ware auf dem Vorplatz, wie sie das Luftbild vor der Front zeigt
    for i, (x, z, c) in enumerate(((-9.4, -1.6, '#5a7a3a'), (-11.0, -1.7, '#5a7a3a'), (-12.6, -1.5, '#8a5a34'), (-14.2, -1.7, '#c9c4b4'), (-15.8, -1.6, '#3f5f86'), (-9.6, 0.2, '#c9c4b4'), (-11.2, 0.1, '#8a5a34'))):
        sackware(m, x, z, 0, c, 150 + i)
    pflanzenstand(m, 0.0, 0.85, 0, 2.2, 151)
    pflanzenstand(m, 4.9, 0.85, 0, 2.2, 152)
    einkaufswagen(m, 7.0, 1.2, 90, 6)
    aufsteller(m, -6.9, 2.6, 12, (ROT, '#f7f0dc'), 154)
    abfalleimer(m, -2.7, 0.7)
