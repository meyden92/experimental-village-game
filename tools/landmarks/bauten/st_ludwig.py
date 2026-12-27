"""Pfarrkirche St. Ludwig. Maße: LoD2 (Grundriss), Laserpunkte (Dach, Turm, Rampe), Fotos (Fassade)."""
import numpy as np
from shapely.geometry import LineString, Point, Polygon, box as rect
from shapely.ops import unary_union

from bau import (Model, bars, cross, downpipe, gutter, louvre, lettering, opening, panel_door, railing, ridge, ring, roof,
                 sill, srgb, steps, window)
from ort import Ort

IDS = ['DEBY_LOD2_3996174']
ORT = Ort((361.11, 261.74), (371.85, 272.39), 0.6)
#: Das Geländemodell enthält die Treppe: (x0, x1, z0, z1, höchstens so hoch) in lokalen Achsen
EBEN = [(-10.0, 9.0, -4.0, 6.0, 0.1), (11.6, 17.4, -16.2, -10.6, -0.14)]
SCHALE = (14.6, -13.4)                   # Feuerschale, Standort neben der Kirche angenommen

M = dict(
    vorn=7.57, schiff=7.42, vorbau=5.4, laenge=36.7,
    first=21.25, neigung=0.983, traufe=7.98,
    sockel=2.07, sockel_vor=0.12,
    turm=2.5, turm_tiefe=5.05, turm_absatz=21.4, turm_band=26.0, turm_oben=29.45, glocke=2.36,
    portal_mitte=6.2, portal_r=2.24, tuer=1.12, tuer_oben=5.75,
    rose_y=13.75, rose_r=2.05,
    chor_rose=10.6,          # Rosette im Chorschluss, nach dem Innenfoto
)
WEISS, SOCKEL, STEIN, BLECH, KUPFER = '#f8f6f1', '#f1eee6', '#d3cab4', '#6f7370', '#3d4247'
ZIEGEL = '#a5512f'
#: halbe Breite der Turmhaube über der Höhe (Laser)
HAUBE = [(2.98, 29.4), (2.72, 29.62), (2.42, 30.05), (2.16, 30.65), (1.90, 31.5), (1.62, 32.5), (1.36, 33.5), (1.11, 34.5), (0.87, 35.5),
         (0.63, 36.5), (0.40, 37.5), (0.17, 38.45), (0.09, 38.75)]


def dach_y(x):
    return M['first'] - M['neigung'] * abs(x)


def portal(m: Model):
    cy, zb = M['portal_mitte'], M['sockel']

    def bogen(r):
        return opening('arch', 0, zb, 2 * r, cy - zb + r, seg=28)

    R = [M['portal_r'], 2.02, 1.8, 1.58, 1.36]
    Z = [0.07, -0.06, -0.2, -0.34, -0.48]
    if m.lod == 2:
        # gestuftes Gewände: Die Nische ist offen, erst die Tür hält auf
        m.box('stein', (-R[0], zb - 0.3, -0.75), (R[0], zb, 0.01), STEIN)
        for a, b, z in ((R[0], 1.8, -0.06), (1.8, M['tuer'], -0.4)):
            m.plate('stein', bogen(a).difference(bogen(b)), z - 0.35, z, STEIN)
        t = M['tuer']
        m.plate('stein', bogen(t + 0.3).difference(rect(-t, zb - 1, t, M['tuer_oben'] - 0.1)), -0.72, -0.72, STEIN, sides=False)
        return
    if m.lod == 1:
        m.plate('stein', bogen(R[0]).difference(bogen(1.2)), 0, 0.05, STEIN, sides=False)
    if m.full:
        for a, b, z in zip(R, R[1:] + [M['tuer']], Z):
            m.plate('stein', bogen(a).difference(bogen(b)), z - 0.16, z, STEIN)
        for r, z in ((1.91, -0.05), (1.69, -0.19), (1.47, -0.33)):
            t = np.linspace(0, np.pi, 29)
            pts = [(r, zb + 0.35, z), *[(r * np.cos(a), cy + r * np.sin(a), z) for a in t], (-r, zb + 0.35, z)]
            m.tube('stein', pts, 0.055, STEIN, 8)
            for s in (-1, 1):
                m.lathe('stein', [(0.085, 0), (0.085, 0.12), (0.06, 0.2), (0.075, 0.27), (0.055, 0.35)], (s * r, zb, z), STEIN, 10)
                m.lathe('stein', [(0.055, 0), (0.09, 0.08), (0.09, 0.14)], (s * r, cy - 0.1, z), STEIN, 10)
    if m.visible:
        # Türgewände mit abgestuften Ecken, Sturz und Oberlicht
        t, top = M['tuer'], M['tuer_oben']
        tuer = Polygon([(-t, zb), (t, zb), (t, top - 0.45), (t - 0.16, top - 0.36), (t - 0.3, top - 0.16), (t - 0.34, top),
                        (-t + 0.34, top), (-t + 0.3, top - 0.16), (-t + 0.16, top - 0.36), (-t, top - 0.45)])
        licht = opening('arch', 0, cy + 0.02, 2 * 1.02, 1.02, seg=24)
        feld = bogen(1.36)
        z = -0.55 if m.full else 0.055
        m.plate('stein', feld.difference(tuer).difference(licht), z - 0.2, z, STEIN)
        m.box('stein', (-1.4, cy - 0.12, z - 0.02), (1.4, cy, z + 0.09), STEIN, bevel=0.02)
        with m.at((0, 0, z - (0.2 if m.full else 0))):
            if not m.full:                     # nah steht die Tür offen, die Flügel gehören zum Innenraum
                panel_door('#33241b', 2)(m, tuer)
            window('#3a2c22', (), (0.5,), thin_cols=(0.2, 0.4, 0.6, 0.8), fw=0.05)(m, licht)


