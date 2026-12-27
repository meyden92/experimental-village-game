"""Öxler Hof im Freilichtmuseum "Haus im Moos": langer Einfirsthof aus Kleinhohenried, Zustand um 1910.

Umrisse, First und Traufe nach den amtlichen Daten, Hofseite und Nordgiebel nach Fotos von Calistemon (CC BY-SA 4.0,
nur angesehen). Westseite und Südgiebel sind ergänzt. Die Wagen in der Hütte baut oexler_wagen.py.
Das Stadeltor steht offen, dahinter liegt oexler_stadel.py.
Lokale Achsen: x zeigt nach Norden zum Wohngiebel, z zum Hof und Weg im Osten.
"""
import numpy as np
from shapely.geometry import Polygon, box as rect
from shapely.ops import unary_union

from bau import Model, downpipe, gutter, opening, panel_door, srgb
from moos import (abplatzer, bretter, brettertor, dielenweg, fenster, fensterblock, first, infotafel, kern, risse, staketen, ziegel)
from ort import Ort

IDS = ['DEBY_LOD2_4111895', 'DEBY_LOD2_4111906', 'DEBY_LOD2_4111907', 'DEBY_LOD2_101752152']
NUR_NAH = True
ORT = Ort((3575.84, 749.549), (3564.446, 722.306), -2.6)
H, T = 14.765, 8.45                      # halbe Länge, Tiefe
UE = 0.32                                # Dachüberstand
TRAUFE, FIRST, FALL = 3.3, 7.66, 0.34    # am Nordgiebel; First und Traufe fallen nach Süden um FALL
EBEN = [[-15.0, 15.2, -8.9, 0.3, 0.05]]   # der Boden darf nicht durch die Dielen ragen
SACK = 0.26
KALK, LILA, SOCKEL, LADEN = '#f4f3f0', '#bdb1c2', '#8b8d92', '#2d2826'
SCHWARZ, GRAU, RINNE = '#3b3631', '#7d7f80', '#5d5a57'
TON = ['#5d443b', '#523b34', '#6a4a3e', '#483630', '#5f4a40']
TOR = (-7.54, -3.94)                     # Stadeltor unter dem angehobenen Dach
HINTERTOR = (-7.29, -4.09)               # gegenüber, zur Westseite
loch = lambda x, y, w, h: opening('rect', x, y, w, h)
fall = lambda x: FALL * (H - x) / (2 * H)


def wand(m: Model, a, b, umriss, loecher=(), lade=None, saat=1, farbe=KALK, sockel=None, schaden=8, hohl=False, offen=()):
    with m.facing(a, b) as L:
        u = umriss if isinstance(umriss, Polygon) else rect(0, -0.8, L, umriss)
        m.wall(u, loecher, farbe, 'putzglatt', hohl=hohl, offen=offen)
        if not m.visible:
            return
        if sockel:
            s = rect(0, -0.5, L, sockel).difference(unary_union([l[0] for l in loecher]))
            m.plate('putzglatt', s, 0, 0.025, SOCKEL)
        for i, l in enumerate(loecher):
            if l[0].bounds[1] > 0.7 and l[0].area > 0.2:
                fensterblock(m, l[0], lade, saat * 10 + i, riegel=False, breite=0.4)
        frei = u.buffer(-0.05).difference(unary_union([l[0].buffer(0.09) for l in loecher]))
        risse(m, 0.1, L - 0.1, 0.5, min(3.0, u.bounds[3] - 0.2), schaden, saat, nur=frei)
        abplatzer(m, 0.05, L - 0.05, 0.0 if not sockel else sockel, 1.1, schaden, saat, '#c9c4b8', nur=frei)


