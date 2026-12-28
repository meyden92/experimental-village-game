"""Gräber der Friedhöfe: Einfassung, Beet oder Platte, Stein ohne Namen, Blumen und Lichter.

Lage, Maße und Farbe jedes Beets stehen in daten/graeber.json (aus dem Luftbild gelesen). Form und Farbe der Steine sind
ergänzt, absichtlich steht kein Name darauf.
"""
import json
from pathlib import Path

import numpy as np
from shapely.geometry import Polygon

from bau import Model

GRAEBER = json.loads((Path(__file__).parent / 'daten/graeber.json').read_text())
GRANIT = ['#3b3c3d', '#56585a', '#777571', '#8d8a83', '#a39d92', '#54423d', '#4a4540', '#b3aca0', '#2e3031', '#746a5e']
BLUMEN = ['#a03844', '#b8607c', '#c9ab48', '#d6d0c2', '#7a5790', '#b86a3f', '#b08aa2']
LAUB = ['#3f5a2c', '#324a27', '#4f6835']


def umriss(form, b, h):
    """Vorderseite des Steins"""
    t = np.linspace(0, np.pi, 9)
    if form == 0:
        return [(-b, 0), (b, 0), (b, h), (-b, h)]
    if form == 1:
        return [(-b, 0), (b, 0), *((b * np.cos(a), h * 0.78 + h * 0.22 * np.sin(a)) for a in t)]
    if form == 2:
        return [(-b, 0), (b, 0), (b, h * 0.8), (b * 0.2, h), (-b, h * 0.9)]
    if form == 3:
        return [(-b * 0.8, 0), (b * 0.8, 0), (b, h * 0.85), (b * 0.7, h), (-b * 0.7, h), (-b, h * 0.85)]
    return [(-b, 0), (b, 0), (b * 0.92, h * 0.55), (b * 0.6, h * 0.93), (-b * 0.1, h), (-b * 0.75, h * 0.86), (-b, h * 0.4)]


def beet_art(farbe):
    r, g, b = (int(farbe[i:i + 2], 16) for i in (1, 3, 5))
    if g > r + 4 or (g >= r and max(r, g, b) < 105):
        return 'gruen'
    if max(r, g, b) - min(r, g, b) < 16 and max(r, g, b) > 88:
        return 'platte'
    return 'erde' if max(r, g, b) < 135 else 'kies'


def busch(m: Model, x, y, z, r, farbe):
    if m.full:
        # Laub flach auf dem Beet, darauf einzelne Blüten
        m.lathe('stein', [(r, y), (r * 0.8, y + r * 0.45), (0.0, y + r * 0.7)], (x, 0, z), LAUB[int(x * 97) % 3], 7)
        if farbe in LAUB:
            return
        for i in range(5):
            a = i * 2.4 + x * 9
            q, k = r * (0.25 + 0.13 * i), r * 0.24
            m.lathe('stein', [(k, y + r * 0.55), (k * 0.7, y + r * 0.8), (0.0, y + r * 0.88)], (x + q * np.cos(a), 0, z + q * np.sin(a)), farbe, 5)
    elif m.visible:
        m.box('stein', (x - r * 0.8, y, z - r * 0.8), (x + r * 0.8, y + r * 0.6, z + r * 0.8), farbe, skip='y-')


