"""Hofstetter Hof im Freilichtmuseum "Haus im Moos": Hof aus Grasheim, Zustand um 1923, mit Backhaus und Bauerngarten.

Umrisse und Dächer nach den amtlichen Daten, Fassaden nach Fotos von Calistemon (CC BY-SA 4.0, nur angesehen).
Lokale Achsen: z zeigt vom Giebel des Wohnhauses zum Weg, -x zur Hofseite, x zur Wiese im Norden.
"""
import numpy as np
from shapely.geometry import Polygon, box as rect
from shapely.ops import unary_union

from bau import Model, downpipe, gutter, opening, panel_door, srgb, unit
from moos import (abplatzer, bretter, brettertor, dielenweg, fenster, fensterblock, first, infotafel, kern, risse, staketen, ziegel)
from ort import Ort

IDS = ['DEBY_LOD2_4111896', 'DEBY_LOD2_4111920', 'DEBY_LOD2_4111908']
NUR_NAH = True
ORT = Ort((3592.245, 796.423), (3590.058, 790.904), -2.6)
EBEN = [[-3.6, 3.4, -13.2, 0.4, 0.04]]            # der Boden darf nicht durch die Dielen ragen
KALK, GRUEN, GRAU = '#f6f5f1', '#64784a', '#888b8e'
TON = ['#5e433a', '#523a33', '#6b493c', '#483530', '#5c473d']
SCHEUNE = ['#704a3d', '#603e35', '#7c5345', '#543830', '#6b4b40']
RINNE = '#6d7579'
loch = lambda x, y, w, h: opening('rect', x, y, w, h)


def wand(m, a, b, umriss, loecher=(), lade=None, saat=1, fasche=True, farbe=KALK, schaden=8, hohl=False, offen=()):
    with m.facing(a, b) as L:
        u = umriss if isinstance(umriss, Polygon) else rect(0, -0.8, L, umriss)
        m.wall(u, loecher, farbe, 'putzglatt', hohl=hohl, offen=offen)
        if not m.visible:
            return
        for i, l in enumerate(loecher):
            if l[0].bounds[1] > 0.5 and fasche and l[0].area > 0.1:
                fensterblock(m, l[0], lade, saat * 10 + i, riegel=False, breite=0.36 if l[0].area > 0.6 else 0.27)
        frei = u.buffer(-0.05).difference(unary_union([l[0].buffer(0.09) for l in loecher]))
        risse(m, 0.1, L - 0.1, 0.4, min(2.7, u.bounds[3] - 0.2), schaden, saat, nur=frei)
        abplatzer(m, 0.05, L - 0.05, 0.02, 0.7, schaden, saat, nur=frei)
        # Spritzwasser am Fuß
        abplatzer(m, 0.05, L - 0.05, -0.05, 0.22, int(L * 2.5), saat + 90, '#b3aa97', 0.09, nur=frei)


def holzwand(m, a, b, umriss, saat, farbe=GRAU, sockel=True, **kw):
    with m.facing(a, b) as L:
        if m.lod == 2:
            m.plate('holz', umriss, 0, 0, farbe, sides=False)
            return
        # hinter den Brettern dunkel und dicht, damit die Wand Schatten wirft
        m.wall(umriss.union(rect(0, -0.8, L, 0.2)) if sockel else umriss, (), '#4b463e', 'holz')
        bretter(m, umriss.difference(rect(-1, -2, L + 1, 0.22)) if sockel else umriss, farbe, saat=saat, **kw)
        if sockel:
            m.box('putz', (0, -0.8, 0), (L, 0.22, 0.05), '#dedbd2', bevel=0.02, skip='z-')