def haupthaus(m: Model):
    glas = fenster(gardine=0.5)
    stall = fenster('#d9d5ca', (0.5,))
    d = lambda abstand: 2 * H - abstand       # Abstand von der Nordecke -> Stelle auf der Hofseite, von links gezählt
    tuer = panel_door('#3a322c', 1, ((0.03, 0.3), (0.35, 0.62), (0.67, 0.96)), mat='lack')
    # Hofseite: Wohnteil lila gekalkt, dann Stall und Stadel weiß
    # Haustür und Stalltür stehen offen, die Räume dahinter baut oexler_innen.py. Nur in der Ferne sind sie zu.
    haustuer = loch(10.99 - 5.75 - 0.48, 0.42, 0.96, 2.2)
    wohn = [(loch(10.99 - 1.5 - 0.4, 1.5, 0.8, 1.12), glas, 0.12), (loch(10.99 - 3.65 - 0.4, 1.5, 0.8, 1.12), glas, 0.12),
            (haustuer, None if m.full else tuer, 0.02), (loch(10.99 - 8.85 - 0.4, 1.5, 0.8, 1.12), glas, 0.12)]
    xg = H - 10.99
    wand(m, (xg, 0), (H, 0), TRAUFE + 0.1, wohn, LADEN, 1, LILA, 0.42, 12, hohl=True, offen=(haustuer,))
    st = xg - TOR[1]
    stalltuer = loch(st - 4.6 - 0.45, 0.12, 0.92, 2.12)
    wand(m, (TOR[1], 0), (xg, 0), TRAUFE + 0.02, [(loch(st - 2.0 - 0.27, 1.45, 0.52, 0.72), stall, 0.14), (stalltuer, None if m.full else brettertor(LADEN, 3), 0.02),
                                               (loch(st - 6.5 - 0.27, 1.45, 0.52, 0.72), stall, 0.14)], None, 2, sockel=0.16, schaden=9, hohl=True, offen=(stalltuer,))
    wand(m, (-H, 0), (TOR[0], 0), TRAUFE - 0.2, (), None, 3, schaden=9, hohl=True)
    # drei Steinstufen vor der Haustür
    for i in range(2):
        m.box('stein', (H - 5.75 - 0.75, -0.5, 0), (H - 5.75 + 0.75, 0.16 + i * 0.16, 0.72 - i * 0.32), '#8f8d88', bevel=0.02, skip='y-')
    # Stadeltor
    with m.facing((TOR[0], 0), (TOR[1], 0)) as L:
        u = rect(0, -0.1, L, 4.15)
        if m.lod == 2:
            m.plate('holz', rect(0, 2.93, L, 4.15), 0, 0, SCHWARZ, sides=False)
        else:
            m.wall(u if not m.full else rect(0, 2.95, L, 4.15), (), '#24201d', 'holz', hohl=True)
            bretter(m, rect(0, 2.95, L, 4.15), SCHWARZ, saat=11, vor=0.03)
            for i in () if m.full else range(2):
                bretter(m, rect(i * L / 2 + 0.02, 0.06, (i + 1) * L / 2 - 0.02, 2.93), SCHWARZ, saat=12 + i, breite=(0.16, 0.24))
            if m.full:
                m.box('holz', (0, 2.9, 0.02), (L, 3.05, 0.1), '#2e2a26')

    def giebel(fallen, spiegeln):
        t, f = TRAUFE - fallen, FIRST - fallen
        s = (f - t) / (T / 2 + UE)
        w = t + s * UE - 0.06
        return Polygon([(0, -0.8), (T, -0.8), (T, w), (T / 2, f - 0.07), (0, w)])

    g = [(loch(x - 0.4, 1.5, 0.8, 1.12), glas, 0.12) for x in (1.45, 3.35, 5.15, 7.0)]
    g += [(loch(x - 0.36, 4.35, 0.72, 0.98), fenster(gardine=0.0, sprossen=(0.5,)), 0.12) for x in (3.28, 5.15)]
    g.append((loch(4.08, 6.72, 0.3, 0.32), fenster(sprossen=(), fluegel=()), 0.14))
    wand(m, (H, 0), (H, -T), giebel(0, 1), g, LADEN, 4, KALK, 0.42, 12, hohl=True)
    if m.full:
        # zwei Balkenköpfe über den oberen Fenstern
        for x in (3.28, 5.15):
            m.box('holz', (H, 5.78, -x - 0.07), (H + 0.3, 5.92, -x + 0.07), '#57504a', bevel=0.01)
    wand(m, (-H, -T), (-H, 0), giebel(FALL, -1), [(loch(3.6, 4.3, 1.1, 1.3), brettertor(SCHWARZ, 5), 0.12)], None, 5, hohl=True)
    # Westseite
    hinten = [(loch(x, 1.5, 0.75, 1.0), glas, 0.12) for x in (1.2, 4.0, 8.2)] + [(loch(x, 1.5, 0.52, 0.65), stall, 0.14) for x in (12.6, 15.2, 17.8)]
    hinten.append((loch(6.1, 1.6, 0.6, 0.8), glas, 0.12))
    hinten.append((loch(H - HINTERTOR[1], 0.05, HINTERTOR[1] - HINTERTOR[0], 2.7), None if m.full else brettertor(SCHWARZ, 6), 0.12))
    wand(m, (H, -T), (-H, -T), TRAUFE - 0.2, hinten, None, 6, schaden=14, hohl=True)
    dach(m)
    if m.full:                               # über den begehbaren Räumen hält die Decke den Himmel ab
        # 0,4 m von den Wänden und höchstens 0,2 m über der Zimmerdecke, sonst laufen dunkle Ränder über Putz und Decke
        m.box('stein', (-3.2, 2.98, -T + 0.8), (H - 0.8, 3.1, -0.8), '#6b655b')


