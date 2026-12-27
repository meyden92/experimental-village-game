"""Tankstelle Avia Xpress mit altem Wirtshaus, Hauptstraße 108. Umriss und Dächer: LoD2. Tankdächer, Preismast und Giebel nach
Straßenfotos vom 11. April 2025 (Mapillary, CC BY-SA, nur angesehen), Dachroste nach dem Luftbild. Seiten und Rückseite sind ergänzt."""
import numpy as np
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, waende_bauen
from bau import Model, lettering, opening, railing, ring, sill, window
from geschaeft import abfalleimer, aufsteller, fahnenmast, rollo, tuer
from ort import Ort
from tankstelle import automat, luftstation, preismast, tankdach, tankinsel, zapfsaeule

IDS = {'DEBY_LOD2_3995843': 'Avia Xpress, Wohnhaus', 'DEBY_LOD2_101751530': 'Avia Xpress, Tankdach Süd', 'DEBY_LOD2_101751532': 'Avia Xpress, Tankdach Nord'}
ORT = Ort((830.3, 842.0), (823.3, 835.4), 0.35)
NUR_NAH = True
HAUS = '43'
ROT, WEISS, DUNKEL = '#c4232b', '#e9e8e2', '#4a3a30'
PLATZ = 0.42        # der Platz an der Straße liegt höher als der Hof

fenster = window('#5d4636', (0.5,), (), leben='gardine')


def regel(w):
    if w.haus[-2:] != HAUS:
        return []
    L = w.laenge
    if w.blick == 'v' and L > 9:
        return [(opening('rect', 2.5, 0.85, 1.4, 1.35), rollo('#cfcac0', 0.3, fenster), 0.15), (opening('rect', 7.3, 0.85, 1.4, 1.35), fenster, 0.15),
                (opening('rect', 4.85, 0.02, 1.05, 2.15), tuer(DUNKEL), 0.18),
                (opening('rect', 2.3, 3.35, 1.0, 2.1), fenster, 0.15), (opening('rect', 4.8, 3.35, 1.7, 2.1), fenster, 0.15), (opening('rect', 7.4, 3.35, 1.0, 2.1), fenster, 0.15),
                (opening('rect', 4.8, 6.6, 1.2, 1.2), fenster, 0.15)]
    if w.blick in 'lr' and L > 6 and w.gelaende:
        return [(opening('rect', a, y, 1.2, 1.3), fenster, 0.15) for a in np.arange(1.7, L - 1, 2.8) for y in (0.9, 3.85)]
    if w.blick == 'l' and w.gelaende and L > 4:
        return [(rect(0.8, 0.75, 3.0, 2.2), fenster, 0.12)]
    return []


def zier(m, w, loecher):
    if w.haus[-2:] != HAUS or not m.visible or not w.gelaende:
        return
    for f in loecher:
        if f.bounds[1] > 0.3:
            sill(m, f, '#c9c5bc', out=0.07)
    s = rect(0, -1.0, w.laenge, 0.35)
    for f in loecher:
        s = s.difference(f)
    m.plate('putz', s, 0, 0.02, '#8f8a80', sides=m.full)
    if w.blick == 'v' and w.laenge > 9:
        # dunkler Holzbalkon über die ganze Giebelbreite
        m.box('holz', (0.15, 3.1, 0), (w.laenge - 0.15, 3.3, 1.35), DUNKEL)
        for q in np.linspace(0.4, w.laenge - 0.4, 5):
            m.box('holz', (q - 0.07, 2.86, 0), (q + 0.07, 3.1, 1.3), DUNKEL)
        m.box('holz', (0.15, 4.2, 1.27), (w.laenge - 0.15, 4.28, 1.4), DUNKEL)
        for x0, x1, z0, z1 in ((0.15, 0.19, 0, 1.3), (w.laenge - 0.19, w.laenge - 0.15, 0, 1.3)):
            m.box('holz', (x0, 3.38, z0), (x1, 4.2, z1), '#54433a')
        for q in np.arange(0.2, w.laenge - 0.25, 0.145 if m.full else 0.6):
            b = 0.12 if m.full else 0.57
            m.box('holz', (q, 3.36, 1.31), (q + b, 4.2, 1.335), '#54433a')