def wohnhaus(m: Model):
    f1, f2, L = 5.85, -0.18, 12.82
    glas, klein = fenster(gardine=0.55), fenster(gardine=0.0)
    giebel = Polygon([(0, -0.8), (6, -0.8), (6, 2.93), (3 + f2, f1), (0, 3.22)])
    tuer = panel_door('#7f9455', 1, ((0.03, 0.3), (0.35, 0.62), (0.67, 0.96)), mat='lack')
    wand(m, (-3, 0), (3, 0), giebel, [(loch(1.65, 1.12, 0.78, 0.98), glas, 0.1), (loch(3.05, 1.12, 0.78, 0.98), glas, 0.1), (loch(4.62, 1.12, 0.78, 0.98), glas, 0.1),
                                       (loch(3.0, 3.35, 0.58, 0.74), fenster(sprossen=(0.5,), gardine=0.4), 0.1)], GRUEN, 1, hohl=True)
    # Hofseite, u läuft von der Scheune zum Weg
    hof = [(loch(L - d, 1.52, 0.52, 0.82), klein, 0.1) for d in (0.78, 2.63, 6.9, 9.07, 12.1)]
    # Beide Haustüren stehen offen, die Räume dahinter baut hofstetter_innen.py. Nur in der Ferne sind sie zu.
    offen = [loch(L - 4.5, 0.12, 0.86, 2.4), loch(L - 10.65, 0.12, 0.84, 2.3)]
    zu = (tuer, brettertor('#4e5f3c', 7))
    hof += [(q, None if m.full else t, 0.02) for q, t in zip(offen, zu)]
    wand(m, (-3, -L), (-3, 0), 3.2, hof, GRUEN, 2, schaden=16, hohl=True, offen=offen)
    for d in (4.5, 10.65):
        m.box('stein', (-3.55, -0.5, -d - 0.5), (-2.8, 0.1, -d + 0.5), '#aaa498', bevel=0.03, skip='y-')
    wand(m, (3, 0), (3, -4.5), 2.92, [(loch(1.15, 1.25, 0.62, 0.8), klein, 0.1), (loch(3.35, 1.25, 0.62, 0.8), klein, 0.1)], GRUEN, 3, hohl=True)
    wand(m, (3, -8.14), (3, -L), 2.92, [(loch(0.75, 1.25, 0.62, 0.8), klein, 0.1), (loch(3.0, 1.25, 0.62, 0.8), klein, 0.1)], GRUEN, 4, hohl=True)
    wand(m, (3, -L), (-3, -L), Polygon([(0, -0.8), (6, -0.8), (6, 3.2), (3 - f2, f1), (0, 2.93)]), (), None, 5, hohl=True)
    # Backstubenanbau nach Norden
    wand(m, (5.2, -4.5), (5.2, -8.14), 2.28, [(loch(1.65, 1.5, 0.26, 0.28), fenster(sprossen=(), fluegel=()), 0.12)], None, 6)
    wand(m, (3, -4.5), (5.2, -4.5), Polygon([(0, -0.8), (2.2, -0.8), (2.2, 2.28), (0, 2.97)]), (), None, 7)
    wand(m, (5.2, -8.14), (3, -8.14), Polygon([(0, -0.8), (2.2, -0.8), (2.2, 2.97), (0, 2.28)]), (), None, 8)

    s, v = 0.09, 0.16
    ziegel(m, [(-3.32, 2.92, -L), (-3.32, 2.92, v), (f2, f1, v), (f2, f1, -L)], TON, sack=s, saat=21, flechte=0.18)
    ziegel(m, [(3.3, 2.65, v), (3.3, 2.65, -L), (f2, f1, -L), (f2, f1, v)], TON, sack=s, saat=22, flechte=0.3)
    ziegel(m, [(5.45, 2.24, -4.34), (5.45, 2.24, -8.3), (2.9, 3.04, -8.3), (2.9, 3.04, -4.34)], TON, saat=23, flechte=0.3)
    first(m, (f2, f1 + 0.03, -L), (f2, f1 + 0.03, v), TON, s)
    if not m.visible:
        m.box('stein', (0.45, 4.5, -3.75), (0.95, 6.7, -3.25), '#ffffff')
        return
    ortgang(m, [(-3.32, 2.92), (f2, f1), (3.3, 2.65)], v)
    gutter(m, (-3.4, 2.88, -L), (-3.4, 2.88, 0.2), RINNE, r=0.07)
    downpipe(m, (-3.4, 2.8, 0.02), (-1, 0, 0), 0.33, 0.05, RINNE, 0.045)
    gutter(m, (3.38, 2.61, 0.2), (3.38, 2.61, -4.3), RINNE, r=0.07)
    # gekalkter Kamin, aus Stoffen, die nicht ins Himmelslicht zählen: Sonst liegt darunter ein heller Fleck an der Zimmerdecke
    m.box('putzglatt', (0.45, 4.6, -3.75), (0.95, 6.62, -3.25), '#efece4', bevel=0.015, skip='y-')
    m.box('putzglatt', (0.4, 6.62, -3.8), (1.0, 6.7, -3.2), '#c4beb1', bevel=0.02)
    m.box('lack', (0.55, 6.7, -3.65), (0.85, 6.705, -3.35), '#121110')


