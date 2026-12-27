"""Zäune, Mauern und Tore. Ein Zaunfeld ist PANEL lang, liegt auf der x-Achse und beginnt bei x = 0.

Felder (…-feld) werden im Spiel auf den Pfostenabstand gestreckt und mit dem Gelände geschert,
Pfosten (…-pfosten) stehen immer senkrecht am Feldanfang.
"""
import math
import random
import numpy as np
from kit import Mesh, srgb

PANEL = 2.5
BASE = 0.2  # Betonsockel des alten Zauns
GREEN, ANTHRACITE = '#2f5a41', '#3a3f43'
ZINC = '#a9adae'


def shade(color, k):
    """Derselbe Farbton heller oder dunkler, als Rückstrahlwerte."""
    return [min(1, c * k) for c in srgb(color)]


def wire(m, a, b, r=0.0013):
    """Draht als dreikantiger Stab."""
    m.tube([a, b], r, 3)


def chainlink_panel(m, h=1.0, color=GREEN):
    m.mat('plain', color, 0.45, 0.2)
    if m.q == 0:
        step = 0.0707 * 1.0
        for d in (1, -1):
            k = -h if d > 0 else 0
            while k < (PANEL if d > 0 else PANEL + h):
                # Gerade x = k + d*y, auf das Feld gekürzt
                ys = sorted(((0 - k) * d, (PANEL - k) * d))
                lo, hi = max(0.03, ys[0]), min(h, ys[1])
                if hi - lo > 0.02:
                    z = 0.0014 * d
                    wire(m, [k + d * lo, lo, z], [k + d * hi, hi, z])
                k += step
    else:
        m.mat('chainlink', color, 0.45, 0.2, 1)
        n = PANEL / 0.4
        m.quad([[0, 0.03, 0], [PANEL, 0.03, 0], [PANEL, h, 0], [0, h, 0]], [0, 0, n, (h - 0.03) / 0.4], 'veil')
    m.mat('plain', color, 0.45, 0.2)
    if m.q < 2:
        for y in (0.06, h / 2, h):
            m.rod([0, y, 0.003], [PANEL, y, 0.003], 0.0019, 4)
    m.solid((PANEL / 2, h / 2, 0), (PANEL, h, 0.05))


def chainlink_post(m, h=1.0, color=GREEN):
    m.mat('plain', color, 0.4, 0.2)
    m.cyl(0.019, h + 0.06, seg=10)
    m.mat('plain', '#23292a', 0.6).cyl(0.021, 0.02, (0, h + 0.055, 0), seg=10)


def court_panel(m, screen=False, h=3.0):
    """Ballfang am Tennisplatz: hoher Maschendraht mit Rohr oben, auf Wunsch mit grüner Windschutzblende"""
    chainlink_panel(m, h)
    m.mat('metal', GREEN, 0.45, 0.2).rod([0, h, 0], [PANEL, h, 0], 0.021, (8, 6, 4)[m.q])
    if screen:
        m.mat('fabric', '#23503a', 0.9)
        n = (10, 4, 1)[m.q]
        for i in range(n):
            a, b = PANEL * i / n, PANEL * (i + 1) / n
            za, zb = (0.035 + 0.014 * math.sin(math.pi * 4 * x / PANEL) * (n > 1) for x in (a, b))
            for front in (True, False):
                d = 0 if front else -0.004
                quad = [[a, 0.25, za + d], [b, 0.25, zb + d], [b, 2.25, zb + d], [a, 2.25, za + d]]
                m.quad(quad if front else quad[::-1], [a / 0.5, 0.5, b / 0.5, 4.5])


def court_post(m, h=3.0):
    m.mat('metal', GREEN, 0.45, 0.2).cyl(0.03, h + 0.04, seg=(12, 8, 5)[m.q])


def old_chainlink_panel(m, h=1.0):
    """Alter Maschendraht: verzinkt und angerostet, zwischen den Pfosten ausgebeult und oben durchhängend, auf einem niedrigen Betonsockel."""
    def bend(x, y):
        belly = math.sin(math.pi * x / PANEL)
        # Der Rand bleibt fest, damit Felder aneinander passen.
        out = belly * (0.045 * math.sin(math.pi * y / h) + 0.018 * math.sin(3.1 * x + 4 * y))
        return [x, y - belly * 0.05 * (y / h) ** 2 + belly * 0.012 * math.sin(9 * x) * (y / h), out]
    if m.q == 0:
        step = 0.0707
        count = 0
        for d in (1, -1):
            k = -h if d > 0 else 0
            while k < (PANEL if d > 0 else PANEL + h):
                ys = sorted(((0 - k) * d, (PANEL - k) * d))
                lo, hi = max(BASE + 0.02, ys[0]), min(h, ys[1])
                count += 1
                if hi - lo > 0.02:
                    m.mat('rust', ('#b9b6ae', '#a89c8e', '#c0bdb6', '#8d6a52')[count * 7 % 4], 0.7, 0.15)
                    n = max(1, round((hi - lo) / 0.25))
                    pts = [bend(k + d * y, y) for y in (lo + (hi - lo) * i / n for i in range(n + 1))]
                    m.tube([[x, y, z + 0.0019 * d] for x, y, z in pts], 0.0019, 3)
                k += step
    else:
        m.mat('chainlink', '#7d766c', 0.8, 0.1, 1)
        n = 4 if m.q == 1 else 1
        for i in range(n):
            a, b = PANEL * i / n, PANEL * (i + 1) / n
            m.quad([bend(a, BASE), bend(b, BASE), bend(b, h), bend(a, h)], [a / 0.4, 0, b / 0.4, (h - BASE) / 0.4], 'veil')
    if m.q < 2:
        m.mat('rust', '#7a5a45', 0.85, 0.3)
        for y in (BASE + 0.04, h / 2, h):
            m.tube([bend(PANEL * i / 10, y) for i in range(11)], 0.0021, 4)
    m.mat('concrete', '#a39d90', 0.95).box((PANEL + 0.004, BASE + 0.3, 0.13), (PANEL / 2, BASE / 2 - 0.15, 0), bevel=0.012)
    m.solid((PANEL / 2, h / 2, 0), (PANEL, h, 0.05)).solid((PANEL / 2, BASE / 2, 0), (PANEL, BASE, 0.13))


