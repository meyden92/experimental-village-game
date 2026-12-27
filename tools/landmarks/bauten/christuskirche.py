"""Christuskirche. Maße: LoD2 und Laserpunkte (Umriss, Dach, Turm), zwei Fotos (Eingangsseite), Seiten nach Foto ergänzt."""
import numpy as np
from shapely.geometry import LineString, Polygon, box as rect
from shapely.ops import unary_union

from bau import (Model, cross, downpipe, gutter, lettering, louvre, opening, panel_door, ridge, ring, roof, sill, steps, window)
from ort import Ort
from teile import bank, dach, leuchte, pfeiler, waende, zaun

IDS = {'DEBY_LOD2_3961712': 'Christuskirche', 'DEBY_LOD2_3961828': 'Pavillon an der Christuskirche',
       'DEBY_LOD2_105320566': 'Pavillon an der Christuskirche'}
ORT = Ort((-892.99, -69.34), (-901.63, -65.47), 0.95)
#: Gelände unter der Treppe, bis 4 m hinter die Fassade, sonst bleiben am Sockel Zacken stehen: (x0, x1, z0, z1, höchstens so hoch) in lokalen Achsen
EBEN = [(-7.0, 6.0, -4.0, 6.0, 0.08)]

B, L, CB, CL = 4.73, 17.58, 2.82, 24.15          # halbe Breite, Länge Schiff, Chor
FIRST, WAND = 13.72, 8.40                        # First, Dachhöhe über der Wand
NEIG = (FIRST - WAND) / B
CFIRST, CNEIG = 11.34, (11.34 - 8.40) / 2.82
S, T = 1.55, 1.22                                # Sockelhöhe, halbe Turmbreite
ROSA, WEISS, SOCKEL, STEIN, ZIEGEL, KUPFER = '#efd8cd', '#fbf9f3', '#f3f0e8', '#b9b2a4', '#6d4a3a', '#7fb6ae'
TIEF = 0.32                                      # Vorsprung des Turms


def dy(x):
    return FIRST - NEIG * abs(x)