def ortgang(m, punkte, z, farbe='#8f887c'):
    """Windbrett am Giebel, punkte = (x, y) der Dachlinie"""
    for a, b in zip(punkte, punkte[1:]):
        p = Polygon([(a[0], a[1] - 0.16), (b[0], b[1] - 0.16), (b[0], b[1] + 0.02), (a[0], a[1] + 0.02)])
        with m.at((0, 0, z - 0.012)):
            m.plate('holz', p, 0, 0.022, farbe, back=True)


def scheune(m: Model):
    # Hofwand mit Stalltür, Eisenfenster und Tor
    a = -9.95
    gitter = fenster('#3a3f3b', (0.34, 0.67), fluegel=(0.25, 0.5, 0.75))
    luft = [(loch(x, 2.5, 0.16, 0.17), brettertor('#15120f', baender=False), 0.2) for x in (0.67, 1.75, 2.65)]
    wand(m, (a, -19.03), (-1.9, -19.03), 3.4,
         [(loch(1.05, 0.05, 0.95, 1.82), brettertor('#35563c', 8), 0.12), (loch(2.8, 1.15, 0.68, 0.7), gitter, 0.12),
          (loch(5.92, 0.03, 2.9, 2.62), brettertor('#2c4a34', 9, (5.95, 0.12, 6.75, 1.9)), 0.1), *luft], None, 11, fasche=False, schaden=14)
    # Südgiebel: unten gekalkte Ziegel, oben schwarze Bretter mit Luke
    f = lambda x, saat: (loch(x, 1.1, 0.5, 0.85), fenster(sprossen=(0.34, 0.67)), 0.14)
    wand(m, (a, -25.62), (a, -19.03), 3.3, [f(1.8, 1), f(4.75, 2)], None, 12, schaden=14)
    dreieck = Polygon([(0, 3.28), (6.6, 3.28), (6.6, 3.4), (3.25, 6.5), (0, 3.45)])
    with m.facing((a, -25.62), (a, -19.03)):
        if m.lod == 2:
            m.plate('holz', dreieck, 0, 0, GRAU, sides=False)
        else:
            m.wall(dreieck, (), '#2a2723', 'holz')
            bretter(m, dreieck, '#3d3832', saat=31, streu=0.3, unten=0.05, breite=(0.15, 0.24))
            if m.full:
                bretter(m, rect(2.95, 3.9, 3.75, 4.9), '#37322d', saat=32, vor=0.034)
                for y in (4.08, 4.7):
                    m.box('metall', (2.97, y - 0.02, 0.066), (3.4, y + 0.02, 0.072), '#1b1b1b')
    # Westseite: rechts gekalkt, links Bretter bis unter den kleinen Giebel
    wand(m, (-5.0, -25.62), (a, -25.62), 3.45, (), None, 13, schaden=14)
    holzwand(m, (5.0, -25.62), (-5.0, -25.62), Polygon([(0, 0), (10, 0), (10, 3.45), (6.85, 3.45), (3.42, 5.5), (0, 2.76)]), 33)
    holzwand(m, (4.95, -12.95), (5.0, -25.62), rect(0, 0, 12.67, 2.78), 34)
    holzwand(m, (-1.9, -19.05), (-1.9, -12.8), rect(0, 0, 6.25, 3.44), 35)
    wand(m, (-1.9, -12.88), (4.95, -12.88), Polygon([(0, -0.8), (6.85, -0.8), (6.85, 2.76), (3.42, 5.5), (0, 3.44)]), (), None, 14, schaden=0)
    # Giebelchen, wo der hohe First über den niedrigen ragt
    holzwand(m, (1.6, -21.25), (1.6, -23.48), Polygon([(0, 5.2), (2.23, 5.2), (1.12, 6.5)]), 36, sockel=False)

    s = 0.2
    ziegel(m, [(-10.1, 3.14, -18.8), (-1.9, 3.14, -18.8), (1.72, 5.5, -21.3), (1.72, 6.53, -22.37), (-10.1, 6.53, -22.37)], SCHEUNE, sack=s, saat=24, flechte=0.15)
    ziegel(m, [(-1.9, 3.18, -25.92), (-10.1, 3.18, -25.92), (-10.1, 6.53, -22.37), (1.72, 6.53, -22.37), (1.72, 5.5, -23.46)], SCHEUNE, sack=s, saat=25, flechte=0.3)
    ziegel(m, [(5.22, 2.55, -12.72), (5.22, 2.55, -25.8), (1.53, 5.53, -25.8), (1.53, 5.53, -12.72)], SCHEUNE, sack=0.1, saat=26, flechte=0.15)
    ziegel(m, [(-2.2, 3.26, -19.0), (-2.2, 3.26, -12.72), (1.53, 5.53, -12.72), (1.53, 5.53, -21.4)], SCHEUNE, sack=0.05, saat=27)
    ziegel(m, [(1.53, 5.53, -25.8), (-2.0, 3.35, -25.8), (1.53, 5.53, -23.35)], SCHEUNE, saat=28, lauf=(0, 0, 1))
    first(m, (-10.1, 6.56, -22.37), (1.72, 6.56, -22.37), SCHEUNE, s, saat=5)
    first(m, (1.53, 5.56, -12.72), (1.53, 5.56, -21.3), SCHEUNE, 0.04, saat=6)
    if m.visible:
        for (z0, y0), (z1, y1) in (((-18.8, 3.14), (-22.37, 6.53)), ((-22.37, 6.53), (-25.92, 3.18))):
            with m.facing((-10.13, -30), (-10.13, -10)):
                u0, u1 = z0 + 30, z1 + 30
                q = [(u0, y0 - 0.17), (u1, y1 - 0.17), (u1, y1 + 0.02), (u0, y0 + 0.02)]
                m.plate('holz', Polygon(q), 0, 0.024, '#9a9287', back=True)
        gutter(m, (-1.9, 3.12, -26.0), (-10.1, 3.12, -26.0), RINNE, r=0.065)
        downpipe(m, (-5.4, 3.04, -26.0), (0, 0, -1), 0.36, 0.05, RINNE, 0.045)