def grab(m: Model, wurf, b, l, farbe, beet_fest=True):
    """z läuft vom Stein zum Fußende"""
    stein = GRANIT[wurf.integers(len(GRANIT))]
    if not m.visible:
        h = 0.9 if b > 0.9 else 0.6
        m.box('stein', (-b * 0.4, -0.3, 0.0), (b * 0.4, h, 0.18), stein, skip='y-')
        if beet_fest:
            m.box('stein', (-b / 2, -0.3, 0.0), (b / 2, 0.12, l), stein, skip='y-')
        return
    klein = b < 0.9
    h, sb = (0.62, b * 0.32) if klein else (wurf.uniform(0.85, 1.15), b * wurf.uniform(0.3, 0.42))
    kante, oben = 0.09, 0.13
    for x0, x1, z0, z1 in ((-b / 2, b / 2, l - kante, l), (-b / 2, -b / 2 + kante, 0, l - kante), (b / 2 - kante, b / 2, 0, l - kante), (-b / 2 + kante, b / 2 - kante, 0, 0.26)):
        m.box('stein', (x0, -0.25, z0), (x1, oben, z1), stein, skip='y-')
    art = beet_art(farbe)
    grund = {'gruen': '#3f5a2c', 'platte': stein, 'erde': '#4a3d30', 'kies': '#a89f8e'}[art]
    hoch = oben + 0.05 if art == 'platte' else oben - 0.03
    m.box('stein', (-b / 2 + kante, 0, 0.26), (b / 2 - kante, hoch, l - kante), grund, skip='x-x+y-z-z+' if art != 'platte' else 'y-z-')
    kreuz = wurf.random() < (0.1 if klein else 0.09)
    if kreuz:
        ton = '#4b3323' if wurf.random() < 0.5 else '#2b2c2d'
        m.box('holz' if ton == '#4b3323' else 'metall', (-0.05, oben, 0.08), (0.05, h + 0.35, 0.16), ton, skip='y-')
        m.box('holz' if ton == '#4b3323' else 'metall', (-0.32, h - 0.05, 0.085), (0.32, h + 0.05, 0.155), ton)
    else:
        form = int(wurf.choice(5, p=[0.34, 0.22, 0.18, 0.1, 0.16]))
        with m.at((0, oben, 0.04)):
            m.plate('stein', Polygon(umriss(form, sb, h)), 0, 0.16, stein, back=True)
            # Feld für die Inschrift, absichtlich leer
            if m.full and wurf.random() < 0.55:
                hell = '#c9c4b8' if stein in GRANIT[:3] + GRANIT[8:9] else '#5a5650'
                for i in range(2):
                    m.box('stein', (-sb * 0.5, h * (0.42 + 0.14 * i), 0.16), (sb * 0.5, h * (0.42 + 0.14 * i) + 0.022, 0.164), hell, skip='y-z-')
    n = {'gruen': 5, 'erde': 4, 'kies': 2, 'platte': 1}[art] - (1 if klein else 0)
    for i in range(n):
        x, z = wurf.uniform(-b / 2 + 0.24, b / 2 - 0.24) if b > 0.6 else 0, wurf.uniform(0.42, max(0.45, l - 0.28))
        farb = BLUMEN[wurf.integers(len(BLUMEN))] if wurf.random() < 0.5 else LAUB[wurf.integers(3)]
        busch(m, x, hoch - 0.02, z, wurf.uniform(0.09, 0.17), farb)
    if m.full and wurf.random() < 0.6:
        x = wurf.choice((-1, 1)) * b * 0.28
        m.lathe('lack', [(0.045, hoch), (0.045, hoch + 0.13)], (x, 0, l * 0.55), '#a01c1c', 6)
        m.lathe('metall', [(0.05, hoch + 0.13), (0.02, hoch + 0.19), (0.0, hoch + 0.19)], (x, 0, l * 0.55), '#b08d3c', 6)


#: Kreuzung der beiden Hauptwege in Karlshuld und die Richtung des Querwegs
KREUZUNG, QUER = np.array((994.7, 973.9)), np.array((0.905, -0.425))


def feld(m: Model, name, mitte, viertel=None):
    """viertel: Seiten am Wegekreuz als (längs, quer), damit kein Modell zu groß wird. Dort sind nur die Steine fest."""
    for i, (x, z, y, grad, b, l, farbe) in enumerate(GRAEBER[name]):
        d = np.array((x, z)) - KREUZUNG
        if viertel and ((d @ QUER > 0) != (viertel[0] > 0) or (d @ (-QUER[1], QUER[0]) > 0) != (viertel[1] > 0)):
            continue
        a = np.radians(grad)
        dx, dz = np.cos(a), np.sin(a)
        with m.at((x - mitte[0], y, z - mitte[1]), axes=((dz, 0, -dx), (0, 1, 0), (dx, 0, dz))):
            grab(m, np.random.default_rng(i * 7919 + 13), b, l, farbe, beet_fest=viertel is None)


def kruzifix(m: Model, x, y, z, grad, h=4.0):
    """Friedhofskreuz aus Holz auf einem Steinsockel. x, z lokal, grad: Blickrichtung"""
    a = np.radians(grad)
    with m.at((x, y, z), axes=((np.sin(a), 0, -np.cos(a)), (0, 1, 0), (np.cos(a), 0, np.sin(a)))):
        m.box('stein', (-0.7, -0.3, -0.55), (0.7, 0.18, 0.55), '#a59d8e', bevel=0.02, skip='y-')
        m.box('stein', (-0.4, 0.18, -0.3), (0.4, 0.75, 0.3), '#948c7e', bevel=0.02, skip='y-')
        m.box('holz', (-0.09, 0.7, -0.08), (0.09, h, 0.08), '#4a3222', bevel=0.012)
        m.box('holz', (-0.85, h - 1.05, -0.07), (0.85, h - 0.87, 0.07), '#4a3222', bevel=0.012)
