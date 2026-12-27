"""Imbiss Das Miracle, Neuburger Straße 3. Umriss und Dach: LoD2. Giebel, Schild, Vordach, Zaun und die Gaube nach Straßenfotos vom
11. April 2025 (Mapillary, CC BY-SA, nur angesehen). Rückseite und Bilder der Gerichte sind ergänzt."""
import numpy as np
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, lettering, opening, sill, window
from geschaeft import abfalleimer, aufsteller, flaeche, lattenzaun, rollo, schaufenster, speisetafel, tischgruppe, vordach
from ort import Ort

IDS = {'DEBY_LOD2_3961911': 'Das Miracle'}
ORT = Ort((-419.4, -391.1), (-425.9, -397.6), 0.55)
NUR_NAH = True
WAND, SCHWARZ, ROT = '#b9b1a5', '#1e1d1e', '#a5262c'

fenster = window('#f0efeb', (0.5,), (), leben='gardine')


def regel(w):
    L = w.laenge
    if w.blick == 'v' and L > 9:
        return [(opening('rect', 3.1, 4.75, 1.05, 1.35), rollo('#dcd9d0', 0.35, fenster), 0.15), (opening('rect', 6.0, 4.75, 1.05, 1.35), fenster, 0.15),
                (opening('rect', 4.6, 7.4, 0.4, 0.55), fenster, 0.12),
                (rect(1.15, 0.45, 3.1, 2.5), schaufenster('#dcdcd8', 2, saat=31, art='brot'), 0.12),
                (rect(4.35, 0.04, 5.45, 2.5), schaufenster('#dcdcd8', 1, saat=32, art='brot', tuer=0), 0.16),
                (rect(5.75, 0.45, 7.9, 2.5), schaufenster('#dcdcd8', 2, saat=33, art='brot'), 0.12)]
    if not w.gelaende or L < 4:
        return []
    if w.blick in 'lr':
        return [(opening('rect', a, 1.1, 0.95, 1.15), fenster, 0.14) for a in np.arange(1.6, L - 1.0, 2.9)]
    return [(opening('rect', a, y, 1.05, 1.3), fenster, 0.14) for a in reihe(w, 3.2) for y in (0.95, 4.3)]


def zier(m, w, loecher):
    if not m.visible or not w.gelaende:
        return
    for f in loecher:
        if f.bounds[1] > 0.6:
            sill(m, f, '#d8d5cc', out=0.06)
    s = rect(0, -1.0, w.laenge, 0.3)
    for f in loecher:
        s = s.difference(f)
    m.plate('putz', s, 0, 0.02, '#7d776e', sides=m.full)
    if w.blick != 'v' or w.laenge < 9:
        return
    # schwarzes Schild über die ganze Breite, darunter das dunkle Vordach
    vordach(m, 0.1, 9.07, 2.72, 1.05, 0.1, '#3a3431', '#2a2624')
    m.box('lack', (0.35, 2.98, 0), (8.85, 3.92, 0.14), '#2c2b2c', skip='z-')
    flaeche(m, 'schaufenster', 0.4, 3.02, 8.8, 3.88, 0.145, SCHWARZ)
    with m.at((0, 0, 0.15)):
        lettering(m, 'Das Miracle', 2.65, 3.3, 0.46, '#e0444a', 0.012, 'DejaVu Serif', style='italic', mat='schaufenster', width=3.6)
        lettering(m, 'DÖNER & PIZZAHAUS', 6.65, 3.33, 0.3, '#f1eee6', 0.012, mat='schaufenster', width=3.6)
        if m.full:
            flaeche(m, 'schaufenster', 1.0, 3.17, 4.3, 3.2, 0.002, '#e0444a')
    # Bilder der Gerichte zwischen und unter den Scheiben
    for i, (x0, y0, x1, y1) in enumerate(((0.12, 0.5, 1.0, 2.5), (3.22, 0.45, 4.2, 2.55), (8.05, 0.5, 9.0, 2.5))):
        speisetafel(m, x0, y0, x1, y1, 0.03, 40 + i, ('#3a1d18', '#f3ead8', '#3a1d18')[i])
    for x0, x1 in ((1.2, 3.05), (5.8, 7.85)):
        speisetafel(m, x0, 0.02, x1, 0.4, 0.03, int(x0 * 10), '#2d1a16')


def bauen(m: Model):
    bau = laden('miracle', ORT)
    waende_bauen(m, bau, lambda w: WAND, regel, zier)
    daecher_bauen(m, bau, lambda haus, P, neigung: dict(farbe='#6b554a', mat='pfanne', traufe=0.45, ortgang=0.2, rinne='#6f5a4c', unter='#e4dfd4', grat=True))
    # rote Gaube auf der Südostseite
    m.box('holz', (-3.75, 4.6, -9.9), (-1.2, 6.75, -7.4), '#8f3b35')
    m.box('pfanne', (-4.05, 6.75, -10.1), (-0.8, 6.87, -7.2), '#6b554a')
    if m.visible:
        with m.facing((-3.76, -9.9), (-3.76, -7.4)) as l:
            with m.at((0, 0, 0.012)):
                m.plate('putzglatt', rect(l / 2 - 0.62, 5.3, l / 2 + 0.62, 6.5), 0, 0.05, '#f0efeb')
                m.plate('glas', rect(l / 2 - 0.52, 5.4, l / 2 + 0.52, 6.4), 0.051, 0.056, '#ffffff')
                m.plate('putzglatt', rect(l / 2 - 0.04, 5.4, l / 2 + 0.04, 6.4), 0.051, 0.075, '#f0efeb')
    for x, z, y in ((0.5, -6.2, 10.3), (-0.6, -14.5, 11.3)):
        m.box('stein', (x - 0.3, 8.0, z - 0.3), (x + 0.3, y, z + 0.3), '#8a5a48')
        m.box('stein', (x - 0.36, y, z - 0.36), (x + 0.36, y + 0.07, z + 0.36), '#8d8a84')
    if m.visible:
        m.tube('metall', [(0.0, 9.2, -1.5), (0.0, 11.6, -1.5)], 0.022, '#7d8285', 6)
        for y, l in ((10.9, 0.8), (11.2, 0.65), (11.5, 0.45)):
            m.tube('metall', [(-l, y, -1.5), (l, y, -1.5)], 0.011, '#8d9295', 4)
    # Sitzplatz hinter dem Lattenzaun, die rechte Hälfte bleibt für die Autos frei
    lattenzaun(m, (-5.4, 4.3), (-0.6, 4.3))
    lattenzaun(m, (-5.4, 1.0), (-5.4, 4.3))
    tischgruppe(m, -4.0, 2.7, 10, 4, '#b3272d', 1)
    tischgruppe(m, -1.7, 2.8, 35, 4, None, 2)
    aufsteller(m, 0.6, 3.6, 15, (ROT, '#f6efe0'), 12)
    abfalleimer(m, 4.35, 0.6, '#3a3d3f')
