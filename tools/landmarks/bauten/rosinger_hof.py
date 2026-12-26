"""Rosinger Hof im Freilichtmuseum "Haus im Moos": weiß gekalktes Bauernhaus mit Fachwerkgiebel, heute die Gaststätte.

Umrisse, First und Traufe nach den amtlichen Daten, Ostgiebel, Südseite und Hofseite nach Fotos von Calistemon (CC BY-SA 4.0,
nur angesehen). Die Westseite der Remise ist ergänzt.
Lokale Achsen: x zeigt nach Norden zum Biergarten, z aus dem Fachwerkgiebel heraus nach Osten.
"""
import numpy as np
from shapely.geometry import LineString, Polygon, box as rect
from shapely.ops import unary_union

from bau import Model, downpipe, gutter, opening, panel_door, srgb, window
from moos import abplatzer, bretter, brettertor, fenster, fensterblock, first, infotafel, kern, risse, staketen, ziegel
from ort import Ort

IDS = ['DEBY_LOD2_4111894', 'DEBY_LOD2_99059944']
NUR_NAH = True
ORT = Ort((3546.74, 668.38), (3543.35, 659.9), -2.6)
B, T = 4.57, 26.26                       # halbe Breite, Länge
EBEN = [(3.5, 7.5, -25.0, 1.0, 0.02)]        # sonst steckt der Pflasterstreifen an der Hofseite im Boden
UE = 0.3
TRAUFE, FIRST = 2.55, 8.24
NEIG = (FIRST - TRAUFE) / (B + UE)       # die Traufe liegt um UE vor der Wand
ANBAU = -7.93                            # Außenwand des Anbaus im Süden
KALK, RAHMEN, LADEN = '#f4f3f0', '#7f828a', '#6fa3ad'
HOLZ, GEFACH = '#8f897c', '#c8c2b3'
BRAUN, RINNE = '#5a3f2c', '#8b9094'
ROT = ['#8f4a35', '#9a5540', '#83422f', '#a2604a', '#7a4232']
DUNKEL = ['#6b4238', '#5c3a32', '#774c40', '#543a34', '#69483e']
loch = lambda x, y, w, h: opening('rect', x, y, w, h)
oben = lambda x: FIRST - abs(x) * NEIG   # Dachhaut über der Stelle x


def wand(m: Model, a, b, umriss, loecher=(), lade=LADEN, saat=1, schaden=8, hoehe=2.3):
    with m.facing(a, b) as L:
        u = umriss if isinstance(umriss, Polygon) else rect(0, -0.8, L, umriss)
        m.wall(u, loecher, KALK, 'putzglatt')
        if not m.visible:
            return
        for i, l in enumerate(loecher):
            if 0.5 < l[0].bounds[1] < 1.4 and l[0].area > 0.4:
                fensterblock(m, l[0], lade, saat * 10 + i, riegel=False, breite=0.36)
        frei = u.buffer(-0.05).difference(unary_union([l[0].buffer(0.09) for l in loecher]))
        risse(m, 0.1, L - 0.1, 0.3, min(hoehe, u.bounds[3] - 0.2), schaden, saat, nur=frei)
        abplatzer(m, 0.05, L - 0.05, 0.0, 0.8, schaden, saat, '#cbc7bc', nur=frei)


def balken(m: Model, punkte, w, z, farbe, flaeche):
    """Fachwerkholz, leicht krumm gewachsen: Band um eine Linie"""
    s = LineString(punkte).buffer(w / 2, cap_style='flat', join_style='mitre').intersection(flaeche)
    if not s.is_empty:
        m.plate('holz', s, 0, z, farbe, sides=m.full)


