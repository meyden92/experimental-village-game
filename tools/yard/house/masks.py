"""Alterungsmaske für das Blender-Modell der 19a, auf uv1.

Aufruf: python tools/yard/house/masks.py <Arbeitsordner von build.py> <Ziel.webp>

R: Schmutz und Läufer. G: Moos und Algen.
B: an Wänden Risse (bis 0,45) und Abplatzungen (ab 0,6), am Tor Rost, auf dem Dach Flechten.
"""
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from noise import chips, fbm, noise, step  # noqa: E402

SUN = np.array([-1, 0, -0.07])
TILE_V = 0.34
PAD = 5
rng = None


def line(u, size, seed):
    """Rauschen entlang einer Linie."""
    u = np.asarray(u)
    return noise(np.stack([u, np.zeros_like(u), np.zeros_like(u)], -1), size, seed)


def streaks(u, depth, seed, length):
    """Läufer: feine senkrechte Bahnen verschiedener Länge ab depth 0."""
    wobble = u + line(depth, 0.5, seed + 5) * 0.012
    n = line(wobble, 0.035, seed) * 0.5 + line(wobble, 0.11, seed + 1) * 0.6 + line(wobble, 0.4, seed + 2) * 0.35
    reach = length * (0.35 + step(-0.4, 1.1, line(wobble, 0.07, seed + 3)) * 1.5)
    return step(0.0, 0.9, n + 0.25) * np.exp(-np.maximum(depth, 0) / reach) * (depth > -0.004)


