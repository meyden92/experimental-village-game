"""Hauptstraße 19: Hamos Greek Taverna und Cozy Asiatisches Restaurant. Umriss und Dach: LoD2, Dachfarben, Glasdach und Parkplatz nach dem
Luftbild. Fassade, Aufteilung und Schilder sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening, ring, sill, window
from geschaeft import abfalleimer, aufsteller, fahrradstaender, klimageraet, pflanzenstand, schaufenster, schild, speisetafel, tischgruppe, tuer, vordach
from ort import Ort

IDS = {'DEBY_LOD2_62830495': 'Hauptstraße 19', 'DEBY_LOD2_62830499': 'Hauptstraße 19, Saal', 'DEBY_LOD2_101752370': 'Hauptstraße 19, Terrasse'}
ORT = Ort((-154.2, -212.4), (-136.8, -195.9), 0.75)
NUR_NAH = True
WAND, BLAU, ROT = '#ece6d8', '#1f4f86', '#8e1f1c'

fenster = window('#f0efea', (0.5,), (), leben='gardine')


def regel(w):
    L, h = w.laenge, w.haus[-4:]
    if h == '0495':
        oben = [(opening('rect', x, 4.1, 1.15, 1.4), fenster, 0.15) for x in reihe(w, 2.9)]
        if w.blick == 'v' and L > 6:
            links = w.p0[0] < 0
            unten = [(rect(x, 0.6, x + 2.2, 2.55), schaufenster('#e9e7e0' if links else '#2a2320', 2, 2.05, saat=(200 if links else 210) + i, art='gast'), 0.16)
                     for i, x in enumerate((0.7, 3.5) if links else (3.2, 6.0))]
            return unten + oben + [(opening('rect', 7.4 if links else 1.5, 0.03, 1.4, 2.35), tuer(BLAU if links else ROT), 0.25)]
        if w.blick == 'v':
            return [(opening('rect', L / 2, 4.1, 2.2, 1.5), fenster, 0.15), (rect(0.9, 0.6, L - 0.9, 2.55), schaufenster('#e9e7e0', 3, 2.05, saat=205, art='gast'), 0.16)]
        return oben + [(opening('rect', x, 0.95, 1.15, 1.35), fenster, 0.15) for x in reihe(w, 2.9)]
    if h == '2370' and w.blick == 'v':
        n = max(1, round(L / 6.0))
        return [(rect(0.25 + i * L / n, 0.35, (i + 1) * L / n - 0.25, 2.9), schaufenster('#6b6f70', 5, 2.3, saat=215 + i, art='gast'), 0.08) for i in range(n)]
    if h == '0499' and w.blick != 'v':
        return [(opening('rect', x, 1.1, 1.3, 1.3), fenster, 0.15) for x in reihe(w, 3.4)]
    return []


def zier(m, w, loecher):
    if not w.gelaende or not m.visible:
        return
    s = rect(0, -1.0, w.laenge, 0.35)
    for f in loecher:
        s = s.difference(f)
        if f.bounds[1] > 3 and w.haus.endswith('0495'):
            m.plate('putzglatt', ring(f, 0.12), 0, 0.02, '#f6f3ea')
            sill(m, f, '#bdb8ac', out=0.08)
    m.plate('putz', s, 0, 0.02, '#8f897c', sides=m.full)
    if w.haus.endswith('0495') and w.blick == 'v' and w.laenge > 6:
        if w.p0[0] < 0:
            vordach(m, 0.3, w.laenge - 0.1, 2.85, 1.1, 0.16, '#f3f1ea', BLAU)
            schild(m, 1.0, 3.12, 8.0, 3.85, BLAU, 'Hamos · Greek Taverna & Bar', '#f6f3ea', 0.36, 0.1, '#173a62', 'DejaVu Serif', 6.2)
        else:
            vordach(m, 0.1, w.laenge - 0.2, 2.85, 1.1, 0.16, '#3a2a24', ROT)
            schild(m, 0.7, 3.12, 7.9, 3.85, ROT, 'Cozy · Asiatisches Restaurant', '#f4d58a', 0.34, 0.1, '#5e1412', breite=6.2)
            speisetafel(m, 2.35, 0.9, 3.05, 2.3, 0.05, 206)
    if w.haus.endswith('0495') and w.blick == 'h':
        klimageraet(m, 4.0, 3.0)


def bauen(m: Model):
    bau = laden('hamos', ORT)
    waende_bauen(m, bau, lambda w: '#d9d2c2' if w.haus.endswith('0499') else '#8b8f8e' if w.haus.endswith('2370') else WAND, regel, zier)

    def stil(haus, P, neigung):
        if haus.endswith('2370'):
            return dict(farbe='#a9b4b8', mat='metall', traufe=0.25, ortgang=0.1, unter='#d8dad6')
        return dict(farbe='#a4583a' if haus.endswith('0495') else '#8c4838', mat='pfanne', traufe=0.7, ortgang=0.5, t=0.18, rinne='#7a5a4a', unter='#b9a88c', grat=True)

    daecher_bauen(m, bau, stil)
    m.box('stein', (-6.4, 8.6, -7.8), (-5.7, 11.3, -7.1), '#8a5240')
    m.box('stein', (-6.48, 11.3, -7.88), (-5.62, 11.4, -7.02), '#8d8a84')
    for i, x in enumerate((-10.6, -7.6, -4.9)):
        tischgruppe(m, x, 3.4, 0, 4, (BLAU, '#f3f1ea', BLAU)[i], 220 + i)
    for i, x in enumerate((6.2, 9.2)):
        tischgruppe(m, x, 3.4, 0, 4, (ROT, '#e9d9a6')[i], 224 + i)
    for i, x in enumerate((-12.4, 0.0, 11.4)):
        pflanzenstand(m, x, 1.8, 0, 1.0, 226 + i)
    # Glasdach über der Terrasse, wie es das Luftbild zeigt
    for x in (3.6, 7.5, 11.4):
        m.tube('metall', [(x, -0.3, 4.7), (x, 2.75, 4.7)], 0.05, '#c9ccca', 8)
        m.box('metall', (x - 0.04, 2.72, 1.1), (x + 0.04, 2.84, 4.85), '#c9ccca')
    m.box('metall', (3.5, 2.74, 4.65), (11.5, 2.86, 4.77), '#c9ccca')
    m.box('metall', (3.5, 2.86, 1.1), (11.5, 2.89, 4.95), '#8b98a2')
    aufsteller(m, -2.6, 2.7, -14, (BLAU, '#f6f3ea'), 229)
    aufsteller(m, 3.6, 2.9, 10, (ROT, '#f4e6b8'), 230)
    abfalleimer(m, 1.8, 1.6)
    fahrradstaender(m, 15.4, 5.6, 0, 5)