def fachwerk(m: Model):
    """Giebeldreieck im Osten, in Fassadenkoordinaten: x von links (Süden) nach rechts"""
    w = lambda x: oben(x - B) - 0.12
    dreieck = Polygon([(0, 2.5), (2 * B, 2.5), (2 * B, w(2 * B)), (B, w(B)), (0, w(0))])
    if m.lod == 2:
        m.plate('stein', dreieck, 0, 0, GEFACH, sides=False)
        return
    fw = rect(B - 1.0, 3.68, B + 0.96, 4.78)
    luke = rect(B - 0.17, 5.86, B + 0.17, 6.22)
    glas = window(RAHMEN, (0.5,), (0.5,), mullion=0.2, sprosse=0.035, fw=0.09, thin_cols=(0.25, 0.75))
    m.wall(dreieck, [(fw, glas, 0.08), (luke, fenster(RAHMEN, (), 0, ()), 0.12)], GEFACH, 'putzglatt')
    frei = dreieck.difference(unary_union([fw.buffer(0.03), luke.buffer(0.03)]))
    risse(m, 0.6, 2 * B - 0.6, 2.6, 6.5, 26, 7, '#a59f90', nur=frei.buffer(-0.05))
    rng = np.random.default_rng(3)
    t = lambda: srgb(HOLZ) * rng.uniform(0.86, 1.12) * (1 + rng.normal(0, 0.012, 3))
    # Schwelle, Riegel unter dem Fenster, Kehlbalken; die Riegel fallen zu den Rändern etwas ab
    s = 0.03
    balken(m, [(0, 2.58), (3, 2.6), (6, 2.57), (9.14, 2.6)], 0.2, s + 0.01, t(), frei)
    balken(m, [(0.6, 3.56), (3.4, 3.6), (B + 1.1, 3.61), (8.4, 3.55)], 0.13, s, t(), frei)
    balken(m, [(1.5, 4.93), (4, 4.97), (6.3, 4.93), (7.7, 4.9)], 0.19, s + 0.008, t(), frei)
    # Ständer unten
    for a, b in ((1.75, 1.62), (3.18, 3.24), (4.38, 4.42), (5.55, 5.5), (6.95, 7.12), (2.25, 2.42)):
        balken(m, [(a, 2.6), (b, 3.58)], 0.12, s - 0.004, t(), frei)
    # Ständer neben dem Fenster
    for x in (B - 1.09, B + 1.05):
        balken(m, [(x, 3.58), (x + 0.02, 4.95)], 0.13, s, t(), frei)
    # Streben in den Seitenfeldern
    for p in (((1.25, 3.6), (3.42, 4.62)), ((2.5, 3.6), (1.95, 4.5)), ((7.95, 3.6), (5.7, 4.66)), ((6.55, 3.6), (7.2, 4.35)), ((0.3, 2.6), (1.15, 3.6)), ((8.85, 2.6), (8.0, 3.55))):
        balken(m, p, 0.115, s - 0.006, t(), frei)
    # oben: zwei sich kreuzende Strebenpaare lassen eine Raute um die Luke
    for a, b in (((2.75, 4.98), (5.5, 7.35)), ((6.4, 4.98), (3.65, 7.35)), ((4.05, 4.98), (6.0, 6.5)), ((5.1, 4.98), (3.15, 6.5))):
        balken(m, (a, b), 0.12, s - (0.004 if a[0] > 4 else 0), t(), frei)
    # Ortgangsparren
    for r in (-1, 1):
        balken(m, [(B + r * (B + 0.2), oben(B + 0.2) - 0.22), (B, w(B) - 0.12)], 0.17, s + 0.014, t(), frei)
    if m.full:
        for r in (rect(0.02, 2.36, 2 * B - 0.02, 2.5),):
            m.plate('putzglatt', r, 0, 0.02, '#e6e3da')
        # Dübelköpfe
        for x, y in ((3.24, 3.6), (4.42, 3.6), (5.5, 3.6), (7.1, 3.57), (2.4, 3.58), (3.5, 4.95), (5.65, 4.94), (4.57, 4.95), (2.2, 4.93), (6.9, 4.92)):
            m.box('holz', (x - 0.015, y - 0.015, 0.03), (x + 0.015, y + 0.015, 0.055), '#6d675b')


