"""Texturebenen der Ausstattung: Farbe, Normale mit Rauheit, Deckung.

Kachelnde Ebenen sind auf mittlere Helligkeit 0,5 (linear) normiert. Das Spiel rechnet
Eckenfarbe × Textur × 2, die Farbe eines Teils bestimmt also das Modell.
"""
import math
import os
import random
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from polyhaven import COVERED, get
from street import SIGN_SLOTS

S = 512
SCAN = 1024  # Kante der Ebenen für die Poly-Haven-Modelle
TILED = {  # Ebene: (Poly-Haven-Textur, Farbigkeit, um 90° drehen, Stärke der Normale)
    1: ('rough_wood', 0.35, True, 1.0), 2: ('oak_veneer_01', 0.6, True, 0.6), 4: ('concrete_wall_006', 0.35, False, 1.0),
    6: ('red_brick_03', 1.0, False, 1.0), 7: ('rough_linen', 0.0, False, 1.0), 8: ('bark_brown_02', 0.5, True, 1.0),
    9: ('rock_wall_10', 0.25, False, 1.0), 10: ('rust_coarse_01', 0.9, False, 1.0), 11: ('concrete_block_wall', 0.3, False, 1.0),
}
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'


def to_linear(a):
    a = np.asarray(a, float) / 255
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def to_srgb(a):
    a = np.clip(a, 0, 1)
    return (np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055) * 255).round().astype(np.uint8)


def noise(size, octaves, seed, falloff=0.55):
    """Kachelndes Rauschen, Mittel 0, Streuung 1."""
    rng = np.random.default_rng(seed)
    out = np.zeros((size, size))
    for o, amp in octaves:
        g = rng.standard_normal((o, o))
        x = np.arange(size) * o / size
        i = x.astype(int)
        f = x - i
        f = f * f * (3 - 2 * f)
        j = (i + 1) % o
        a = g[np.ix_(i, i)] * (1 - f) + g[np.ix_(i, j)] * f
        b = g[np.ix_(j, i)] * (1 - f) + g[np.ix_(j, j)] * f
        out += amp * (a * (1 - f[:, None]) + b * f[:, None])
    return (out - out.mean()) / out.std()


