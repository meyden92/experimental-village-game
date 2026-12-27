"""Rathaus mit Anbau und der Halle mit dem Storchenturm. Maße: LoD2 und Laserpunkte, Vorderseite nach Foto."""
import numpy as np
from shapely.geometry import LineString, Polygon, box as rect

from bau import (Model, bars, downpipe, gutter, lettering, opening, panel_door, railing, ridge, ring, roof, shutters, sill, srgb, window)
from ort import Ort
from teile import dach, rechteck, waende

IDS = {'DEBY_LOD2_3996139': 'Rathaus', 'DEBY_LOD2_3996138': 'Anbau am Rathaus', 'DEBY_LOD2_3996137': 'Halle mit Turm hinter dem Rathaus'}
ORT = Ort((345.68, 358.0), (330.49, 343.29), 0.85)
#: Das Geländemodell enthält Treppe und Podest: (x0, x1, z0, z1, höchstens so hoch) in lokalen Achsen
EBEN = [(-13.0, 13.0, -4.0, 6.2, -0.04)]

B, T = 10.57, 12.36
GELB, WEISS, GRUEN, ZIEGEL, STAHL, BETON = '#f0e6bd', '#ffffff', '#1c3a30', '#925439', '#7c8488', '#b4b1a8'
P = 1.1                                  # Höhe der Terrasse
ACHSEN = [-7.85, -5.25, -2.62, 0, 2.62, 5.25, 7.85]
FENSTER = window(WEISS, (0.5,), (0.36, 0.68), mullion=0.1, curtain=None, leben=None)


def lochfenster(m, x, y, h=1.72, b=1.02, laeden=True):
    f = opening('rect', x, y, b, h)
    if m.visible:
        m.plate('putzglatt', ring(f, 0.1), 0, 0.02, '#fbfaf4')
        sill(m, f, '#c9c6bd', out=0.07, over=0.08, depth=0.16)
        if laeden:
            with m.at((0, 0, 0.02)):
                shutters(m, f.buffer(0.02, join_style='mitre'), GRUEN, 0.5, 0.06)
    return f


def haus(m: Model):
    oben = 8.3
    ecken = rechteck(-B, B, 0, -T)
    # Vorderseite
    with m.facing(ecken[0], ecken[1]), m.at((B, 0, 0)):
        loecher = [(lochfenster(m, x, 5.45, laeden=x != 0), FENSTER, 0.16) for x in ACHSEN]
        loecher += [(lochfenster(m, x, 2.0), FENSTER, 0.16) for x in ACHSEN if x]
        tuer = opening('rect', 0.05, P, 1.75, 2.5)
        loecher.append((tuer, tuerfront, 0.3))
        m.wall((-B, B, -1.2, oben), loecher, GELB)
        if m.visible:
            m.plate('lack', ring(tuer, 0.12, bottom=False), 0, 0.03, '#6f787c')
            lettering(m, 'RATHAUS', 0.05, 3.92, 0.26, '#3c4346', 0.035, width=1.5)
        if m.full:
            m.box('metall', (1.55, 2.5, 0), (1.95, 3.0, 0.14), '#c7c9c8', bevel=0.01)
            m.box('metall', (-1.75, 2.45, 0), (-1.45, 2.95, 0.12), '#c7c9c8', bevel=0.01)
    # rechte Seite wie im Foto, links und hinten in gleicher Art ergänzt
    with m.facing(ecken[1], ecken[2]) as l:
        lo = [(lochfenster(m, 9.1, y), FENSTER, 0.16) for y in (2.0, 5.45)]
        lo += [(lochfenster(m, 6.2, y, 1.3, 0.85, False), window(WEISS, (), (0.5,)), 0.16) for y in (2.35, 5.8)]
        m.wall((0, l, -1.2, oben), lo, GELB)
    with m.facing(ecken[2], ecken[3]) as l:
        a = [B - x for x in ACHSEN]
        lo = [(lochfenster(m, x, 5.45, laeden=False), FENSTER, 0.16) for x in a]
        lo += [(lochfenster(m, x, 2.0, laeden=False), FENSTER, 0.16) for x in a if abs(x - B - 0.7) > 1.5]
        m.wall((0, l, -1.2, oben), lo, GELB)
    with m.facing(ecken[3], ecken[0]) as l:
        lo = [(lochfenster(m, x, y), FENSTER, 0.16) for y in (2.0, 5.45) for x in (2.2, 6.2, 10.1)]
        m.wall((0, l, -1.2, oben), lo, GELB)
    m.sweep('putz', ecken, [(0.03, -1.2), (0.03, 0.38), (0, 0.4)], '#dccd98', closed=True)
    # Traufe und Dach
    ue = 0.62
    n = (12.90 - 8.44) / 6.18
    m.sweep('holz', ecken, [(ue - 0.02, 8.44 - n * ue - 0.13), (0, 8.44 - n * ue - 0.13)], '#5f3a2a', closed=True)
    dach(m, -B - ue, B + ue, -T - ue, ue, 8.44 - n * ue, 12.90, ZIEGEL, 'biber', walm=(5.79 + ue, 5.79 + ue), t=0.12,
         rinne='#c9cccb', unter='#5f3a2a')
    if m.visible:
        for x, z, s in ((B - 0.12, ue, 1), (-B + 0.12, ue, 1), (B - 0.12, -T - ue, -1), (-B + 0.12, -T - ue, -1)):
            downpipe(m, (x, 8.44 - n * ue - 0.12, z + s * 0.07), (0, 0, s), ue + 0.0, 0.0, '#c9cccb', 0.055)
    if m.full:
        # Schneefang
        for z, s in ((0, 1), (-T, -1)):
            y = 8.44 + n * 0.25
            for k in (0.12, 0.2):
                m.tube('metall', [(-B + 0.6, y + k, z - s * 0.25), (B - 0.6, y + k, z - s * 0.25)], 0.014, '#8f8a84', 6)
            for x in np.arange(-B + 0.7, B - 0.5, 0.9):
                m.box('metall', (x, y - 0.05, z - s * 0.24 - 0.01), (x + 0.03, y + 0.24, z - s * 0.24 + 0.01), '#8f8a84')
    m.tube('metall', [(-4.3, 12.8, -6.2), (-4.3, 16.4, -6.2)], 0.025, '#4a4d50', 6)