def haupthaus(m: Model):
    glas = fenster(RAHMEN, (0.5,), 0.0)
    # Ostgiebel, Erdgeschoss
    g = [(loch(x - 0.4, 1.08, 0.8, 1.08), glas, 0.13) for x in (2.35, 5.25, 7.05)]
    with m.facing((-B, 0), (B, 0)):
        fachwerk(m)
    wand(m, (-B, 0), (B, 0), 2.5, g, saat=1, schaden=12)
    # Südseite östlich des Anbaus
    wand(m, (-B, -12.5), (-B, 0), oben(B) - 0.1, [(loch(x - 0.4, 1.0, 0.8, 1.05), glas, 0.13) for x in (1.15, 2.75, 6.0)], saat=2, schaden=10)
    # Hofseite, von links (Osten) nach rechts
    grau = panel_door(RAHMEN, 1, ((0.03, 0.4), (0.45, 0.96)), glazed=(1,), mat='lack')
    breit = window(RAHMEN, (0.5,), (), mullion=0.12, sprosse=0.03, fw=0.07)
    schlitz = lambda m, s: m.plate('lack', s, 0, 0, '#26282a', sides=False)
    hof = [(loch(x - 0.42, 1.0, 0.84, 1.08), glas, 0.13) for x in (1.35, 3.0)]
    hof += [(loch(4.45, 0.08, 0.96, 2.1), grau, 0.16), (loch(6.6, 0.98, 1.3, 1.12), breit, 0.13)]
    hof += [(loch(x, 1.45, 0.13, 0.78), schlitz, 0.2) for x in (11.4, 12.35)]
    hof += [(loch(15.9, 0.06, 3.3, 2.16), eingang, 0.18), (loch(21.4, 1.0, 0.84, 1.08), glas, 0.13), (loch(23.9, 1.0, 0.84, 1.08), glas, 0.13)]
    wand(m, (B, 0), (B, -T), oben(B) - 0.1, hof, saat=3, schaden=20)
    if m.visible:
        with m.facing((B, 0), (B, -T)):
            # altes Brettertor, offen vor die Wand geklappt, mit leerer Schiefertafel
            tor = rect(14.5, 0.1, 15.82, 2.26)
            bretter(m, tor, '#6b665d', saat=21, vor=0.05, breite=(0.16, 0.26))
            if m.full:
                for p in (((14.55, 0.35), (15.78, 0.35)), ((14.55, 1.95), (15.78, 1.95)), ((14.6, 0.42), (15.72, 1.2))):
                    m.plate('holz', LineString(p).buffer(0.075, cap_style='flat'), 0.075, 0.11, '#5c574e')
                m.box('holz', (14.62, 1.3, 0.1), (15.7, 1.84, 0.13), '#c3a663', bevel=0.004)
                for i in range(4):
                    m.box('lack', (14.65 + i * 0.262, 1.33, 0.12), (14.89 + i * 0.262, 1.81, 0.134), '#1f2322')
                # Schlauchanschluss
                m.tube('metall', [(12.0, 0.75, 0), (12.0, 0.75, 0.1), (12.0, 0.62, 0.12)], 0.016, '#8b8478', 6)
                # Kabel unter der Traufe
                x = np.linspace(0.3, 14.4, 25)
                m.tube('lack', [(q, 2.36 + 0.03 * np.sin(q * 2.1) + 0.02 * np.sin(q * 5.3), 0.02) for q in x], 0.006, '#3d3c3a', 4, caps=False)
            # Pflasterstreifen an der Hauswand; nicht aus 'stein', sonst Streifen im Himmelslicht (siehe moos.kern)
            m.box('putzglatt', (4.0, -0.3, 0), (20.4, 0.045, 1.35), '#6d6a66', skip='y-')
            if m.full:
                for i in range(1, 82):
                    m.box('putzglatt', (4.0 + i * 0.2 - 0.004, 0.04, 0.0), (4.0 + i * 0.2 + 0.004, 0.047, 1.35), '#4a4844', skip='y-')
                for k in range(1, 7):
                    m.box('putzglatt', (4.0, 0.04, k * 0.2 - 0.004), (20.4, 0.047, k * 0.2 + 0.004), '#4a4844', skip='y-')
    # Westgiebel über der Remise
    w = oben(0) - 0.12
    with m.facing((B, -T), (-B, -T)):
        u = Polygon([(0, -0.8), (2 * B, -0.8), (2 * B, oben(B) - 0.1), (B, w), (0, oben(B) - 0.1)])
        if m.lod == 2:
            m.plate('stein', u, 0, 0, GEFACH, sides=False)
        else:
            m.wall(u, (), '#37302a', 'holz')
            bretter(m, u.intersection(rect(0, 3.6, 10, 9)), '#6f665a', saat=31, breite=(0.16, 0.26))
    dach(m)
    kern(m, -B, -T, B, 0, 3.0)


def eingang(m: Model, s):
    """verglaster Eingang in grauen Rahmen, ein Flügel offen"""
    x0, y0, x1, y1 = s.bounds
    m.plate('glas', s, -0.03, -0.03, '#ffffff', sides=False) if m.visible else m.plate('stein', s, 0, 0, RAHMEN, sides=False)
    if not m.visible:
        return
    k = [x0, x0 + 0.95, x0 + 1.75, x0 + 2.55, x1]
    for x in k:
        q = min(max(x, x0 + 0.035), x1 - 0.035)
        m.box('lack', (q - 0.035, y0, -0.03), (q + 0.035, y1, 0.03), RAHMEN)
    for y in (y0 + 0.05, y1 - 0.04):
        m.box('lack', (x0, y - 0.05, -0.03), (x1, y + 0.04, 0.03), RAHMEN)