def rose(m: Model, y=M['rose_y']):
    R = M['rose_r']
    c = Point(0, y)
    kreis = lambda r: c.buffer(r, quad_segs=14)
    pass_ = unary_union([Point(0.94 * np.sin(a), y + 0.94 * np.cos(a)).buffer(0.47, quad_segs=8) for a in np.arange(6) * np.pi / 3] + [kreis(0.72)])
    zwickel = unary_union([Polygon([(1.32 * np.sin(a - w), y + 1.32 * np.cos(a - w)), (1.36 * np.sin(a), y + 1.36 * np.cos(a)),
                                    (1.32 * np.sin(a + w), y + 1.32 * np.cos(a + w)), (1.02 * np.sin(a), y + 1.02 * np.cos(a))])
                           for w in [0.24] for a in np.arange(6) * np.pi / 3 + np.pi / 6]).difference(pass_.buffer(0.07))
    pass_ = pass_.union(zwickel)
    if m.lod == 1:
        m.plate('stein', kreis(R).difference(pass_), 0.05, 0.05, STEIN, sides=False)
        m.plate('glas', pass_, 0.04, 0.04, '#ffffff', sides=False)
    if m.full:
        m.plate('stein', kreis(R).difference(kreis(1.72)), -0.1, 0.06, STEIN)
        m.plate('stein', kreis(1.72).difference(kreis(1.5)), -0.25, -0.03, STEIN)
        m.plate('stein', kreis(1.5).difference(pass_), -0.32, -0.12, STEIN)
        m.plate('glas', kreis(1.5), -0.27, -0.27, '#8f9aa8', sides=False)
        stern = []
        for a in np.arange(6) * np.pi / 3:
            d = np.array([np.sin(a), np.cos(a)])
            e = np.array([np.sin(a + 2 * np.pi / 3), np.cos(a + 2 * np.pi / 3)])
            stern.append(LineString([d * 1.4 + (0, y), e * 1.4 + (0, y)]))
            stern.append(LineString([d * 0.8 + (0, y), -d * 0.8 + (0, y)]))
        m.plate('metall', unary_union(stern).buffer(0.014).intersection(pass_), -0.27, -0.25, '#23262a')


