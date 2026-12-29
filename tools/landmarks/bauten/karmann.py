"""Gastwirtschaft Zum Karmann, Augsburger Straße 140 in Grasheim. Umriss und Dach: LoD2, Dachfarben und Hof nach dem Luftbild.
Ein freies Foto gibt es nicht: Fenster, Farben, Schilder und Biergarten sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening, ring, sill, window
from geschaeft import abfalleimer, aufsteller, fahrradstaender, mastschild, pflanzenstand, schaufenster, schild, tischgruppe, tuer
from ort import Ort

IDS = {'DEBY_LOD2_3883830': 'Zum Karmann', 'DEBY_LOD2_3883902': 'Zum Karmann, Anbau', 'DEBY_LOD2_3883903': 'Zum Karmann, Saal',
       'DEBY_LOD2_101751296': 'Zum Karmann, Schuppen', 'DEBY_LOD2_101751382': 'Zum Karmann, Schuppen'}
ORT = Ort((-2747.0, 653.5), (-2752.1, 641.9), 2.05)
NUR_NAH = True
WAND, HOLZ = '#e9dfc6', '#5a4030'

fenster = window('#f0efea', (0.5,), (0.68,), leben='gardine')


def regel(w):
    L, h = w.laenge, w.haus[-4:]
    if h == '3830':
        oben = [(opening('rect', x, 4.0, 1.1, 1.45), fenster, 0.16) for x in reihe(w, 2.9)]
        if w.blick == 'v':
            stube = [(rect(x, 0.95, x + 1.7, 2.45), schaufenster(HOLZ, 2, 1.95, saat=180 + i, art='gast'), 0.16) for i, x in enumerate((1.0, 3.4, 8.9))]
            return stube + oben + [(opening('rect', 6.9, 0.03, 1.35, 2.35), tuer(HOLZ), 0.25)] + [(opening('rect', x, 7.7, 1.0, 1.3), fenster, 0.16) for x in (4.7, 7.9)]
        if w.blick == 'l':
            return oben + [(rect(x, 0.95, x + 1.7, 2.45), schaufenster(HOLZ, 2, 1.95, saat=184 + i, art='gast'), 0.16) for i, x in enumerate((1.3, 4.9, 8.5, 11.5))]
        if w.blick == 'h':
            return oben + [(opening('rect', x, 7.7, 1.0, 1.3), fenster, 0.16) for x in (4.7, 7.9)]
        return oben
    if h == '3903' and L > 20:
        r = [(opening('rect', x, 1.0, 1.1, 1.5), fenster, 0.16) for x in ((2.0, 5.0) if w.blick == 'v' else reihe(w, 3.6))]
        if w.blick == 'v':
            r += [(rect(23.4, 0.03, 26.0, 2.9), tor, 0.18)]
        return r + [(opening('rect', x, 3.6, 0.95, 1.1), fenster, 0.16) for x in reihe(w, 4.4)]
    if h == '1296' and w.blick == 'v':
        return [(rect(1.0 + i * 4.4, 0.03, 4.4 + i * 4.4, 3.0), tor, 0.15) for i in range(3)]
    return []


def tor(m, f):
    x0, y0, x1, y1 = f.bounds
    m.plate('holz', f, -0.02, 0, '#6b4a32', sides=False)
    if m.full:
        x = x0
        while x < x1 - 0.05:
            m.box('holz', (x, y0, 0), (min(x + 0.17, x1), y1, 0.025), '#74523a', skip='z-')
            x += 0.185


def zier(m, w, loecher):
    if not w.gelaende or not m.visible:
        return
    s = rect(0, -1.0, w.laenge, 0.55)
    for f in loecher:
        s = s.difference(f)
        x0, y0, x1, y1 = f.bounds
        if y0 > 0.5 and w.haus.endswith('3830'):
            m.plate('putzglatt', ring(f, 0.14), 0, 0.02, '#c9a86a')
            sill(m, f, '#b9b3a4', out=0.08)
    m.plate('putz', s, 0, 0.025, '#9a8f7c', sides=m.full)
    if w.haus.endswith('3830') and w.blick == 'v':
        schild(m, 2.6, 2.95, 10.0, 3.7, '#f1e6c8', 'Zum Karmann', '#5a2a18', 0.52, 0.08, HOLZ, 'DejaVu Serif', 5.0)
        for x in (5.95, 7.85):
            m.box('schaufenster', (x - 0.08, 2.0, 0.02), (x + 0.08, 2.32, 0.18), '#ffe2a0')
        # Speisekarte im Kasten neben der Tür
        m.box('holz', (8.15, 1.25, 0), (8.7, 1.95, 0.06), HOLZ)
        m.box('schaufenster', (8.2, 1.3, 0.06), (8.65, 1.9, 0.066), '#f1ead6')


def bauen(m: Model):
    bau = laden('karmann', ORT)
    waende_bauen(m, bau, lambda w: WAND if w.haus.endswith(('3830', '3902')) else '#6b4a36' if w.haus.endswith('1296') else '#ddd3be', regel, zier,
                 mat=lambda w: 'holz' if w.haus.endswith('1296') else 'putz')

    def stil(haus, P, neigung):
        if haus.endswith(('1296', '1382', '3902')):
            return dict(farbe='#8a6a58', mat='trapez', traufe=0.35, ortgang=0.2, unter='#8a6a4c')
        return dict(farbe='#7f5a4c' if haus.endswith('3830') else '#a55c3c', mat='pfanne', traufe=0.75, ortgang=0.5, t=0.18, rinne='#6f5344', unter='#8a6a4c', grat=True)

    daecher_bauen(m, bau, stil)
    for x, z, y in ((1.4, -6.0, 12.9), (-2.2, -10.2, 12.2), (14.5, -6.4, 10.9)):
        m.box('stein', (x - 0.32, y - 2.6, z - 0.32), (x + 0.32, y + 0.9, z + 0.32), '#8a5240')
        m.box('stein', (x - 0.4, y + 0.9, z - 0.4), (x + 0.4, y + 1.0, z + 0.4), '#8d8a84')
    # Biergarten auf der Wiese hinter der Hecke, der Hof bleibt für die Autos aus dem Luftbild frei
    for i, (x, z, c) in enumerate(((-7.4, -21.2, '#f0e6cc'), (-9.2, -17.1, None), (-9.2, -12.2, '#f0e6cc'), (-9.2, -7.2, None))):
        tischgruppe(m, x, z, 90, 6, c, 190 + i)
    pflanzenstand(m, 4.6, 0.9, 0, 1.4, 194)
    aufsteller(m, 0.2, 1.9, 12, ('#2f3a35', '#f1ead6'), 195)
    abfalleimer(m, 2.4, 0.8)
    fahrradstaender(m, -3.6, 1.2, 0, 4)
    mastschild(m, -8.4, 5.2, 90, 1.9, 1.5, 2.9, '#5a2a18', (('ZUM KARMANN', 0.2), ('Gastwirtschaft', 0.14), ('Biergarten', 0.12)), '#f1e6c8', HOLZ, 'DejaVu Serif')