def old_chainlink_post(m, h=1.0):
    """Rostiges Rohr mit abgeblättertem Grün, ein wenig schief, im Sockel."""
    m.push(rot=(1.8, 0, 1.2))
    m.mat('rust', '#6a5a50', 0.95, 0.1)
    m.lathe([(0.021, 0), (0.021, 0.3), (0.0205, h + 0.05), (0.014, h + 0.062), (0, h + 0.064)], 14)
    m.mat('plain', '#4f6d55', 0.7, 0.1)
    for y0, y1, start, arc in ((0.22, 0.61, 20, 210), (0.5, 0.97, 150, 190), (0.72, 1.0, 330, 120)):
        m.push((0, 0, 0), (0, start, 0)).lathe([(0.0218, y0), (0.0218, y1)], 14, arc=arc).pop()
    m.mat('rust', '#51443b', 0.95, 0.1)
    for y in (0.06, h / 2, h - 0.01):
        m.tube([[0.024 * math.cos(a), y, 0.024 * math.sin(a)] for a in (i * math.tau / 8 for i in range(8))], 0.0022, 4, closed=True)
    m.pop()


def rodmesh_panel(m, h=1.03, color=ANTHRACITE):
    m.mat('plain', color, 0.42, 0.25)
    if m.q == 0:
        x = 0.025
        while x < PANEL:
            m.rod([x, 0.04, 0], [x, h, 0], 0.003, 4)
            x += 0.05
        y = 0.08
        while y < h:
            for z in (0.006, -0.006):
                m.rod([0, y, z], [PANEL, y, z], 0.004, 4)
            y += 0.2
    else:
        m.mat('rodmesh', color, 0.42, 0.25, 1)
        m.quad([[0, 0.04, 0], [PANEL, 0.04, 0], [PANEL, h, 0], [0, h, 0]], [0, 0, PANEL / 0.4, (h - 0.04) / 0.4], 'veil')
    m.solid((PANEL / 2, h / 2, 0), (PANEL, h, 0.05))


def rodmesh_post(m, h=1.03, color=ANTHRACITE):
    m.mat('plain', color, 0.42, 0.25)
    m.box((0.04, h + 0.05, 0.06), (0, (h + 0.05) / 2, -0.036))
    for y in (0.18, h * 0.55, h - 0.1):
        m.box((0.05, 0.03, 0.006), (0, y, 0.01), bevel=0.002)


def picket_panel(m, h=0.95, color='#8a6a48', layer='wood'):
    m.mat(layer, color, 0.85)
    for y in (0.25, h - 0.22):
        m.box((PANEL, 0.07, 0.035), (PANEL / 2, y, -0.028))
    n = 20
    for i in range(n):
        x = (i + 0.5) * PANEL / n
        dy = 0.006 * math.sin(i * 12.9898)
        w = 0.072
        m.push((x, dy, 0), (0, 0, 0.35 * math.sin(i * 7.13)))
        if m.q == 2:
            m.box((w, h - 0.05, 0.02), (0, (h + 0.05) / 2, 0))
        else:
            top = h - w * 0.35
            k = 5 if m.q == 0 else 2
            arc = [(w / 2 * math.cos(math.pi * j / k), top + w * 0.5 * math.sin(math.pi * j / k)) for j in range(k + 1)]
            m.extrude([(-w / 2, 0.06), (w / 2, 0.06), *arc], 0.021)
            m.mat('plain', '#55585a', 0.5, 0.8)
            if m.q == 0:
                for y in (0.25, h - 0.22):
                    m.cyl(0.004, 0.002, (0, y, 0.0105), (90, 0, 0), 6)
            m.mat(layer, color, 0.85)
        m.pop()
    m.solid((PANEL / 2, h / 2, -0.01), (PANEL, h, 0.06), climb=True)


def picket_post(m, h=0.95, color='#7a5c3e', layer='wood'):
    m.mat(layer, color, 0.85).box((0.09, h + 0.06, 0.09), (0, (h + 0.06) / 2, -0.092), bevel=0.008)


def hunter_panel(m, h=0.8, color='#7d5b3a'):
    """Jägerzaun: gekreuzte Halbrundlatten."""
    m.mat('wood', color, 0.85)
    for y in (0.22, h - 0.2):
        m.tube([[0, y, -0.05], [PANEL, y, -0.05]], 0.03, 7)
    step, lean = 0.25, h * 0.62
    for d, z in ((1, 0.0), (-1, 0.024)):
        x = -lean / 2 + step / 2
        while x < PANEL:
            a, b = (x, x + lean) if d > 0 else (x + lean, x)
            lo, hi = 0.05, h
            # am Feldende gerade abschneiden
            def cut(px, py, qx, qy):
                if px < 0:
                    py += (0 - px) / (qx - px) * (qy - py); px = 0
                if px > PANEL:
                    py += (px - PANEL) / (px - qx) * (qy - py); px = PANEL
                return px, py
            (ax, ay), (bx, by) = cut(a, lo, b, hi), cut(b, hi, a, lo)
            if abs(by - ay) > 0.08:
                m.tube([[ax, ay, z], [bx, by, z]], 0.017, 6)
            x += step
    m.solid((PANEL / 2, h / 2, -0.01), (PANEL, h, 0.07), climb=True)


def hunter_post(m, h=0.8):
    m.mat('wood', '#6f5135', 0.85).cyl(0.045, h + 0.05, (0, 0, -0.1), seg=12, bevel=0.012)


# Spritzwasser und Staub am Fuß der Stäbe
GRIME = ['#4d4a42', '#575145', '#46453f', '#5f574a']
# Rost unter abgeplatztem Lack: dunkelbraun, im Sonnenlicht sonst schnell grell orange
RUST = ['#4a3a31', '#55412f', '#3f332d', '#5d4736']


def rust_run(m, width, height, strips, rng):
    """Rost am Fuß eines Vierkantstabs: schmale Streifen, jeder anders hoch, nach oben auslaufend."""
    step = width / strips
    for side in range(4):
        m.push(rot=(0, 90 * side, 0))
        for i in range(strips):
            top = height * rng.uniform(0.15, 1) ** 1.6
            x = (i + 0.5) * step - width / 2
            m.mat('rust', RUST[0 if top < height * 0.3 else rng.randrange(len(RUST))], 0.95)
            m.quad([[x - step / 2, 0, width / 2 + 0.0006], [x + step / 2, 0, width / 2 + 0.0006], [x + step * rng.uniform(0, 0.3), top, width / 2 + 0.0006], [x - step * rng.uniform(0, 0.3), top, width / 2 + 0.0006]], None, 'kit')
        m.pop()