def fassade(m: Model):
    umriss = Polygon([(-B, S), (B, S), (B, dy(B)), (0, FIRST), (-B, dy(B))])
    cy = 4.3
    R = [1.46, 1.2, 0.98]
    bogen = lambda r: opening('arch', 0, S, 2 * r, cy - S + r, seg=22)
    slits = [opening('rect', s * 2.65, 5.42, 0.62, 1.36) for s in (-1, 1)]
    m.wall(umriss, [(bogen(R[0]), None, 0.05)] + [(h, None, 0.16) for h in slits], ROSA, hohl=True, offen=(rect(-0.68, 0, 0.68, 3.9),))
    if m.full:
        # Rückseite, die den Schatten wirft, mit Durchgang ins Schiff
        with m.at((0, 0, -0.95), 180):
            m.plate('putz', umriss.difference(rect(-0.75, 0, 0.75, 4.1)), 0, 0, ROSA, sides=False)
    if m.visible:
        for h in slits:
            x = (h.bounds[0] + h.bounds[2]) / 2
            innen = rect(x - 0.15, 5.6, x + 0.17, 6.72)
            z = -0.16 if m.full else 0.03
            m.plate('putz', ring(h, 0.12), 0, 0.07, WEISS)
            m.plate('putz', h.difference(innen), z - 0.12, z, WEISS)
            with m.at((0, 0, z - (0.12 if m.full else 0.0))):
                window('#4a3a30', (), (0.33, 0.66), fw=0.03)(m, innen)
            sill(m, h.buffer(0.1, join_style='mitre'), '#6b6258', out=0.13, over=0.03, t=0.035)
    # weißer Rahmen: Ecken und Ortgang
    feld = Polygon([(-B + 0.72, S), (B - 0.72, S), (B - 0.72, dy(B - 0.72) - 1.05), (0, FIRST - 1.05 + 0.02), (-B + 0.72, dy(B - 0.72) - 1.05)])
    if m.visible:
        m.plate('putz', umriss.difference(feld).difference(rect(-T, 9, T, 20)), 0, 0.05, WEISS)
        # Portal, drei Rücksprünge
        z = 0.1
        aussen = bogen(R[0])
        for a, b_, zz in ((R[0], R[1], 0.12), (R[1], R[2], 0.02), (R[2], 0.80, -0.1)):
            m.plate('putz', bogen(a).difference(bogen(b_)), zz - 0.16, zz, WEISS)
            if m.full:
                t = np.linspace(0, np.pi, 23)
                pts = [(b_ + 0.03, S, zz), *[((b_ + 0.03) * np.cos(q), cy + (b_ + 0.03) * np.sin(q), zz) for q in t], (-b_ - 0.03, S, zz)]
                m.tube('putzglatt', pts, 0.035, WEISS, 7)
        zt = -0.26 if m.full else 0.03
        tuer = Polygon([(-0.68, S), (0.68, S), (0.68, 3.72), (0.6, 3.8), (0.5, 3.84), (0.46, 3.98), (-0.46, 3.98), (-0.5, 3.84), (-0.6, 3.8), (-0.68, 3.72)])
        m.plate('putz', bogen(0.8).difference(tuer), zt - 0.12, zt, WEISS)
        m.box('putz', (-0.8, 4.02, zt), (0.8, 4.12, zt + 0.06), WEISS, bevel=0.015)
        m.plate('putz', opening('arch', 0, 4.14, 1.42, 0.85, seg=18), zt, zt + 0.012, '#eccfc2')
        if not m.full:                         # nah steht die Tür offen, die Flügel gehören zum Innenraum
            panel_door('#4b2f22', 2, ((0.03, 0.3), (0.34, 0.62), (0.66, 0.97)))(m, tuer)
        if m.full:
            with m.at((0, 0, zt + 0.012)):
                for text, y, h, w in (('Selig sind die', 4.62, 0.075, 0.62), ('Gottes Wort', 4.41, 0.13, 1.12), ('hören und bewahren', 4.23, 0.085, 1.05)):
                    lettering(m, text, 0, y, h, '#6a4334', 0.004, family='DejaVu Serif', width=w)
        for s in (-1, 1):
            leuchte(m, s * 2.7, 3.95)
        # Ortganggesims
        for s in (-1, 1):
            x0, x1 = s * T, s * (B + 0.38)
            for a, b_, vor in ((0.03, 0.2, 0.24), (0.2, 0.42, 0.13)):
                m.plate('putz', Polygon([(x0, dy(x0) - a), (x1, dy(x1) - a), (x1, dy(x1) - b_), (x0, dy(x0) - b_)]), 0, vor, WEISS)