def front(m: Model):
    b, t = M['vorn'], M['turm']
    ab = M['turm_absatz']
    umriss = Polygon([(-b, M['sockel']), (b, M['sockel']), (b, dach_y(b) - 0.1), (t, dach_y(t) - 0.1), (t, ab), (-t, ab),
                      (-t, dach_y(t) - 0.1), (-b, dach_y(b) - 0.1)])
    cy = M['portal_mitte']
    tor = opening('arch', 0, M['sockel'], 2 * 2.02, cy - M['sockel'] + 2.02, seg=28)
    m.wall(umriss, [(tor, None, 0.6), (Point(0, M['rose_y']).buffer(1.72, quad_segs=14), None, 0.3)], WEISS, hohl=True, offen=(tor,))
    if m.full:
        # Rückseite, die den Schatten wirft, mit Durchgang zum Vorraum
        with m.at((0, 0, -0.95), 180):
            m.plate('putz', umriss.difference(rect(-2.2, 0, 2.2, 6.4)), 0, 0, WEISS, sides=False)
    portal(m)
    rose(m)
    if m.full:
        # Lisenen und Rahmen, 5 cm vor dem Putzfeld
        feld = Polygon([(-b + 1.25, M['sockel']), (b - 1.25, M['sockel']), (b - 1.25, dach_y(b - 1.25) - 1.55), (0.9, dach_y(0.9) - 1.75 - 0.0),
                        (-0.9, dach_y(0.9) - 1.75), (-b + 1.25, dach_y(b - 1.25) - 1.55)])
        m.plate('putz', umriss.difference(feld), 0, 0.05, WEISS)
    if m.visible:
        # Ortgang: breites weißes Gesims mit Kehle
        for s in (-1, 1):
            x0, x1 = s * (t + 0.0), s * (b + 0.35)
            for tief, dick, vor in ((0.02, 0.42, 0.28), (0.42, 0.62, 0.17), (0.62, 0.74, 0.1)):
                band = Polygon([(x0, dach_y(x0) - tief), (x1, dach_y(x1) - tief), (x1, dach_y(x1) - dick), (x0, dach_y(x0) - dick)])
                m.plate('putz', band, 0, vor, WEISS, back=False)
            # Fußpunkt des Ortgangs
            m.box('putz', (s * (b - 0.02), dach_y(b) - 0.78, -0.1), (s * (b + 0.36), dach_y(b + 0.36) - 0.02, 0.28), WEISS)


def sockel(m: Model):
    b, s, v, L = M['vorn'], M['schiff'], M['vorbau'], M['laenge']
    d = M['sockel_vor']
    weg = [(-s, -L), (-s, -v), (-b, -v), (-b, 0), (b, 0), (b, -v), (s, -v), (s, -L)]
    h = M['sockel']
    m.sweep('putz', weg, [(d, -1.2), (d, h - 0.03)], SOCKEL)
    m.sweep('stein', weg, [(d + 0.05, h - 0.05), (d + 0.05, h), (0, h + 0.05)], '#8d877a')
    if m.visible:
        for side in ([(-s, -L), (-s, -v)], [(s, -v), (s, -L)]):
            m.sweep('putz', side, [(d + 0.1, -1.2), (d + 0.1, 0.95), (d, 1.02)], SOCKEL)


def seiten(m: Model):
    b, s, v, L = M['vorn'], M['schiff'], M['vorbau'], M['laenge']
    oben = dach_y(b) - 0.15
    unten = M['sockel']
    achsen = [9.9, 14.6, 19.3, 24.0, 28.7]
    glas = window('#5c6064', (), tuple(np.linspace(0, 1, 13)[1:-1]), sprosse=0.03, thin_cols=(0.25, 0.5, 0.75), fw=0.05)
    for seite in (-1, 1):
        links, rechts = ((-1, -L), (-1, -v)) if seite < 0 else ((1, -v), (1, -L))
        p0, p1 = (links[0] * s, links[1]), (rechts[0] * s, rechts[1])
        with m.facing(p0, p1) as laenge:
            ort = (lambda u: u - v) if seite > 0 else (lambda u: L - u)
            loecher, nischen = [], []
            for u in achsen:
                nische = opening('arch', ort(u), 4.6, 1.95, 8.1, seg=16)
                loecher.append((nische, None, 0.14))
                nischen.append((ort(u), opening('arch', ort(u), 4.85, 1.35, 7.55, seg=16)))
            u_chor = 34.2
            loecher.append((opening('arch', ort(u_chor), 6.4, 1.2, 4.6, seg=14), glas, 0.35))
            if seite > 0:
                loecher.append((opening('rect', ort(6.75), unten + 0.02, 1.15, 2.25), panel_door('#7a4527', 1, ((0.05, 0.95),)), 0.45))
                loecher.append((opening('rect', ort(6.75), 5.6, 1.25, 1.9), window('#4c5055', (), (0.5,)), 0.3))
            m.wall((0, laenge, unten, oben), loecher, WEISS, hohl=True)
            for x, f in nischen:
                n = opening('arch', x, 4.6, 1.95, 8.1, seg=16)
                if m.full:
                    with m.at((0, 0, -0.14)):
                        m.wall(n, [(f, glas, 0.3)], WEISS, hohl=True)
                        sill(m, f, '#8d877a', depth=0.28)
                elif m.lod == 1:
                    with m.at((0, 0, 0.02)):
                        glas(m, f)
            # Kellerluken im Sockel
            if m.full:
                for u in (7.4, 11.4, 15.4, 19.4, 23.4, 27.4, 31.4):
                    luke = opening('segment', ort(u), 1.25, 0.62, 0.36, 0.09, 8)
                    with m.at((0, 0, M['sockel_vor'])):
                        m.plate('lack', luke, 0.002, 0.002, '#14120f', sides=False)
                        m.plate('metall', bars(luke, (0.2, 0.4, 0.6, 0.8), (), 0.018), 0.002, 0.015, '#2c2a28')
        # Vorbau
        a, c = ((-b, -v), (-b, 0)) if seite < 0 else ((b, 0), (b, -v))
        with m.facing(a, c) as laenge:
            m.wall((0, laenge, unten, oben), [(opening('arch', laenge / 2, 8.2, 0.9, 2.6), glas, 0.35)], WEISS)
            if m.full:
                m.plate('putz', rect(0, unten, 1.0, oben).union(rect(laenge - 1.0, unten, laenge, oben)).union(rect(0, oben - 0.9, laenge, oben)), 0, 0.05, WEISS)
        # Versprung zwischen Vorbau und Schiff
        x0, x1 = seite * s, seite * b
        with m.facing((x1, -v), (x0, -v)) if seite > 0 else m.facing((x0, -v), (x1, -v)) as laenge:
            m.wall((0, laenge, unten, oben), (), WEISS)
    # Traufgesims mit Kastenrinne
    prof = [(0, oben - 0.72), (0.1, oben - 0.66), (0.1, oben - 0.5), (0.2, oben - 0.4), (0.2, oben - 0.28), (0.36, oben - 0.12), (0.36, oben + 0.02)]
    m.sweep('putz', [(-s, -L), (-s, -v), (-b, -v), (-b, 0)], prof, WEISS)
    m.sweep('putz', [(b, 0), (b, -v), (s, -v), (s, -L)], prof, WEISS)
    # Chorschluss
    with m.facing((s, -L), (-s, -L)) as laenge:
        m.wall((0, laenge, -1.2, oben), [*[(opening('arch', x, 6.4, 1.3, 4.6), glas, 0.35) for x in (2.6, laenge - 2.6)], (Point(laenge / 2, M['chor_rose']).buffer(1.72, quad_segs=14), None, 0.3)], WEISS, hohl=True)
        with m.at((laenge / 2, 0, 0)):
            rose(m, M['chor_rose'])
    m.sweep('putz', [(s, -L), (-s, -L)], prof, WEISS)