def worn_edges(m, half, y0, y1, color, rng, share=0.8):
    """Blank geriebene Kanten eines senkrechten Vierkantstabs: schmale Streifen auf der Fase, die im Gegenlicht aufleuchten."""
    for sx, sz in ((1, 1), (1, -1), (-1, -1), (-1, 1)):
        y = y0
        while y < y1:
            top = min(y1, y + rng.uniform(0.12, 0.4))
            if rng.random() < share:
                m.mat('metal', shade(color, rng.uniform(1.9, 3.2)), 0.3, 0.55)
                a, b = (sx * (half + 0.0002), sz * (half - 0.003)), (sx * (half - 0.003), sz * (half + 0.0002))
                if sx * sz > 0:
                    a, b = b, a
                m.quad([[a[0], y, a[1]], [b[0], y, b[1]], [b[0], top, b[1]], [a[0], top, a[1]]], None, 'kit', np.array([sx, 0.25, sz]) / math.hypot(1, 1, 0.25))
            y = top


def bars_panel(m, h=0.95, color=ANTHRACITE, plinth=0):
    """Metallzaun aus senkrechten Stäben, von Hand geschweißt: leicht ungleich, am Fuß und an den Nähten rostig."""
    rng = random.Random(17)
    lacquer = lambda: m.mat('metal', shade(color, rng.uniform(0.75, 1.35)), rng.uniform(0.28, 0.46), 0.15)
    rails = (plinth + 0.1, h - 0.1)
    for y in rails:
        lacquer().box((PANEL, 0.03, 0.012), (PANEL / 2, y, 0), bevel=0.002)
        if m.q == 0:
            # Auf der Oberkante reiben Hände und Katzenpfoten den Lack durch.
            m.mat('metal', shade(color, 2.3), 0.3, 0.55)
            for z in (-1, 1):
                a, b = (y + 0.0129, z * 0.0062), (y + 0.0152, z * 0.0038)
                lower, upper = [[x, a[0], a[1]] for x in (0, PANEL)], [[x, b[0], b[1]] for x in (0, PANEL)]
                m.quad([lower[0], lower[1], upper[1], upper[0]] if z > 0 else [lower[1], lower[0], upper[0], upper[1]], None, 'kit', np.array([0, 1, z]) / math.sqrt(2))
            # Abgeplatzte Stellen auf den Riegeln, unten an der Tropfkante mehr als oben
            for _ in range(16 if y == rails[0] else 9):
                long, side = rng.uniform(0.006, 0.05), rng.choice((-1, 1))
                m.mat('rust', rng.choice(RUST), 0.95).box((long, rng.uniform(0.003, 0.012), 0.0008), (rng.uniform(0.05, PANEL - 0.05), y - 0.015 + rng.uniform(0.004, 0.02) ** 1.1, side * 0.0061), bevel=0)
    n = 20
    low = plinth + 0.04
    for i in range(n):
        x = (i + 0.5) * PANEL / n + (rng.uniform(-0.004, 0.004) if m.q == 0 else 0)
        top = h + (rng.uniform(-0.006, 0.006) if m.q == 0 else 0)
        if m.q > 0:
            lacquer().box((0.014, h - low, 0.014), (x, (h + low) / 2, 0))
            continue
        # Einzelne Stäbe sind verbogen, die übrigen stehen nur leicht schief.
        bent = rng.random() < 0.15
        m.push((x, low, 0), (rng.uniform(-0.5, 0.5) + bent * rng.uniform(-1.6, 1.6), rng.uniform(-6, 6), rng.uniform(-0.35, 0.35) + bent * rng.uniform(-0.9, 0.9)))
        # Unten graubraun vom Spritzwasser, darüber jedes Stück Lack anders ausgeblichen
        cuts = [0, rng.uniform(0.05, 0.13), rng.uniform(0.3, 0.6), top - low]
        for k, (y0, y1) in enumerate(zip(cuts, cuts[1:])):
            if k:
                lacquer()
            else:
                m.mat('metal', rng.choice(GRIME), 0.8, 0.05)
            m.box((0.014, y1 - y0, 0.014), (0, (y0 + y1) / 2, 0), bevel=0.0026)
        worn_edges(m, 0.007, 0.05, top - low, color, rng)
        m.mat('metal', color, 0.36, 0.3)
        m.lathe([(0.0, 0), (0.012, 0.012), (0.0, 0.045)], 8, (0, top - low, 0), crease=80)
        rust = lambda: m.mat('rust', rng.choice(RUST), 0.95)
        # Am Fuß rostet nur ein Teil der Stäbe, jeder anders hoch und nie rundum gleich.
        if rng.random() < 0.55:
            rust_run(m, 0.014, rng.uniform(0.012, 0.045) * (2.4 if rng.random() < 0.2 else 1), 3, rng)
        # Abgeplatzter Lack irgendwo am Stab
        for _ in range(rng.choice((0, 0, 1, 1, 2, 3))):
            rust().box((0.0152, rng.uniform(0.006, 0.028), rng.uniform(0.004, 0.009)), (0, rng.uniform(0.05, top - low - 0.03), rng.choice((-1, 1)) * 0.0032), bevel=0)
        for y in rails:
            if rng.random() < 0.6:
                rust().box((rng.uniform(0.016, 0.026), rng.uniform(0.005, 0.014), 0.0165), (rng.uniform(-0.004, 0.004), y - low - 0.017, 0), bevel=0)
            # Aus der Schweißnaht läuft der Rost am Stab hinunter.
            for side in (-1, 1):
                if rng.random() < 0.5:
                    run, wide, x0 = min(rng.uniform(0.02, 0.16), y - low - 0.02), rng.uniform(0.002, 0.005), rng.uniform(-0.003, 0.003)
                    y1, z = y - low - 0.014, side * 0.0073
                    rust().quad([[x0 - wide * side, y1, z], [x0 - 0.0006 * side, y1 - run, z], [x0 + 0.0006 * side, y1 - run, z], [x0 + wide * side, y1, z]], None, 'kit')
        m.pop()
    m.solid((PANEL / 2, (h + plinth) / 2, 0), (PANEL, h - plinth, 0.05))


def bars_post(m, h=0.95, color=ANTHRACITE, plinth=0, foot=None):
    """Vierkantpfosten mit Kappe, Kanten blank gerieben, am Fuß Rost."""
    top = h + 0.06
    m.mat('metal', color, 0.42, 0.15).box((0.05, top - plinth, 0.05), (0, (top + plinth) / 2, 0))
    m.box((0.058, 0.008, 0.058), (0, top, 0), bevel=0.003)
    if m.q == 0:
        m.mat('metal', shade(color, 1.9), 0.4, 0.6)
        for x in (-1, 1):
            for z in (-1, 1):
                m.box((0.0035, (top - plinth) * 0.55, 0.0035), (x * 0.0243, plinth + (top - plinth) * 0.62, z * 0.0243), bevel=0)
        m.push((0, plinth if foot is None else foot, 0))
        rust_run(m, 0.05, 0.05, 7, random.Random(6))
        m.pop()