def tuerfront(m: Model, shape):
    x0, y0, x1, y1 = shape.bounds
    r = '#7b8589'
    m.plate('glas', shape, -0.01, -0.01, '#ffffff', sides=False)
    rahmen = shape.difference(shape.buffer(-0.07, join_style='mitre')).union(rect(x0 + 0.72, y0, x0 + 0.82, y1))
    if m.full:
        m.plate('lack', rahmen.union(bars(rect(x0 + 0.82, y0, x1, y1), (0.5,), (0.2, 0.4, 0.6, 0.8), 0.035)), -0.01, 0.05, r)
        m.plate('lack', rect(x0, y0, x0 + 0.72, y1), 0, 0.03, r)
        m.tube('metall', [(x0 + 0.92, y0 + 0.9, 0.05), (x0 + 0.92, y0 + 0.9, 0.11), (x0 + 0.92, y0 + 1.3, 0.11), (x0 + 0.92, y0 + 1.3, 0.05)], 0.014, '#c8cccc', 6)
    else:
        m.plate('lack', rahmen.union(rect(x0, y0, x0 + 0.72, y1)), 0.01, 0.01, r, sides=False)


def terrasse(m: Model):
    x0, x1, z1 = -9.4, 1.7, 4.1
    n, tr = 7, 0.32
    h = P / n
    zs = z1 - (n - 1) * tr                       # vordere Kante des Podests vor der Tür
    m.box('stein', (x0, -1, 0), (-1.7, P, z1), BETON, bevel=0.015, skip='y-z-')
    m.box('stein', (-1.7, -1, 0), (x1, P, zs), BETON, bevel=0.01, skip='y-z-x-')
    for i in range(1, n):
        y = P - i * h
        m.box('stein', (-1.7, -1, 0), (x1 + i * tr, y, zs + i * tr), '#a6a39a', bevel=0.012, skip='y-z-x-')
    if m.full:
        for x in np.arange(x0 + 1.85, -1.8, 1.85):
            m.box('stein', (x - 0.008, -0.5, z1 - 0.02), (x + 0.008, P - 0.02, z1 + 0.002), '#6f6c66')
    # Geländer mit waagrechten Stäben
    zug = [(-1.78, z1 - 0.08), (x0 + 0.08, z1 - 0.08), (x0 + 0.08, 0.1)]
    if m.lod == 2:
        railing(m, [(x, P, z) for x, z in zug], 1.0)
    else:
        for a, b in zip(zug, zug[1:]):
            a, b = np.array((a[0], P, a[1])), np.array((b[0], P, b[1]))
            for k in (1.0,) + ((0.18, 0.34, 0.5, 0.66, 0.82) if m.full else (0.5,)):
                m.tube('metall', [a + (0, k, 0), b + (0, k, 0)], 0.022 if k == 1 else 0.008 if m.full else 0.03, STAHL, 6)
            L = np.linalg.norm(b - a)
            for i in range(round(L / 1.5) + 1):
                p = a + (b - a) * i / round(L / 1.5)
                m.tube('metall', [p, p + (0, 1.0, 0)], 0.022, STAHL, 6)
    railing(m, [(-1.62, P, zs), (-1.62, 0.05, z1 + 0.1)], 0.95, STAHL, bar=99, post=1.2)
    # Vordach: Stahlträger, nach dem Luftbild in der Mitte mit hellem Milchglas; links ist es durchsichtig, dort bleiben nur die Träger
    vx0, vx1, z2, vm = -9.6, 4.2, 4.75, -4.35
    y0, y1 = 4.72, 4.1
    f = lambda z: y0 + (y1 - y0) * z / z2
    if m.visible:
        m.quad('schaufenster', (vm, f(z2) + 0.07, z2), (vx1, f(z2) + 0.07, z2), (vx1, f(0) + 0.07, 0.02), (vm, f(0) + 0.07, 0.02), '#b4bdbd')
        m.quad('schaufenster', (vx1, f(z2) + 0.05, z2), (vm, f(z2) + 0.05, z2), (vm, f(0) + 0.05, 0.02), (vx1, f(0) + 0.05, 0.02), '#a3adad')
        if m.full:
            for z in np.arange(0.6, z2 - 0.2, 0.6):              # Sprossen quer
                m.box('metall', (vm, f(z) + 0.06, z - 0.02), (vx1, f(z) + 0.085, z + 0.02), '#dfe3e2')
        for x in np.linspace(vx0 + 0.05, vx1 - 0.05, 9):
            p = [(x - 0.03, f(0) - 0.08), (x + 0.03, f(0) - 0.08)]
            with m.at((x + 0.03, 0, 0), axes=((0, 0, -1), (0, 1, 0), (1, 0, 0))):
                m.plate('metall', Polygon([(-0.02, f(0) + 0.05), (-0.02, f(0) - 0.07), (-z2, f(z2) - 0.07), (-z2, f(z2) + 0.05)][::-1]), -0.06, 0, STAHL, back=True)
        m.box('metall', (vx0, f(4.2) - 0.24, 4.13), (vx1, f(4.2) - 0.08, 4.27), STAHL)
        m.box('metall', (vx0, f(z2) - 0.05, z2 - 0.02), (vx1, f(z2) + 0.09, z2 + 0.03), STAHL)
    for x in (vx0 + 0.4, -5.5, -1.62, vx1 - 0.3):
        m.tube('metall', [(x, -0.3 if x > -1 else P - 0.1, 4.2), (x, f(4.2) - 0.2, 4.2)], 0.05, STAHL, 10, solid=True)
    # Schaukästen
    with m.at((12.0, 0.1, 3.2), 0):
        for s in (-1, 1):
            a, b = (0.04, 1.62) if s > 0 else (-1.62, -0.04)
            for x in (a, b):
                m.box('metall', (x - 0.035, -0.6, -0.035), (x + 0.035, 2.35, 0.035), '#a9aeb0')
            m.box('metall', (a, 1.05, -0.06), (b, 2.3, 0.05), '#a9aeb0')
            if m.visible:
                m.plate('stoff', rect(a + 0.07, 1.12, b - 0.07, 2.23), 0.052, 0.052, '#e4e3dc', sides=False)
                if m.full:
                    r = np.random.default_rng(3 + s)
                    for i in range(4):
                        for j in range(2):
                            x, y = a + 0.14 + i * 0.34, 1.18 + j * 0.52
                            m.plate('stoff', rect(x, y, x + 0.24, y + 0.38 + 0.04 * r.random()), 0.054, 0.054, ['#ffffff', '#f3ecc8', '#dbe6ee', '#ffffff', '#efd6cf'][r.integers(5)], sides=False)