def dach(m: Model):
    t, L, e = M['turm'], M['laenge'], M['traufe']
    F, ye = M['first'], dach_y(M['traufe'])
    tt = M['turm_tiefe']
    v = 0.3   # Überstand vorn
    # Walm: Neigung aus LoD2, First endet rund 10,4 m vor der Rückwand
    zw, zh = -(L - 7.4), -(L + 0.45)
    for s in (-1, 1):
        A, B = (s * e, ye, v), (s * e, ye, zh)
        C, D = (0, F, zw), (0, F, -tt)
        E, G = (s * t, dach_y(t), -tt), (s * t, dach_y(t), v)
        pts = [A, B, C, D, E, G] if s > 0 else [B, A, G, E, D, C]
        roof(m, pts, ZIEGEL, 'biber', soffit='#dcd9d0', soffit_mat='putzglatt')
        if m.visible:
            ab = [(s * (e + 0.07), ye - 0.03, v), (s * (e + 0.07), ye - 0.03, zh)]
            a, b = ab if s > 0 else ab[::-1]
            gutter(m, a, b, '#4a3a30')
            for z in (-M['vorbau'] - 0.12, -21.6, -L + 0.4):
                downpipe(m, (s * (e + 0.07), ye - 0.1, z), (s, 0, 0), e - M['schiff'] - 0.02, 0.0, '#4a3a30', 0.055)
            ridge(m, (s * e, ye + 0.05, zh), (0, F + 0.05, zw), ZIEGEL)
    roof(m, [(e, ye, zh), (-e, ye, zh), (0, F, zw)], '#8d4a30', 'biber', soffit='#dcd9d0', soffit_mat='putzglatt')
    gutter(m, (e, ye - 0.03, zh - 0.07), (-e, ye - 0.03, zh - 0.07), '#4a3a30')
    ridge(m, (0, F + 0.05, zw), (0, F + 0.05, -tt), ZIEGEL)
    if m.visible:
        # Verwahrung am Turm
        for s in (-1, 1):
            m.quad('metall', *[(s * (t + 0.02), dach_y(t) + dy, z) for dy, z in (((-0.1, 0.05), (-0.1, -tt), (0.18, -tt), (0.18, 0.05)) if s > 0 else ((-0.1, -tt), (-0.1, 0.05), (0.18, 0.05), (0.18, -tt)))], KUPFER)