def wall(c, u, v):
    h = v - 0.05
    y = c['base'] + h
    chain = np.array(c['chain'])
    p = np.stack([np.interp(u, chain[:, 0], chain[:, 1]), y, np.interp(u, chain[:, 0], chain[:, 2])], -1)
    n = np.array(c['n'])
    shade = float(step(0.25, -0.35, n @ SUN))
    top = np.interp(u, *[np.array(t) for t in c['tops']]) - 0.1
    big, mid, fine = fbm(p, 2.6, 4, 1), fbm(p, 0.6, 4, 2), fbm(p, 0.09, 3, 3)

    # Spritzwasser mit unregelmäßiger Oberkante, darüber einzelne Tropfen
    edge = 0.42 + line(u, 1.1, 4) * 0.13 + line(u, 0.28, 5) * 0.06 + mid * 0.05
    splash = step(edge * 1.15, edge * 0.25, h) * (0.72 + 0.25 * mid + 0.12 * fine)
    drops = step(0.95, 1.35, fbm(p, 0.035, 2, 6) + step(0.85, 0.2, h) * 0.55) * step(1.0, 0.3, h) * 0.45
    # Flecken über die ganze Wand
    dirt = 0.1 + big * 0.07 + mid * 0.04 + fine * 0.02
    # Ausgebesserte Stellen: heller oder grauer als die Wand, mit sichtbarer Kante
    seam = np.zeros_like(u)
    ragged = fbm(p, 0.22, 3, 7) * 0.035
    for _ in range(max(1, round(c['length'] / 3.5))):
        cu, cy = rng.uniform(0.3, c['length'] - 0.3), c['base'] + rng.uniform(0.7, 3.4)
        a, b = rng.uniform(0.14, 0.55), rng.uniform(0.12, 0.45)
        away = np.maximum(np.abs(u - cu) - a, np.abs(y - cy) - b) + np.minimum(np.abs(u - cu) / a, 1) * np.minimum(np.abs(y - cy) / b, 1) * 0.05 + ragged
        dirt = dirt + step(0.012, -0.012, away) * rng.choice([-0.07, -0.05, 0.08])
        seam = np.maximum(seam, step(0.011, 0.0, np.abs(away)) * 0.16)
    dirt = dirt + splash * 0.62 + drops * (1 - splash)

    # Unter der Traufe staubig, mit Läufern
    below = top - y
    # Der Überstand hält den Regen ab: kurze Läufer nur stellenweise, lange nur neben den Fallrohren an den Ecken.
    leaky = step(0.15, 0.85, line(u, 1.5, 24))
    # Auf einem schmalen Wandversatz träfen sich die Ränder von beiden Ecken: Er sähe rund aus wie eine Säule.
    broad = step(0.8, 2.6, c['length'])
    pipe = np.exp(-(np.minimum(u, c['length'] - u) / 0.32) ** 2) * broad
    dirt = dirt + np.exp(-np.maximum(below, 0) / 0.24) * 0.26 * (0.75 + 0.4 * mid) + streaks(u, below, 20, 0.38) * 0.3 * leaky + streaks(u, below, 25, 1.5) * 0.32 * pipe
    crack = Image.new('L', (u.shape[1], u.shape[0]))
    draw = ImageDraw.Draw(crack)
    scale = 1 / (u[0, 1] - u[0, 0])

    def rift(x, yy, angle, length, strong):
        points = [(x, yy)]
        bend = angle
        for _ in range(int(length / 0.022)):
            bend += rng.normal(0, 0.3) + (angle - bend) * 0.25
            x += math_cos(bend) * 0.022
            yy += math_sin(bend) * 0.022
            points.append((x, yy))
            if rng.random() < 0.02 and length > 0.3:
                rift(x, yy, bend + rng.choice([-0.8, 0.8]), length * 0.3, strong * 0.7)
        for i, (a, b) in enumerate(zip(points, points[1:])):
            fade = strong * (1 - i / len(points)) ** 0.6
            draw.line([(a[0] * scale, (a[1] - c['base'] + 0.05) * scale), (b[0] * scale, (b[1] - c['base'] + 0.05) * scale)], fill=int(255 * fade), width=1)

    math_cos, math_sin = np.cos, np.sin
    for k, hole in enumerate(c['holes']):
        u0, u1, y0, y1 = (hole[q] for q in ('u0', 'u1', 'y0', 'y1'))
        if hole['kind'] not in ('door', 'garage'):
            # Läufer unter der Fensterbank, am stärksten an ihren Enden
            across = step(u0 - 0.09, u0 - 0.03, u) * step(u1 + 0.09, u1 + 0.03, u)
            ends = np.exp(-((u - u0 + 0.045) / 0.05) ** 2) + np.exp(-((u - u1 - 0.045) / 0.05) ** 2)
            deep = y0 - 0.03 - y
            dirt = dirt + (deep > 0) * across * (streaks(u, deep, 30 + k * 7, 0.42) * 0.42 + ends * np.exp(-np.maximum(deep, 0) / 0.75) * 0.4 * (0.75 + 0.4 * mid))
        for x, yy, angle in ((u0, y0, -2.3), (u1, y0, -0.8), (u0, y1, 2.2), (u1, y1, 0.9)):
            if rng.random() < 0.62 and yy > c['base'] + 0.3:
                rift(x, yy, angle + rng.normal(0, 0.25), rng.uniform(0.18, 0.75), rng.uniform(0.2, 0.42))
    for _ in range(int(c['length'] / 2.2)):
        rift(rng.uniform(0.2, c['length'] - 0.2), c['base'] + rng.uniform(0.5, 2.5), rng.uniform(0, 6.28), rng.uniform(0.2, 0.7), rng.uniform(0.12, 0.28))
    crack = gaussian_filter(np.asarray(crack, np.float32) / 255, 0.45) * 1.25
    chip = chips(p, y - c['foot'])
    green = step(0.75, 0.0, h + mid * 0.3 + big * 0.15) * (0.25 + 0.75 * shade) * (0.55 + 0.35 * mid)
    green = green + step(0.35, 1.3, big + mid * 0.4) * 0.16 * shade
    corner = np.exp(-np.minimum(u, c['length'] - u) / 0.25)
    dirt = (dirt + corner * 0.07 * broad) * c['wear'] * (0.6 + 0.4 * broad)
    return dirt, green, np.where(chip > 0.3, 0.6 + 0.4 * chip, np.minimum(np.maximum(crack, seam), 0.45))