def dach(m: Model):
    v = 0.24
    ue = B + UE
    d = 0.0
    # Hofseite in einem Zug
    ziegel(m, [(ue, TRAUFE, v), (ue, TRAUFE, -T - 0.1), (d, FIRST, -T - 0.1), (d, FIRST, v)], DUNKEL + ROT[:2], sack=0.12, saat=41, flechte=0.3, rand='#d9d6cd', breite=0.25, reihe=0.32)
    # Südseite: dunklere alte Ziegel am Ostende, sonst rot; über dem Anbau beginnt sie höher
    za, zb = -4.7, -12.42
    ziegel(m, [(-ue, TRAUFE, za), (-ue, TRAUFE, v), (d, FIRST, v), (d, FIRST, za)], DUNKEL, saat=42, flechte=0.25, rand='#d9d6cd', breite=0.25, reihe=0.31)
    ziegel(m, [(-ue, TRAUFE, zb), (-ue, TRAUFE, za), (d, FIRST, za), (d, FIRST, zb)], ROT, sack=0.05, saat=43, flechte=0.12, rand='#7a4a3c', breite=0.24, reihe=0.31)
    y1 = 4.5
    x1 = -(FIRST - y1) / NEIG
    ziegel(m, [(x1, y1, -T - 0.1), (x1, y1, zb), (d, FIRST, zb), (d, FIRST, -T - 0.1)], ROT, sack=0.05, saat=44, flechte=0.12, rand='#7a4a3c', breite=0.24, reihe=0.31)
    first(m, (0, FIRST + 0.03, -T - 0.1), (0, FIRST + 0.03, v), ROT, 0.08)
    anbau(m, x1, y1)
    if not m.visible:
        return
    # Windbretter am Fachwerkgiebel
    for r in (-1, 1):
        a, b = np.array((r * (ue + 0.04), TRAUFE - 0.1, v + 0.02)), np.array((0, FIRST - 0.06, v + 0.02))
        p = [a, a + (0, 0.17, 0), b + (0, 0.17, 0), b]
        m.quad('holz', *(p if r < 0 else p[::-1])[::-1], '#d6d3ca')
        q = [k - (0, 0, 0.03) for k in p]
        m.quad('holz', *(q if r < 0 else q[::-1]), '#b9b5aa')
        m.quad('holz', *((q[0], q[3], p[3], p[0]) if r < 0 else (p[0], p[3], q[3], q[0])), '#b9b5aa')
    gutter(m, (ue + 0.07, TRAUFE - 0.05, -T), (ue + 0.07, TRAUFE - 0.05, v - 0.1), RINNE, r=0.065)
    downpipe(m, (ue + 0.07, TRAUFE - 0.1, -0.35), (1, 0, 0), UE + 0.02, 0.05, RINNE, 0.045)
    downpipe(m, (ue + 0.07, TRAUFE - 0.1, -T + 0.4), (1, 0, 0), UE + 0.02, 0.05, RINNE, 0.045)
    gutter(m, (-ue - 0.07, TRAUFE - 0.05, v - 0.1), (-ue - 0.07, TRAUFE - 0.05, zb), RINNE, r=0.065)
    downpipe(m, (-ue - 0.07, TRAUFE - 0.1, -12.2), (-1, 0, 0), UE + 0.02, 0.05, RINNE, 0.045)
    # zwei weiße Kamine mit Blechhaube
    for x, z, w, h in ((-0.15, -14.2, 0.52, 0.72), (-0.75, -5.35, 0.24, 0.9)):
        m.box('putzglatt', (x - w, oben(abs(x) + w) - 0.2, z - w * 0.8), (x + w, FIRST + h, z + w * 0.8), '#efeee9', bevel=0.015, skip='y-')
        m.box('metall', (x - w - 0.05, FIRST + h, z - w * 0.8 - 0.05), (x + w + 0.05, FIRST + h + 0.05, z + w * 0.8 + 0.05), '#8d8f90', bevel=0.01)
        if w > 0.4 and m.full:
            for a in (-1, 1):
                for b in (-1, 1):
                    m.box('metall', (x + a * 0.4 - 0.02, FIRST + h + 0.05, z + b * 0.3 - 0.02), (x + a * 0.4 + 0.02, FIRST + h + 0.28, z + b * 0.3 + 0.02), '#8d8f90')
            m.box('metall', (x - 0.55, FIRST + h + 0.28, z - 0.45), (x + 0.55, FIRST + h + 0.31, z + 0.45), '#9a9c9d', bevel=0.008)