def dach(m: Model):
    v = 0.1
    a, b = -H - v, H + v
    e = lambda x: TRAUFE - fall(x)
    f = lambda x: FIRST - fall(x)
    zm = -T / 2
    ziegel(m, [(a, e(a), UE), (b, e(b), UE), (b, f(b), zm), (a, f(a), zm)], TON, sack=SACK, saat=61, flechte=0.18, rand='#d8d4c9', breite=0.22, reihe=0.28)
    ziegel(m, [(b, e(b), -T - UE), (a, e(a), -T - UE), (a, f(a), zm), (b, f(b), zm)], TON, sack=SACK, saat=62, flechte=0.3, rand='#d8d4c9', breite=0.25, reihe=0.31)
    first(m, (a, f(a) + 0.03, zm), (b, f(b) + 0.03, zm), TON, SACK)
    # angehobenes Dach über dem Stadeltor
    x0, x1 = TOR[0] - 0.12, TOR[1] + 0.12
    oben, unten = (6.02, -3.05), (4.2, 0.42)
    ziegel(m, [(x0, unten[0], unten[1]), (x1, unten[0], unten[1]), (x1, oben[0], oben[1]), (x0, oben[0], oben[1])], TON, saat=63, flechte=0.18, breite=0.21, reihe=0.26)
    haupt = lambda z: e(-5.7) + (f(0) - e(0)) / (T / 2 + UE) * (UE - z) - 0.35
    for x, r in ((TOR[1] + 0.02, 1), (TOR[0] - 0.02, -1)):
        q = ((x, 0.06), (x, oben[1])) if r > 0 else ((x, oben[1]), (x, 0.06))
        with m.facing(*q) as L:
            p = [(0.0, haupt(0.06)), (L, oben[0] - 0.2), (0.0, 4.32)]
            if r < 0:
                p = [(L - u, y) for u, y in p]
            s = Polygon(p).buffer(0)
            m.plate('holz', s, 0, 0, SCHWARZ, sides=False) if m.lod == 2 else bretter(m, s, SCHWARZ, saat=70 + r)
    if not m.visible:
        return
    gutter(m, (TOR[1] + 0.2, e(5) - 0.04, UE + 0.08), (H + 0.05, e(5) - 0.04, UE + 0.08), RINNE, r=0.065)
    downpipe(m, (H - 10.99, e(5) - 0.1, UE + 0.08), (0, 0, 1), 0.36, 0.05, RINNE, 0.045)
    gutter(m, (-H - 0.05, e(-11) - 0.04, UE + 0.08), (TOR[0] - 0.2, e(-11) - 0.04, UE + 0.08), RINNE, r=0.065)
    downpipe(m, (-H + 0.1, e(-11) - 0.1, UE + 0.08), (0, 0, 1), 0.36, 0.05, RINNE, 0.045)
    # niedriger Kamin am First
    k = H - 6.6
    m.box('stein', (k - 0.3, 6.6, zm - 0.75), (k + 0.3, FIRST + 0.22, zm - 0.2), '#6f4c40', bevel=0.012, skip='y-')
    m.box('stein', (k - 0.36, FIRST + 0.22, zm - 0.81), (k + 0.36, FIRST + 0.3, zm - 0.14), '#8d8478', bevel=0.02)


def rahmen(m: Model, ecke_a, ecke_b, tiefe):
    """Achsen eines Nebengebäudes: x entlang der Vorderseite a -> b, -z nach hinten"""
    a, b = np.array(ORT.lokal(*ecke_a)), np.array(ORT.lokal(*ecke_b))
    mitte = (a + b) / 2
    r = (b - a) / np.linalg.norm(b - a)
    return m.at((mitte[0], 0, mitte[1]), np.degrees(np.arctan2(-r[1], r[0]))), float(np.linalg.norm(b - a)) / 2