def zifferblatt(m: Model, y):
    h = 0.98
    if m.lod == 1:
        m.plate('lack', rect(-h, y - h, h, y + h), 0.03, 0.03, '#7a2a1c', sides=False)
        m.plate('gold', Point(0, y).buffer(0.9, quad_segs=4).difference(Point(0, y).buffer(0.62, quad_segs=4)), 0.05, 0.05, '#d8a93a', sides=False)
        return
    if not m.full:
        return
    m.plate('lack', rect(-h, y - h, h, y + h), 0, 0.05, '#7a2a1c')
    m.plate('gold', rect(-h, y - h, h, y + h).difference(rect(-h + 0.05, y - h + 0.05, h - 0.05, y + h - 0.05)), 0.05, 0.065, '#d8a93a')
    m.plate('lack', Point(0, y).buffer(0.86, quad_segs=12).difference(Point(0, y).buffer(0.54, quad_segs=12)), 0.05, 0.058, '#1c1714')
    from bau import _glyphs
    from shapely import affinity
    for i, z in enumerate(['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI']):
        g = _glyphs(z, 'DejaVu Serif', 'bold', 'normal').buffer(0.035, join_style='mitre').simplify(0.01)
        x0, _, x1, y1 = g.bounds
        g = affinity.translate(g, -(x0 + x1) / 2, -y1 / 2)
        g = affinity.scale(g, 0.3, 0.36, origin=(0, 0))
        a = np.radians(30 * i)
        g = affinity.translate(affinity.rotate(g, -30 * i, origin=(0, 0)), 0.7 * np.sin(a), y + 0.7 * np.cos(a))
        m.plate('gold', g, 0.058, 0.07, '#f3cf6a')
    # 18:10 Uhr, wie das Hauptlicht
    for winkel, l, w in ((185, 0.46, 0.055), (60, 0.74, 0.04)):
        a = np.radians(winkel)
        d, q = np.array([np.sin(a), np.cos(a)]), np.array([np.cos(a), -np.sin(a)])
        c = np.array([0, y])
        m.plate('gold', Polygon([c - d * 0.14 - q * w, c + d * l * 0.7 - q * w * 0.9, c + d * l, c + d * l * 0.7 + q * w * 0.9, c - d * 0.14 + q * w]), 0.075, 0.085, '#e8bd4c')


def turm(m: Model):
    t, tt = M['turm'], M['turm_tiefe']
    g, ab, band, top = M['glocke'], M['turm_absatz'], M['turm_band'], M['turm_oben']
    zm = -tt / 2
    # Unterbau über dem Dach: Seiten und Rückwand (vorn gehört er zur Fassade)
    for p0, p1 in (((t, 0), (t, -tt)), ((t, -tt), (-t, -tt)), ((-t, -tt), (-t, 0))):
        with m.facing(p0, p1) as l:
            m.wall((0, l, dach_y(t) - 0.6, ab), (), WEISS)
    m.sweep('stein', [(-t, -tt), (-t, 0), (t, 0), (t, -tt)], [(0.0, ab - 0.08), (0.09, ab - 0.04), (0.09, ab), (-0.2, ab + 0.07)], '#77736a', closed=True)
    # Glockengeschoss, vier gleiche Seiten
    for yaw in (0, 90, 180, 270):
        with m.at((0, 0, zm), yaw):
            with m.at((-g, 0, g)):
                b = 2 * g
                fenster = opening('arch', g, ab + 0.12, 1.36, 3.05, seg=16)
                tafel = rect(0.7, ab + 0.1, b - 0.7, band - 0.18).union(rect(0.7, band + 0.05, b - 0.7, top - 0.42))
                m.wall((0, b, ab, top), [(fenster, louvre('#6b3526', 0.5), 0.45)], WEISS)
                if m.full:
                    m.plate('putz', rect(0, ab, b, top).difference(tafel), 0, 0.06, WEISS)
                    m.plate('putz', ring(fenster, 0.2, bottom=False), 0, 0.09, WEISS)
                    m.plate('putz', ring(fenster, 0.09, bottom=False), 0, 0.12, WEISS)
            with m.at((0, 0, g + 0.0)):
                zifferblatt(m, band + 1.62)
    ecke = [(-g, zm - g), (-g, zm + g), (g, zm + g), (g, zm - g)]
    m.sweep('putz', ecke, [(0.0, top - 0.3), (0.1, top - 0.24), (0.1, top - 0.14), (0.24, top - 0.02), (0.24, top + 0.02)], WEISS, closed=True)
    # Haube: geschweifte Pyramide mit Stehfalzen
    for yaw in (0, 90, 180, 270):
        with m.at((0, 0, zm), yaw):
            P = HAUBE if m.full else HAUBE[::3] + HAUBE[-1:]
            m.quad('blech', (-2.98, 29.36, 2.98), (2.98, 29.36, 2.98), (2.98, 29.42, 2.98), (-2.98, 29.42, 2.98), KUPFER)
            m.quad('blech', (-2.4, 29.38, 2.4), (2.4, 29.38, 2.4), (2.98, 29.36, 2.98), (-2.98, 29.36, 2.98), KUPFER)
            for (w0, y0), (w1, y1) in zip(P, P[1:]):
                m.quad('blech', (-w0, y0, w0), (w0, y0, w0), (w1, y1, w1), (-w1, y1, w1), KUPFER)
            if m.full:
                for x in np.arange(-2.4, 2.41, 0.48):
                    pts = [(x, y + 0.012, w + 0.012) for w, y in HAUBE if w > abs(x) + 0.02]
                    # Falz bis an den Grat führen
                    for (w0, y0), (w1, y1) in zip(HAUBE, HAUBE[1:]):
                        if w0 > abs(x) >= w1 and pts:
                            k = (w0 - abs(x)) / (w0 - w1)
                            pts.append((x, y0 + k * (y1 - y0), abs(x) + 0.01))
                    if len(pts) > 1:
                        m.tube('blech', pts, 0.014, KUPFER, 4, caps=False)
                m.tube('blech', [(w, y, w) for w, y in HAUBE], 0.03, KUPFER, 6, caps=False)
    if m.visible:
        m.lathe('gold', [(0.1, 38.7), (0.07, 38.9), (0.13, 38.95)], (0, 0, zm), '#d8a93a', 12)
        m.ball('gold', (0, 39.17, zm), 0.27, '#d8a93a', 18)
        cross(m, (0, 39.4, zm), 1.62, 0.98, r=0.035)


