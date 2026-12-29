"""Erzeugt die Texturebenen der Häuser: public/houses/albedo.webp und surface.webp.

Aufruf: python tools/houses/textures.py <Quellordner>
Der Quellordner enthält die 2k-JPGs von Poly Haven (CC0), siehe SOURCES. Fehlende Dateien
werden geladen. Dachziegel, Trapezblech, Solarmodul und Putz entstehen aus Höhenfeldern.

albedo:  Farbe, je Ebene auf ein mittleres Grau gebracht, damit der Farbton vom Haus kommt.
surface: Normale x und y (rot, grün), Rauheit (blau).
Die Ebenen liegen zeilenweise in zwei Spalten, Reihenfolge wie LAYERS in src/houses/layers.ts.
"""
import json
import math
import os
import sys
import urllib.request

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

# Kante einer Ebene. Breiten in Bildpunkten sind für 1024 gedacht, K rechnet sie um.
N = 2048
K = N // 1024
COLUMNS = 2
# Risse und Läufer sind groß und weich, ihnen reicht die halbe Auflösung.
WEAR = 1024
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'houses')
SOURCES = ['brown_planks_03', 'concrete_wall_008', 'plastered_wall_04', 'brick_wall_001', 'white_plaster_02']
AGENT = {'User-Agent': 'texture-fetch'}
rng = np.random.default_rng(19)


def fetch(src: str, name: str) -> None:
    listing = None
    for key, suffix in (('Diffuse', 'diff'), ('nor_gl', 'nor'), ('Rough', 'rough')):
        path = f'{src}/{name}_{suffix}_2k.jpg'
        if os.path.exists(path):
            continue
        if listing is None:
            request = urllib.request.Request(f'https://api.polyhaven.com/files/{name}', headers=AGENT)
            listing = json.loads(urllib.request.urlopen(request, timeout=60).read())
        request = urllib.request.Request(listing[key]['2k']['jpg']['url'], headers=AGENT)
        with open(path, 'wb') as f:
            f.write(urllib.request.urlopen(request, timeout=60).read())


def noise(sigma: float) -> np.ndarray:
    """Kachelbares Rauschen, Mittel 0, Streuung 1."""
    n = nd.gaussian_filter(rng.standard_normal((N, N)), sigma * K, mode='wrap')
    return (n - n.mean()) / n.std()


def fibres(sigma_v: float, sigma_u: float) -> np.ndarray:
    """In eine Richtung gezogenes Rauschen, Stärke unabhängig von der Auflösung."""
    return nd.gaussian_filter(rng.standard_normal((N, N)), (sigma_v * K, sigma_u * K), mode='wrap') * K


def fbm(base: float, octaves: int) -> np.ndarray:
    total = sum(noise(base / 2**i) * 0.55**i for i in range(octaves))
    return total / total.std()