def privacy_panel(m, h=1.75, color='#8d6f50'):
    """Sichtschutz aus liegenden Brettern mit schmalen Fugen."""
    m.mat('wood', color, 0.85)
    n = 12
    for i in range(n):
        y = 0.08 + (i + 0.5) * (h - 0.12) / n
        m.box((PANEL - 0.09, (h - 0.12) / n - 0.012, 0.019), (PANEL / 2, y, 0.012 if i % 2 else -0.012))
    for x in (PANEL * 0.33, PANEL * 0.67):
        m.box((0.045, h - 0.1, 0.02), (x, h / 2 + 0.03, 0), bevel=0.002)
    m.box((PANEL, 0.022, 0.09), (PANEL / 2, h + 0.005, 0))
    m.solid((PANEL / 2, h / 2, 0), (PANEL, h, 0.07), climb=True)


def privacy_post(m, h=1.75):
    m.mat('wood', '#75593d', 0.85).box((0.09, h + 0.03, 0.09), (0, (h + 0.03) / 2, 0), bevel=0.006)


def plinth(m, h=0.3, w=0.18):
    """Betonsockel unter einem Zaun."""
    m.mat('concrete', '#9b978f', 0.92).box((PANEL, h + 0.4, w), (PANEL / 2, h / 2 - 0.2, 0), bevel=0.012)
    m.solid((PANEL / 2, h / 2 - 0.1, 0), (PANEL, h + 0.2, w))


def wall(m, h=1.0, layer='plaster', color='#d8d0c0', w=0.24):
    m.mat(layer, color, 0.95).box((PANEL, h + 0.4, w), (PANEL / 2, h / 2 - 0.2, 0), bevel=0.006)
    m.mat('concrete', '#a39e95', 0.9).box((PANEL, 0.05, w + 0.08), (PANEL / 2, h + 0.025, 0), bevel=0.01)
    m.solid((PANEL / 2, h / 2 - 0.05, 0), (PANEL, h + 0.2, w + 0.06))


def gabion(m, h=1.0, w=0.4):
    m.mat('stone', '#b5afa5', 0.95).box((PANEL - 0.02, h - 0.01, w - 0.02), (PANEL / 2, h / 2, 0), bevel=0.02)
    m.mat('plain', '#8f9496', 0.45, 0.8)
    if m.q == 0:
        for i in range(26):
            x = i * PANEL / 25
            m.tube([[x, 0, w / 2], [x, h, w / 2], [x, h, -w / 2], [x, 0, -w / 2]], 0.0025, 4)
        for i in range(11):
            y = i * h / 10
            for z in (-w / 2, w / 2):
                m.rod([0, y, z], [PANEL, y, z], 0.0025, 4)
    m.solid((PANEL / 2, h / 2, 0), (PANEL, h, w))


def capped_wall(m, h, color, w=0.2, cap='#e4e1d8', layer='concrete', thick=0.045, over=0.03):
    """Glatt verputzte Gartenmauer mit dunklerem Spritzstreifen am Fuß und flacher Abdeckung. h zählt mit Abdeckung."""
    m.mat('plain', color, 0.92).box((PANEL, h - thick - 0.12 + 0.01, w), (PANEL / 2, (h - thick + 0.13) / 2, 0), bevel=0)
    m.mat('plain', shade(color, 0.7), 0.95).box((PANEL, 0.52, w + 0.004), (PANEL / 2, -0.14, 0), bevel=0)
    m.mat(layer, cap, 0.45 if layer == 'metal' else 0.85, 0.4 if layer == 'metal' else 0).box((PANEL, thick, w + 2 * over), (PANEL / 2, h - thick / 2, 0), bevel=0.004)
    if layer == 'metal':
        # Abgekantete Tropfkanten des Blechs
        for s in (-1, 1):
            m.box((PANEL, 0.05, 0.004), (PANEL / 2, h - thick - 0.02, s * (w / 2 + over - 0.002)), bevel=0)
    m.solid((PANEL / 2, h / 2 - 0.05, 0), (PANEL, h + 0.1, w + 2 * over))


def tiled_wall(m, h=0.9, color='#f3f1ea', w=0.2):
    """Weiße Gartenmauer mit einem kleinen Satteldach aus Tonziegeln."""
    rng = random.Random(28)
    roof, slope = 0.13, 32
    capped_wall(m, h - roof + 0.02, color, w, thick=0.03, over=0.01)
    reach = 0.22
    n = (14, 7, 1)[min(m.q, 2)]
    a = PANEL / n
    for s in (-1, 1):
        for i in range(n):
            tone = shade('#b07a5a', rng.uniform(0.8, 1.15)) if n > 1 else shade('#b07a5a', 1)
            rot = (s * (slope + (rng.uniform(-1, 1) if m.q == 0 else 0)), 0, 0)
            y, z = h - 0.02 - reach / 2 * math.sin(math.radians(slope)), s * reach / 2 * math.cos(math.radians(slope))
            m.mat('concrete', tone, 0.95).box((a - (0.004 if n > 1 else 0), 0.016, reach), ((i + 0.5) * a, y, z), rot, bevel=0.003 if m.q == 0 else 0)
            if m.q == 0:
                # Wulst, der über die Fuge zum nächsten Ziegel greift
                lift = 0.012
                m.rod([i * a + 0.012, h - 0.02 + lift, s * 0.01], [i * a + 0.012, h - 0.02 - reach * math.sin(math.radians(slope)) + lift, s * reach * math.cos(math.radians(slope))], 0.013, 6)
    ridge = (7, 3, 1)[min(m.q, 2)]
    for i in range(ridge):
        l = PANEL / ridge
        m.mat('concrete', shade('#b07a5a', rng.uniform(0.8, 1.05)), 0.95).rod([i * l, h - 0.024, 0], [(i + 1) * l - (0.004 if ridge > 1 else 0), h - 0.02, 0], 0.042, (10, 6, 4)[min(m.q, 2)])


