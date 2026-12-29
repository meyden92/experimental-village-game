"""Tankstelle Seitle, Hauptstraße 14. Umriss und Dächer: LoD2. Tankdach, Preistafel, Fahnenmasten und Straßenseite nach Straßenfotos
vom 11. April 2025 (Mapillary, CC BY-SA, nur angesehen), Module und Beet nach dem Luftbild. Seiten und Rückseite sind ergänzt."""
import numpy as np
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening, ring, sill, window
from geschaeft import abfalleimer, aufsteller, fahnenmast, mastschild, rollo, schaufenster, schild, tuer
from ort import Ort
from tankstelle import automat, luftstation, preismast, tankdach, tankinsel, zapfsaeule
from teile import solarfeld

IDS = {'DEBY_LOD2_3961695': 'Tankstelle Seitle', 'DEBY_LOD2_3961801': 'Tankstelle Seitle, Halle', 'DEBY_LOD2_101751676': 'Tankstelle Seitle, Tankdach'}
ORT = Ort((-276.4, -245.6), (-291.0, -260.4), 0.95)
NUR_NAH = True
HAUS, HALLE, DACH = '95', '01', '76'
GELB, HELL = '#e6d7a4', '#dcd8cc'

fenster = window('#f0efeb', (0.5,), (), leben='gardine')


def halltor(m, f):
    x0, y0, x1, y1 = f.bounds
    m.plate('lack', f, 0, 0, '#a9adab', sides=False)
    if not m.full:
        return
    for i, y in enumerate(np.arange(y0, y1 - 0.1, 0.5)):
        m.box('lack', (x0 + 0.02, y + 0.015, 0), (x1 - 0.02, min(y + 0.485, y1), 0.025), '#b4b8b5', skip='z-')
        if i == 3:
            for q in np.linspace(x0 + 0.3, x1 - 0.95, 4):
                m.box('glas', (q, y + 0.1, 0.025), (q + 0.65, y + 0.4, 0.03), '#ffffff', skip='z-')


def regel(w):
    h, L = w.haus[-2:], w.laenge
    if h == DACH:
        return []
    if h == HAUS and w.blick == 'v':
        r = [(opening('rect', x, 4.35, 1.25, 1.4), rollo('#a7a9a8', s, fenster), 0.14) for x, s in zip((2.2, 5.6, 9.0, 12.4, 15.8, 18.8), (0.6, 0.35, 1, 0.5, 0.15, 0.6))]
        return r + [(rect(1.0, 0.55, 4.6, 2.75), schaufenster('#f2f1ec', 3, saat=21, art='regal'), 0.14),
                    (rect(5.4, 0.04, 6.7, 2.75), schaufenster('#f2f1ec', 1, 2.15, saat=22, tuer=0), 0.18),
                    (rect(7.0, 0.55, 10.6, 2.75), schaufenster('#f2f1ec', 3, saat=23, art='regal', plakate=2, farben=('#2f5d9a', '#e0a21f')), 0.14),
                    (rect(11.6, 0.55, 15.2, 2.75), schaufenster('#f2f1ec', 3, saat=24, art='buero'), 0.14),
                    (opening('rect', 17.6, 0.95, 1.3, 1.45), fenster, 0.14)]
    if h == HAUS and w.gelaende and L > 10 and w.blick in 'lr':
        r = [(opening('rect', x, 4.35, 1.2, 1.4), rollo('#a7a9a8', 0.3, fenster), 0.14) for x in (2.9, 8.6)]
        r += [(opening('rect', x, 7.5, 1.1, 1.3), fenster, 0.14) for x in (4.6, 6.9)]
        r += [(opening('rect', 2.9, 0.95, 1.3, 1.45), fenster, 0.14)]
        return r + ([(rect(6.6, 0.55, 10.2, 2.75), schaufenster('#f2f1ec', 3, saat=25), 0.14)] if w.blick == 'l' else [(opening('rect', 8.6, 0.02, 1.0, 2.2), tuer('#7c6a52'), 0.15)])
    if h == HALLE and w.blick == 'l':
        return [(rect(x, 0.03, x + 3.6, 3.7), halltor, 0.2) for x in (2.0, 7.0)] + \
               [(opening('rect', 13.3, 0.02, 1.0, 2.15), tuer('#a9adab'), 0.15)] + [(rect(x, 2.2, x + 1.8, 3.1), fenster, 0.12) for x in (15.0, 17.4)]
    if h == HALLE and w.gelaende and L > 8:
        return [(rect(a - 0.9, 2.3, a + 0.9, 3.1), fenster, 0.12) for a in reihe(w, 3.8)]
    return []