def backhaus(m: Model):
    """kleines Backhaus an der Gartenecke: Spitzbogen zum Weg, Kamin mit eigenem Ziegeldach"""
    x0, x1, z0, z1 = -2.97, -0.47, 12.06, 13.89
    zm, b = (z0 + z1) / 2, z1 - z0
    tr, fi, ue = 1.5, 2.62, 0.16
    # Spitzbogen aus zwei Kreisen
    w, ks = 0.74, 1.35
    t = np.linspace(0, np.arccos(0.5), 9)
    rechts = [(w * np.cos(q) - w / 2, ks + w * np.sin(q)) for q in t]
    bogen = Polygon([(w / 2 + x, y) for x, y in [(-w / 2, 0.02), (w / 2, 0.02), *rechts, *[(-x, y) for x, y in rechts[::-1]]]])
    from shapely import affinity
    bogen = affinity.translate(bogen, b / 2 - w / 2, 0)
    g = Polygon([(0, -0.8), (b, -0.8), (b, tr - 0.05), (b / 2, fi - 0.08), (0, tr - 0.05)])

    def nische(m, s):
        m.plate('putz', s, 0, 0, '#8d877b', sides=False)
        if m.full:
            m.plate('putz', s.intersection(rect(-9, 0, 9, 0.62)), 0, 0.12, '#d8d3c6')
            m.plate('metall', rect(b / 2 - 0.2, 0.72, b / 2 + 0.2, 1.12), 0, 0.03, '#1d1c1b')
            m.plate('lack', s.intersection(rect(-9, 1.12, 9, 2.2)), 0.001, 0.001, '#2c2823', sides=False)

    wand(m, (x0, z0), (x0, z1), g, [(bogen, nische, 0.55)], None, 41, fasche=False, schaden=8)
    wand(m, (x0, z1), (x1, z1), tr - 0.05, (), None, 42, schaden=7)
    wand(m, (x1, z1), (x1, z0), g, (), None, 43, schaden=5)
    wand(m, (x1, z0), (x0, z0), tr - 0.05, (), None, 44, schaden=5)
    n = (fi - tr) / (b / 2)
    y = tr - n * ue
    a, c = x0 - 0.13, x1 + 0.13
    ton = ['#5b4238', '#4d3932', '#664839', '#45342f']
    ziegel(m, [(a, y, z1 + ue), (c, y, z1 + ue), (c, fi, zm), (a, fi, zm)], ton, breite=0.21, reihe=0.23, saat=45, flechte=0.3)
    ziegel(m, [(c, y, z0 - ue), (a, y, z0 - ue), (a, fi, zm), (c, fi, zm)], ton, breite=0.21, reihe=0.23, saat=46, flechte=0.3)
    first(m, (a, fi + 0.03, zm), (c, fi + 0.03, zm), ton, r=0.095)
    # Kamin
    kx = x0 + 0.62
    m.box('putz', (kx - 0.2, 1.9, zm - 0.2), (kx + 0.2, 3.1, zm + 0.2), '#e6e2d8', bevel=0.012, skip='y-')
    if m.visible:
        if m.full:
            for s in (-1, 1):
                m.plate('lack', rect(kx - 0.1, 2.92, kx + 0.1, 3.1), zm + s * 0.201, zm + s * 0.201, '#171412', sides=False)
                with m.facing((kx + s * 0.201, zm + s * 0.12), (kx + s * 0.201, zm - s * 0.12)) as L:
                    m.plate('lack', rect(0, 2.92, L, 3.1), 0, 0, '#171412', sides=False)
        for s in (1, -1):
            q = [(kx - s * 0.3, 3.1, zm + s * 0.27), (kx + s * 0.3, 3.1, zm + s * 0.27), (kx + s * 0.3, 3.36, zm), (kx - s * 0.3, 3.36, zm)]
            ziegel(m, q, ton, breite=0.15, reihe=0.19, saat=47 + s)
        first(m, (kx - 0.3, 3.38, zm), (kx + 0.3, 3.38, zm), ton, r=0.07)