def woven_panel(m, h=1.7, color='#5b6166'):
    """Doppelstabmatte mit eingeflochtenen Streifen, blickdicht."""
    rng = random.Random(16)
    pitch = 0.2
    y = 0.05
    while y < h - 0.05:
        top = min(y + pitch - 0.008, h - 0.02)
        m.mat('plain', shade(color, rng.uniform(0.9, 1.1)), 0.6).box((PANEL, top - y, 0.003), (PANEL / 2, (y + top) / 2, 0), bevel=0)
        y += pitch
    m.mat('plain', shade(color, 0.55), 0.42, 0.25)
    if m.q == 0:
        # Die Streifen laufen abwechselnd vor und hinter den Stäben, von jeder Seite ist jeder zweite zu sehen
        rows = math.ceil((h - 0.1) / pitch)
        for i in range(50):
            for k in range(rows):
                y0 = 0.05 + k * pitch
                m.rod([0.025 + i * 0.05, y0, 0.0045 * (1 if (i + k) % 2 else -1)], [0.025 + i * 0.05, min(y0 + pitch, h), 0.0045 * (1 if (i + k) % 2 else -1)], 0.003, 3)
    if m.q < 2:
        for k in range(math.ceil((h - 0.1) / pitch) + 1):
            for z in (0.007, -0.007):
                y0 = min(0.046 + k * pitch, h - 0.01)
                m.rod([0, y0, z], [PANEL, y0, z], 0.004, 4)
    m.solid((PANEL / 2, h / 2, 0), (PANEL, h, 0.05))


def high_gabion(m, h=1.8, w=0.3):
    """Hohe Gabione als Sichtschutz: Bruchstein hinter Gitter, dunkle Pfosten am Feldrand."""
    rng = random.Random(26)
    m.mat('stone', '#57544f', 0.95).box((PANEL, h - 0.05, w - 0.09), (PANEL / 2, h / 2 - 0.02, 0), bevel=0)
    if m.q < 2:
        rows, cols = ((13, 18), (6, 9))[m.q]
        a, b = PANEL / cols, (h - 0.04) / rows
        for s in (-1, 1):
            for r in range(rows):
                for c in range(cols):
                    x = min(max((c + 0.5 + (r % 2 - 0.5) * 0.5) * a, a * 0.55), PANEL - a * 0.55) + rng.uniform(-0.01, 0.01)
                    m.mat('stone', rng.choice(('#a6acb3', '#9197a0', '#b4bac0', '#9da1a5', '#80868e')), 0.95)
                    m.box((a * rng.uniform(0.85, 1.1), b * rng.uniform(0.85, 1.08), 0.07), (x, (r + 0.5) * b, s * (w / 2 - 0.05 + rng.uniform(-0.008, 0.004))), (rng.uniform(-7, 7), rng.uniform(-7, 7), rng.uniform(-14, 14)), bevel=0)
    else:
        m.mat('stone', '#989ea5', 0.95).box((PANEL, h - 0.04, w - 0.02), (PANEL / 2, h / 2 - 0.02, 0), bevel=0)
    m.mat('plain', '#6d7274', 0.45, 0.6)
    if m.q == 0:
        for z in (-w / 2 - 0.004, w / 2 + 0.004):
            for i in range(1, 25):
                m.rod([i * PANEL / 25, 0, z], [i * PANEL / 25, h, z], 0.0025, 3)
            for i in range(10):
                m.rod([0, h - i * h / 9, z], [PANEL, h - i * h / 9, z], 0.003, 4)
    m.solid((PANEL / 2, h / 2, 0), (PANEL, h, w))


def pillar(m, h=1.2, layer='plaster', color='#d8d0c0', w=0.36):
    m.mat(layer, color, 0.95).box((w, h + 0.3, w), (0, h / 2 - 0.15, 0), bevel=0.006)
    m.mat('concrete', '#a39e95', 0.9)
    m.box((w + 0.08, 0.05, w + 0.08), (0, h + 0.025, 0), bevel=0.01)
    s = w / 2 + 0.03
    if m.q < 2:
        m.push((0, h + 0.05, 0))
        for i in range(4):
            m.push(rot=(0, 90 * i, 0))
            m.add([[-s, 0, s], [s, 0, s], [0, 0.07, 0]], [[0, 0.93, 0.36]] * 3, [[0, 0], [2 * s, 0], [s, s]], [0, 1, 2])
            m.pop()
        m.pop()
    m.solid((0, h / 2, 0), (w, h + 0.06, w))


def gate(m, w, h, style, color):
    """Torflügel, Angel bei x = 0, Boden frei auf 6 cm."""
    m.mat('plain', color, 0.45, 0.25)
    t = 0.04
    if style != 'wood':
        for x in (t / 2, w - t / 2):
            m.box((t, h - 0.06, t), (x, (h + 0.06) / 2, 0))
        for y in (0.06 + t / 2, h - t / 2):
            m.box((w - 2 * t, t, t), (w / 2, y, 0))
    if style == 'mesh':
        if m.q == 0:
            x = t + 0.03
            while x < w - t:
                m.rod([x, 0.08, 0], [x, h - 0.02, 0], 0.003, 4)
                x += 0.05
            y = 0.2
            while y < h - 0.05:
                m.rod([t, y, 0.007], [w - t, y, 0.007], 0.004, 4)
                y += 0.2
        else:
            m.mat('rodmesh', color, 0.45, 0.25, 1)
            m.quad([[t, 0.1, 0], [w - t, 0.1, 0], [w - t, h - t, 0], [t, h - t, 0]], [0, 0, (w - 2 * t) / 0.4, (h - 0.14) / 0.4], 'veil')
    elif style == 'bars':
        n = round(w / 0.12)
        for i in range(1, n):
            m.box((0.014, h - 0.1, 0.014), (i * w / n, (h + 0.06) / 2, 0), bevel=0.002)
    else:
        m.mat('wood', color, 0.85)
        for y in (0.25, h - 0.22):
            m.box((w, 0.07, 0.03), (w / 2, y, -0.026))
        a = math.degrees(math.atan2(h - 0.47, w))
        m.box((math.hypot(w, h - 0.47) - 0.05, 0.06, 0.025), (w / 2, h / 2 + 0.015, -0.026), (0, 0, a))
        n = round(w / 0.115)
        for i in range(n):
            m.box((0.08, h - 0.08, 0.02), ((i + 0.5) * w / n, (h + 0.08) / 2, 0))
    m.mat('plain', '#6d7274', 0.35, 0.9)
    lock = h * 0.62
    m.box((0.05, 0.12, 0.045), (w - 0.06, lock, 0), bevel=0.003)
    for z in (0.045, -0.045):
        m.tube([[w - 0.06, lock + 0.02, z * 0.5], [w - 0.06, lock + 0.02, z], [w - 0.17, lock + 0.015, z]], 0.008, 6)
    m.solid((w / 2, h / 2 + 0.03, 0), (w, h - 0.06, 0.05), climb=style == 'wood')


def field_post(m, h=1.15):
    """Eichenpfosten am Weidezaun."""
    m.mat('wood', '#8b8071', 0.95).cyl(0.05, h, seg=9, bevel=0.015, r2=0.045)
    m.solid((0, h / 2, 0), (0.09, h, 0.09), climb=True)