def turm(m: Model):
    ab, eck, spitz, ku = 12.72, 15.62, 16.75, 21.3
    # Unterbau auf Konsolen
    with m.at((0, 0, TIEF)):
        fenster = opening('rect', 0, 11.15, 0.52, 1.02)
        m.wall((-T, T, 10.55, ab), [(fenster, louvre('#4a3527', 0.24), 0.2)], ROSA)
        if m.visible:
            m.plate('putz', ring(fenster, 0.13), 0, 0.05, WEISS)
            sill(m, fenster.buffer(0.1, join_style='mitre'), '#4d4a48', out=0.12, t=0.03)
        # weißes Band mit zwei Bögen
        band = rect(-T - 0.06, 10.0, T + 0.06, 10.6)
        for s in (-1, 1):
            band = band.difference(opening('arch', s * 0.6, 9.9, 0.76, 0.5, seg=12))
        m.plate('putz', band, -TIEF - 0.1, 0.06, WEISS, back=True)
        for x in (-T + 0.12, 0, T - 0.12):
            for y0, y1, z in ((9.78, 10.02, 0.02), (9.56, 9.8, -0.1), (9.36, 9.58, -0.2)):
                m.box('putz', (x - 0.2, y0, -TIEF), (x + 0.2, y1, z), WEISS, bevel=0.015)
    ecken = [(-T, TIEF), (T, TIEF), (T, -2.3), (-T, -2.3)]
    for p0, p1 in ((ecken[1], (T, 0)), ((-T, 0), ecken[0])):
        with m.facing(p0, p1) as l:
            m.wall((0, l, 10.0, ab), (), ROSA)
    for p0, p1 in ((ecken[1], ecken[2]), (ecken[2], ecken[3]), (ecken[3], ecken[0])):
        with m.facing(p0, p1) as l:
            m.wall((0, l, dy(T) - 0.4, ab), (), ROSA)
    m.sweep('blech', ecken, [(0, ab - 0.06), (0.13, ab - 0.05), (0.13, ab), (-0.1, ab + 0.09)], '#4a4e52', closed=True)
    # Glockengeschoss
    g = 1.16
    zm = TIEF - T - 0.02
    for yaw in (0, 90, 180, 270):
        with m.at((0, 0, zm), yaw), m.at((0, 0, g)):
            f = opening('arch', 0, 13.62, 0.86, 1.62, seg=14)
            umriss = Polygon([(-g, ab), (g, ab), (g, eck), (0, spitz - 0.12), (-g, eck)])
            m.wall(umriss, [(f, louvre('#3d3029', 0.24), 0.22)], ROSA)
            if m.visible:
                # weißer Rahmen mit Treppenfries
                feld = [(-g + 0.33, 13.3), (g - 0.33, 13.3), (g - 0.33, 15.42)]
                k = 5
                hx = (g - 0.33) / k
                for i in range(k):
                    x = g - 0.33 - i * hx
                    feld += [(x, 15.42 + i * 0.12), (x - hx * 0.999, 15.42 + i * 0.12)] if m.full else []
                links = [(-x, y) for x, y in feld[3:][::-1]]
                if not m.full:
                    links = [(0, 16.0)]
                m.plate('putz', umriss.difference(Polygon(feld + links + [(-g + 0.33, 15.42)])), 0, 0.05, WEISS)
                m.plate('putz', ring(f, 0.13), 0, 0.06, WEISS)
                sill(m, f.buffer(0.1, join_style='mitre'), '#3c3a39', out=0.12, t=0.035)
                # Ortgang der vier Giebel
                for s in (-1, 1):
                    q = [(0, spitz), (s * (g + 0.17), eck - 0.12), (s * (g + 0.17), eck - 0.3), (0, spitz - 0.2)]
                    m.plate('putz', Polygon(q), 0, 0.1, WEISS)
            # Helm: je Seite zwei Flächen zwischen Grat und Giebelspitze
            e, gy = g + 0.2, spitz + 0.03
            P, K0, K1 = (0, ku, -g), (-e, eck - 0.13, 0.2), (e, eck - 0.13, 0.2)
            G = (0, gy, 0.2)
            knick = 0.42
            def zu(q, k):
                return tuple(np.array(q) * (1 - k) + np.array(P) * k)
            # leichter Schwung am Fuß
            innen0, innen1, innenG = (np.array(zu(q, knick)) - (0, 0.42, 0) * np.array(1) for q in (K0, K1, G))
            for a, b_, c, d in ((K0, G, innenG, innen0), (G, K1, innen1, innenG)):
                m.quad('blech', a, b_, c, d, KUPFER)
                m.quad('lack', *(tuple(np.array(q) - (0, 0.03, 0.0)) for q in (b_, a, d, c)), '#5a4a3c')
            for a, b_ in ((innen0, innenG), (innenG, innen1)):
                m.tris('blech', [a, b_, P], unit3(a, b_, P), np.zeros((3, 2)), KUPFER)
            if m.full:
                dunkel = '#5f9a90'
                m.tube('blech', [K1, innen1, P], 0.022, dunkel, 6, caps=False)
                m.tube('blech', [G, innenG, P], 0.018, dunkel, 5, caps=False)
                for k in (0.18, 0.36, 0.52, 0.66, 0.8):
                    if k < knick:
                        a, b_, c = (np.array(q) + (np.array(i) - q) * k / knick for q, i in ((K0, innen0), (G, innenG), (K1, innen1)))
                    else:
                        kk = (k - knick) / (1 - knick)
                        a, b_, c = (np.array(i) + (np.array(P) - i) * kk for i in (innen0, innenG, innen1))
                    m.tube('blech', [a, b_, c], 0.009, dunkel, 4, caps=False)
    if m.visible:
        z = zm
        m.lathe('metall', [(0.07, 21.15), (0.04, 21.4), (0.02, 21.5)], (0, 0, z), '#2b2f30', 10)
        m.ball('metall', (0, 21.52, z), 0.09, '#2b2f30', 12)
        m.tube('metall', [(0, 21.5, z), (0, 22.6, z)], 0.022, '#2b2f30', 6)
        m.tube('metall', [(-0.32, 22.2, z), (0.32, 22.2, z)], 0.022, '#2b2f30', 6)
        if m.lod == 1:
            m.box('metall', (-0.03, 21.5, z - 0.03), (0.03, 22.6, z + 0.03), '#2b2f30')
            m.box('metall', (-0.32, 22.17, z - 0.03), (0.32, 22.23, z + 0.03), '#2b2f30')