def sakristei(m: Model):
    ecken = [ORT.lokal(*p) for p in ((397.52, 246.27), (400.36, 242.92), (396.11, 238.76), (393.06, 241.78))]
    y = 5.45
    for i, (p0, p1) in enumerate(zip(ecken, ecken[1:])):
        with m.facing(p0, p1) as l:
            loch = [(opening('rect', x, 1.7, 0.95, 1.35), window('#ece9e0', (0.5,), (0.5,)), 0.2) for x in ((l / 2,) if l < 4.6 else (l * 0.28, l * 0.72))]
            if i == 0:
                loch = [(opening('rect', l / 2, 0.15, 1.05, 2.1), panel_door('#6b4a30', 1, ((0.05, 0.45), (0.5, 0.95))), 0.25)]
            m.wall((0, l, -1.2, y), loch, WEISS)
            if m.full:
                for h, *_ in loch:
                    sill(m, h, '#8d877a', depth=0.2)
    mitte = np.mean(ecken, 0)
    aus = [np.array(p) + 0.35 * (np.array(p) - mitte) / np.linalg.norm(np.array(p) - mitte) * 1.4 for p in ecken]
    wand = -M['laenge']
    a0, a1 = ORT.lokal(395.36, 243.92), ORT.lokal(396.95, 242.31)
    f0, f1 = (a0[0], 8.42, wand + 0.05), (a1[0], 8.42, a1[1])
    e = [(p[0], y - 0.12, p[1]) for p in aus]
    e[0] = (e[0][0], e[0][1], wand + 0.05)
    e[3] = (e[3][0], e[3][1], wand + 0.05)
    roof(m, [e[0], e[1], f1, f0], ZIEGEL, 'biber')
    roof(m, [e[1], e[2], f1], ZIEGEL, 'biber')
    roof(m, [e[2], e[3], f0, f1], ZIEGEL, 'biber')
    ridge(m, f0, f1, ZIEGEL)
    ridge(m, e[1], f1, ZIEGEL)
    ridge(m, e[2], f1, ZIEGEL)
    k = ORT.lokal(395.2, 239.0)
    m.box('putz', (k[0] - 0.45, -1, k[1] - 0.45), (k[0] + 0.45, 9.6, k[1] + 0.45), '#d8d4ca')
    m.box('stein', (k[0] - 0.55, 9.6, k[1] - 0.55), (k[0] + 0.55, 9.72, k[1] + 0.55), '#9c968a')