def roof(c, u, v):
    at = np.array(c['origin']) + (u + c['u0'] - c['ou'])[..., None] * np.array(c['e']) + (v + c['v0'] - c['ov'])[..., None] * np.array(c['s'])
    row = (v + c['v0'] + 0.05) / TILE_V
    in_row = row - np.floor(row)
    big, mid, fine = fbm(at, 2.2, 4, 40), fbm(at, 0.45, 4, 41), fbm(at, 0.06, 3, 42)
    shade = float(step(0.5, -0.4, np.array(c['n']) @ SUN))
    # Wasser läuft in den Mulden und hält sich an der Unterkante des nächsten Ziegels.
    f = ((u + c['u0']) / 0.3) % 1
    trough = np.clip(np.abs(((f * 2 + 0.5) % 1) - 0.5) * 2, 0, 1)
    joint = step(0.55, 0.9, in_row) + step(0.09, 0.0, in_row) * 0.8
    # Einzelne Polster, an der Traufe dichter, nach oben verstreut
    low = np.exp(-np.maximum(v, 0) / (0.75 + 0.4 * line(u, 1.3, 44)))
    tufts = fbm(at + (fbm(at, 0.12, 2, 45) * 0.03)[..., None], 0.19, 3, 46)
    moss = step(0.84, 1.16, low * 0.5 + mid * 0.3 + big * 0.24 + tufts * 0.42 + trough * 0.16 + joint * 0.08 + fine * 0.12 + shade * 0.1)
    lichen = step(0.98, 1.3, fbm(at, 0.045, 2, 43) + mid * 0.4 + 0.12)
    dirt = 0.17 + big * 0.14 + mid * 0.08 + trough * 0.12 + step(0.25, 0, in_row) * 0.06
    # Kontaktschatten unter der Nase der nächsten Reihe und in der Mulde: hält die Ziegelreihen auch aus 25 m lesbar.
    dirt = dirt + step(0.72, 0.94, in_row) * 0.65 + step(0.6, 1, trough) * 0.16
    dirt = dirt + streaks(u, np.maximum(v.max() - v, 0), 50, 1.6) * 0.22
    return dirt, moss, lichen


def gate(c, u, v):
    p = np.stack([u, v, np.full_like(u, 7.7)], -1)
    big, mid, fine = fbm(p, 1.3, 4, 60), fbm(p, 0.25, 4, 61), fbm(p, 0.04, 3, 62)
    groove = (v % c['rib']) / c['rib']
    seam = (v % c['section'])
    dirt = 0.12 + big * 0.08 + mid * 0.05 + step(0.6, 0.05, v + big * 0.12 + mid * 0.07) * 0.62 + step(0.22, 0.02, groove) * 0.22
    dirt = dirt + step(0.025, 0.0, np.minimum(seam, c['section'] - seam)) * 0.25 + streaks(u, 2.3 - v, 63, 1.5) * 0.2
    rust = step(0.9, 1.35, step(0.14, 0.0, v) * 0.8 + mid * 0.4 + fine * 0.3)
    for x, y, r, deep in c['dents']:
        away = np.hypot(u - x, (v - y) / 0.8)
        hurt = min(deep / 0.02, 1)
        rust = np.maximum(rust, step(0.5, 1.0, (away < r * 0.6) * hurt * 0.4 + fine * 0.42 + mid * 0.2))
        rust = np.maximum(rust, streaks(u, y - v, int(x * 100), 0.35) * step(r * 0.5, r * 0.1, np.abs(u - x)) * hurt * 0.55)
    for x in np.arange(0.3, c['w'], 0.62):
        for k in range(1, 5):
            y = 0.02 + k * c['section']
            spot = np.hypot(u - x - 0.013 * k, v - y)
            hard = rng.uniform(0, 1) ** 2
            rust = np.maximum(rust, step(0.014, 0.004, spot) * hard)
            rust = np.maximum(rust, np.exp(-((u - x - 0.013 * k) / 0.011) ** 2) * np.exp(-np.maximum(y - v, 0) / 0.16) * (v < y) * hard * 0.6)
    return dirt, step(0.3, 0, v) * 0.25 * (0.6 + 0.5 * mid), rust


MAKERS = {}


def draw(job):
    global rng
    number, c, density = job
    rng = np.random.default_rng(19 + number)
    k = c['scale'] * density
    w, h = [int(np.ceil(c[q] * k)) + 2 * PAD for q in 'wh']
    u, v = np.meshgrid((np.arange(w) + 0.5 - PAD) / k, (np.arange(h) + 0.5 - PAD) / k)
    mask = np.clip(np.stack(MAKERS[c['kind']](c, u, v), -1), 0, 1).astype(np.float32)
    return c['x'] - PAD, c['y'] - PAD, mask.transpose(1, 0, 2) if c['turn'] else mask