def anbau(m: Model):
    """Flacher Anbau: verputzt, weit auskragende Dachplatte mit sichtbaren Trägern"""
    w = '#eeece4'
    band = window('#5b6266', tuple(np.arange(1, 5) / 5), (), mullion=0.07)
    fenster = lambda y, h: (lambda l: [(opening('rect', x, y, 3.4, h), band, 0.18) for x in np.arange(2.6, l - 1.8, 4.2)])
    beide = lambda l: fenster(1.0, 1.7)(l) + fenster(4.0, 1.7)(l)
    waende(m, rechteck(-3.54, 11.7, -20.62, -27.6), -1.2, 6.6, w, {0: lambda l: fenster(4.0, 1.7)(l), 1: beide, 2: beide, 3: beide})
    waende(m, rechteck(-1.78, 14.06, -17.36, -20.7), -1.2, 5.75, w, {0: beide, 1: lambda l: [(opening('rect', l / 2, 0.1, 1.9, 2.4), panel_door('#5b6266', 2, ((0.04, 0.96),), (0,), mat='lack'), 0.2)]})
    waende(m, rechteck(-1.34, -0.07, -12.2, -17.4), -1.2, 5.75, w)
    for x0, x1, zv, zh, y, u in ((-3.54, 11.7, -20.62, -27.6, 6.6, 0.9), (-1.78, 14.06, -17.36, -20.0, 5.75, 0.7)):
        m.box('metall', (x0 - u, y + 0.2, zh - (u if y > 6 else 0)), (x1 + u, y + 0.42, zv + u), '#c6cbcb', skip='')
        m.box('blech', (x0 - u + 0.05, y + 0.42, zh - (u if y > 6 else 0) + 0.05), (x1 + u - 0.05, y + 0.45, zv + u - 0.05), '#d5d4d0', skip='y-')
        if m.visible:
            for z in np.linspace(zh + 0.3, zv - 0.3, 3 if y > 6 else 2):
                m.box('metall', (x0 - u - 0.4, y, z - 0.08), (x1 + u + 0.4, y + 0.2, z + 0.08), '#d6d8d5')
    if m.visible:                               # Absatz im Dach, im Luftbild als dunkler Schlitz zu sehen
        m.box('blech', (-2.4, 7.0, -24.75), (11.5, 7.5, -24.5), '#8f9494', skip='y-')
    m.box('blech', (-1.4, 5.75, -17.4), (0, 5.95, -12.3), '#a9b0b0')


