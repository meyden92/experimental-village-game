"""Gemeinsame Teile der kleineren Läden: Sockel mit Faschen, Markise, Schornstein, Haustür mit Leuchten, Eistüte als Aufsteller"""
from shapely.geometry import box as rect
import numpy as np

from bau import Model, ring, sill, window
from geschaeft import abfalleimer, aufsteller, fahrradstaender, klimageraet, mastschild, pflanzenstand, schaufenster, schild, tischgruppe, tuer, vordach  # noqa: F401

gardine = window('#f0efea', (0.5,), (), leben='gardine')
gewerbe = window('#e4e5e2', (0.5,), ())


def sockel(m: Model, w, loecher, c='#8f877a', fasche=None, hoch=0.4):
    """Sockelstreifen, der die Öffnungen ausspart, dazu Faschen und Fensterbänke"""
    if not w.gelaende or not m.visible:
        return False
    s = rect(0, -1.0, w.laenge, hoch)
    for f in loecher:
        s = s.difference(f)
        if f.bounds[1] > hoch + 0.2:
            if fasche:
                m.plate('putzglatt', ring(f, 0.12), 0, 0.02, fasche)
            sill(m, f, '#bdb8ac', out=0.08)
    m.plate('putz', s, 0, 0.022, c, sides=m.full)
    return True


def markise(m: Model, x0, x1, y, tief, c='#e3b52c', d='#f3ead2', streifen=0.32):
    """ausgefahrene Markise an der aktuellen Wand mit Volant"""
    if not m.visible:
        return
    n = max(2, round((x1 - x0) / streifen)) if m.full else 1
    u = y - tief * 0.32
    for i in range(n):
        a, b = x0 + (x1 - x0) * i / n, x0 + (x1 - x0) * (i + 1) / n
        f = c if i % 2 == 0 else d
        o = [(a, u, tief), (b, u, tief), (b, y, 0.05), (a, y, 0.05)]
        v = [(a, u - 0.2, tief), (b, u - 0.2, tief), (b, u, tief), (a, u, tief)]
        for q in (o, v):
            m.quad('stoff', *q, f)
            m.quad('stoff', *q[::-1], f)
    m.box('lack', (x0 - 0.05, y - 0.03, 0), (x1 + 0.05, y + 0.12, 0.14), '#e6e4dd')
    for x in (x0 + 0.1, x1 - 0.1):
        m.tube('metall', [(x, y - 0.35, 0.02), (x, u - 0.03, tief - 0.03)], 0.018, '#d5d7d5', 6)


def schornstein(m: Model, x, z, unten, oben, c='#8a5240', b=0.32):
    m.box('stein', (x - b, unten, z - b), (x + b, oben, z + b), c)
    m.box('stein', (x - b - 0.07, oben, z - b - 0.07), (x + b + 0.07, oben + 0.1, z + b + 0.07), '#8d8a84')


def leuchten(m: Model, *xs, y=2.0):
    for x in xs:
        m.box('schaufenster', (x - 0.07, y, 0.02), (x + 0.07, y + 0.3, 0.17), '#ffe2a0')


def eistuete(m: Model, x, z, hoch=2.1):
    """große Eistüte als Werbefigur vor einer Eisdiele"""
    s, n = hoch / 2.1, 20 if m.full else 8
    m.lathe('stein', [(0.42, 0.0), (0.42, 0.12), (0.0, 0.12)], (x, 0, z), '#8d8a84', n)
    m.lathe('lack', [(0.05 * s, 0.12), (0.36 * s, 1.2 * s), (0.4 * s, 1.2 * s), (0.4 * s, 1.3 * s), (0.0, 1.3 * s)], (x, 0, z), '#c98d45', n)
    t = np.linspace(-np.pi / 2, np.pi / 2, 9 if m.full else 5)
    for dx, y, r, c in ((-0.17, 1.45, 0.25, '#e58fa0'), (0.18, 1.46, 0.25, '#f1e3b0'), (0.0, 1.78, 0.26, '#6b432c')):
        m.lathe('lack', [(max(0.0, r * s * np.cos(a)), (y + r * np.sin(a)) * s) for a in t], (x + dx * s, 0, z), c, n)


def ziegeldach(c, traufe=0.65, ortgang=0.45, rinne='#6f5344'):
    return dict(farbe=c, mat='pfanne', traufe=traufe, ortgang=ortgang, t=0.18, rinne=rinne, unter='#8a6a4c', grat=True)


def kuebel(m: Model, x, z, yaw, saat, laenge=1.5, c='#7d8082'):
    """länglicher grauer Pflanzkübel mit Kugelbüschen"""
    r = np.random.default_rng(saat)
    with m.at((x, 0, z), yaw):
        m.box('stein', (-laenge / 2, 0, -0.25), (laenge / 2, 0.55, 0.25), c, bevel=0.02)
        if m.visible:
            for i in range(4 if m.full else 2):
                q = (i + 0.5) / (4 if m.full else 2) - 0.5
                m.ball('stoff', (q * laenge * 0.86, 0.62 + r.uniform(0, 0.08), 0), r.uniform(0.2, 0.27), ('#4c6b34', '#577a3b')[i % 2], 9 if m.full else 6)