def reveal(c, u, v):
    p = np.stack([u, v, np.full_like(u, c['x'] * 0.01)], -1)
    mid = fbm(p, 0.3, 4, 80)
    return 0.2 + mid * 0.09 + v * 0.8, np.zeros_like(u), np.zeros_like(u)


def parts(size, triangles):
    """Kleinteile: Lage und Richtung je Bildpunkt aus den Dreiecken."""
    spot = np.zeros((size, size, 3), np.float32)
    up = np.zeros((size, size), np.float32)
    hit = np.zeros((size, size), bool)
    pixel = triangles[:, :, 3:5] * size - 0.5
    normal = np.cross(triangles[:, 1, :3] - triangles[:, 0, :3], triangles[:, 2, :3] - triangles[:, 0, :3])
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-9)
    for q, t, n in zip(pixel, triangles[:, :, :3], normal):
        x0, y0 = np.floor(q.min(0)).astype(int)
        x1, y1 = np.ceil(q.max(0)).astype(int) + 1
        gx, gy = np.meshgrid(np.arange(max(x0, 0), min(x1, size)), np.arange(max(y0, 0), min(y1, size)))
        (ax, ay), (bx, by), (cx, cy) = q
        det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
        if abs(det) < 1e-9 or gx.size == 0:
            continue
        b = ((gx - ax) * (cy - ay) - (cx - ax) * (gy - ay)) / det
        g = ((bx - ax) * (gy - ay) - (gx - ax) * (by - ay)) / det
        slack = 0.7 / max(np.ptp(q[:, 0]), np.ptp(q[:, 1]), 1)
        ok = (b > -slack) & (g > -slack) & (b + g < 1 + slack)
        yy, xx = gy[ok], gx[ok]
        spot[yy, xx] = t[0] + b[ok][:, None] * (t[1] - t[0]) + g[ok][:, None] * (t[2] - t[0])
        up[yy, xx] = n[2]
        hit[yy, xx] = True
    mask = np.zeros((size, size, 3), np.float32)
    p = spot[hit]
    mid, fine = fbm(p, 0.35, 4, 90), fbm(p, 0.05, 3, 91)
    height = p[:, 2] - 0.7
    dirt = 0.24 + mid * 0.13 + fine * 0.06 + np.maximum(up[hit], 0) * 0.1 + step(0.4, 0, height) * 0.3
    # Unterseiten liegen ohnehin im Dunkeln und werden kaum nass.
    dirt = dirt * (1 - 0.8 * step(-0.3, -0.8, up[hit]))
    moss = step(1.0, 1.6, np.maximum(up[hit], 0) * 0.6 + mid * 0.6 + fine * 0.2)
    mask[hit] = np.stack([dirt, moss, np.zeros_like(dirt)], -1)
    return mask, hit


def main():
    work, target = sys.argv[1:3]
    data = json.load(open(f'{work}/charts.json'))
    size, density = data['atlas'], data['density']
    MAKERS.update(wall=wall, roof=roof, gate=gate, reveal=reveal)
    jobs = [(i, c, density) for i, c in enumerate(data['charts']) if c['kind'] != 'parts']
    jobs.sort(key=lambda j: -j[1]['w'] * j[1]['h'] * j[1]['scale'] ** 2)
    with ProcessPoolExecutor(mp_context=get_context('fork')) as pool:
        small = pool.submit(parts, size, np.load(f'{work}/parts.npy'))
        drawn = list(pool.map(draw, jobs))
        atlas, done = small.result()
    for x, y, mask in drawn:
        atlas[y:y + mask.shape[0], x:x + mask.shape[1]] = mask
        done[y:y + mask.shape[0], x:x + mask.shape[1]] = True
    # Leere Stellen füllen, damit die Verkleinerungsstufen keine fremden Ränder ziehen
    near = distance_transform_edt(~done, return_distances=False, return_indices=True)
    atlas = atlas[near[0], near[1]]
    # glTF zählt v von oben, Blender von unten.
    image = Image.fromarray((np.clip(atlas, 0, 1)[::-1] * 255 + 0.5).astype(np.uint8))
    image.save(target, quality=88, method=4)
    image.save(f'{work}/mask.png', compress_level=1)
    print(f'{target}: {os.path.getsize(target) // 1024} KB, {done.mean():.0%} belegt')


main()