def stadel(m: Model):
    """Bretterstadel auf weißem Sockel, zum Hof mit einem Streifen grauer Schindeln an der Traufe"""
    ort, h = rahmen(m, (3585.709, 752.333), (3577.414, 755.461), 6.05)
    t, tr, fi, ue = 6.05, 3.55, 6.5, 0.4
    s = (fi - tr) / (t / 2 + ue)
    w = tr + s * ue - 0.08
    with ort:
        g = Polygon([(0, 0), (t, 0), (t, w), (t / 2, fi - 0.09), (0, w)])
        for (a, b), u, n in ((((-h, 0), (h, 0)), None, 1), (((h, 0), (h, -t)), g, 2), (((h, -t), (-h, -t)), None, 3), (((-h, -t), (-h, 0)), g, 4)):
            with m.facing(a, b) as L:
                u = u or rect(0, 0, L, w)
                if m.lod == 2:
                    m.plate('holz', u, 0, 0, GRAU, sides=False)
                    continue
                m.wall(u, (), '#37322d', 'holz')
                bretter(m, u.difference(rect(-1, -1, L + 1, 0.42)), '#6d6b67', saat=80 + n, breite=(0.15, 0.24))
                m.box('putz', (-0.06, -0.8, 0), (L + 0.06, 0.42, 0.06), '#e2dfd7', bevel=0.02, skip='z-')
                if n == 1:
                    bretter(m, rect(2.9, 0.1, 5.7, 3.0), '#5b5854', saat=90, vor=0.04, breite=(0.16, 0.24))
                    if m.full:
                        for x, y in ((2.95, 0.7), (2.95, 2.5), (4.35, 0.7), (4.35, 2.5)):
                            m.box('holz', (x, y - 0.06, 0.07), (x + 1.3, y + 0.06, 0.1), '#4e4b47')
        a, zm = h + 0.25, -t / 2
        ziegel(m, [(-a, tr, ue), (a, tr, ue), (a, fi, zm), (-a, fi, zm)], TON, sack=0.08, saat=91, flechte=0.15, breite=0.21, reihe=0.26)
        ziegel(m, [(a, tr, -t - ue), (-a, tr, -t - ue), (-a, fi, zm), (a, fi, zm)], TON, sack=0.08, saat=92, flechte=0.4, breite=0.25, reihe=0.31)
        first(m, (-a, fi + 0.03, zm), (a, fi + 0.03, zm), TON, 0.08)
        kern(m, -h, -t, h, 0, 3.4)
        if m.visible:
            # Schindelstreifen, ein Stück über die Traufe hinaus
            z = lambda y: ue - (y - tr) / s
            rng = np.random.default_rng(93)
            for j in range(3 if m.full else 1):
                y0, y1 = (tr - 0.2 + j * 0.24, tr + 0.14 + j * 0.24) if m.full else (tr - 0.2, tr + 0.6)
                x = -a
                while x < a - 0.02:
                    b = min(rng.uniform(0.1, 0.2), a - x) if m.full else a * 2
                    d = 0.075 + rng.uniform(0, 0.012)
                    m.quad('holz', (x, y0, z(y0) + d), (x + b - 0.006, y0, z(y0) + d), (x + b - 0.006, y1, z(y1) + d - 0.02), (x, y1, z(y1) + d - 0.02), srgb('#8d8c88') * rng.uniform(0.7, 1.15))
                    x += b