def garten(m: Model):
    neu = '#b59a70'
    # vorn neu, zur Wiese hin schon grau
    staketen(m, [(-2.98, 0.12), (-2.98, 12.0)], farbe=neu, saat=51)
    staketen(m, [(-2.98, 13.95), (-3.0, 15.62), (12.4, 15.6)], farbe=neu, saat=52)
    staketen(m, [(12.4, 15.6), (18.0, 15.58), (18.2, 2.0)], farbe=neu, saat=53, alt=0.75)
    staketen(m, [(18.2, 2.0), (3.06, 0.1)], farbe=neu, saat=54, alt=0.2)
    for i, z in enumerate((5.2, 9.9)):
        dielenweg(m, (0.2, z), (17.2, z), 60 + i)
    dielenweg(m, (8.6, 14.9), (8.6, 2.2), 63)
    if m.visible:
        # Regenfass
        prof = [(0.27, 0.0), (0.33, 0.25), (0.35, 0.45), (0.33, 0.66), (0.27, 0.9)]
        m.lathe('holz', prof, (15.4, 0, 3.2), '#8a8377', 20)
        for y, r in ((0.1, 0.297), (0.3, 0.342), (0.6, 0.342), (0.8, 0.3)):
            m.lathe('metall', [(r, y - 0.02), (r + 0.006, y), (r, y + 0.02)], (15.4, 0, 3.2), '#5c5a57', 20)
        m.lathe('lack', [(0.0, 0.84), (0.27, 0.84)][::-1], (15.4, 0, 3.2), '#20241f', 16)
        # Bretterkasten am Weg, durch die Seite steckt ein Rundholz
        with m.at((-3.75, 0, 8.3)):
            m.box('holz', (-0.45, -0.2, -0.3), (0.45, 0.08, 0.3), '#7f7a70')
            for i in range(4):
                m.box('holz', (-0.42, 0.08 + i * 0.17, -0.28), (0.42, 0.24 + i * 0.17, 0.28), srgb('#6a655c') * (0.85 + 0.09 * i), bevel=0.008)
            m.box('holz', (-0.48, 0.76, -0.33), (0.48, 0.81, 0.33), '#77726a', bevel=0.008)
            m.tube('holz', [(0.2, 0.45, 0.2), (0.62, 0.45, 0.2)], 0.075, '#93806a', 10)
    else:
        m.box('holz', (15.1, 0, 2.9), (15.7, 0.9, 3.5), '#ffffff')
        m.box('holz', (-4.2, 0, 8.0), (-3.3, 0.8, 8.6), '#ffffff')
    infotafel(m, 10.6, 17.0, 0, 'Hofstetter Hof')


def bauen(m: Model):
    wohnhaus(m)
    scheune(m)
    backhaus(m)
    garten(m)
    if m.full:                                       # über den begehbaren Räumen hält die Decke den Himmel ab
        m.box('stein', (-2.2, 2.66, -12.0), (2.2, 2.79, -0.8), '#6b655b')
    kern(m, -9.95, -25.62, -1.4, -19.03, 3.6)
    kern(m, -1.9, -25.62, 4.95, -12.88, 3.2)
    kern(m, -2.4, 12.0, -0.4, 13.95, 1.5)