def treppe(m: Model):
    n, h = 13, M['sockel']
    steps(m, -2.5, 2.5, 0.0, 0.0, h - 0.0, n, 0.29, '#c4c1b9')
    if m.lod != 1:
        for s in (-1, 1):
            x = s * 2.42
            railing(m, [(x, h, 0.25), (x, 0.16, n * 0.29 - 0.1)], 0.92, '#8b9092', bar=0.14)
    if m.full:
        for x in (-3.4, 3.4):
            m.tube('metall', [(x, 0, 1.3), (x, 8.2, 1.3)], 0.045, '#c9cccc', 10)
            m.ball('metall', (x, 8.25, 1.3), 0.07, '#c9cccc', 10)


def rampe(m: Model):
    """Rollstuhlrampe an der Südseite: Podest vor der Seitentür, zwei Läufe mit Kehre"""
    grau, h = '#8f979b', M['sockel']
    x0 = M['schiff'] + 0.28
    zp0, zp1 = -5.75, -8.0          # Podest
    zk0, zk1 = -27.4, -29.0         # Kehre
    hk = 1.12
    b = 1.3
    innen, aussen = (x0, x0 + b), (x0 + b + 0.1, x0 + 2 * b + 0.1)
    if m.lod == 1:
        return

    def lauf(xs, za, ya, zb, yb):
        p = [(xs[0], ya, za), (xs[1], ya, za), (xs[1], yb, zb), (xs[0], yb, zb)]
        if za < zb:
            p = p[::-1]
        m.quad('gitter' if m.full else 'metall', *p, grau)
        m.quad('metall', *[(q[0], q[1] - 0.1, q[2]) for q in p[::-1]], '#5d6366')
        for x in xs:
            for s in (-1, 1):
                q = [(x + s * 0.02, ya - 0.14, za), (x + s * 0.02, yb - 0.14, zb), (x + s * 0.02, yb + 0.02, zb), (x + s * 0.02, ya + 0.02, za)]
                m.quad('metall', *(q if (s > 0) == (za > zb) else q[::-1]), grau)

    lauf(innen, zp0, h, zp1, h)
    lauf(innen, zp1, h, zk0, hk)
    lauf((innen[0], aussen[1]), zk0, hk, zk1, hk)
    lauf(aussen, zk0, hk, -11.4, 0.03)
    g = dict(h=0.98, color=grau, bar=0.13, post=2.3)
    railing(m, [(innen[0], h, zp0), (innen[1], h, zp0), (innen[1], h, zp1), (innen[1], hk, zk0)], **g)
    railing(m, [(innen[0], h, zp1), (innen[0], hk, zk0), (innen[0], hk, zk1), (aussen[1], hk, zk1), (aussen[1], hk, zk0), (aussen[1], 0.03, -11.4)], **g)
    railing(m, [(aussen[0], hk, zk0), (aussen[0], 0.03, -11.4)], **g)
    for z in np.r_[zp0, np.arange(zp1, zk0, -3.2), zk0, zk1]:
        y = h if z >= zp1 else max(hk, h + (z - zp1) / (zk0 - zp1) * (hk - h))
        for x in innen:
            m.tube('metall', [(x, -0.4, z), (x, y - 0.1, z)], 0.045, grau, 8)
    m.box('stein', (x0 - 0.1, -0.5, zp0 + 0.3), (x0 + b + 0.2, 0.04, zp1), '#a9a49a')