def unit3(a, b, c):
    n = np.cross(np.array(b) - a, np.array(c) - a)
    return n / np.linalg.norm(n)


def koerper(m: Model):
    oben = WAND - 0.16
    weg = [(-CB, -CL), (-CB, -L), (-B, -L), (-B, 0), (B, 0), (B, -L), (CB, -L), (CB, -CL)]
    m.sweep('putz', weg, [(0.1, -1.3), (0.1, S - 0.06)], SOCKEL, closed=True)
    m.sweep('stein', weg, [(0.15, S - 0.08), (0.15, S - 0.02), (0, S + 0.04)], STEIN, closed=True)
    if m.visible:
        m.sweep('putz', weg, [(0.2, -1.3), (0.2, 0.36), (0.1, 0.44)], SOCKEL, closed=True)
    glas = window('#55504a', (), tuple(np.linspace(0, 1, 8)[1:-1]), sprosse=0.03, thin_cols=(0.25, 0.5, 0.75), fw=0.05)
    luke = window('#3b3a38', (), (), fw=0.02)

    def seite(l, achsen, rahmen=(0.62, 0.3)):
        fenster = [opening('arch', a, 4.05, 1.06, 3.05, seg=14) for a in achsen]
        m.wall((0, l, S, oben), [(f, glas, 0.24) for f in fenster], ROSA, hohl=bool(fenster))
        if m.visible:
            m.plate('putz', rect(0, S, l, oben).difference(rect(rahmen[0], S, l - rahmen[1], oben - 0.8)), 0, 0.05, WEISS)
            for f in fenster:
                m.plate('putz', ring(f, 0.17), 0, 0.07, WEISS)
                sill(m, f.buffer(0.1, join_style='mitre'), '#7a7064', out=0.14, t=0.035)
        if m.full:
            for a in np.arange(2.2, l - 1, 3.1):
                with m.at((0, 0, 0.1)):
                    m.plate('lack', rect(a, 0.85, a + 0.4, 1.02), 0.003, 0.003, '#171513', sides=False)

    achsen = [2.6, 6.7, 10.8, 14.9]
    with m.facing((B, 0), (B, -L)) as l:
        seite(l, achsen, (0.72, 0.5))
    with m.facing((-B, -L), (-B, 0)) as l:
        seite(l, [l - a for a in achsen], (0.5, 0.72))
    for x0, x1, z in ((B, CB, -L), (-CB, -B, -L)):
        with m.facing((x0, z), (x1, z)) as l:
            m.wall((0, l, S, oben), (), ROSA, hohl=True)
            if m.visible:
                m.plate('putz', rect(0 if x0 > 0 else l - 0.5, S, 0.5 if x0 > 0 else l, oben), 0, 0.05, WEISS)
    with m.facing((CB, -L), (CB, -CL)) as l:
        seite(l, [3.2], (0.05, 0.5))
    with m.facing((-CB, -CL), (-CB, -L)) as l:
        seite(l, [l - 3.2], (0.5, 0.05))
    with m.facing((CB, -CL), (-CB, -CL)) as l:
        seite(l, [], (0.5, 0.5))