def wagenhuette(m: Model):
    """niedrige, zum Hof offene Hütte für Wagen und Holz"""
    ort, h = rahmen(m, (3577.638, 756.053), (3565.802, 759.752), 5.5)
    t, tr, fi, ue = 5.45, 1.95, 3.55, 0.45
    s = (fi - tr) / (t / 2 + ue)
    w = tr + s * ue - 0.08
    with ort:
        g = Polygon([(0, -0.2), (t, -0.2), (t, w), (t / 2, fi - 0.09), (0, w)])
        for (a, b), u, n in ((((h, 0), (h, -t)), g, 2), (((h, -t), (-h, -t)), None, 3), (((-h, -t), (-h, 0)), g, 4)):
            with m.facing(a, b) as L:
                u = u or rect(0, -0.2, L, w)
                if m.lod == 2:
                    m.plate('holz', u, 0, 0, GRAU, sides=False)
                else:
                    # dünne Bretterwand: außen und innen sichtbar, ohne den Kern einer Hauswand
                    m.plate('holz', u, -0.05, -0.012, '#4b433a', back=True)
                    bretter(m, u, '#7a6a59', saat=100 + n, breite=(0.15, 0.24))
        if m.visible:
            for x in (-h + 0.1, -1.55, 2.55, h - 0.1):
                m.box('holz', (x - 0.09, -0.4, -0.3), (x + 0.09, w - 0.1, -0.12), '#5f574e', bevel=0.012)
                if m.full:
                    for r in (-1, 1):
                        if abs(x + r * 0.6) < h:
                            m.tube('holz', [(x + r * 0.05, w - 0.75, -0.2), (x + r * 0.6, w - 0.2, -0.2)], 0.05, '#5f574e', 5)
            if m.full:
                # Sparrenköpfe mit hellem Schnitt unter der Traufe
                for x in np.arange(-h + 0.35, h, 0.82):
                    y = tr - 0.14 - 0.14 * (1 - (x / h) ** 2)
                    m.tube('holz', [(x, y, ue - 0.09), (x, y + s * 2.6, ue - 2.69)], 0.05, '#6a6055', 6)
                    m.box('holz', (x - 0.04, y - 0.045, ue - 0.15), (x + 0.04, y + 0.06, ue - 0.075), '#a39a8c')
            m.box('holz', (-h, w - 0.22, -0.21), (h, w - 0.02, -0.01), '#5a5249', bevel=0.012)
        if m.full:
            # aufgesetztes Brennholz an der Rückwand
            rng = np.random.default_rng(101)
            for j in range(9):
                for i in range(int(4.4 / 0.15)):
                    r = rng.uniform(0.05, 0.075)
                    c = (-h + 0.35 + (i + j % 2 * 0.5) * 0.15, 0.08 + j * 0.132)
                    q = np.linspace(0, 2 * np.pi, 7)[:-1] + rng.uniform(0, 1)
                    m.plate('holz', Polygon(np.c_[c[0] + r * np.cos(q), c[1] + r * np.sin(q)]), -t + 0.3, -t + 1.25 + rng.uniform(0, 0.08), srgb('#b39a78') * rng.uniform(0.6, 1.1))
        a, zm = h + 0.3, -t / 2
        alt = ['#54473d', '#4a4038', '#5f4b40', '#4d4a42']
        ziegel(m, [(-a, tr, ue), (a, tr, ue), (a, fi, zm), (-a, fi, zm)], alt, sack=0.14, saat=94, flechte=0.45, breite=0.21, reihe=0.26)
        ziegel(m, [(a, tr, -t - ue), (-a, tr, -t - ue), (-a, fi, zm), (a, fi, zm)], alt, sack=0.14, saat=95, flechte=0.55, breite=0.25, reihe=0.31)
        first(m, (-a, fi + 0.03, zm), (a, fi + 0.03, zm), alt, 0.14)