def normals(height_m: np.ndarray, size_u: float, size_v: float, strength=1.0) -> np.ndarray:
    """Normale aus einem Höhenfeld in Metern. Zeile 0 ist oben, v zeigt nach oben."""
    du = (np.roll(height_m, -1, 1) - np.roll(height_m, 1, 1)) / (2 * size_u / N)
    dv = -(np.roll(height_m, -1, 0) - np.roll(height_m, 1, 0)) / (2 * size_v / N)
    n = np.dstack([-du * strength, -dv * strength, np.ones_like(du)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return n[..., :2] * 0.5 + 0.5


def cavity(height_m: np.ndarray, sigma: float, depth: float) -> np.ndarray:
    """Dunkel, wo die Umgebung höher liegt."""
    d = nd.gaussian_filter(height_m, sigma * K, mode='wrap') - height_m
    return np.clip(1 - np.maximum(d, 0) / depth, 0, 1)


def grey(value: np.ndarray, mean=0.72) -> np.ndarray:
    value = np.clip(value, 0.02, 4)
    return np.repeat((value * mean / value.mean())[..., None], 3, 2).clip(0, 1)


def load(src: str, name: str, suffix: str) -> np.ndarray:
    return np.asarray(Image.open(f'{src}/{name}_{suffix}_2k.jpg').convert('RGB').resize((N, N), Image.LANCZOS)) / 255


def photo(src: str, name: str, mean=0.66, saturation=0.6, flatten=60.0, contrast=1.0,
          rough=(0.0, 1.0), own_colour=False):
    rgb = load(src, name, 'diff')
    if flatten:
        low = nd.gaussian_filter(rgb, (flatten * K, flatten * K, 0), mode='wrap')
        rgb = rgb / low * low.mean((0, 1))
    rgb = rgb / (rgb.mean() if own_colour else rgb.mean((0, 1)))
    lum = rgb.mean(2, keepdims=True)
    rgb = lum + (rgb - lum) * saturation
    rgb = np.clip((1 + (rgb - 1) * contrast) * mean, 0, 1)
    r = load(src, name, 'rough')[..., 0]
    return rgb, load(src, name, 'nor')[..., :2], np.clip(rough[0] + rough[1] * r, 0, 1)


def plain():
    n = fbm(24, 5)
    return grey(1 + n * 0.012), np.full((N, N, 2), 0.5), np.clip(0.5 + n * 0.03, 0, 1)


def furrows(count: int) -> np.ndarray:
    """Rillen, die das gröbste Korn beim Abreiben zieht: 3 bis 5 mm breit, 1 bis 5 cm lang, kreuz und quer. 0 bis 1."""
    own = np.random.default_rng(23)
    k = 2
    sheet = Image.new('L', (N * k, N * k))
    draw = ImageDraw.Draw(sheet)
    for _ in range(count):
        x, y = own.random(2) * N * k
        angle, bend = own.normal(np.pi / 2, 0.75), own.normal(0, 0.035)
        steps = int(own.gamma(3.0, 3.2)) + 4
        path = [(x, y)]
        for _ in range(steps):
            angle += bend
            x, y = x + np.cos(angle) * 5 * K, y + np.sin(angle) * 5 * K
            path.append((x, y))
        wide, deep = int(own.integers(4, 9)), int(own.integers(110, 255))
        for ox in (-N * k, 0, N * k):
            for oy in (-N * k, 0, N * k):
                draw.line([(px + ox, py + oy) for px, py in path], fill=deep, width=wide * K)
    drawn = np.asarray(sheet, float).reshape(N, k, N, k).mean((1, 3)) / 255
    return nd.gaussian_filter(drawn, 0.7 * K, mode='wrap')


def render_coarse():
    """Münchner Rauputz: dichte Körner von 2 bis 4 mm mit Rillen, 1,2 m Kante."""
    grains = np.zeros((N, N))
    for sigma, weight in ((0.75, 0.35), (1.3, 0.8), (2.2, 1.0), (4.0, 0.7)):
        grains += np.maximum(noise(sigma), -0.6) * weight
    swirl = noise(18)
    cut = furrows(2600)
    h = grains * 0.00055 + swirl * 0.0004 - cut * 0.0013
    albedo = grey((1 + swirl * 0.006 + fbm(90, 4) * 0.01) * (0.78 + 0.22 * cavity(h, 4, 0.0022)) * (1 - 0.2 * cut))
    return albedo, normals(h, 1.2, 1.2), np.clip(0.93 + swirl * 0.01, 0, 1)


def render_fine():
    """Reibeputz mit kurzen waagrechten und senkrechten Riefen."""
    base = noise(1.1) * 0.6 + noise(2.0)
    scratch = np.minimum(fibres(1.1, 14) * 9, 0.6)
    scratch += np.minimum(fibres(14, 1.1) * 9, 0.6)
    # Aus einigen Metern sieht man nicht das Korn, sondern die Unebenheit vom Abreiben.
    lumps = nd.gaussian_filter(np.random.default_rng(29).standard_normal((N, N)), 4.5 * K, mode='wrap')
    lumps /= lumps.std()
    h = base * 0.00022 + scratch * 0.0005 + lumps * 0.00042
    albedo = grey((1 + fbm(110, 5) * 0.02) * (0.8 + 0.2 * cavity(h, 3, 0.0012)) * (1 + lumps * 0.045))
    return albedo, normals(h, 1.2, 1.2), np.full((N, N), 0.9)


def render_old(src: str):
    """Alter Kratzputz mit Flecken und feinen Rissen."""
    rgb, _, rough = photo(src, 'white_plaster_02', mean=0.68, saturation=0.35, flatten=0, contrast=0.9)
    ridges = np.abs(fbm(46, 5))
    cracks = np.clip(1 - ridges / 0.018, 0, 1) * (noise(120) > 0.5)
    cracks = nd.gaussian_filter(cracks, 0.6 * K, mode='wrap')
    h = noise(1.6) * 0.0003 + noise(3.4) * 0.0004 + noise(30) * 0.001 - cracks * 0.0012
    return rgb * (1 - cracks[..., None] * 0.45), normals(h, 1.8, 1.8), np.clip(rough + 0.1, 0, 0.97)


def coords(cols: int, rows: int):
    """u und v in Ziegeln; v läuft die Dachschräge hinauf."""
    x = (np.arange(N) + 0.5) / N * cols
    y = (1 - (np.arange(N) + 0.5) / N) * rows
    return np.meshgrid(x, y)


def pores():
    """Gebrannter Ton aus der Nähe: feine Sandkörner und dunkle Poren, Mittel etwa 1."""
    return 1 + noise(0.5) * 0.035 - np.clip(noise(0.9) - 2.1, 0, 1) * 0.3


def per_tile(iu, iv, cols, rows, spread):
    table = rng.standard_normal((rows, cols)) * spread
    return table[np.mod(iv, rows).astype(int), np.mod(iu, cols).astype(int)]


def pantile(profile: str):
    """8 x 8 Falzziegel, 2,4 x 2,72 m. pan: Frankfurter Pfanne, wave: Doppelwelle."""
    cols = rows = 8
    u, v = coords(cols, rows)
    # Kein Ziegel liegt genau in der Flucht: Jeder sitzt einige Millimeter höher oder tiefer, ganze Reihen verlaufen leicht.
    v = v + per_tile(np.floor(u), np.floor(v), cols, rows, 0.016) + 0.014 * np.sin(2 * np.pi * u / cols + np.floor(v) * 2.4)
    iu, iv = np.floor(u), np.floor(v)
    fu, fv = u - iu, v - iv
    if profile == 'pan':
        # Zwei runde Wülste je Ziegel, dazwischen flache Mulden.
        d = np.abs(((fu * 2 + 0.5) % 1) - 0.5) * 2
        wave = np.where(d < 0.62, np.sqrt(np.clip(1 - (d / 0.62) ** 2, 0, 1)), 0) * 0.026
    else:
        wave = (0.5 + 0.5 * np.cos(fu * 4 * np.pi)) ** 1.15 * 0.034
    lap = (1 - fv) * 0.024
    edge = np.clip(fv / 0.045, 0, 1)
    h = wave + lap * np.sqrt(edge) + per_tile(iu, iv, cols, rows, 0.0012) + fu * per_tile(iu, iv, cols, rows, 0.0022)
    joint = np.clip(1 - np.minimum(fu, 1 - fu) / 0.012, 0, 1)
    h = nd.gaussian_filter(h - joint * 0.004, 0.6 * K, mode='wrap') + noise(1.2) * 0.00012 + noise(0.6) * 0.00005
    grime = fbm(14, 5)
    shadow = np.clip((fv - 0.86) / 0.14, 0, 1) ** 1.5
    tone = 1 + per_tile(iu, iv, cols, rows, 0.055) + grime * 0.045
    # Breiter Kontaktschatten unter der Reihe darüber und in den Mulden: Er trägt das Relief, wo die Normalen in der Ferne schon weggemittelt sind.
    # Von Ziegel zu Ziegel verschieden stark, sonst liest sich das Dach als Lineatur.
    gap = np.clip(1 + per_tile(iu, iv, cols, rows, 0.3), 0.35, 1.6)
    tone *= (1 - shadow * 0.5 * gap) * (1 - squash(fv, 0.7, 0.96) * 0.36 * gap) * (0.74 + 0.26 * squash(wave / wave.max(), 0, 0.55))
    tone *= 0.55 + 0.45 * cavity(h, 9, 0.028)
    tone *= (1 - joint * 0.35) * pores()
    rgb = grey(tone, 0.62)
    warm = per_tile(iu, iv, cols, rows, 0.022)[..., None]
    rgb = np.clip(rgb * np.dstack([1 + warm, np.ones_like(warm), 1 - warm]), 0, 1)
    return rgb, normals(h, 2.4, 2.72, 0.9), np.clip(0.74 + grime * 0.05 + shadow * 0.1, 0, 1)


def beaver():
    """Biberschwanz in Doppeldeckung, 14 x 14 Ziegel auf 2,52 x 2,24 m."""
    cols = rows = 14
    u, v = coords(cols, rows)
    iv = np.floor(v)
    fv = v - iv
    us = u + (iv % 2) * 0.5
    iu = np.floor(us)
    fu = us - iu
    round_edge = 0.34 * (np.abs(fu - 0.5) * 2) ** 2.4
    below = fv < round_edge
    row = np.where(below, iv - 1, iv)
    us2 = u + (row % 2) * 0.5
    iu = np.floor(us2)
    fu = us2 - iu
    along = np.where(below, fv + 1, fv) - 0.34 * (np.abs(fu - 0.5) * 2) ** 2.4 * (~below)
    joint = np.clip(1 - np.minimum(fu, 1 - fu) / 0.02, 0, 1)
    h = (1 - np.clip(along, 0, 1.4) / 1.4) * 0.018 + per_tile(iu, row, cols, rows, 0.0011) - joint * 0.004
    h = nd.gaussian_filter(h, 0.6 * K, mode='wrap') + noise(1.3) * 0.00015 + noise(0.6) * 0.00005
    grime = fbm(12, 5)
    under = 1 - squash(along, 0.62, 0.98) * 0.45
    tone = under * (1 + per_tile(iu, row, cols, rows, 0.08) + grime * 0.07) * (0.5 + 0.5 * cavity(h, 6, 0.011)) * (1 - joint * 0.4) * pores()
    return grey(tone, 0.6), normals(h, 2.52, 2.24, 0.9), np.clip(0.8 + grime * 0.04, 0, 1)


def grain():
    """Gehobeltes Holz ohne Fugen, Maserung läuft in v."""
    warp = fibres(120, 26)
    warp /= warp.std()
    x, _ = np.meshgrid(np.arange(N) / N, np.arange(N) / N)
    rings = 0.5 + 0.5 * np.sin(2 * np.pi * (x * 24 + warp * 0.8))
    fibre = fibres(46, 0.8)
    fibre /= fibre.std()
    check = np.clip((fibres(70, 1.0) / 0.0335 - 2.5) / 1.2, 0, 1)
    tone = 1 + (rings ** 3 - 0.3) * -0.07 + fibre * 0.07 - check * 0.3
    h = -rings ** 3 * 0.0003 + fibre * 0.00012 - check * 0.001
    return grey(tone, 0.6), normals(h, 1.0, 1.0), np.clip(0.68 + fibre * 0.03 + check * 0.1, 0, 1)


def trapezoid():
    """Trapezblech, 10 Rippen auf 2 m."""
    u, _ = coords(10, 1)
    f = np.abs((u % 1) - 0.5) * 2
    h = np.clip((f - 0.38) / 0.2, 0, 1) * 0.035
    h = nd.gaussian_filter(h, (0, 1.6 * K), mode='wrap')
    streak = fibres(90, 2.4)
    streak /= streak.std()
    tone = (1 + streak * 0.03 + fbm(60, 4) * 0.03) * (0.8 + 0.2 * cavity(h, 14, 0.03))
    return grey(tone, 0.7), normals(h, 2, 2, 0.8), np.clip(0.48 + streak * 0.03 + fbm(20, 4) * 0.04, 0, 1)


def felt():
    """Bitumenbahn mit Schieferkorn, 1 m breit, 2 x 2 m."""
    u, v = coords(2, 2)
    lap = np.clip(1 - np.abs((u % 1) - 0.02) / 0.012, 0, 1)
    grain = noise(1.0)
    stains = fbm(100, 5)
    h = grain * 0.0004 + ((u % 1) < 0.1) * 0.003
    tone = 1 + grain * 0.13 + stains * 0.09 - lap * 0.4
    return grey(tone, 0.6), normals(h, 2, 2, 0.8), np.clip(0.93 + stains * 0.02, 0, 1)


def solar():
    """Ein Modul: 6 x 10 Halbzellenpaare mit Leiterbahnen, füllt die ganze Ebene."""
    u, v = coords(6, 10)
    fu, fv = u % 1, v % 1
    gap = (np.minimum(fu, 1 - fu) < 0.02) | (np.minimum(fv, 1 - fv) < 0.03)
    half = np.abs(fv - 0.5) < 0.008
    bus = (np.abs((fu * 5) % 1 - 0.5) < 0.028)
    rgb = np.empty((N, N, 3))
    rgb[:] = (0.18, 0.2, 0.27)
    rgb *= (1 + per_tile(np.floor(u), np.floor(v), 6, 10, 0.09))[..., None]
    rgb[bus] = (0.46, 0.48, 0.52)
    rgb[gap | half] = (0.95, 0.96, 0.97)
    # Solarglas ist geprägt und spiegelt den Himmel weich.
    return np.clip(rgb, 0, 1), np.full((N, N, 2), 0.5), np.full((N, N), 0.3)


def squash(a: np.ndarray, lo: float, hi: float) -> np.ndarray:
    return np.clip((a - lo) / (hi - lo), 0, 1)


def wear() -> list[np.ndarray]:
    """Alterung für alle Flächen, zwei Ebenen mit je drei Masken, siehe material.ts."""
    global N, K, rng
    N, K, rng = WEAR, 1, np.random.default_rng(31)
    clouds = np.clip(0.5 + fbm(170, 6) * 0.17, 0, 1)
    # Läufer: schmal, unterschiedlich breit und lang, nach unten auslaufend
    drips = np.zeros((N, N))
    for _ in range(420):
        x, y = rng.integers(0, N, 2)
        long = int(rng.gamma(2.2, 90)) + 40
        width = rng.gamma(2.0, 2.2) + 1.2
        rows = np.arange(min(long, N))
        t = rows / long
        centre = x + np.cumsum(rng.standard_normal(rows.size)) * 0.12
        fall = np.minimum(t * 14, 1) * (1 - t) ** 0.8 * rng.uniform(0.25, 1)
        for d in range(-14, 15):
            k = np.exp(-0.5 * (d / width) ** 2) * fall
            np.maximum.at(drips, ((y + rows) % N, (np.round(centre).astype(int) + d) % N), k)
    drips = nd.gaussian_filter(drips, (3, 0.7), mode='wrap') * np.clip(0.75 + fbm(40, 4) * 0.35, 0, 1.3)
    speckle = np.clip(0.5 + fbm(26, 5) * 0.2, 0, 1)

    # Risse: Zellgrenzen, verbogen, an vielen Stellen unterbrochen
    points = rng.random((26, 2)) * N
    grid = np.stack(np.meshgrid(np.arange(N), np.arange(N)), -1).astype(float)
    grid[..., 0] += fbm(60, 5) * 26
    grid[..., 1] += fbm(60, 5) * 26
    tiled = np.concatenate([points + (i * N, k * N) for i in (-1, 0, 1) for k in (-1, 0, 1)])
    from scipy.spatial import cKDTree
    d, _ = cKDTree(tiled).query(grid.reshape(-1, 2), k=2)
    edge = (d[:, 1] - d[:, 0]).reshape(N, N)
    cracks = np.exp(-((edge / 2.6) ** 2)) * squash(fbm(80, 4), -0.5, 0.6)
    moss = squash(fbm(46, 6), 0.0, 1.5) * squash(noise(2.2), -1.6, 0.8)
    ragged = nd.gaussian_filter(np.random.default_rng(7).standard_normal((N, N)), 1.6, mode='wrap')
    ragged /= ragged.std()
    lichen = np.zeros((N, N))
    yy, xx = np.mgrid[-24:25, -24:25]
    for _ in range(520):
        x, y = rng.integers(0, N, 2)
        r = min(rng.gamma(2.0, 2.6) + 1.5, 22)
        a = np.arctan2(yy, xx)
        # Krustenflechten: rundlich mit krausem Rand, zur Mitte hin älter und lückig
        turn = rng.random() * 6, rng.random() * 6
        shape = r * (1 + 0.1 * np.sin(a * 2 + turn[0]) + 0.05 * np.sin(a * 3 + turn[1])) + ragged[(yy + y) % N, (xx + x) % N] * 1.7
        away = np.hypot(xx, yy)
        blob = squash(shape - away, -0.6, 1.2) * (0.55 + 0.45 * squash(away / r, 0.2, 0.75)) * rng.uniform(0.35, 1)
        np.maximum.at(lichen, ((yy + y) % N, (xx + x) % N), blob)
    lichen *= squash(fbm(8, 3), -1.4, 0.4)
    return [np.dstack([clouds, drips.clip(0, 1), speckle]), np.dstack([cracks, moss, lichen])]


def main(src: str) -> None:
    os.makedirs(src, exist_ok=True)
    for name in SOURCES:
        fetch(src, name)
    layers = [
        ('plain', plain()),
        ('renderCoarse', render_coarse()),
        ('renderFine', render_fine()),
        ('renderOld', render_old(src)),
        ('pantile', pantile('pan')),
        ('waveTile', pantile('wave')),
        ('beaver', beaver()),
        ('boards', photo(src, 'brown_planks_03', mean=0.5, saturation=0.35, contrast=1.1, rough=(0.35, 0.7))),
        ('timber', grain()),
        ('trapezoid', trapezoid()),
        ('brick', photo(src, 'brick_wall_001', mean=0.45, saturation=0.9, contrast=0.85, own_colour=True)),
        ('concrete', photo(src, 'concrete_wall_008', mean=0.66, saturation=0.2, flatten=0, contrast=1.3)),
        ('felt', felt()),
        ('solar', solar()),
    ]
    os.makedirs(OUT, exist_ok=True)
    # Gleiche mittlere Helligkeit (linear 0,35): Der Shader teilt sie wieder heraus.
    def level(a):
        linear = a ** 2.2
        for _ in range(4):
            linear = np.clip(linear * 0.35 / linear.mean(), 0, 1)
        return linear ** (1 / 2.2)
    def sheet(tiles):
        rows = [np.concatenate(tiles[i:i + COLUMNS], 1) for i in range(0, len(tiles), COLUMNS)]
        return Image.fromarray((np.concatenate(rows) * 255 + 0.5).astype(np.uint8))
    assert len(layers) % COLUMNS == 0 and math.ceil(len(layers) / COLUMNS) * N <= 16383, 'WebP fasst höchstens 16383 Bildpunkte je Kante'
    # Die Module bleiben, wie sie sind: Auf Mittelwert gebracht, verschwänden die hellen Fugen zwischen den Zellen.
    sheet([a if name == 'solar' else level(a) for name, (a, _, _) in layers]).save(f'{OUT}/albedo.webp', quality=88, method=6)
    # Normalen vertragen keine Farbunterabtastung, deshalb JPEG 4:4:4.
    sheet([np.dstack([n, r]) for _, (_, n, r) in layers]).save(f'{OUT}/surface.jpg', quality=88, subsampling=0, optimize=True)
    Image.fromarray((np.concatenate(wear()) * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/wear.webp', quality=90, method=6)
    print([name for name, _ in layers])


if __name__ == '__main__':
    main(sys.argv[1])
