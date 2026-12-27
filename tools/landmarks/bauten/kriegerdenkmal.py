"""Kriegerdenkmal vor St. Ludwig. Lage und Größe: Luftbild und Laserpunkte, Aussehen nach einem Foto.

Die Namen der Gefallenen stehen nicht im Spiel, die Tafeln tragen nur angedeutete Zeilen.
"""
import numpy as np
from shapely.geometry import Point, box as rect

from bau import Model, opening
from ort import Ort
from plastik import ellipsoid, figur, kapsel, weich

IDS = {}
_r = np.array((0.77, -0.638))
_c = np.array((347.9, 272.9))
ORT = Ort(tuple(_c - _r), tuple(_c + _r), 0.62)
#: Gelände unter den Stufen: (x0, x1, z0, z1, höchstens so hoch) in lokalen Achsen
EBEN = [(-4.2, 4.2, -3.5, 5.0, 0.05)]
STUFE, STEIN, TAFEL = '#6f6d66', '#d0ccc0', '#eeeeea'
BAU = 'putzglatt'                        # hält kein Himmelslicht ab, sonst laufen dunkle Streifen über die Tafeln


def tafel(m: Model, x0, y0, x1, y1, z, spalten=2, saat=0):
    """helle Schrifttafel mit eingehauenen, unlesbaren Zeilen"""
    m.box('putzglatt', (x0, y0, z), (x1, y1, z + 0.02), TAFEL, skip='z-')
    if not m.full:
        return
    r = np.random.default_rng(saat)
    b = (x1 - x0) / spalten
    for s in range(spalten):
        y = y1 - 0.09
        while y > y0 + 0.05:
            x = x0 + s * b + 0.05
            for _ in range(2):
                w = r.uniform(0.07, 0.17)
                if x + w < x0 + (s + 1) * b - 0.03:
                    m.plate('stoff', rect(x, y, x + w, y + 0.022), z + 0.021, z + 0.021, '#8f8a7e', sides=False)
                x += w + 0.03
            y -= 0.052


def stufenalter(m: Model, b, t, y, i):
    """Fugen zwischen den Blöcken, helle Kalkränder, Moos in den Winkeln"""
    r = np.random.default_rng(40 + i)
    for x in np.arange(-b + r.uniform(0.7, 1.3), b - 0.3, 1.25):
        m.plate(BAU, rect(x, y - 0.24, x + 0.012, y), t + 0.0015, t + 0.0015, '#c4c0b4', sides=False)
        m.quad(BAU, (x, y + 0.0015, t), (x + 0.012, y + 0.0015, t), (x + 0.012, y + 0.0015, t - 0.38), (x, y + 0.0015, t - 0.38), '#b3afa3')
    with m.at((0, y, 0), axes=((1, 0, 0), (0, 0, -1), (0, 1, 0))):       # Ansicht von oben, y zeigt nach hinten
        for _ in range(70):
            x, z = r.uniform(-b, b), -t + 0.38 - abs(r.normal(0, 0.05))
            q = Point(x, z).buffer(r.uniform(0.015, 0.06), 3)
            m.plate('stoff', q, 0.002, 0.004, ['#4d5733', '#5c6238', '#3f4a2c'][r.integers(3)])
    for _ in range(16):
        x, w = r.uniform(-b, b - 0.4), r.uniform(0.15, 0.7)
        m.plate(BAU, rect(x, y - 0.24, min(x + w, b), y - 0.24 + r.uniform(0.02, 0.07)), t + 0.001, t + 0.001, ['#55534b', '#8d8b80', '#5a5f45'][r.integers(3)], sides=False)


