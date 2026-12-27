"""Komponiert die Maske auf uv1: R Moos, G Erde und Schmutz, B dunkle Flecken und Nässe, A Kies.

Schreibt public/yard/ground-mask.webp (RGB), ground-gravel.webp (A als Graubild),
ground-packed.webp (verdichteter Kies) und
lawn.png (0,25 m, Rasenanteil) für das Gras.
"""
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

from layout import *


def per_slab(iu, iv, seed):
    table = np.random.default_rng(seed).random((256, 256)).astype(np.float32)
    return table[iu % 256, iv % 256]


def compose(surface, present):
    n = MASK
    x, z = (a.astype(np.float32) for a in grid(n))
    up = lambda f: resize(f, n)
    drive, paving, bed, walls = up(surface.drive), up(surface.paving), up(surface.bed), up(surface.walls)
    d, dt = up(surface.drive_line), up(surface.track_line)
    n1, n2, n3 = noise(n, 2.2, 21, 6, 0.6), noise(n, 0.35, 22, 4, 0.65), noise(n, 6, 23, 3)
    fine = noise(n, 0.09, 24, 3, 0.7)
    which, iu, iv, cu, cv, joint = lattice(x, z)
    small = (which == PAVERS) & (paving < 0.1)
    slabs = present(which, iu, iv)
    iu = iu + which * 71

    # Kies: franst am Rasen aus, zwischen den Spuren und am Rand wächst er zu
    fray = drive + (n1 - 0.5) * 0.5 + (n2 - 0.5) * 0.4
    gravel = smooth(0.12, -0.1, fray)
    wobble = (n1 - 0.5) * 0.3
    # Der Bewuchs der Mitte ist verschieden breit und läuft an den Enden aus, daneben liegt Erde im Kies
    halo = np.exp(-(((d + wobble) / 0.5) ** 4)) * smooth(0.3, 0.6, n3 * 0.4 + n2 * 0.6) * (drive < 0)
    middle = np.exp(-(((d + wobble) / 0.36) ** 2)) * smooth(0.18, 0.42, n3 * 0.35 + n1 * 0.2 + n2 * 0.45) * 0.95
    rim = smooth(-1.0, -0.1, fray) * smooth(0.4, 0.68, n1 * 0.5 + n2 * 0.5)
    gravel *= 1 - np.clip(middle * 0.4 + rim * 0.6, 0, 1) * (1 - slabs)
    # Der Weg am Giebel ist ausgetretener Rasen: kahle, staubige Stellen, dazwischen kurzes Gras
    path = smooth(1.5, 0.7, dt + (n1 - 0.5) * 0.8) * smooth(-0.5, 0.3, drive)
    wheel = path * smooth(0.36, 0.62, n2 * 0.55 + n1 * 0.45)

    # Zwischen den Sträuchern im Pflanzstreifen liegt grauer Splitt mit etwas Erde
    gravel = np.maximum(gravel, smooth(0.05, -0.1, bed) * smooth(0.12, 0.4, n1 * 0.5 + n2 * 0.5))

    # Erde: unter Platten und im Beet, auf dem Weg, am Haussockel, als Saum um Kies und Platten
    plinth = smooth(0.5, 0.06, walls + (n1 - 0.5) * 0.35 + (n2 - 0.5) * 0.2)
    soil = np.maximum.reduce([
        smooth(0.08, -0.08, bed + (n2 - 0.5) * 0.15) * (1 - 0.6 * gravel),
        path * 0.42 + wheel * 0.32,
        middle * 0.7 * (drive < 0), halo * 0.3,
        plinth * (1 - slabs * 0.55) * 0.95,
        smooth(0.45, 0.0, np.abs(fray)) * smooth(0.4, 0.7, n2) * 0.75,
        smooth(0.16, 0.02, paving) * (paving > -0.6) * 0.95,
    ])
    # Unter Hecken liegt dunkle Erde mit altem Laub. Zum Kies hin franst sie aus, sonst wirkt die Hecke wie abgestellt
    foot = up(hedge_ratio(*grid(1024)).astype(np.float32)) + (n2 - 0.5) * 0.4 + (n1 - 0.5) * 0.25 + (fine - 0.5) * 0.5
    under = smooth(1.75, 0.8, foot) * (1 - slabs)
    soil = np.maximum(soil, under * 0.95)
    gravel *= 1 - under * 0.9
    # auf den Platten: Schmutz sammelt sich an Fugen, in Senken und am Rand zum Kies
    low = up(gaussian_filter(surface.top, 14) - gaussian_filter(surface.top, 3))
    settle = smooth(0.001, 0.007, low)
    dirt = np.clip(np.where(small, smooth(0.012, 0.002, joint) * (0.1 + 0.85 * smooth(0.42, 0.66, n1 * 0.45 + n3 * 0.55)), smooth(0.05, 0.0, joint + (fine - 0.5) * 0.035) * (0.35 + 0.5 * n1)) + settle * 0.45 * n2 + smooth(0.9, 0.0, -paving + (n1 - 0.5) * 0.8) * 0.55 * n2
                   + smooth(0.55, 0.85, n1 * 0.6 + np.where(small, n2, per_slab(iu, iv, 3)) * 0.4) * 0.3, 0, 0.9)
    soil = np.where(slabs, np.maximum(dirt, plinth * 0.7), np.where(paving < 0.02, 0.6 + 0.35 * n2, soil))
    spill = smooth(0.55, 0.0, np.where(drive < 0, 0, drive) + (n2 - 0.5) * 0.5) * smooth(0.62, 0.8, fine * 0.6 + n2 * 0.4)
    gravel = np.where(slabs, spill * 0.55, np.where((paving < 0.02) & (walls > 0.3), smooth(2.2, 0.8, drive + n2 * 0.8) * 0.95, gravel))

    # Moos: feuchte Stellen an der Nordseite, breitet sich aus den Fugen über die Platten aus
    damp = np.clip(smooth(5.5, 0.3, walls) * 0.4 + n3 * 0.55 + smooth(1.6, 0.0, -paving) * 0.25, 0, 1)
    tyre_d, _, _ = line_distance(GARAGE_LINE, x, z)
    tyre = np.exp(-(((np.abs(tyre_d + wobble * 0.3) - 0.76) / 0.13) ** 2)) * (paving < 0)
    grown = smooth(0.055, 0.0, joint + (fine - 0.5) * 0.05 - damp * 0.035 * n2)
    moss = grown * smooth(0.36, 0.62, damp * 0.65 + n2 * 0.35) + smooth(0.74, 0.9, damp * 0.55 + n1 * 0.25 + fine * 0.2) * 0.6
    moss = moss * (1 - tyre * 0.8) * (paving < 0.1) + plinth * smooth(0.5, 0.75, n2) * 0.6 * (paving >= 0.1)
    # Das Pflaster der 19a ist gepflegt, im Luftbild zeigt es kein Grün. Moos hält sich nur am Rand und an der Wand
    edge = np.maximum(smooth(0.45, 0.05, -paving + (n2 - 0.5) * 0.5), smooth(0.4, 0.05, walls + (n2 - 0.5) * 0.3))
    # und in lockeren Flecken in den Fugen, die von oben im Schatten der Fasen liegen
    group = smooth(0.5, 0.62, (1 - n3) * 0.55 + n1 * 0.3 + n2 * 0.15)
    patch = group * smooth(0.021, 0.004, joint + (fine - 0.5) * 0.014) * (1 - tyre * 0.9)
    # In der Mitte der Gruppen kriecht es von den Fugen auf die Steine
    patch = np.maximum(patch, smooth(0.62, 0.72, (1 - n3) * 0.55 + n1 * 0.3 + n2 * 0.15) * smooth(0.5, 0.68, fine * 0.55 + n2 * 0.45) * 0.75 * (1 - tyre))
    moss = np.where(small, np.maximum(moss * (0.22 + 0.78 * edge), patch * (0.55 + 0.45 * n2)), moss)
    # Zwischen den Fahrspuren steht etwas Moos unter dem Gras; viel davon wirkt zwischen dem hellen Kies wie schwarze Löcher
    moss = np.maximum(moss, middle * (drive < 0) * smooth(0.3, 0.6, n2) * 0.3)
    moss = np.clip(moss, 0, 1)

    # Dunkle Flecken: Reifenspuren, Öl vor der Garage, Wasser an der Traufe, einzelne dunkle Platten
    stain = tyre * (0.38 + 0.4 * n2)
    rng = np.random.default_rng(31)
    for _ in range(60):
        t = rng.random() ** 0.7
        a, b = np.array(GARAGE_LINE[2]), np.array(GARAGE_LINE[3])
        cx, cz = a + (b - a) * t + rng.normal(0, 1.5, 2)
        r = rng.uniform(0.05, 0.3)
        c0, r0 = int((cx - X0 - 3 * r) / SIZE * n), int((cz - Z0 - 3 * r) / SIZE * n)
        w = int(6 * r / SIZE * n)
        part = np.s_[max(r0, 0):r0 + w, max(c0, 0):c0 + w]
        q = np.hypot(x[part] - cx, z[part] - cz) / r + (n2[part] - 0.5) * 1.1 + (fine[part] - 0.5) * 0.3
        stain[part] = np.maximum(stain[part], smooth(1.0, 0.5, q) * rng.uniform(0.35, 0.95))
    stain = np.maximum(stain, smooth(0.58, 0.8, n1) * 0.5 * slabs)
    stain = np.maximum(stain, smooth(0.8, 0.1, walls + (n1 - 0.5) * 0.5) * 0.4)
    # Splitt in Pflanzstreifen und Kiesbeet ist im Luftbild deutlich dunkler als die Zufahrt
    stain = np.maximum(stain, smooth(0.05, -0.1, bed) * 0.7)
    stain = np.maximum(stain, under * 0.35)
    pools = np.zeros_like(stain)
    for hx, hz, r, depth in HOLES:
        # Feuchte Senke mit ausgefranstem, klarem Rand; ein weicher Rand sähe aus wie ein Schatten
        q = np.hypot(x - hx, z - hz) / r + (n2 - 0.5) * 1.5 + (fine - 0.5) * 0.5
        pools = np.maximum(pools, smooth(0.62, 0.5, q))
    stain = np.maximum(stain, pools * 0.7)
    # einzelne Risse quer durch Platten
    crack_pick = (per_slab(iu, iv, 5) > 0.88) & ~small
    a = per_slab(iu, iv, 6) * np.pi
    line = np.abs(cu * np.sin(a) + cv * np.cos(a) + (n2 - 0.5) * 0.22 + (fine - 0.5) * 0.07) * 0.5
    crack = smooth(0.011, 0.004, line) * crack_pick * slabs
    soil = np.maximum(soil, crack * 0.95)
    stain = np.maximum(stain, crack)

    # Verdichtet: Fahrspuren sind heller und feiner als der lose Kies dazwischen
    off = np.abs(d + (up(noise(1024, 3.2, 11)) - 0.5) * 0.35)
    packed = np.exp(-(((off - 0.78) / 0.22) ** 4)) * 0.95 + wheel * 0.5 + smooth(0.5, 0.75, n3) * 0.35
    # Sandige Zungen, in denen das feine Korn liegen bleibt
    packed += smooth(0.5, 0.72, n1 * 0.6 + n2 * 0.4) * 0.3
    # Aufgeworfener Kies neben der Spur bleibt lose
    packed *= 1 - 0.85 * np.exp(-(((off - 1.26) / 0.18) ** 2))
    # Zum Rand des Modells hin laufen die Spuren aus, der Kies der Kachel dahinter hat keine
    packed *= smooth(0.3, 7, z - Z0 + (n1 - 0.5) * 2)
    packed = np.clip(packed * (0.75 + 0.4 * n2), 0, 1)

    # Dort wächst das Gras des Spiels, kurz und trocken
    surface.strip = np.where(drive < -0.1, middle, 0)
    return packed, np.dstack([moss, np.clip(soil, 0, 1), np.clip(stain, 0, 1), np.clip(gravel, 0, 1)]).astype(np.float32)


def write(packed, mask, surface):
    data = (mask * 255 + 0.5).astype(np.uint8)
    Image.fromarray(data[..., :3]).save(OUT / "ground-mask.webp", quality=88, method=4)
    Image.fromarray(data[..., 3]).save(OUT / "ground-gravel.webp", quality=88, method=4)
    small = Image.fromarray((packed * 255).astype(np.uint8)).resize((1024, 1024), Image.BOX)
    small.save(OUT / "ground-packed.webp", quality=90, method=4)
    # Bewuchs auf 0,25 m: Anteil Rasen
    n = int(SIZE / 0.25)
    bare = np.clip(np.maximum(mask[..., 1], mask[..., 3]) * 1.15, 0, 1)
    lawn = resize(gaussian_filter(1 - bare, 14)[::4, ::4], n)
    lawn = np.maximum(lawn, resize(gaussian_filter(surface.strip, 5)[::4, ::4], n) * 0.95)
    hard = resize(((surface.paving < 0.12) | (surface.bed < 0.15)).astype(np.float32), n)
    lawn = np.where(hard > 0.3, 0, lawn)
    Image.fromarray((np.clip(lawn, 0, 1) * 255).astype(np.uint8)).save(OUT / "lawn.png", optimize=True)