def field_wires(m):
    m.mat('plain', '#8b9092', 0.5, 0.7)
    if m.q < 2:
        for y in (0.4, 0.75, 1.08):
            m.tube([[PANEL * i / 4, y - 0.012 * (1 - (i / 2 - 1) ** 2), 0.052] for i in range(5)], 0.0016, 3)


def board_panel(m, h=1.0, seed=2):
    """Alter blickdichter Bretterzaun, fast schwarz vom Wetter, unten grün."""
    n = 18
    for i in range(n):
        v = math.sin(i * 12.9898 + seed) * 43758.5453
        v -= math.floor(v)
        m.mat('wood', ('#5b5046', '#4c433b', '#655a4e', '#544a40')[int(v * 4) % 4], 0.95)
        top = h - 0.035 * v
        m.box((PANEL / n - 0.004, top - 0.03, 0.02), ((i + 0.5) * PANEL / n, (top + 0.03) / 2, 0.006 * (i % 2)), (0, 0, (v - 0.5) * 0.8), bevel=0.003)
    m.mat('wood', '#4a4139', 0.95)
    for y in (0.18, h - 0.2):
        m.box((PANEL, 0.07, 0.04), (PANEL / 2, y, -0.03), bevel=0.004)
    m.solid((PANEL / 2, h / 2, 0), (PANEL, h, 0.07), climb=True)


def board_post(m, h=1.0):
    m.mat('wood', '#493f36', 0.95).box((0.09, h + 0.02, 0.09), (0, (h + 0.02) / 2, -0.07), bevel=0.006)


def louvre_panel(m, h=1.1, color='#26282a'):
    """Schwarzer Zaun aus liegenden, schräg gestellten Lamellen."""
    m.mat('plain', color, 0.5, 0.25)
    n = 11
    for i in range(n):
        m.box((PANEL - 0.06, 0.085, 0.012), (PANEL / 2, 0.1 + i * (h - 0.13) / (n - 1), 0), (24, 0, 0), bevel=0.003)
    m.box((0.02, h - 0.03, 0.05), (PANEL / 2, h / 2 + 0.03, -0.02), bevel=0.003)
    m.box((PANEL, 0.02, 0.07), (PANEL / 2, h + 0.035, 0), bevel=0.004)
    m.solid((PANEL / 2, h / 2, 0), (PANEL, h, 0.06))


def louvre_post(m, h=1.1, color='#26282a'):
    m.mat('plain', color, 0.5, 0.25).box((0.07, h + 0.05, 0.07), (0, (h + 0.05) / 2, 0), bevel=0.005)
    m.box((0.08, 0.015, 0.08), (0, h + 0.055, 0), bevel=0.004)


def wave_panel(m, h=0.95):
    """Silbernes Ziergitter: zwischen den Stäben laufen Wellen, unten ein Sockel."""
    m.mat('concrete', '#aaa59a', 0.95).box((PANEL + 0.004, 0.5, 0.18), (PANEL / 2, 0.0, 0), bevel=0.012)
    m.mat('metal', '#b4b9ba', 0.42, 0.75)
    for y in (0.34, h):
        m.box((PANEL, 0.03, 0.03), (PANEL / 2, y, 0), bevel=0.004)
    n = 10
    for i in range(n + 1):
        x = i * PANEL / n
        m.box((0.014, h - 0.34, 0.014), (x, (h + 0.34) / 2, 0), bevel=0.002)
    for i in range(n):
        x = (i + 0.5) * PANEL / n
        s = 1 if i % 2 else -1
        k = 12
        m.tube([[x + s * 0.075 * math.sin(math.tau * j / k), 0.355 + (h - 0.37) * j / k, 0] for j in range(k + 1)], 0.0065, 6)
        if m.q == 0:
            m.push((x, h * 0.68, 0), (90, 0, 0)).lathe([(0.0, -0.006), (0.022, -0.004), (0.022, 0.004), (0, 0.006)], 12).pop()
    m.solid((PANEL / 2, h / 2, 0), (PANEL, h, 0.05)).solid((PANEL / 2, 0.125, 0), (PANEL, 0.25, 0.18))


def wave_post(m, h=0.95):
    m.mat('metal', '#b4b9ba', 0.42, 0.75).box((0.05, h + 0.05, 0.05), (0, (h + 0.05) / 2, 0), bevel=0.004)
    m.ball(0.036, (0, h + 0.075, 0), 14)


def pointed_panel(m, h=0.95, color='#6b4a33'):
    """Lattenzaun mit schmalen, spitz gesägten Latten auf Halbrundriegeln."""
    m.mat('wood', color, 0.85)
    for y in (0.24, h - 0.24):
        m.cyl(0.032, PANEL, (0, y, -0.03), (0, 0, -90), 10)
    n = 24
    for i in range(n):
        x, w = (i + 0.5) * PANEL / n, 0.055
        top = h - 0.012 * math.cos(i * 2.7) - 0.05
        m.push((x, 0, 0), (0, 0, 0.5 * math.sin(i * 5.31)))
        if m.q == 2:
            m.box((w, h - 0.05, 0.02), (0, (h + 0.05) / 2, 0))
        else:
            m.extrude([(-w / 2, 0.06), (w / 2, 0.06), (w / 2, top), (0, top + 0.05), (-w / 2, top)], 0.02)
        m.pop()
    m.solid((PANEL / 2, h / 2, -0.01), (PANEL, h, 0.06), climb=True)


def rail_panel(m, h=1.0, color='#7b6a55', n=5, gap=0.05):
    """Zaun aus liegenden Brettern mit offenen Fugen."""
    m.mat('wood', color, 0.85)
    w = (h - 0.08 - gap * (n - 1)) / n
    for i in range(n):
        m.box((PANEL - 0.02, w, 0.022), (PANEL / 2, 0.08 + w / 2 + i * (w + gap), 0.012 * math.sin(i * 9.1) * 0.2), (0, 0, 0.12 * math.sin(i * 4.7)), bevel=0.004)
    m.box((0.07, h - 0.08, 0.03), (PANEL / 2, h / 2 + 0.04, -0.027), bevel=0.004)
    m.solid((PANEL / 2, h / 2, 0), (PANEL, h, 0.06), climb=True)


def paddock_panel(m, h=1.25, color='#6b4c34'):
    """Koppelzaun aus drei groben Halbrundstangen."""
    for i, y in enumerate((h * 0.34, h * 0.64, h * 0.94)):
        m.mat('bark' if i == 1 else 'wood', ('#7a5a40', color, '#74543a')[i], 0.95)
        dip = 0.02 * math.sin(i * 5.3 + 1)
        m.tube([[0, y, 0.075], [PANEL / 2, y + dip - 0.012, 0.079], [PANEL, y, 0.075]], 0.048 - 0.004 * i, 9)
    m.solid((PANEL / 2, h / 2, 0.07), (PANEL, h, 0.1), climb=True)