def normal_from_height(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.stack([-dx, dy, np.ones_like(h)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


def box_blur(a, r):
    for axis in (0, 1):
        a = sum(np.roll(a, k, axis) for k in range(-r, r + 1)) / (2 * r + 1)
    return a


def pack_normal(n, rough):
    rough = np.broadcast_to(rough, n.shape[:2])
    return np.stack([(n[..., 0] * 0.5 + 0.5) * 255, (n[..., 1] * 0.5 + 0.5) * 255, np.clip(rough, 0, 1) * 255], -1).round().astype(np.uint8)


FLAT = np.dstack([np.zeros((S, S)), np.zeros((S, S)), np.ones((S, S))])


def tiled(cache, name, chroma, turn, strength):
    import json
    images = []
    for key, short in (('Diffuse', 'd'), ('nor_gl', 'n'), ('Rough', 'r')):
        path = f'{cache}/{name}_{short}.jpg'
        if not os.path.exists(path):
            files = json.loads(get(f'https://api.polyhaven.com/files/{name}'))
            os.makedirs(cache, exist_ok=True)
            with open(path, 'wb') as f:
                f.write(get(files[key]['1k']['jpg']['url']))
        images.append(Image.open(path).convert('RGB').resize((S, S), Image.LANCZOS))
    d, n, r = images
    c = to_linear(d)
    n = np.asarray(n, float) / 127.5 - 1
    r = np.asarray(r, float)[..., 0] / 255
    if turn:
        c, r = np.rot90(c), np.rot90(r)
        n = np.rot90(n)
        n = np.stack([-n[..., 1], n[..., 0], n[..., 2]], -1)
    luma = c @ [0.2126, 0.7152, 0.0722]
    c = luma[..., None] * (1 - chroma) + c * chroma
    c = c / c.mean((0, 1)) if chroma < 1 else c / c.mean((0, 1)).mean()
    c = c * 0.5 if chroma < 1 else c * 0.18  # Ziegel bringen ihre Farbe selbst mit
    n[..., :2] *= strength
    # Rauheit relativ: 0,5 lässt den Wert des Modells unverändert
    return to_srgb(c), pack_normal(n / np.linalg.norm(n, axis=-1, keepdims=True), 0.5 + (r - r.mean()) * 0.8)


def paint(size, draw, scale=4, bg=(0, 0, 0, 0)):
    im = Image.new('RGBA', (size * scale, size * scale), bg)
    draw(ImageDraw.Draw(im), size * scale)
    return im.resize((size, size), Image.LANCZOS)


# Verkehrszeichen ------------------------------------------------------------------
RED, BLUE, YELLOW, WHITE, BLACK = (193, 18, 28), (0, 82, 148), (250, 200, 0), (247, 247, 243), (18, 18, 18)


def text(d, xy, s, size, fill=BLACK, anchor='mm'):
    d.text(xy, s, font=ImageFont.truetype(FONT, int(size)), fill=fill, anchor=anchor)


def person(d, x, y, h, fill, step=1):
    """Einfache Figur, Füße bei (x, y)."""
    r = h * 0.11
    d.ellipse([x - r, y - h, x + r, y - h + 2 * r], fill=fill)
    w = int(h * 0.13)
    d.line([x, y - h * 0.74, x, y - h * 0.42], fill=fill, width=int(w * 1.4))
    d.line([x, y - h * 0.45, x - step * h * 0.2, y], fill=fill, width=w)
    d.line([x, y - h * 0.45, x + step * h * 0.2, y - h * 0.02], fill=fill, width=w)
    d.line([x, y - h * 0.7, x + step * h * 0.24, y - h * 0.46], fill=fill, width=int(w * 0.8))
    d.line([x, y - h * 0.7, x - step * h * 0.22, y - h * 0.44], fill=fill, width=int(w * 0.8))


def draw_sign(name, d, s):
    c = s / 2
    def disc(r, fill):
        d.ellipse([c - r * s, c - r * s, c + r * s, c + r * s], fill=fill)
    def tri(k, fill, up):
        f = 1 if up else -1
        d.polygon([(c, c - f * 0.433 * s * k * 1.02 + f * 0.0 * s), (c + 0.5 * s * k, c + f * 0.433 * s * k), (c - 0.5 * s * k, c + f * 0.433 * s * k)], fill=fill)
    d.rectangle([0, 0, s, s], fill=WHITE)
    if name == 'zone30':
        d.rectangle([s * .02, s * .02, s * .98, s * .98], outline=(150, 150, 150), width=int(s * .008))
        d.ellipse([s * .19, s * .06, s * .81, s * .68], fill=RED)
        d.ellipse([s * .27, s * .14, s * .73, s * .60], fill=WHITE)
        text(d, (c, s * .37), '30', s * .27)
        text(d, (c, s * .83), 'ZONE', s * .2)
    elif name == 'tempo50':
        disc(.5, RED), disc(.38, WHITE), text(d, (c, c), '50', s * .42)
    elif name == 'vorfahrt-achten':
        d.rectangle([0, 0, s, s], fill=RED)
        d.polygon([(s * .2, s * .13 + .0 * s), (s * .8, s * .13), (c, s * .67)], fill=WHITE)
    elif name == 'stop':
        d.rectangle([0, 0, s, s], fill=WHITE)
        d.polygon([(c + math.cos(math.radians(a)) * s * .515, c + math.sin(math.radians(a)) * s * .515) for a in np.arange(8) * 45 + 22.5], fill=RED)
        text(d, (c, c), 'STOP', s * .29, WHITE)
    elif name == 'vorfahrtstrasse':
        d.polygon([(c, s * .15), (s * .85, c), (c, s * .85), (s * .15, c)], fill=BLACK)
        d.polygon([(c, s * .17), (s * .83, c), (c, s * .83), (s * .17, c)], fill=YELLOW)
    elif name == 'halt':
        d.rectangle([0, 0, s, s], fill=(0, 110, 70))
        disc(.44, YELLOW), text(d, (c, c), 'H', s * .62, (0, 110, 70))
    elif name == 'parken':
        d.rectangle([0, 0, s, s], fill=WHITE)
        d.rounded_rectangle([s * .02, s * .02, s * .98, s * .98], s * .06, fill=BLUE), text(d, (c, c), 'P', s * .78, WHITE)
    elif name == 'sackgasse':
        d.rounded_rectangle([s * .02, s * .02, s * .98, s * .98], s * .06, fill=BLUE)
        d.rectangle([s * .42, s * .32, s * .58, s * .9], fill=WHITE)
        d.rectangle([s * .22, s * .14, s * .78, s * .32], fill=RED)
        d.rectangle([s * .22, s * .14, s * .78, s * .32], outline=WHITE, width=int(s * .02))
    elif name == 'spielstrasse':
        d.rounded_rectangle([s * .02, s * .02, s * .98, s * .98], s * .06, fill=BLUE)
        d.polygon([(s * .60, s * .86), (s * .60, s * .42), (s * .76, s * .27), (s * .92, s * .42), (s * .92, s * .86)], fill=WHITE)
        person(d, s * .24, s * .84, s * .52, WHITE), person(d, s * .43, s * .84, s * .32, WHITE, -1)
        d.ellipse([s * .50, s * .78, s * .56, s * .84], fill=WHITE)
        d.line([s * .08, s * .87, s * .92, s * .87], fill=WHITE, width=int(s * .02))
    elif name == 'kinder':
        d.rectangle([0, 0, s, s], fill=RED)
        d.polygon([(c, s * .22), (s * .83, s * .85), (s * .17, s * .85)], fill=WHITE)
        person(d, s * .42, s * .80, s * .33, BLACK), person(d, s * .59, s * .80, s * .27, BLACK, -1)
    elif name == 'verbot':
        disc(.5, RED), disc(.38, WHITE)
    elif name == 'landwirtschaft':
        d.rectangle([s * .02, s * .1, s * .98, s * .9], outline=BLACK, width=int(s * .02))
        for i, t in enumerate(('Land- und forst-', 'wirtschaftlicher', 'Verkehr frei')):
            text(d, (c, s * (.3 + i * .2)), t, s * .1)
    elif name in ('fussweg', 'radweg'):
        disc(.5, BLUE)
        if name == 'fussweg':
            person(d, c, s * .8, s * .6, WHITE)
        else:
            w = int(s * .035)
            for x in (.3, .7):
                d.ellipse([s * (x - .14), s * .46, s * (x + .14), s * .74], outline=WHITE, width=w)
            d.line([(s * .3, s * .6), (s * .42, s * .38), (s * .62, s * .38), (s * .5, s * .6), (s * .3, s * .6)], fill=WHITE, width=w)
            d.line([(s * .5, s * .6), (s * .4, s * .33)], fill=WHITE, width=w), d.line([(s * .7, s * .6), (s * .6, s * .3), (s * .68, s * .28)], fill=WHITE, width=w)
            d.line([(s * .35, s * .32), (s * .46, s * .32)], fill=WHITE, width=w)
    elif name == 'hydrant':
        d.rectangle([0, 0, s, s], fill=RED), d.rectangle([s * .07, s * .07, s * .93, s * .93], fill=WHITE)
        text(d, (c, s * .25), 'H 100', s * .2), d.line([(c, s * .4), (c, s * .9)], fill=BLACK, width=int(s * .03))
        d.line([(s * .15, s * .62), (s * .85, s * .62)], fill=BLACK, width=int(s * .03)), text(d, (s * .74, s * .76), '2,4', s * .15)
    elif name == 'fahrplan':
        d.rectangle([0, 0, s, s], fill=(240, 240, 235)), d.rectangle([s * .04, s * .04, s * .96, s * .15], fill=(0, 110, 70))
        text(d, (c, s * .095), 'Abfahrt', s * .07, WHITE)
        rng = random.Random(2)
        for col in range(3):
            x = s * (.06 + col * .31)
            for row in range(16):
                y = s * (.2 + row * .046)
                d.text((x, y), f'{5 + row:02d}', font=ImageFont.truetype(FONT, int(s * .026)), fill=BLACK)
                for k in range(rng.randint(1, 3)):
                    d.text((x + s * (.06 + k * .06), y), f'{rng.randrange(0, 60):02d}', font=ImageFont.truetype(FONT, int(s * .023)), fill=(70, 70, 70))
            d.line([(x - s * .012, s * .18), (x - s * .012, s * .95)], fill=(170, 170, 170), width=2)


def signs():
    sheet = Image.new('RGB', (S, S))
    for i, name in enumerate(SIGN_SLOTS):
        im = paint(S // 4, lambda d, s, n=name: draw_sign(n, d, s), 6, (*WHITE, 255)).convert('RGB')
        sheet.paste(im, (i % 4 * S // 4, i // 4 * S // 4))
    return np.asarray(sheet)


# Laub -------------------------------------------------------------------------------
def leaf(d, x, y, a, length, width, fill, vein=None):
    pts = []
    for t in np.linspace(0, 1, 9):
        w = width * math.sin(math.pi * t ** 0.8) * 0.5
        pts.append((t * length, w))
    pts += [(t, -w) for t, w in reversed(pts)]
    c, s = math.cos(a), math.sin(a)
    d.polygon([(x + p * c - q * s, y + p * s + q * c) for p, q in pts], fill=fill)
    if vein:
        d.line([(x, y), (x + length * .92 * c, y + length * .92 * s)], fill=vein, width=max(1, int(width * .06)))


def leaves():
    rng = random.Random(5)
    sheet = Image.new('RGBA', (S, S))

    def green(k=1.0):
        v = rng.uniform(.75, 1.2) * k
        return (int(86 * v), int(118 * v), int(48 * v), 255)

    def shrub(d, s):
        for i in range(7):
            a = -math.pi / 2 + rng.uniform(-.55, .55)
            x, y = s * (.5 + rng.uniform(-.06, .06)), s * .99
            for k in range(11):
                nx, ny = x + math.cos(a) * s * .075, y + math.sin(a) * s * .075
                d.line([(x, y), (nx, ny)], fill=(88, 84, 48, 255), width=int(s * .008))
                for side in (-1, 1):
                    leaf(d, nx, ny, a + side * rng.uniform(.5, 1.2), s * rng.uniform(.09, .14), s * .055, green(.7 + k * .04), (150, 170, 100, 255))
                x, y, a = nx, ny, a + rng.uniform(-.12, .12)

    def flowers(d, s):
        for i in range(34):
            a = -math.pi / 2 + rng.uniform(-1.2, 1.2)
            leaf(d, s * .5 + rng.uniform(-.12, .12) * s, s * rng.uniform(.75, .99), a, s * rng.uniform(.2, .36), s * .14, green(.85), (140, 165, 90, 255))
        for i in range(12):
            x, y = s * rng.uniform(.16, .84), s * rng.uniform(.1, .5)
            d.line([(s * .5, s * .9), (x, y)], fill=(80, 110, 50, 255), width=int(s * .007))
            col = rng.choice([(205, 40, 52), (222, 74, 96), (196, 30, 40)])
            for k in range(13):
                r = s * rng.uniform(.016, .028)
                px, py = x + rng.gauss(0, .03) * s, y + rng.gauss(0, .024) * s
                v = rng.uniform(.75, 1.12)
                d.ellipse([px - r, py - r, px + r, py + r], fill=(*(min(255, int(c * v)) for c in col), 255))

    def herb(d, s):
        for i in range(26):
            a = -math.pi / 2 + rng.uniform(-.95, .95)
            leaf(d, s * .5 + rng.uniform(-.05, .05) * s, s * .985, a, s * rng.uniform(.5, .93), s * rng.uniform(.1, .2), green(rng.uniform(.85, 1.25)), (165, 185, 115, 255))

    def straw(d, s):
        for i in range(120):
            a = -math.pi / 2 + rng.gauss(0, .3)
            x, l, v = s * rng.uniform(.3, .7), s * rng.uniform(.5, .95), rng.uniform(.7, 1.15)
            d.line([(x, s * .99), (x + math.cos(a) * l * .6, s * .99 + math.sin(a) * l * .6), (x + math.cos(a + .25) * l, s * .99 + math.sin(a + .1) * l)],
                   fill=(int(178 * v), int(155 * v), int(98 * v), 255), width=int(s * .008))

    for i, f in enumerate((shrub, flowers, herb, straw)):
        sheet.paste(paint(S // 2, f, 4), (i % 2 * S // 2, i // 2 * S // 2))
    a = np.asarray(sheet).astype(float)
    # Farbe in die Ränder ausdehnen, sonst entstehen dunkle Säume
    rgb, alpha = a[..., :3], a[..., 3:] / 255
    out, weight = rgb * alpha, alpha.copy()
    for r in (1, 2, 4, 8, 16, 32):
        blur = box_blur(out, r)
        bw = box_blur(weight, r)
        fill = weight < 0.02
        out = np.where(fill, blur / np.maximum(bw, 1e-4) * (bw > 1e-3), out)
        weight = np.where(fill, (bw > 1e-3) * 1.0, weight)
    color = out / np.maximum(weight, 1e-4)
    return np.clip(color, 0, 255).astype(np.uint8), (alpha[..., 0] * 255).round().astype(np.uint8)


def logs():
    """Stirnseiten gestapelter Scheite."""
    rng = random.Random(8)
    im = Image.new('RGB', (S * 2, S * 2), (30, 22, 16))
    d = ImageDraw.Draw(im)
    s = S * 2
    for i in range(520):
        x, y, r = rng.uniform(0, s), rng.uniform(0, s), s * rng.uniform(.035, .06)
        v = rng.uniform(.65, 1.1)
        k, turn = rng.randint(3, 5), rng.random() * 6
        for ox in (-s, 0, s):
            for oy in (-s, 0, s):
                if -r < x + ox < s + r and -r < y + oy < s + r:
                    o = [(x + ox + r * math.cos(turn + j * math.tau / k), y + oy + r * math.sin(turn + j * math.tau / k)) for j in range(k)]
                    d.polygon(o, fill=(int(196 * v), int(156 * v), int(108 * v)), outline=(74, 52, 34), width=5)
                    for q in (.75, .5, .28):
                        d.line([(x + ox + (a - x - ox) * q, y + oy + (b - y - oy) * q) for a, b in (*o, o[0])], fill=(int(168 * v), int(126 * v), int(82 * v)), width=2)
    return np.asarray(im.resize((S, S), Image.LANCZOS))


def lattice(kind):
    """Deckung von Maschendraht, Stabmatte und Netz, nahtlos."""
    k = 4
    im = Image.new('L', (S * k, S * k))
    d = ImageDraw.Draw(im)
    s = S * k
    if kind == 'chainlink':
        n = 8
        for i in range(-n, 2 * n):
            for f in (1, -1):
                x = i * s / n
                d.line([(x, 0), (x + f * s, s)], fill=255, width=int(s * .0055))
    elif kind == 'rodmesh':
        for i in range(8):
            x = (i + .5) * s / 8
            d.rectangle([x - s * .0075, 0, x + s * .0075, s], fill=255)
        for i in range(2):
            y = (i + .5) * s / 2
            d.rectangle([0, y - s * .01, s, y + s * .01], fill=255)
    else:
        for i in range(8):
            x = (i + .5) * s / 8
            d.rectangle([x - s * .004, 0, x + s * .004, s], fill=255)
            d.rectangle([0, x - s * .004, s, x + s * .004], fill=255)
    return np.asarray(im.resize((S, S), Image.LANCZOS))


def build(cache, out, count, asset_layers, scans):
    """Schreibt color, normal und alpha.webp für die eigenen Ebenen und scan-*.webp für die von Poly Haven."""
    half = to_srgb(np.full((S, S, 3), 0.5))
    color, normal, alpha = {}, {}, {}

    fine = noise(S, [(64, 1), (128, .8), (256, .6)], 1)
    blotch = noise(S, [(4, 1), (8, .7), (16, .5), (32, .3)], 2)
    color[0] = to_srgb(np.repeat((0.5 + 0.018 * blotch + 0.006 * fine)[..., None], 3, 2))
    normal[0] = pack_normal(normal_from_height(fine, 0.012), 0.5 + 0.06 * blotch)
    spangle = noise(S, [(24, 1), (48, .8)], 3)
    color[3] = to_srgb(np.repeat((0.5 + 0.05 * np.round(spangle * 1.5) / 1.5 + 0.03 * blotch)[..., None], 3, 2))
    normal[3] = pack_normal(normal_from_height(fine, 0.01), 0.5 + 0.09 * np.round(spangle * 1.5) / 1.5)
    rough = noise(S, [(40, .5), (80, 1), (160, .9), (256, .5)], 4)
    color[5] = to_srgb(np.repeat((0.5 + 0.03 * rough + 0.03 * blotch)[..., None], 3, 2))
    normal[5] = pack_normal(normal_from_height(rough, 0.22), 0.5)
    clod = noise(S, [(16, 1), (32, 1), (64, .8), (128, .6), (256, .4)], 6)
    color[13] = to_srgb(np.repeat((0.5 + 0.13 * clod)[..., None], 3, 2) * [1.02, 1, .97])
    normal[13] = pack_normal(normal_from_height(clod, 0.4), 0.5)
    for i, args in TILED.items():
        color[i], normal[i] = tiled(cache, *args)
    color[12] = logs()
    normal[12] = pack_normal(normal_from_height(np.asarray(Image.fromarray(color[12]).convert('L'), float) / 40, 0.5), 0.5)
    color[14] = signs()
    for i, kind in ((15, 'chainlink'), (16, 'rodmesh'), (17, 'net')):
        alpha[i] = lattice(kind)
    color[18], alpha[18] = leaves()

    write(out, '', S, count, color, normal, alpha)
    write(out, 'scan-', SCAN, scans, *scan_layers(asset_layers))


def picture(path, mode, w):
    image = Image.open(path).convert(mode)
    for left, top, right, bottom, shift in COVERED.get(path.split('/')[-3], []):
        k = image.width
        image.paste(image.crop([int(v * k) for v in (left + shift, top, right + shift, bottom)]), (int(left * k), int(top * k)))
    return image.resize((w, w), Image.LANCZOS)


def scan_layers(asset_layers):
    half, flat = np.full((SCAN, SCAN, 3), 188, np.uint8), np.full((SCAN, SCAN, 3), 128, np.uint8)
    color, normal, alpha = {}, {}, {}
    for layer, (u0, v0, s), (c, n, r, lacquer) in asset_layers:
        w, x, y = int(SCAN * s), int(SCAN * u0), int(SCAN * v0)
        rgba = picture(c, 'RGBA', w)
        color.setdefault(layer, half.copy())
        normal.setdefault(layer, flat.copy())
        color[layer][y:y + w, x:x + w] = np.asarray(rgba)[..., :3]
        nn = np.asarray(picture(n, 'RGB', w), float) / 127.5 - 1 if n else np.dstack([np.zeros((w, w))] * 2 + [np.ones((w, w))])
        rr = np.asarray(picture(r, 'RGB', w), float)[..., 1] / 255 if r else np.full((w, w), .7)
        normal[layer][y:y + w, x:x + w] = pack_normal(nn / np.linalg.norm(nn, axis=-1, keepdims=True), rr / 2)
        # Einfärbbarer Lack steht umgekehrt in der Deckung: 0 heißt Lack.
        a = 255 - np.asarray(picture(lacquer, 'L', w)) if lacquer else np.asarray(rgba)[..., 3]
        if a.min() < 250:
            alpha.setdefault(layer, np.full((SCAN, SCAN), 255, np.uint8))[y:y + w, x:x + w] = a

    return color, normal, alpha


def write(out, prefix, S, count, color, normal, alpha):
    """Alle Ebenen untereinander in vier Spalten."""
    half, flat = np.full((S, S, 3), 188, np.uint8), np.full((S, S, 3), 128, np.uint8)
    columns = 4
    rows = math.ceil(count / columns)
    for name, data, fallback in (('color', color, half), ('normal', normal, flat), ('alpha', alpha, None)):
        sheet = np.full((rows * S, columns * S, 3), 255, np.uint8)
        for i in range(count):
            tile = data.get(i, fallback)
            if tile is None:
                continue
            y, x = i // columns * S, i % columns * S
            sheet[y:y + S, x:x + S] = tile if tile.ndim == 3 else tile[..., None]
        Image.fromarray(sheet).save(f'{out}/{prefix}{name}.webp', quality=88 if name == 'color' else 92, method=6)