def halle(m: Model):
    u = -0.51
    w, rot = '#e9e6dc', '#8d4634'
    # Grundriss als Rechteck: x -13.9 … -1.6, z -39.2 … -57.8
    x0, x1, zv, zh = -13.75, -1.6, -39.2, -57.85
    tor = lambda l: [(opening('rect', x, u, 3.3, 3.5), sektionaltor, 0.25) for x in (l * 0.27, l * 0.73)]
    fen = lambda l: [(opening('rect', x, 1.7, 2.2, 1.1), window('#596065', (0.5,), ()), 0.18) for x in np.arange(2.2, l - 1.2, 3.4)]
    waende(m, rechteck(x0, x1, zv, zh), -1.4, 4.95, w, {0: tor, 1: fen, 2: tor})
    xm = -7.65
    for z0, z1 in (((x0, zv), (x1, zv)), ((x1, zh), (x0, zh))):
        with m.facing(z0, z1) as l:
            c = xm - x0 if z0[0] == x0 else x1 - xm
            m.wall(Polygon([(0, 4.95), (l, 4.95), (c, 6.42)]), (), w)
    # Dach: First läuft entlang z, deshalb gedreht (lokal x zeigt nach hinten)
    with m.at((0, 0, 0), axes=((0, 0, -1), (0, 1, 0), (1, 0, 0))):
        dach(m, 38.8, 58.25, x0 - 0.35, x1 + 0.35, 4.92, 6.5, rot, 'pfanne', mitte=xm, rinne='#9a9d9b', grate=True,
             fallrohr=(('v', 39.4), ('h', 39.4), ('v', 57.6), ('h', 57.6)), wand=0.38, boden=u)
    # Anbau mit Pultdach
    waende(m, rechteck(-14.97, -13.5, -50.1, -56.15), -1.4, 3.1, w)
    roof(m, [(-15.25, 3.05, -56.3), (-15.25, 3.05, -49.95), (-13.7, 3.62, -49.95), (-13.7, 3.62, -56.3)], '#8a9093', 'trapez')
    # Schlauchturm mit Storchennest
    tx0, tx1, tz1, tz0, top = -4.12, -1.44, -49.63, -52.3, 17.84
    weiss = '#eef0ef'
    waende(m, rechteck(tx0, tx1, tz1, tz0), -1.4, top, weiss,
           mat='putzglatt')
    m.box('blech', (tx0 - 0.06, top, tz0 - 0.06), (tx1 + 0.06, top + 0.1, tz1 + 0.06), '#c8cccc')
    m.box('putzglatt', (tx1, -1.4, tz0 + 0.1), (-0.85, 6.2, tz1 - 0.1), weiss)
    if m.full:
        for y in np.arange(2.0, top, 2.0):
            m.sweep('metall', rechteck(tx0, tx1, tz1, tz0), [(0.002, y), (0.012, y + 0.005), (0.012, y + 0.02), (0.002, y + 0.025)], '#b9bebe', closed=True)
    if m.visible:
        nx, nz = -2.0, -50.2
        m.tube('metall', [(nx, top, nz), (nx, top + 0.95, nz)], 0.05, '#777c7e', 8)
        m.lathe('metall', [(0.05, 0.75), (0.62, 0.92), (0.66, 0.95)], (nx, top, nz), '#5d5f5c', 14)
        nest = [(0.55, 0.9), (0.78, 1.05), (0.84, 1.25), (0.74, 1.42), (0.5, 1.4), (0.0, 1.3)]
        m.lathe('holz', nest, (nx, top, nz), '#4f4030', 18)
        if m.full:
            r = np.random.default_rng(7)
            for _ in range(170):
                a, h = r.uniform(0, 2 * np.pi), r.uniform(0.98, 1.42)
                q = 0.78 if h < 1.3 else 0.7
                d = a + np.pi / 2 + r.uniform(-0.5, 0.5)
                k = r.uniform(0.25, 0.5)
                c = np.array((nx + q * np.cos(a), top + h, nz + q * np.sin(a)))
                e = np.array((np.cos(d), r.uniform(-0.25, 0.35), np.sin(d))) * k
                m.tube('holz', [c - e, c + e], r.uniform(0.008, 0.016), ['#5a4936', '#6f5c45', '#40342a'][r.integers(3)], 3, caps=False)
        m.tube('metall', [(tx0 + 0.3, top, tz0 + 0.3), (tx0 + 0.3, top + 2.2, tz0 + 0.3)], 0.03, '#8b8f90', 6)


def sektionaltor(m: Model, shape):
    x0, y0, x1, y1 = shape.bounds
    c = '#a03a2c'
    if not m.full:
        m.plate('lack', shape, 0, 0, c, sides=False)
        return
    n = 6
    h = (y1 - y0) / n
    for i in range(n):
        f = rect(x0 + 0.02, y0 + i * h, x1 - 0.02, y0 + (i + 1) * h - 0.012)
        if i == 3:
            g = [rect(x0 + 0.15 + k * (x1 - x0 - 0.2) / 4, y0 + i * h + 0.1, x0 + 0.05 + (k + 1) * (x1 - x0 - 0.2) / 4, y0 + (i + 1) * h - 0.1) for k in range(4)]
            for q in g:
                m.plate('glas', q, -0.02, -0.02, '#ffffff', sides=False)
                f = f.difference(q)
        m.plate('lack', f, -0.04, 0, c)
    m.plate('lack', shape, -0.04, -0.04, '#3a1a14', sides=False)


def bauen(m: Model):
    haus(m)
    terrasse(m)
    anbau(m)
    halle(m)