def paddock_post(m, h=1.25):
    m.mat('bark', '#6a5240', 0.95).cyl(0.075, h + 0.06, (0, 0, 0), seg=12, bevel=0.02, r2=0.068)
    m.solid((0, h / 2, 0), (0.14, h, 0.14), climb=True)


def square_post(m, h=1.0, color='#6f5f4c', w=0.09, layer='wood', cap=None):
    m.mat(layer, color, 0.85).box((w, h + 0.05, w), (0, (h + 0.05) / 2, 0), bevel=0.005)
    if cap:
        m.mat('metal', cap, 0.45, 0.7).box((w + 0.012, 0.012, w + 0.012), (0, h + 0.055, 0), bevel=0.004)


def ornate_panel(m, h=1.05, color='#2f4a3a'):
    """Schmiedezaun: Rundstäbe mit Kugeln, zwischen den oberen Riegeln eine Reihe Ringe."""
    m.mat('metal', color, 0.5, 0.2)
    for y in (0.12, h - 0.26, h - 0.12):
        m.box((PANEL, 0.028, 0.012), (PANEL / 2, y, 0), bevel=0.002)
    n = 18
    for i in range(n):
        x = (i + 0.5) * PANEL / n
        m.rod([x, 0.05, 0], [x, h - 0.02, 0], 0.0075, (7, 5, 4)[m.q])
        if m.q < 2:
            m.ball(0.017, (x, h, 0), 8)
        if m.q == 0 and i < n - 1:
            c = x + PANEL / n / 2
            m.tube([[c + 0.052 * math.cos(a), h - 0.19 + 0.052 * math.sin(a), 0] for a in [k * math.tau / 14 for k in range(14)]], 0.005, 4, closed=True)
    m.solid((PANEL / 2, h / 2, 0), (PANEL, h, 0.05))


def composite_panel(m, h=1.75, color='#4a4a48'):
    """Moderner Sichtschutz aus breiten Verbundplatten mit einem hellen Alustreifen."""
    n = 9
    pitch = (h - 0.06) / n
    for i in range(n):
        y = 0.05 + (i + 0.5) * pitch
        if i == n - 3:
            m.mat('metal', '#a9adad', 0.4, 0.8).box((PANEL - 0.04, pitch - 0.02, 0.016), (PANEL / 2, y, 0), bevel=0.002)
            continue
        m.mat('plain', shade(color, 1 + 0.08 * math.sin(i * 3.3)), 0.75).box((PANEL - 0.04, pitch - 0.006, 0.022), (PANEL / 2, y, 0), bevel=0.004)
    m.mat('metal', '#3b3e40', 0.45, 0.5).box((PANEL, 0.03, 0.03), (PANEL / 2, h, 0), bevel=0.003)
    m.solid((PANEL / 2, h / 2, 0), (PANEL, h, 0.06))


def rubble_wall(m, h=0.85, w=0.36):
    """Mauer aus gesetzten Natursteinen mit flachen Decksteinen."""
    rng = random.Random(23)
    m.mat('stone', '#a39a8a', 0.95).box((PANEL, h + 0.3, w - 0.05), (PANEL / 2, h / 2 - 0.19, 0), bevel=0)
    if m.q < 2:
        rows = (4, 3)[m.q]
        for s in (-1, 1):
            for r in range(rows):
                x, y = 0.0, (r + 0.5) * (h - 0.06) / rows
                while x < PANEL - 0.02:
                    l = min(rng.uniform(0.22, 0.5), PANEL - x)
                    l = PANEL - x if PANEL - x - l < 0.14 else l
                    m.mat('stone', rng.choice(['#b0a694', '#948b7c', '#a89a83', '#8b867c']), 0.95)
                    m.box((l - 0.014, (h - 0.06) / rows - 0.014, 0.05), (x + l / 2, y, s * (w / 2 - 0.03 + rng.uniform(-0.006, 0.01))), (0, rng.uniform(-1.5, 1.5), rng.uniform(-1, 1)), bevel=0.012 if m.q == 0 else 0)
                    x += l
    x = 0.0
    while x < PANEL - 0.02:
        l = min(rng.uniform(0.45, 0.8), PANEL - x)
        l = PANEL - x if PANEL - x - l < 0.3 else l
        m.mat('stone', rng.choice(['#9d9587', '#8d877b', '#aaa08f']), 0.95).box((l - 0.01, 0.06, w + 0.05), (x + l / 2, h - 0.01, 0), (0, 0, rng.uniform(-0.4, 0.4)), bevel=0.01)
        x += l
    m.solid((PANEL / 2, h / 2, 0), (PANEL, h + 0.05, w + 0.04))