def stele(m: Model):
    for i in range(4):
        b, t = 2.05 + i * 0.38, 1.3 + i * 0.38
        y = 1.0 - i * 0.25
        m.box('stein', (-b, y - 0.25 - (0.8 if i == 3 else 0), -t), (b, y, t), STUFE, bevel=0.02, skip='y-')
        if m.full:
            stufenalter(m, b, t, y, i)
    y = 1.0
    d = 0.28
    # Flügel
    for s in (-1, 1):
        a, b = (0.55, 1.6) if s > 0 else (-1.6, -0.55)
        m.box(BAU, (a, y, -d), (b, y + 0.5, d), STEIN, bevel=0.012, skip='y-')
        m.box(BAU, (a, y + 0.5, -d + 0.05), (b, y + 1.95, d - 0.05), STEIN, bevel=0.012, skip='y-')
        m.box(BAU, (a - (0.05 if s < 0 else 0), y + 1.95, -d - 0.02), (b + (0.05 if s > 0 else 0), y + 2.1, d + 0.02), '#a9a69b', bevel=0.02)
        for sz in (0, 180):
            with m.at((0, 0, 0), sz):
                q = (a, b) if sz == 0 else (-b, -a)
                if sz == 0:
                    tafel(m, q[0] + 0.1, y + 0.56, q[1] - 0.1, y + 1.88, d - 0.05, 2, 5 + s)
                    tafel(m, q[0] + 0.1, y + 0.06, q[1] - 0.1, y + 0.42, d, 2, 8 + s)
    # Mittelpfeiler
    m.box(BAU, (-0.6, y, -0.4), (0.6, y + 0.6, 0.42), STEIN, bevel=0.015, skip='y-')
    m.box(BAU, (-0.56, y + 0.6, -0.36), (0.56, y + 2.1, 0.36), STEIN, bevel=0.012, skip='y-')
    tafel(m, -0.4, y + 0.66, 0.4, y + 2.04, 0.36, 2, 1)
    m.box(BAU, (-0.68, y + 2.1, -0.46), (0.68, y + 2.52, 0.46), '#c2bdb0', bevel=0.02)
    m.box(BAU, (-0.56, y + 2.52, -0.38), (0.56, y + 2.66, 0.38), '#b7b2a5', bevel=0.03)
    if m.visible:
        # Kranz
        t = np.linspace(0, 2 * np.pi, 21)
        m.tube(BAU, np.c_[0.14 * np.cos(t), y + 2.31 + 0.14 * np.sin(t), np.full(21, 0.465)], 0.028, '#8d8a80', 7, caps=False)
        for s in (-1, 1):
            if m.full:
                for yy in (2.36, 2.22):
                    m.plate('stoff', rect(s * 0.42 - 0.18, y + yy, s * 0.42 + 0.18, y + yy + 0.045), 0.461, 0.461, '#6f6c64', sides=False)


def reiter(m: Model):
    k = kapsel

    def feld(P):
        Q = P.copy()
        A = np.abs(P[..., 2])
        S = np.stack([P[..., 0], P[..., 1], A], -1)              # spiegelgleiche Teile
        pferd = weich([
            k(P, (-0.2, 0.76, 0), (0.24, 0.74, 0), 0.185, 0.185), ellipsoid(P, (0.33, 0.73, 0), (0.17, 0.19, 0.165)), ellipsoid(P, (-0.3, 0.74, 0), (0.17, 0.2, 0.155)),
            k(P, (-0.32, 0.86, 0), (-0.5, 1.08, 0), 0.165, 0.115), k(P, (-0.52, 1.12, 0), (-0.6, 0.89, 0), 0.088, 0.058), ellipsoid(P, (-0.36, 0.72, 0), (0.12, 0.18, 0.14)),
            k(P, (-0.22, 0.98, 0), (-0.42, 1.2, 0), 0.06, 0.055), k(P, (-0.42, 1.2, 0), (-0.55, 1.2, 0), 0.05, 0.03), k(S, (-0.49, 1.18, 0.05), (-0.5, 1.25, 0.055), 0.026, 0.012),
            k(P, (0.46, 0.8, 0), (0.53, 0.42, 0.02), 0.045, 0.03),
        ], 0.05)
        beine = weich([
            k(P, (-0.32, 0.64, 0.08), (-0.31, 0.36, 0.09), 0.085, 0.045), k(P, (-0.31, 0.36, 0.09), (-0.27, 0.1, 0.09), 0.042, 0.032), ellipsoid(P, (-0.28, 0.08, 0.09), (0.065, 0.05, 0.05)),
            k(P, (-0.34, 0.62, -0.08), (-0.42, 0.36, -0.09), 0.085, 0.045), k(P, (-0.42, 0.36, -0.09), (-0.4, 0.1, -0.09), 0.042, 0.032), ellipsoid(P, (-0.42, 0.08, -0.09), (0.065, 0.05, 0.05)),
            k(P, (0.36, 0.64, 0.09), (0.3, 0.42, 0.1), 0.11, 0.06), k(P, (0.3, 0.42, 0.1), (0.42, 0.28, 0.1), 0.055, 0.04), k(P, (0.42, 0.28, 0.1), (0.42, 0.09, 0.1), 0.038, 0.034), ellipsoid(P, (0.4, 0.08, 0.1), (0.065, 0.05, 0.05)),
            k(P, (0.38, 0.64, -0.09), (0.42, 0.42, -0.1), 0.11, 0.06), k(P, (0.42, 0.42, -0.1), (0.52, 0.28, -0.1), 0.055, 0.04), k(P, (0.52, 0.28, -0.1), (0.52, 0.09, -0.1), 0.038, 0.034), ellipsoid(P, (0.5, 0.08, -0.1), (0.065, 0.05, 0.05)),
        ], 0.03)
        mann = weich([
            k(P, (0.02, 0.98, 0), (0.0, 1.22, 0.0), 0.105, 0.115), k(S, (0, 1.27, 0), (0, 1.27, 0.1), 0.055), k(P, (-0.02, 1.3, 0), (-0.03, 1.38, 0), 0.035),
            ellipsoid(P, (-0.045, 1.43, 0.01), (0.062, 0.072, 0.055)), ellipsoid(P, (-0.035, 1.465, 0.005), (0.075, 0.045, 0.066)),
            k(S, (0.02, 0.97, 0.1), (-0.09, 0.84, 0.2), 0.075, 0.06), k(S, (-0.09, 0.84, 0.2), (-0.02, 0.6, 0.205), 0.055, 0.04), k(S, (-0.02, 0.59, 0.205), (-0.1, 0.565, 0.21), 0.036, 0.028),
            k(P, (0, 1.26, 0.13), (0.03, 1.08, 0.17), 0.045, 0.038), k(P, (0.03, 1.08, 0.17), (-0.12, 1.06, 0.1), 0.036, 0.028),
            k(P, (0, 1.26, -0.13), (0.04, 1.08, -0.17), 0.045, 0.038), k(P, (0.04, 1.08, -0.17), (-0.14, 1.04, -0.07), 0.036, 0.028),
            ellipsoid(P, (0.13, 1.12, 0), (0.05, 0.2, 0.13)),
        ], 0.03)
        boden = weich([k(P, (0.12, 0.1, 0), (-0.03, 0.55, 0), 0.2, 0.09), k(P, (-0.12, 0.05, 0.03), (0.0, 0.4, 0), 0.15, 0.08), ellipsoid(P, (-0.47, 0.13, 0.05), (0.12, 0.13, 0.14)), ellipsoid(P, (-0.5, 0.26, 0.02), (0.07, 0.08, 0.08)), ellipsoid(P, (-0.36, 0.1, -0.05), (0.15, 0.15, 0.16)), ellipsoid(P, (0.3, 0.06, 0.08), (0.17, 0.11, 0.12)),
                       ellipsoid(P, (0.1, 0.02, 0), (0.55, 0.1, 0.24)), ellipsoid(P, (-0.25, 0.02, 0), (0.36, 0.09, 0.24))], 0.025)
        platte = np.max(np.stack([np.abs(P[..., 0]) - 0.6, np.abs(P[..., 1] - 0.0) - 0.05, np.abs(P[..., 2]) - 0.27]), 0)
        return weich([weich([pferd, beine], 0.03), mann, weich([boden, platte], 0.03)], 0.012)

    with m.at((0, 3.68, 0)):
        figur(m, feld, (-0.72, -0.08, -0.32), (0.7, 1.58, 0.32), 0.016, '#dcd9d0', BAU, 0.2, rau=0.006, schmutz=0.55, fest=[((-0.6, -0.05, -0.27), (0.6, 0.95, 0.27)), ((-0.6, 0.95, -0.15), (0.15, 1.45, 0.15))])