def feuerschale(m: Model):
    """Große Feuerschale vom Osterfeuer auf einem Kreis aus Granitpflaster, daneben drei Pylonen. Form nach Foto"""
    cx, cz = SCHALE
    boden = -0.11
    if m.lod == 2:
        for i in range(8):                       # Rand der Schale, unten bleibt Platz für die Katze
            a = np.pi / 4 * i
            m.box('metall', (cx + 0.8 * np.cos(a) - 0.33, 0.38, cz + 0.8 * np.sin(a) - 0.33), (cx + 0.8 * np.cos(a) + 0.33, 0.76, cz + 0.8 * np.sin(a) + 0.33), '#4a352b')
    with m.at((cx, boden, cz)):
        seg = 48 if m.full else 14
        if m.visible:
            # 'stoff' wirft keinen Schatten: Flacher Belag gälte sonst als Ding am Boden und läge im eigenen Fußschatten.
            m.lathe('stoff', [(2.45, -0.4), (2.45, 0.012), (0, 0.012)], (0, 0, 0), '#5f594f', seg)
            t = np.linspace(0, 1, 9 if m.full else 4)
            profil = [(1.08 * np.sin(q * 1.25) / np.sin(1.25), 0.52 + 0.36 * (1 - np.cos(q * 1.25)) / (1 - np.cos(1.25))) for q in t]
            m.lathe('metall', profil, (0, 0, 0), '#5a3b2e', seg)
            m.lathe('metall', [(x * 0.985, y + 0.012) for x, y in profil[::-1]], (0, 0, 0), '#2b2422', seg)
            m.lathe('putzglatt', [(0.62, 0.655), (0.4, 0.675), (0, 0.69)], (0, 0, 0), '#4b4744', seg)     # Asche
            ringe = np.linspace(0, 2 * np.pi, seg + 1)
            m.tube('metall', [(1.085 * np.cos(q), 0.885, 1.085 * np.sin(q)) for q in ringe], 0.014, '#6b4a3a', 6, caps=False)
            for i in range(4):
                a = np.pi / 4 + np.pi / 2 * i
                c, d = np.cos(a), np.sin(a)
                m.tube('metall', [(1.16 * c, -0.1, 1.16 * d), (1.16 * c, 0.95, 1.16 * d)], 0.032, '#9aa0a2', 10)
                m.tube('metall', [(1.16 * c, 0.5, 1.16 * d), (0.3 * c, 0.48, 0.3 * d)], 0.016, '#8b9193', 6)
                m.tube('metall', [(1.08 * c - 0.1 * d, 0.84, 1.08 * d + 0.1 * c), (1.2 * c - 0.09 * d, 0.84, 1.2 * d + 0.09 * c),
                                  (1.2 * c + 0.09 * d, 0.84, 1.2 * d - 0.09 * c), (1.08 * c + 0.1 * d, 0.84, 1.08 * d - 0.1 * c)], 0.011, '#5a4a42', 6)
        if m.full:
            g = np.random.default_rng(31)
            for j in range(22):                  # Pflaster in Ringen
                r0 = 0.06 + j * 0.108
                n = max(5, round(2 * np.pi * (r0 + 0.05) / 0.115))
                v = g.uniform(0, 1)
                for i in range(n):
                    a0, a1 = (i + v + 0.06) * 2 * np.pi / n, (i + v + 0.94) * 2 * np.pi / n
                    e = g.uniform(-0.006, 0.006, 4)
                    q = [((r0 + 0.006 + e[0]) * np.cos(a0), (r0 + 0.006 + e[0]) * np.sin(a0)), ((r0 + 0.1 + e[1]) * np.cos(a0), (r0 + 0.1 + e[1]) * np.sin(a0)),
                         ((r0 + 0.1 + e[2]) * np.cos(a1), (r0 + 0.1 + e[2]) * np.sin(a1)), ((r0 + 0.006 + e[3]) * np.cos(a1), (r0 + 0.006 + e[3]) * np.sin(a1))]
                    y = 0.024 + g.uniform(0, 0.008)
                    m.quad('stoff', *[(x, y, z) for x, z in q[::-1]], srgb(['#a5a39d', '#b5b2aa', '#8f8e8a', '#a39a8b'][g.integers(4)]) * g.uniform(0.82, 1.08))
        for i, (x, z) in enumerate(((-2.75, 0.5), (-2.6, 1.15), (-2.15, 1.75))):      # Pylonen
            if m.lod == 2:
                m.box('lack', (x - 0.15, 0, z - 0.15), (x + 0.15, 0.7, z + 0.15), '#c8321f', skip='y-')
                continue
            with m.at((x, -0.02, z), 17 + 31 * i):
                m.box('lack', (-0.21, 0, -0.21), (0.21, 0.055, 0.21), '#26272a', bevel=0.02, skip='y-')
                rad = lambda y: 0.145 - (y - 0.055) * 0.155
                for y0, y1, f in ((0.055, 0.2, '#d2331f'), (0.2, 0.34, '#eceae4'), (0.34, 0.45, '#d2331f'), (0.45, 0.57, '#eceae4'), (0.57, 0.72, '#d2331f')):
                    m.lathe('lack', [(rad(y0), y0), (rad(y1), y1)], (0, 0, 0), f, 20 if m.full else 8)
                m.lathe('lack', [(0.05, 0.72), (0.055, 0.73), (0.055, 0.75), (0.028, 0.755)], (0, 0, 0), '#b92c1a', 16 if m.full else 8)


def bauen(m: Model):
    feuerschale(m)
    front(m)
    sockel(m)
    seiten(m)
    dach(m)
    turm(m)
    sakristei(m)
    treppe(m)
    rampe(m)