MODELS = {
    'koppel-feld': paddock_panel, 'koppel-pfosten': paddock_post, 'betonwand-feld': lambda m: wall(m, 1.4, 'concrete', '#a09c92', 0.18), 'betonrand-feld': lambda m: wall(m, 0.6, 'concrete', '#b3aea3', 0.2),
    'mauerweiss-feld': lambda m: wall(m, 1.35, 'plaster', '#e2dfd6', 0.22),
    'mauerputz-feld': lambda m: capped_wall(m, 0.75, '#f3f1ea'), 'mauerziegel-feld': tiled_wall,
    'mauercreme-feld': lambda m: capped_wall(m, 1.1, '#f1e5c0', 0.24, '#4a4c4d', 'metal', 0.02, 0.02),
    'sichtmatte-feld': woven_panel, 'sichtmatte-pfosten': lambda m: rodmesh_post(m, 1.7),
    'gabionehoch-feld': high_gabion, 'gabionehoch-pfosten': lambda m: m.mat('plain', '#34383b', 0.45, 0.3).box((0.06, 2.15, 0.33), (0, 0.775, 0)),
    'mattesockel-feld': lambda m: (plinth(m, 0.15, 0.08), m.push((0, 0.13, 0)), rodmesh_panel(m, 0.92), m.pop()),
    'mattesockel-pfosten': lambda m: (m.push((0, 0.13, 0)), rodmesh_post(m, 0.92), m.pop()),
    'mauertrocken-feld': lambda m: rubble_wall(m, 0.42, 0.34),
    'lattenspitz-feld': pointed_panel, 'lattenspitz-pfosten': lambda m: square_post(m, 0.95, '#5e412d'),
    'lattendunkel-feld': lambda m: picket_panel(m, 0.95, '#5b3d2a'), 'lattendunkel-pfosten': lambda m: picket_post(m, 0.95, '#4d3424'),
    'lattenquer-feld': rail_panel, 'lattenquer-pfosten': square_post,
    'lattenquerhell-feld': lambda m: rail_panel(m, 0.9, '#b08a5c', 7, 0.03), 'lattenquerhell-pfosten': lambda m: square_post(m, 0.9, '#5a5d5f', 0.06, 'metal'),
    'stabzier-feld': ornate_panel, 'stabzier-pfosten': lambda m: bars_post(m, 1.05, '#2f4a3a'),
    'stabzierhell-feld': lambda m: ornate_panel(m, 1.0, '#c9c8c0'), 'stabzierhell-pfosten': lambda m: bars_post(m, 1.0, '#c9c8c0'),
    'sichtplatte-feld': composite_panel, 'sichtplatte-pfosten': lambda m: square_post(m, 1.75, '#3b3e40', 0.075, 'metal', '#8f9394'),
    'mauernatur-feld': rubble_wall,
    'brett-feld': board_panel, 'brett-pfosten': board_post,
    'brettniedrig-feld': lambda m: board_panel(m, 0.7, 5), 'brettniedrig-pfosten': lambda m: board_post(m, 0.7),
    'brettkante-feld': lambda m: board_panel(m, 0.45, 8), 'brettkante-pfosten': lambda m: board_post(m, 0.45),
    'chainniedrig-feld': lambda m: chainlink_panel(m, 0.7, ZINC), 'chainniedrig-pfosten': lambda m: chainlink_post(m, 0.7, ZINC),
    'chaindunkel-feld': lambda m: chainlink_panel(m, 0.9, '#3d423f'), 'chaindunkel-pfosten': lambda m: chainlink_post(m, 0.9, '#3d423f'),
    'mauerklein-feld': lambda m: wall(m, 0.55), 'einfassung-feld': lambda m: wall(m, 0.18, 'concrete', '#b3aea3', 0.12),
    'lamelle-feld': louvre_panel, 'lamelle-pfosten': louvre_post, 'welle-feld': wave_panel, 'welle-pfosten': wave_post,
    'pfeiler-stein': lambda m: pillar(m, 1.3, 'stone', '#d9d2c2', 0.42),
    'chainalt-feld': old_chainlink_panel, 'chainalt-pfosten': old_chainlink_post,
    'chain-feld': chainlink_panel, 'chain-pfosten': chainlink_post,
    'chainhoch-feld': lambda m: chainlink_panel(m, 1.5), 'chainhoch-pfosten': lambda m: chainlink_post(m, 1.5),
    'ballfang-feld': court_panel, 'ballfang-pfosten': court_post, 'ballfangblende-feld': lambda m: court_panel(m, True), 'ballfangblende-pfosten': court_post,
    'zink-feld': lambda m: chainlink_panel(m, 1.2, ZINC), 'zink-pfosten': lambda m: chainlink_post(m, 1.2, ZINC),
    'matte-feld': rodmesh_panel, 'matte-pfosten': rodmesh_post,
    'mattehoch-feld': lambda m: rodmesh_panel(m, 1.43), 'mattehoch-pfosten': lambda m: rodmesh_post(m, 1.43),
    'mattegruen-feld': lambda m: rodmesh_panel(m, 1.23, GREEN), 'mattegruen-pfosten': lambda m: rodmesh_post(m, 1.23, GREEN),
    'latten-feld': picket_panel, 'latten-pfosten': picket_post,
    'lattengrau-feld': lambda m: picket_panel(m, 1.0, '#a09a90'), 'lattengrau-pfosten': lambda m: picket_post(m, 1.0, '#918a7e'),
    'lattenweiss-feld': lambda m: picket_panel(m, 0.85, '#e6e3da', 'veneer'),
    'lattenweiss-pfosten': lambda m: picket_post(m, 0.85, '#dedbd2', 'veneer'),
    'jaeger-feld': hunter_panel, 'jaeger-pfosten': hunter_post,
    'stab-feld': bars_panel, 'stab-pfosten': bars_post,
    'stabschwarz-feld': lambda m: (plinth(m, 0.1, 0.16), bars_panel(m, 1.0, '#54585b', 0.1)), 'stabschwarz-pfosten': lambda m: bars_post(m, 1.0, '#54585b', foot=0.1),
    'tor-schwarz-100': lambda m: gate(m, 1.0, 1.0, 'bars', '#54585b'),
    'stabsockel-feld': lambda m: (plinth(m), bars_panel(m, 1.05, plinth=0.3)),
    'stabsockel-pfosten': lambda m: bars_post(m, 1.05, plinth=0.3),
    'lattensockel-feld': lambda m: (plinth(m), m.push((0, 0.28, 0)), picket_panel(m, 0.75), m.pop()),
    'lattensockel-pfosten': lambda m: (m.push((0, 0.28, 0)), picket_post(m, 0.75), m.pop()),
    'sicht-feld': privacy_panel, 'sicht-pfosten': privacy_post,
    'sichtgrau-feld': lambda m: privacy_panel(m, 1.75, '#8b8780'), 'sichtgrau-pfosten': privacy_post,
    'mauer-feld': wall, 'mauerniedrig-feld': lambda m: wall(m, 0.5, 'concrete', '#a8a49b', 0.2),
    'klinker-feld': lambda m: wall(m, 0.8, 'brick', '#bcbcbc'), 'gabione-feld': gabion,
    'weide-feld': field_wires, 'weide-pfosten': field_post,
    'pfeiler-putz': pillar, 'pfeiler-klinker': lambda m: pillar(m, 1.15, 'brick', '#bcbcbc'),
    'pfeiler-beton': lambda m: pillar(m, 1.1, 'concrete', '#a8a49b', 0.3),
    'tor-matte-100': lambda m: gate(m, 1.0, 1.03, 'mesh', ANTHRACITE), 'tor-matte-175': lambda m: gate(m, 1.75, 1.03, 'mesh', ANTHRACITE),
    'tor-gruen-100': lambda m: gate(m, 1.0, 1.03, 'mesh', GREEN), 'tor-gruen-175': lambda m: gate(m, 1.75, 1.03, 'mesh', GREEN),
    'tor-stab-100': lambda m: gate(m, 1.0, 1.0, 'bars', ANTHRACITE), 'tor-stab-175': lambda m: gate(m, 1.75, 1.0, 'bars', ANTHRACITE),
    'tor-latten-100': lambda m: gate(m, 1.0, 0.95, 'wood', '#8a6a48'), 'tor-latten-175': lambda m: gate(m, 1.75, 0.95, 'wood', '#8a6a48'),
}