def garten(m: Model):
    P = [tuple(ORT.lokal(*p)) for p in ((3564.35, 722.0), (3557.9, 706.6), (3547.0, 711.2), (3553.4, 726.3), (3556.55, 725.6))]
    vorn = np.array(P[0]), np.array(P[1])
    r = (vorn[1] - vorn[0]) / np.linalg.norm(vorn[1] - vorn[0])
    ab = tuple(vorn[0] + r * 1.05)
    # von außen gesehen läuft der Zaun andersherum
    kette = [P[4], P[3], P[2], P[1], ab]
    staketen(m, kette, h=1.25, farbe='#8a7a66', saat=110, alt=0.65)
    if m.visible:
        # Türchen aus weißem Draht zwischen zwei Rundpfosten
        with m.facing(ab, P[0]) as L:
            for x in (0.0, L - 0.05):
                m.tube('holz', [(x, -0.3, -0.02), (x, 1.35, -0.02)], 0.06, '#4a4038', 8)
            m.box('lack', (0.1, 0.12, -0.03), (0.13, 1.18, 0.0), '#d9dad6')
            m.box('lack', (L - 0.16, 0.12, -0.03), (L - 0.13, 1.18, 0.0), '#d9dad6')
            for y in (0.12, 1.15):
                m.box('lack', (0.1, y, -0.03), (L - 0.13, y + 0.03, 0.0), '#d9dad6')
            if m.full:
                for y in np.arange(0.22, 1.12, 0.1):
                    m.tube('metall', [(0.12, y, -0.015), (L - 0.14, y, -0.015)], 0.003, '#c9ccc8', 3, caps=False)
                for x in np.arange(0.2, L - 0.15, 0.1):
                    m.tube('metall', [(x, 0.14, -0.015), (x, 1.16, -0.015)], 0.003, '#c9ccc8', 3, caps=False)
    if m.full:
        # umgestülpte Einmachgläser und Töpfchen auf den Pfosten, wie im Foto
        rng = np.random.default_rng(111)
        for a, b in zip(kette, kette[1:]):
            a, b = np.array(a), np.array(b)
            L = np.linalg.norm(b - a)
            n = max(1, round(L / 2.4))
            quer = np.array((-(b - a)[1], (b - a)[0])) / L
            for k in range(1, n):
                p = a + (b - a) * k / n + quer * -0.08
                if rng.random() < 0.6:
                    m.lathe('putzglatt', [(0.055, 1.2), (0.055, 1.33), (0.04, 1.36), (0.0, 1.365)], (p[0], 0, p[1]), rng.choice(['#dcdad2', '#a9683f', '#c9cfcd']), 12)
    a, b, c, d = (np.array(P[i]) for i in (0, 1, 2, 3))
    dielenweg(m, tuple((a + d) / 2 + (0.6, 0)), tuple((b + c) / 2 - (0.4, 0)), 112)
    dielenweg(m, tuple((a * 0.45 + b * 0.55) * 0.95 + (d * 0.45 + c * 0.55) * 0.05), tuple((a * 0.45 + b * 0.55) * 0.05 + (d * 0.45 + c * 0.55) * 0.95), 113)


def hofplatz(m: Model):
    """Bretterkasten über dem Brunnen und ein alter Göpel, dazu die Infotafel"""
    if not m.visible:
        m.box('holz', (-3.0, -0.2, 7.6), (-1.6, 0.8, 8.5), '#ffffff')
        m.box('holz', (-10.0, -0.2, 5.2), (-9.4, 1.1, 5.8), '#ffffff')
        infotafel(m, 3.5, 12.5, 10, '')
        return
    m.box('holz', (-3.0, -0.2, 7.6), (-1.6, 0.1, 8.5), '#5f5a53')
    if m.full:
        for i in range(4):
            m.box('holz', (-2.97, 0.1 + i * 0.17, 7.63), (-1.63, 0.26 + i * 0.17, 8.47), srgb('#6e685f') * (0.85 + 0.08 * i), bevel=0.008)
    else:
        m.box('holz', (-2.97, 0.1, 7.63), (-1.63, 0.78, 8.47), '#6e685f')
    m.box('holz', (-3.05, 0.78, 7.55), (-1.55, 0.83, 8.55), '#7d776d', bevel=0.008)
    x, z = -9.7, 5.5
    for r in (0, 1):
        w, t = (1.15, 0.11) if r else (0.11, 1.15)
        m.box('holz', (x - w, -0.1, z - t), (x + w, 0.12 + r * 0.02, z + t), '#5c554c', bevel=0.012)
    m.lathe('metall', [(0.07, 0.1), (0.07, 0.95), (0.12, 1.0), (0.12, 1.1), (0.0, 1.12)], (x, 0, z), '#3a3330', 12)
    zahn = [(0.1, 0.34), (0.52, 0.32), (0.56, 0.36), (0.56, 0.42), (0.52, 0.44), (0.1, 0.4)]
    m.lathe('metall', zahn, (x, 0, z), '#47392f', 32 if m.full else 12)
    if m.full:
        for w in np.linspace(0, 2 * np.pi, 37)[:-1]:
            with m.at((x + 0.57 * np.sin(w), 0.39, z + 0.57 * np.cos(w)), np.degrees(w)):
                m.box('metall', (-0.022, -0.035, -0.01), (0.022, 0.035, 0.03), '#47392f')
    m.tube('holz', [(x, 0.98, z), (x + 2.4, 1.02, z + 0.9)], 0.05, '#6a6258', 7)
    m.tube('metall', [(x - 0.45, 0.2, z), (x - 2.0, 0.2, z - 0.5)], 0.03, '#47392f', 6)
    infotafel(m, 3.5, 12.5, 10, 'Öxler-Hof')


def bauen(m: Model):
    haupthaus(m)
    stadel(m)
    wagenhuette(m)
    garten(m)
    hofplatz(m)