def feuerschale(m: Model):
    x, z = 3.3, 3.9
    prof = [(0.05, 0.36), (0.45, 0.42), (0.8, 0.56), (0.98, 0.74)]
    rost = '#4a3b35'
    m.lathe('metall', prof, (x, 0, z), rost, 32)
    if m.visible:
        m.lathe('metall', [(r - 0.012, y + 0.015) for r, y in prof[::-1]], (x, 0, z), '#3d302a', 32)
        m.lathe('stein', [(0.6, 0.485), (0.3, 0.53), (0.0, 0.54)], (x, 0, z), '#2b2927', 18)
        t = np.linspace(0, 2 * np.pi, 33)
        m.tube('metall', np.c_[x + 0.98 * np.cos(t), np.full(33, 0.745), z + 0.98 * np.sin(t)], 0.013, rost, 6, caps=False)
        m.tube('metall', np.c_[x + 0.86 * np.cos(t), np.full(33, 0.6), z + 0.86 * np.sin(t)], 0.014, '#9aa0a2', 6, caps=False)
    if m.full:
        r = np.random.default_rng(2)
        for _ in range(60):
            a, q = r.uniform(0, 2 * np.pi), 0.5 * np.sqrt(r.uniform())
            s = r.uniform(0.02, 0.045)
            c = np.array((x + q * np.cos(a), 0.54 + s * 0.3, z + q * np.sin(a)))
            with m.at(tuple(c), r.uniform(0, 90)):
                m.box('stein', (-s, -s, -s * 0.8), (s, s * 0.7, s), '#25221f', skip='y-')
    for a in np.radians((45, 135, 225, 315)):
        m.tube('metall', [(x + 0.9 * np.cos(a), -0.2, z + 0.9 * np.sin(a)), (x + 0.9 * np.cos(a), 0.78, z + 0.9 * np.sin(a))], 0.028, '#a4aaac', 10, solid=True)


def bauen(m: Model):
    stele(m)
    reiter(m)
    feuerschale(m)