def daecher(m: Model):
    ue, v = 0.42, 0.28
    ye = dy(B + ue)
    zh = -L - 0.42
    hip = 4.95
    kw = dict(t=0.13, soffit='#e9e4d8', soffit_mat='putzglatt')
    P = lambda s, x, y, z: (s * x, y, z)
    for s in (-1, 1):
        # Dachfläche mit Ausschnitt für den Turm
        pts = [P(s, B + ue, ye, v), P(s, B + ue, ye, zh), (0, FIRST, zh + hip), (0, FIRST, -2.3), P(s, T, dy(T), -2.3), P(s, T, dy(T), v)]
        roof(m, pts if s > 0 else [pts[1], pts[0], *pts[:1:-1]], ZIEGEL, 'biber', **kw)
        # Walm hinten beiderseits des Chors
        ridge(m, P(s, B + ue, ye + 0.04, zh), (0, FIRST + 0.04, zh + hip), ZIEGEL)
        # Chordach
        cye, czh = CFIRST - CNEIG * (CB + 0.35), -CL - 0.35
        ch = [P(s, CB + 0.35, cye, -L - 0.42), P(s, CB + 0.35, cye, czh), (0, CFIRST, -21.45), (0, CFIRST, -14.8)]
        roof(m, ch if s > 0 else [ch[1], ch[0], ch[3], ch[2]], ZIEGEL, 'biber', **kw)
        ridge(m, P(s, CB + 0.35, cye + 0.04, czh), (0, CFIRST + 0.04, -21.45), ZIEGEL)
        if m.visible:
            r = '#5a4438'
            a, b = (s * (B + ue + 0.07), ye - 0.04, v), (s * (B + ue + 0.07), ye - 0.04, zh)
            gutter(m, *((a, b) if s > 0 else (b, a)), r)
            downpipe(m, (s * (B + ue + 0.07), ye - 0.1, -L + 0.35), (s, 0, 0), ue + 0.0, 0.0, r, 0.045)
            a, b = (s * (CB + 0.42), cye - 0.04, zh), (s * (CB + 0.42), cye - 0.04, czh)
            gutter(m, *((a, b) if s > 0 else (b, a)), r)
    e = B + ue
    # hinten: volle Walmfläche, der Chor durchdringt sie
    k = (FIRST - ye) / hip                          # Ausschnitt, sonst hängt die Traufe durch die Chordecke
    chor = [(x, ye + k * t, zh + t) for x, t in ((-2.5, -0.4), (2.5, -0.4), (2.5, 1.0), (-2.5, 1.0))]
    roof(m, [(e, ye, zh), (-e, ye, zh), (0, FIRST, zh + hip)], '#87553f', 'biber', holes=[chor] if m.full else (), **kw)
    roof(m, [(CB + 0.35, cye, czh), (-CB - 0.35, cye, czh), (0, CFIRST, -21.45)], ZIEGEL, 'biber', **kw)
    ridge(m, (0, FIRST + 0.04, zh + hip), (0, FIRST + 0.04, -2.3), ZIEGEL)
    ridge(m, (0, CFIRST + 0.04, -21.45), (0, CFIRST + 0.04, -15.4), ZIEGEL)
    # Traufgesims
    if m.visible:
        prof = [(0, 7.8), (0.08, 7.86), (0.08, 7.96), (0.2, 8.02), (0.2, 8.08)]
        for w in ([(-CB, -CL), (-CB, -L), (-B, -L), (-B, 0)], [(B, 0), (B, -L), (CB, -L), (CB, -CL)], [(CB, -CL), (-CB, -CL)]):
            m.sweep('putz', w, prof, WEISS)


def treppe(m: Model):
    n, tr, zp = 9, 0.31, 1.15
    y = S - 0.03
    m.box('stein', (-1.05, -1, 0), (1.05, y, zp), STEIN, skip='y-z-')
    with m.at((0, 0, zp)):
        steps(m, -1.05, 1.05, 0.0, 0.0, y - y / n, n - 1, tr, STEIN, nose=0.015)
    za = zp + (n - 1) * tr
    for s in (-1, 1):
        x0, x1 = s * 1.05, s * 1.33
        a, b = min(x0, x1), max(x0, x1)
        # Wange: waagrecht am Podest, dann schräg
        h0, h1 = y + 0.85, 0.95
        umriss = Polygon([(0, -1), (za + 0.1, -1), (za + 0.1, h1), (zp + 0.1, h0), (0, h0)])
        with m.at((b, 0, 0), axes=((0, 0, -1), (0, 1, 0), (1, 0, 0))):
            q = Polygon([(-u, v) for u, v in umriss.exterior.coords[:-1]])
            m.plate('putz', q, -(b - a), 0, ROSA, back=True)
            if m.visible:
                deckel = LineString([(0.02, h0 + 0.03), (-zp - 0.1, h0 + 0.03), (-za - 0.1, h1 + 0.03)]).buffer(0.05, cap_style='flat', join_style='mitre')
                m.plate('stein', deckel, -(b - a) - 0.05, 0.05, '#d8d4c9', back=True)
        for z, h in ((zp + 0.05, h0 + 0.14), (za + 0.28, h1 + 0.02)):
            xm = (a + b) / 2
            m.box('putz', (xm - 0.21, -1, z - 0.21), (xm + 0.21, h, z + 0.21), WEISS, bevel=0.01, skip='y-')
            m.box('stein', (xm - 0.27, h, z - 0.27), (xm + 0.27, h + 0.07, z + 0.27), '#cfcabd', bevel=0.015)
            if m.visible:
                m.lathe('stein', [(0.1, 0), (0.07, 0.05), (0.08, 0.09)], (xm, h + 0.07, z), '#cfcabd', 12)
                m.ball('stein', (xm, h + 0.31, z), 0.17, '#cfcabd', 16)
        if m.full:
            m.tube('metall', [(s * 1.0, h0 - 0.12, zp), (s * 1.0, h1 - 0.12, za + 0.1)], 0.018, '#3a3a3a', 8)