def anbau(m: Model, x1, y1):
    """Anbau im Süden: vorn weiß mit dunklem Blechdach, hinten verbrettert mit Ziegeln"""
    za, zm, zb = -12.5, -20.2, -26.36
    xa, ya = ANBAU - 0.3, 2.28
    s = (y1 - ya) / (x1 - xa)
    h = lambda x: ya + (x - xa) * s - 0.1
    wand(m, (ANBAU, zm), (ANBAU, za), h(ANBAU), [(loch(0.8, 0.1, 0.95, 1.98), panel_door('#e8e7e2', 1, ((0.04, 0.5), (0.56, 0.95)), glazed=(1,), mat='lack'), 0.12)], None, 5)
    # Schmalseite nach Osten
    with m.facing((ANBAU, za), (-B, za)) as L:
        u = Polygon([(0, -0.8), (L, -0.8), (L, h(-B)), (0, h(ANBAU))])
        m.wall(u, (), KALK, 'putzglatt')
        if m.visible:
            risse(m, 0.1, L, 0.3, 2.2, 5, 8, nur=u.buffer(-0.05))
    if m.visible:
        # Zwickel zwischen Anbaudach und Hauptdach
        with m.facing((-B, za), (x1, za)) as L:
            m.plate('putzglatt', Polygon([(0, oben(B) - 0.2), (L, y1 - 0.12), (0, h(-B))]), 0, 0, KALK, sides=False)
    with m.facing((ANBAU, zb), (ANBAU, zm)) as L:
        u = rect(0, -0.4, L, h(ANBAU))
        if m.lod == 2:
            m.plate('holz', u, 0, 0, BRAUN, sides=False)
        else:
            f = rect(2.2, 1.0, 2.7, 1.7)
            m.wall(u, [(f, fenster('#efeee9', (), 0, ()), 0.06)], '#2f241b', 'holz')
            bretter(m, u.difference(f.buffer(0.06, join_style='mitre')), BRAUN, saat=51, breite=(0.15, 0.26), streu=0.3)
            m.plate('lack', f.buffer(0.07, join_style='mitre').difference(f), 0, 0.045, '#efeee9')
    # Blechdach mit Stehfalzen
    c = '#5b5f63'
    n = np.array((-s, 1, 0)) / np.hypot(s, 1)
    if m.lod == 2:
        m.quad('metall', (xa, ya, zb), (xa, ya, za + 0.2), (x1, y1, za + 0.2), (x1, y1, zb), c)
    else:
        from bau import roof
        roof(m, [(xa, ya, zm), (xa, ya, za + 0.2), (x1, y1 + 0.02, za + 0.2), (x1, y1 + 0.02, zm)], c, 'metall', t=0.1)
        if m.full:
            for z in np.linspace(zm + 0.05, za + 0.12, 14):
                p = np.array((xa, ya, z)), np.array((x1, y1 + 0.02, z))
                q = np.array((0, 0, 0.012))
                e = n * 0.03
                m.quad('metall', p[0] + q, p[1] + q, p[1] + q + e, p[0] + q + e, c)
                m.quad('metall', p[1] - q, p[0] - q, p[0] - q + e, p[1] - q + e, c)
                m.quad('metall', p[0] - q + e, p[0] + q + e, p[1] + q + e, p[1] - q + e, c)
        ziegel(m, [(xa, ya, zb), (xa, ya, zm), (x1, y1, zm), (x1, y1, zb)], ROT, saat=55, flechte=0.15, breite=0.24, reihe=0.31)
        gutter(m, (xa - 0.05, ya - 0.05, za + 0.15), (xa - 0.05, ya - 0.05, zb), RINNE, r=0.06)
        downpipe(m, (xa - 0.05, ya - 0.1, zm), (-1, 0, 0), 0.28, 0.05, RINNE, 0.042)
        # weißer Schaltschrank und Regentonne an der Südseite
        m.box('lack', (-B - 0.42, -0.2, -5.6), (-B - 0.06, 1.05, -4.5), '#dcdcd6', bevel=0.02)
        m.lathe('lack', [(0.27, -0.1), (0.33, 0.45), (0.3, 0.95), (0.27, 0.97), (0.0, 0.97)], (ANBAU + 1.6, 0, za + 0.5), '#6b7074', 20 if m.full else 8)
    kern(m, ANBAU, zb, -B + 0.4, za, 2.0)