def zier(m, w, loecher):
    if w.haus[-2:] == DACH or not m.visible:
        return
    if w.haus[-2:] == HAUS and w.gelaende:
        for f in loecher:
            m.plate('putzglatt', ring(f, 0.11), 0, 0.02, '#f1eee2', sides=m.full)
            if f.bounds[1] > 0.3:
                sill(m, f, '#c9c5bc', out=0.08)
    if w.gelaende and w.umriss.bounds[1] < 0.5:
        s = rect(0, -1.0, w.laenge, 0.32)
        for f in loecher:
            s = s.difference(f)
        m.plate('putz', s, 0, 0.02, '#a39a88', sides=m.full)
    if w.haus[-2:] == HAUS and w.blick == 'v':
        schild(m, 6.4, 3.12, 11.4, 3.78, '#f4f2ea', 'Tankstelle Seitle', '#2c3f63', 0.5, 0.14, breite=4.3)


def bauen(m: Model):
    bau = laden('seitle', ORT)
    # Das Tankdach entsteht unten als Platte auf zwei Stützen
    bau.waende[:] = [w for w in bau.waende if w.haus[-2:] != DACH]
    bau.daecher[:] = [d for d in bau.daecher if d[0][-2:] != DACH]
    waende_bauen(m, bau, lambda w: GELB if w.haus[-2:] == HAUS else HELL, regel, zier)

    def stil(haus, P, neigung):
        if haus[-2:] == HAUS:
            vorn = np.mean([p[2] for p in P]) > -6
            return dict(farbe='#8a5544' if vorn else '#a8694c', mat='biber', traufe=0.6, ortgang=0.35, rinne='#7a5a48', unter='#e9e2d0', grat=True)
        return dict(farbe='#ad7350', mat='pfanne', traufe=0.4, ortgang=0.3, rinne='#8c8f8e', unter='#cfc8b8', grat=True)

    daecher_bauen(m, bau, stil)
    # Module: Rückseite des Hauses, beide Seiten der Halle
    h = np.array((0, 4.63, 5.5)) / np.hypot(4.63, 5.5)
    solarfeld(m, (4.6, 8.05, -11.15), (-9.9, 8.05, -11.15), 0, tuple(h * 5.9), 3, 14, '#8f969c')
    for zz in (-12.6, -22.4):
        solarfeld(m, (-1.7, 5.68, zz - 8.6), (-1.7, 5.68, zz), 0, (6.6, 0.81, 0), 4, 8, '#8f969c')
        solarfeld(m, (12.7, 5.72, zz), (12.7, 5.72, zz - 8.6), 0, (-6.6, 0.76, 0), 4, 8, '#c5c9c8')
    # Tankdach: hellgrau auf zwei breiten Pfeilern
    tankdach(m, -5.3, 4.7, 0.8, 8.8, 4.35, 5.05, [(-3.1, 4.8), (2.5, 4.8)], '#cfd0cc', stuetze=(0.95, 0.42), sc='#c3c4c0', licht=(3, 2))
    tankinsel(m, -0.3, 4.8, 0, 7.6, 1.1)
    zapfsaeule(m, -1.6, 4.8, 0, sorten=('Diesel', 'Super'), band='#2c4f86', nummer='1', saat=3)
    zapfsaeule(m, 1.0, 4.8, 0, sorten=('Diesel', 'Super'), band='#2c4f86', nummer='2', saat=4)
    automat(m, -0.3, 1.6, 0, titel='Tankautomat')
    luftstation(m, 7.4, 0.8, 0)
    # Preistafel neben dem Beet, quer zur Straße, damit beide Fahrtrichtungen sie lesen
    preismast(m, -13.0, 11.6, 62, ('24 STUNDEN', 'günstig tanken'), (('Diesel', '1,549'), ('Super', '1,639')), b=1.75, h=3.9, unten=1.15,
              grund='#f3f3ee', kopfgrund='#f3f3ee', kopfschrift='#2c4f86', neigung=0.09, bein='#8b8f91', ziffer='#ff5a36')
    for i, (x, z) in enumerate(((-15.2, 12.2), (-17.0, 11.9), (-18.8, 11.6), (-20.6, 11.3))):
        fahnenmast(m, x, z, (), i, 7.2, neigung=0.035 - 0.02 * (i % 3))
    abfalleimer(m, 3.7, 2.0)
    aufsteller(m, -6.6, 1.6, 12, ('#2c4f86', '#f2f1ea'), 8)
    # Büroschild gegenüber an der Hauptstraße 9, weiße Tafel zwischen Steinen nach den Straßenfotos, Name aus Overture Maps
    x, z = ORT.lokal(-258.9, -265.1)
    with m.at((x, -0.55, z)):
        mastschild(m, 0, 0, 90, 1.5, 0.7, 1.7, '#f6f6f2', (('Seitz und Partner', 0.17), ('Steuerberater', 0.2), ('Hauptstraße 9', 0.12)), '#33475a', '#9aa0a2')