def hof(m: Model):
    """Hofmauer, Pavillon und Bänke auf der Ostseite"""
    for weg, unten in (([(-B - 0.4, -0.25), (-10.7, -0.05), (-16.7, -11.9)], 0.45), ([(-14.6, -20.9), (-3.4, -23.4)], 0.45)):
        for a, b in zip(weg, weg[1:]):
            a, b = np.array(a), np.array(b)
            n = max(1, round(np.hypot(*(b - a)) / 2.7))
            pts = [a + (b - a) * i / n for i in range(n + 1)]
            for i, p in enumerate(pts):
                if i or a is not None and tuple(a) == tuple(weg[0]):
                    pfeiler(m, p[0], p[1], 1.85, farbe=SOCKEL)
            for i, (p, q) in enumerate(zip(pts, pts[1:])):
                d = (q - p) / np.hypot(*(q - p)) * 0.22
                if not (i == 1 and tuple(a) == tuple(weg[0])):     # dort steht das Tor
                    with m.facing(p + d, q - d) as l:
                        m.box('putz', (0, -0.8, -0.13), (l, unten, 0.13), SOCKEL, skip='y-x-x+')
                        if m.visible:
                            m.box('stein', (0, unten, -0.17), (l, unten + 0.05, 0.17), '#a39d90', skip='y-x-x+')
                    zaun(m, p + d, q - d, unten + 0.05, 1.68)
                else:
                    zaun(m, p + d, q - d, 0.08, 1.7)
    e = [(-20.45, -18.33), (-17.52, -12.72), (-11.87, -15.72), (-14.88, -21.35)]
    e = [e[1], e[2], e[3], e[0]]     # vorn links, vorn rechts, hinten rechts, hinten links
    glas = window('#6b4a30', (0.5,), (0.75,), fw=0.07)
    tuer = lambda l: [(opening('rect', l / 2, 0.05, 1.9, 2.2), panel_door('#6b4a30', 2, ((0.05, 0.95),), glazed=(0,)), 0.16)] + \
        [(opening('rect', x, 0.95, 1.1, 1.3), glas, 0.14) for x in (1.15, l - 1.15)]
    fen = lambda l: [(opening('rect', x, 0.95, 1.2, 1.3), glas, 0.14) for x in (l * 0.28, l * 0.72)]
    waende(m, e, -0.8, 2.95, WEISS, {0: fen, 1: fen, 2: fen, 3: tuer})
    c = np.mean(e, 0)
    k = [(np.array(p) - c) * 1.1 + c for p in e]
    T_ = (float(c[0]), 6.73, float(c[1]))
    k = [(float(p[0]), 2.88, float(p[1])) for p in k]
    for i in range(4):
        a, b = k[i], k[(i + 1) % 4]
        roof(m, [a, b, T_], '#5f5650', 'biber', soffit='#7a5a3c')
        ridge(m, a, T_, '#5f5650')
        aus = np.array([-(b[2] - a[2]), 0, b[0] - a[0]])
        gutter(m, np.array(a) - (0, 0.04, 0) + aus * 0.01, np.array(b) - (0, 0.04, 0) + aus * 0.01, '#6d6a63')
    for x, z, w in ((-6.6, 1.6, 0), (-9.2, 1.5, 0), (3.6, 1.0, 8), (6.8, 4.4, -60)):
        bank(m, x, z, w)


def bauen(m: Model):
    fassade(m)
    turm(m)
    koerper(m)
    daecher(m)
    treppe(m)
    hof(m)