def remise(m: Model):
    """Bretterschuppen am Westende, das Pultdach fällt vom Haus weg"""
    x0, x1, za, zb = -7.98, 4.23, -26.4, -32.55
    ya, yb = 4.25, 1.72
    s = (ya - yb) / (za - zb)
    h = lambda z: yb + (z - zb) * s - 0.08
    seite = Polygon([(0, -0.4), (6.15, -0.4), (6.15, h(za)), (0, h(zb))])
    waende = [((x0, zb), (x0, za), seite, 1), ((x1, za), (x1, zb), Polygon([(6.15 - a, b) for a, b in seite.exterior.coords]), 2), ((x1, zb), (x0, zb), None, 3)]
    for a, b, u, n in waende:
        with m.facing(a, b) as L:
            u = u or rect(0, -0.4, L, h(zb))
            if m.lod == 2:
                m.plate('holz', u, 0, 0, BRAUN, sides=False)
                continue
            l = [(rect(2.6, 1.0, 3.1, 1.65), fenster('#efeee9', (), 0, ()), 0.06)] if n == 1 else [(rect(1.2, 0.05, 3.6, 2.2), brettertor('#5d5348', 61), 0.06)] if n == 2 else []
            m.wall(u, l, '#2f241b', 'holz')
            loecher = unary_union([q[0].buffer(0.06, join_style='mitre') for q in l])
            bretter(m, u.difference(loecher) if l else u, BRAUN if n == 1 else '#6b5b4b', saat=62 + n, breite=(0.15, 0.27), streu=0.3)
            if n == 1:
                m.plate('lack', loecher.difference(l[0][0]), 0, 0.045, '#efeee9')
    P = [(x1 + 0.25, yb - 0.1, zb - 0.25), (x0 - 0.25, yb - 0.1, zb - 0.25), (x0 - 0.25, ya, za), (x1 + 0.25, ya, za)]
    if m.lod == 2:
        m.quad('holz', *P, '#ffffff')
    else:
        from bau import roof
        roof(m, P, '#5f5a52', 'holz', t=0.09)
        if m.full:
            # Dachpappe in Bahnen
            for x in np.arange(x0 + 0.7, x1, 1.0):
                a, b = np.array((x, yb - 0.1, zb - 0.25)), np.array((x, ya, za))
                e = np.array((0, 0.012, 0))
                m.quad('holz', a + e + (0.05, 0, 0), a + e - (0.05, 0, 0), b + e - (0.05, 0, 0), b + e + (0.05, 0, 0), '#46423c')


def garten(m: Model):
    """Bauerngarten vor dem Giebel mit Staketenzaun und Türchen"""
    staketen(m, [(-4.9, 0.1), (-5.6, 7.9), (5.4, 7.9), (5.4, 1.2)], h=1.05, farbe='#8a7a66', saat=71, alt=0.75)
    if not m.full:
        return
    # Rankhilfen und Laterne aus dem Foto
    for x, z, h in ((-0.9, 1.0, 1.1), (0.2, 1.1, 1.0), (2.1, 1.0, 1.15)):
        for w in np.linspace(0, 2 * np.pi, 5)[:-1]:
            m.tube('metall', [(x + 0.13 * np.cos(w), -0.1, z + 0.13 * np.sin(w)), (x + 0.11 * np.cos(w), h * 0.7, z + 0.11 * np.sin(w)), (x, h, z)], 0.006, '#2a2724', 4)
        for y in (0.3, 0.6):
            t = np.linspace(0, 2 * np.pi, 11)
            m.tube('metall', [(x + 0.125 * np.cos(q), y, z + 0.125 * np.sin(q)) for q in t], 0.005, '#2a2724', 4, caps=False)
        m.ball('metall', (x, h + 0.03, z), 0.035, '#2a2724', 8)


def bauen(m: Model):
    haupthaus(m)
    remise(m)
    garten(m)
    infotafel(m, -7.5, 11.5, 0, 'Rosinger Hof')