def rost(m, x0, x1, z0, z1, y):
    """Trapezblech zwischen den Trägern, von oben sichtbar wie im Luftbild"""
    if not m.visible:
        return
    m.box('trapez', (x0 + 0.15, y - 0.02, z0 + 0.15), (x1 - 0.15, y + 0.03, z1 - 0.15), '#b98f7c', skip='y-')
    for x in np.linspace(x0 + 0.2, x1 - 0.2, 5):
        m.box('metall', (x - 0.09, y, z0 + 0.1), (x + 0.09, y + 0.17, z1 - 0.1), '#ddd3c8')
    for z in np.linspace(z0 + 0.2, z1 - 0.2, 4):
        m.box('metall', (x0 + 0.1, y, z - 0.07), (x1 - 0.1, y + 0.14, z + 0.07), '#ddd3c8')


def bauen(m: Model):
    bau = laden('avia', ORT)
    bau.waende[:] = [w for w in bau.waende if w.haus[-2:] == HAUS]
    bau.daecher[:] = [d for d in bau.daecher if d[0][-2:] == HAUS]
    waende_bauen(m, bau, lambda w: '#e6e3da', regel, zier)
    daecher_bauen(m, bau, lambda haus, P, neigung: dict(farbe='#85695c', mat='pfanne', traufe=0.75, ortgang=0.95, rinne='#6f5a4c', unter='#6a5242', grat=True))
    m.box('stein', (0.9, 8.0, -4.4), (1.5, 10.6, -3.8), '#8a5a48')
    m.box('stein', (0.83, 10.6, -4.47), (1.57, 10.68, -3.73), '#8d8a84')

    with m.at((0, PLATZ, 0)):
        for i, (x0, x1, z0, z1) in enumerate(((-9.15, -1.8, 3.85, 10.85), (-16.8, -9.45, -0.75, 6.25))):
            xm, zm = (x0 + x1) / 2, (z0 + z1) / 2
            tankdach(m, x0, x1, z0, z1, 3.85, 4.5, [(xm - 2.3, zm), (xm + 2.3, zm)], WEISS, (ROT, 3.93, 4.08), stuetze=(0.34, 0.34), sc='#e2e1dc', licht=(3, 2))
            rost(m, x0, x1, z0, z1, 4.5)
            tankinsel(m, xm, zm, 0, 6.2, 1.1)
            zapfsaeule(m, xm - 0.95 + i * 0.1, zm, 0, '#f2f1ec', ROT, ('Diesel', 'Super E10', 'Super', 'Super Plus'), str(1 + 2 * i), 5 + i)
            automat(m, xm + 1.05, zm, 0, ROT, 'Karte', 1.7)
            if m.visible:
                for z, yaw in ((z1 + 0.013, 0), (z0 - 0.013, 180)):
                    with m.at((xm, 0, z), yaw):
                        lettering(m, 'AVIA', -1.1, 4.16, 0.25, ROT, 0.012, mat='schaufenster', width=1.25)
                        lettering(m, 'XPRESS', 0.75, 4.16, 0.25, '#3a3d40', 0.012, mat='schaufenster', width=1.7)
                for x, yaw in ((x1 + 0.013, 90), (x0 - 0.013, -90)):
                    with m.at((x, 0, zm), yaw):
                        lettering(m, 'AVIA', 0, 4.16, 0.25, ROT, 0.012, mat='schaufenster', width=1.25)
        preismast(m, -19.4, 9.0, 72, ('AVIA', 'XPRESS'), (('Diesel', '1,559'), ('Super E10', '1,589'), ('Super', '1,649'), ('Super Plus', '1,719')),
                  b=1.75, h=5.3, unten=0.55, kopfgrund='#f4f3ee', kopfschrift=ROT, neigung=0.05, fuss=(ROT, ('24 Stunden',)), ziffer='#fff3d8')
        fahnenmast(m, -21.3, 8.0, (ROT, WEISS, WEISS), 6, 7.0, neigung=0.06)
        abfalleimer(m, -9.3, 7.6, '#7a2a2c')
        luftstation(m, 0.6, 2.4, 0)
        aufsteller(m, -3.4, 12.0, 20, (ROT, '#f4f1e8'), 9)
