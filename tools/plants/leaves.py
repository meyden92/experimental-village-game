"""Setzt Zweige aus einzelnen Blättern zusammen, für Bäume, Sträucher und Hecken.

Ergebnis: public/ground/leaves/<name>_c.webp (Farbe, Mittel 0,3 linear), <name>_a.webp (Deckung) und
<name>_n.webp (Normale x, y und Verdeckung), dazu tools/plants/sprigs.json mit der Lage der Blätter. Der Zweig wächst von der Mitte des unteren Rands nach oben.
Aufruf: python tools/plants/leaves.py <Ordner von @dgreenheck/ez-tree> [Name …]
Quellen: Poly Haven (CC0), ez-tree von Dan Greenheck (MIT).
"""
import json
import math
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter
from scipy import ndimage

from polyhaven import model_texture

SIZE = 1024
MEAN = 0.3
OUT = Path(__file__).parents[2] / "public/ground/leaves"

to_linear = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
to_srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - 0.055)


def cut(color: Path, alpha: Path | None, box: tuple[float, float, float, float]) -> Image.Image:
    """Ein Blatt aus einem Blattbogen, Ausschnitt in Anteilen; der Stiel zeigt nach unten."""
    image = Image.open(color)
    mask = Image.open(alpha) if alpha else image.getchannel("A") if image.mode == "RGBA" else None
    if mask is None:
        # Bogen auf Schwarz
        grey = np.asarray(image.convert("RGB")).max(axis=2)
        mask = Image.fromarray(((grey > 26) * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(5))
    if mask.mode.startswith("I"):
        mask = Image.fromarray((np.asarray(mask) / 257).astype(np.uint8))
    image = image.convert("RGB")
    mask = mask.convert("L").resize(image.size)
    w, h = image.size
    area = (int(box[0] * w), int(box[1] * h), int(box[2] * w), int(box[3] * h))
    a = np.asarray(mask.crop(area)).copy()
    # nur das größte Stück behalten
    label, count = ndimage.label(a > 100)
    if count > 1:
        sizes = ndimage.sum(a > 100, label, range(1, count + 1))
        a[(label != 1 + int(np.argmax(sizes))) & (label > 0)] = 0
    leaf = image.crop(area)
    leaf.putalpha(Image.fromarray(a))
    return leaf.crop(leaf.getchannel("A").getbbox())


class Twig:
    def __init__(self, seed: int):
        self.random = random.Random(seed)
        self.color = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
        self.normal = Image.new("RGB", (SIZE, SIZE), (128, 128, 255))
        # Je Blatt Stiel, Spitze und Breite in Bildpunkten, dazu wem jeder Bildpunkt gehört
        self.leaves = []
        self.owner = np.full((SIZE, SIZE), -1, np.int16)
        self.areas = []

    def stem(self, points, width, color):
        layer = Image.new("L", (SIZE, SIZE), 0)
        draw = ImageDraw.Draw(layer)
        for i in range(len(points) - 1):
            w = max(2, round(width * (1 - 0.6 * i / len(points))))
            draw.line([points[i], points[i + 1]], fill=255, width=w)
            x, y = points[i + 1]
            draw.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=255)
        self.color.paste(Image.new("RGBA", (SIZE, SIZE), (*color, 255)), (0, 0), layer)
        self.normal.paste((128, 128, 255), (0, 0), layer)

    def leaf(self, leaf, x, y, length, angle, shade=1.0, squeeze=1.0, tilt=None):
        """Legt ein Blatt mit dem Stielende auf x, y; Winkel 0 zeigt nach oben, im Uhrzeigersinn."""
        r = self.random
        scale = length / leaf.height
        img = leaf.resize((max(3, int(leaf.width * scale * squeeze)), max(3, int(length))), Image.LANCZOS)
        if r.random() < 0.5:
            img = img.transpose(Image.FLIP_LEFT_RIGHT)
        side = int(length * 2.3)
        sheet = Image.new("RGBA", (side, side), (0, 0, 0, 0))
        sheet.paste(img, ((side - img.width) // 2, side // 2 - img.height))
        # Wölbung: links und rechts der Mittelrippe kippt die Fläche nach außen
        tx, ty = tilt or (r.uniform(-0.5, 0.5), r.uniform(-0.2, 0.6))
        u = (np.arange(side) - side / 2) / max(img.width / 2, 1)
        a = math.radians(angle)
        nx = np.clip(u, -1, 1)[None, :] * 0.45 + tx
        ny = np.full((side, side), ty)
        nx = np.broadcast_to(nx, (side, side))
        wx, wy = nx * math.cos(a) + ny * math.sin(a), -nx * math.sin(a) + ny * math.cos(a)
        wz = np.ones((side, side))
        length3 = np.sqrt(wx**2 + wy**2 + 1)
        # erst drehen, dann einfärben: die Normale gilt schon im Bild
        rotated = sheet.rotate(-angle, Image.BICUBIC)
        yy, xx = np.mgrid[0:side, 0:side] - side / 2
        ux = (xx * math.cos(a) + yy * math.sin(a)) / max(img.width / 2, 1)
        px = np.clip(ux, -1, 1) * 0.45 + tx
        wx, wy = px * math.cos(a) + ty * math.sin(a), -px * math.sin(a) + ty * math.cos(a)
        length3 = np.sqrt(wx**2 + wy**2 + wz)
        normal = np.stack([wx / length3, wy / length3, 1 / length3], -1) * 0.5 + 0.5
        normal = Image.fromarray((normal * 255).astype(np.uint8))
        alpha = rotated.getchannel("A")
        rgb = np.asarray(rotated.convert("RGB")).astype(float) * shade * np.array([r.uniform(0.9, 1.1), 1, r.uniform(0.85, 1.1)])
        lit = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
        lit.putalpha(alpha)
        at = (int(x - side / 2), int(y - side / 2))
        # Schatten auf die Blätter darunter
        dark = Image.new("L", (SIZE, SIZE), 0)
        dark.paste(alpha.filter(ImageFilter.GaussianBlur(length * 0.05)), (at[0], at[1] + int(length * 0.05)))
        below = np.asarray(self.color).astype(float)
        below[..., :3] *= (1 - np.asarray(dark)[..., None] / 255 * 0.42)
        self.color = Image.fromarray(below.astype(np.uint8), "RGBA")
        full = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
        full.paste(lit, at)
        self.color.alpha_composite(full)
        mask = Image.new("L", (SIZE, SIZE), 0)
        mask.paste(alpha, at)
        own = np.asarray(mask) > 128
        self.owner[own] = len(self.leaves)
        self.areas.append(max(int(own.sum()), 1))
        self.leaves.append((x, y, x + math.sin(a) * length, y - math.cos(a) * length, img.width))
        layer = Image.new("RGB", (SIZE, SIZE))
        layer.paste(normal, at)
        self.normal.paste(layer, (0, 0), mask)

    def visible(self):
        """Anteil jedes Blatts, den kein späteres verdeckt"""
        seen = np.bincount(self.owner[self.owner >= 0], minlength=len(self.leaves))
        return [int(n) / area for n, area in zip(seen, self.areas)]

    def paste(self, image: Image.Image, x, y, height, angle, shade=1.0):
        """Ein ganzer fotografierter Zweig, Fußpunkt auf x, y."""
        self.leaf(image, x, y, height, angle, shade, 1.0, (0.0, 0.25))


def branching(twig: Twig, sides: int, spread: float, reach: float, bend=0.12, top=0.93):
    """Haupttrieb mit Seitentrieben; liefert Linienzüge vom Fuß zur Spitze."""
    r = twig.random
    def line(x, y, angle, length, steps=14):
        points = [(x, y)]
        for _ in range(steps):
            angle += r.gauss(0, bend)
            x += math.sin(angle) * length / steps
            y -= math.cos(angle) * length / steps
            points.append((x, y))
        return points
    main = line(SIZE / 2, SIZE - 2, r.uniform(-0.06, 0.06), SIZE * top * 0.8)
    lines = [main]
    for i in range(sides):
        t = 0.14 + 0.72 * i / max(sides - 1, 1)
        x, y = main[int(t * (len(main) - 1))]
        way = 1 if i % 2 else -1
        lines.append(line(x, y, way * spread * r.uniform(0.8, 1.15), SIZE * reach * (1.05 - 0.6 * t) * r.uniform(0.85, 1.1)))
    return lines


def leafy(seed, leaves, sides, spread, reach, count, length, angle, stem=(92, 78, 50), squeeze=(0.65, 1.0), vary=0.0):
    """`vary`: wie verschieden hell die Blätter sind"""
    twig = Twig(seed)
    r = twig.random
    lines = branching(twig, sides, spread, reach)
    for i, line in enumerate(lines):
        twig.stem(line, 11 if i == 0 else 6, stem)
    places = []
    for i, line in enumerate(lines):
        n = count if i else int(count * 1.4)
        for k in range(n):
            t = (k + r.uniform(0.2, 0.8)) / n
            if i == 0 and t < 0.12:
                continue
            j = min(int(t * (len(line) - 1)), len(line) - 2)
            (ax, ay), (bx, by) = line[j], line[j + 1]
            f = t * (len(line) - 1) - j
            heading = math.degrees(math.atan2(bx - ax, ay - by))
            way = 1 if k % 2 else -1
            turn = 0 if k == n - 1 else way * angle * r.uniform(0.6, 1.3)
            places.append((ax + (bx - ax) * f, ay + (by - ay) * f, heading + turn, t))
    r.shuffle(places)
    for n, (x, y, turn, t) in enumerate(places):
        depth = n / len(places)
        size = length * r.uniform(0.75, 1.15) * (1.1 - 0.35 * t)
        twig.leaf(r.choice(leaves), x, y, size, turn, (0.62 + 0.42 * depth) * (r.uniform(1 - vary, 1 + vary) if vary else 1), r.uniform(*squeeze))
    return twig


def photo(seed, image, places, warm=(1, 1, 1)):
    twig = Twig(seed)
    rgb = np.asarray(image).astype(float)
    rgb[..., :3] *= warm
    image = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), "RGBA")
    for x, y, height, angle, shade in places:
        twig.paste(image, x * SIZE, y * SIZE, height * SIZE, angle, shade)
    return twig


def thuja(seed):
    """Flache Schuppenfächer des Lebensbaums, gezeichnet in doppelter Größe."""
    big = SIZE * 2
    r = random.Random(seed)
    color = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(color)
    def spray(x, y, angle, length, level, tone):
        steps = max(int(length / 34), 3)
        width = [14, 13, 11, 9][level]
        for i in range(steps):
            t = i / steps
            angle += r.gauss(0, 0.035)
            nx, ny = x + math.sin(angle) * length / steps, y - math.cos(angle) * length / steps
            light = tone * (0.5 + 0.62 * t) * (0.86 + 0.09 * level) * r.uniform(0.9, 1.1)
            base = (int(62 * light), int(92 * light), int(38 * light), 255)
            w = width * (1 - 0.35 * t)
            draw.line([(x, y), (nx, ny)], fill=base, width=int(w))
            # Schuppen
            for side in (-1, 1):
                sx, sy = nx + math.cos(angle) * side * w * 0.42, ny + math.sin(angle) * side * w * 0.42
                draw.ellipse([sx - w * 0.36, sy - w * 0.5, sx + w * 0.36, sy + w * 0.5], fill=tuple(int(c * 1.14) for c in base[:3]) + (255,))
            if level < 3 and i > 0:
                for side in ((-1, 1) if level else ((-1,) if i % 2 else (1,))):
                    if r.random() < (0.92 if level < 2 else 0.4):
                        spray(nx, ny, angle + side * r.uniform(0.55, 0.85), length * (1 - t * 0.75) * [0.62, 0.42, 0.34][level], level + 1, tone * r.uniform(0.9, 1.08))
            x, y = nx, ny
    for start, turn, size, tone in ((0.5, -0.5, 0.62, 0.62), (0.5, 0.55, 0.62, 0.66), (0.5, -0.24, 0.8, 0.78), (0.5, 0.26, 0.78, 0.84), (0.5, 0.0, 0.9, 1.0)):
        spray(big * start, big - 4, turn, big * size, 0, tone)
    twig = Twig(seed)
    twig.color = color.resize((SIZE, SIZE), Image.LANCZOS)
    height = np.asarray(twig.color.convert("RGB")).mean(axis=2) / 255 * np.asarray(twig.color.getchannel("A")) / 255
    height = ndimage.gaussian_filter(height, 1.6)
    gy, gx = np.gradient(height * 22)
    length = np.sqrt(gx**2 + gy**2 + 1)
    normal = np.stack([-gx / length, gy / length, 1 / length], -1) * 0.5 + 0.5
    twig.normal = Image.fromarray((normal * 255).astype(np.uint8))
    return twig


def save(name: str, twig: Twig):
    a = np.asarray(twig.color.getchannel("A")).astype(float) / 255
    rgb = to_linear(np.asarray(twig.color.convert("RGB")).astype(float) / 255)
    solid = a > 0.5
    # Nur Helligkeit und kleine Farbunterschiede bleiben, den Farbton gibt das Spiel vor (LEAF_COLORS).
    rgb *= MEAN / rgb[solid].mean(axis=0)
    light = rgb.mean(axis=2, keepdims=True)
    rgb = light * (1 + 0.45 * np.clip(rgb / np.maximum(light, 1e-3) - 1, -0.6, 0.6))
    # Farbe über den Rand hinaus verlängern, sonst säumen die Mipmaps dunkel
    nearest = ndimage.distance_transform_edt(~(a > 0.85), return_distances=False, return_indices=True)
    rgb = rgb[nearest[0], nearest[1]] * (a <= 0.85)[..., None] + rgb * (a > 0.85)[..., None]
    fringe = ndimage.gaussian_filter(rgb, (3, 3, 0))
    rgb = np.where((a < 0.05)[..., None], fringe, rgb)
    out = (np.clip(to_srgb(rgb), 0, 1) * 255).astype(np.uint8)
    image = Image.fromarray(out)
    OUT.mkdir(parents=True, exist_ok=True)
    image.save(OUT / f"{name}_c.webp", quality=84, method=6)
    # Deckung in eigener Datei: beim Auslesen im Browser ginge sonst die Farbe hinter durchsichtigen Pixeln verloren.
    Image.fromarray((a * 255).astype(np.uint8)).save(OUT / f"{name}_a.webp", lossless=True, method=6)
    normal = np.asarray(twig.normal).copy()
    # Verdeckung: innen im Zweig dunkler
    normal[..., 2] = (255 * np.clip(1.15 - 0.5 * ndimage.gaussian_filter(a, 60), 0.4, 1)).astype(np.uint8)
    Image.fromarray(normal).save(OUT / f"{name}_n.webp", quality=88, method=6)
    print(name, f"Deckung {a.mean():.2f}")


def plan(twig: Twig):
    """Stiel, Spitze und Breite der Blätter in Anteilen des Bilds, y nach unten. `pictures` liegen frei und dienen als Bildvorlage."""
    place = lambda leaf: [round(v / SIZE, 3) for v in leaf]
    inside = lambda leaf: min(leaf[:4]) > 12 and max(leaf[:4]) < SIZE - 12
    seen = twig.visible()
    return {"leaves": [place(leaf) for leaf, share in zip(twig.leaves, seen) if share > 0.3],
            "pictures": [place(leaf) for leaf, share in zip(twig.leaves, seen) if share > 0.93 and inside(leaf)]}


def sheet(asset, boxes, size="2k", single=False):
    color = model_texture(asset, "diff" if asset not in ("fir_tree_01", "fir_sapling_medium", "pine_tree_01") else "twig", size)
    alpha = None if single else model_texture(asset, "alpha", size)
    return [cut(color, alpha, box) for box in boxes]


LINDEN = [(0.02, 0.02, 0.28, 0.27), (0.3, 0.1, 0.52, 0.36), (0.02, 0.28, 0.33, 0.63), (0.42, 0.34, 0.62, 0.6), (0.03, 0.64, 0.27, 0.92), (0.46, 0.55, 0.77, 0.95)]
SERRATED = [(0.05, 0.05, 0.22, 0.3), (0.42, 0.0, 0.7, 0.42), (0.2, 0.38, 0.5, 0.78), (0.7, 0.36, 0.95, 0.8), (0.72, 0.1, 0.92, 0.36)]
OVAL = [(0.2, 0.115, 0.375, 0.205), (0.58, 0.06, 0.755, 0.148), (0.548, 0.655, 0.75, 0.762), (0.315, 0.79, 0.615, 0.975), (0.61, 0.79, 0.88, 0.972)]


def oval(turned=(98, 100, 85, 55, 55)):
    """Immergrün liegt schräg auf dem Bogen, die Winkel stellen den Stiel nach unten."""
    leaves = sheet("periwinkle_plant", OVAL, single=True)
    straight = []
    for leaf, turn in zip(leaves, turned):
        up = leaf.rotate(turn, Image.BICUBIC, expand=True)
        straight.append(up.crop(up.getchannel("A").getbbox()))
    return straight


def ez(name):
    image = Image.open(Path(sys.argv[1]) / f"src/lib/assets/leaves/{name}_color.png").convert("RGBA")
    return image.crop(image.getchannel("A").point(lambda v: 255 if v > 60 else 0).getbbox())


def spruce():
    color = model_texture("fir_sapling_medium", "twigs_diff", "2k")
    alpha = model_texture("fir_sapling_medium", "twigs_alpha", "2k")
    big = cut(color, alpha, (0.31, 0.4, 0.65, 0.79))
    fork = cut(color, alpha, (0.63, 0.44, 0.96, 0.84))
    small = cut(color, alpha, (0.64, 0.03, 0.96, 0.39))
    twig = Twig(5)
    for image, x, y, height, angle, shade in (
        (fork, 0.5, 0.98, 0.6, -52, 0.62), (fork, 0.5, 0.98, 0.6, 52, 0.62), (small, 0.5, 0.74, 0.5, -58, 0.74), (small, 0.5, 0.74, 0.5, 56, 0.74),
        (small, 0.5, 0.5, 0.42, -50, 0.86), (small, 0.5, 0.5, 0.42, 48, 0.86), (big, 0.5, 1.0, 0.62, -20, 0.8), (big, 0.5, 1.0, 0.62, 21, 0.84),
        (big, 0.5, 1.0, 0.72, 0, 0.95), (big, 0.5, 0.66, 0.62, 2, 1.05),
    ):
        twig.paste(image, x * SIZE, y * SIZE, height * SIZE, angle, shade)
    return twig


MAKERS = {
    # Eine Karte misst in alten Bäumen über 1 m, darum viele kleine Blätter
    "linden": lambda: leafy(1, sheet("shrub_03", LINDEN), 9, 0.85, 0.5, 15, 112, 58),
    "birch": lambda: leafy(2, sheet("shrub_01", SERRATED), 7, 0.75, 0.5, 13, 112, 52, (70, 48, 38)),
    "fruit": lambda: leafy(3, sheet("shrub_01", SERRATED[1:4]), 6, 0.8, 0.48, 10, 165, 48, (84, 66, 52), (0.55, 0.85)),
    "oak": lambda: photo(4, ez("oak"), (
        (0.5, 1, 0.5, 4, 0.7), (0.5, 0.98, 0.5, -58, 0.62), (0.5, 0.98, 0.5, 60, 0.62), (0.48, 0.78, 0.46, -74, 0.7), (0.52, 0.76, 0.46, 72, 0.72),
        (0.5, 0.74, 0.44, -36, 0.8), (0.5, 0.7, 0.44, 40, 0.84), (0.49, 0.52, 0.4, -66, 0.86), (0.51, 0.5, 0.4, 62, 0.9), (0.5, 0.48, 0.42, 3, 1.0))),
    "ash": lambda: photo(6, ez("ash"), ((0.5, 1, 0.82, -38, 0.68), (0.5, 1, 0.82, 38, 0.7), (0.5, 0.9, 0.7, -70, 0.62), (0.5, 0.9, 0.7, 72, 0.62), (0.5, 1, 0.92, -14, 0.84), (0.5, 1, 0.99, 6, 1.0))),
    "spruce": spruce,
    "pine": lambda: photo(7, ez("pine"), ((0.5, 1, 0.8, -40, 0.7), (0.5, 1, 0.8, 42, 0.74), (0.5, 1, 0.97, 2, 1.0))),
    "thuja": lambda: thuja(8),
    "privet": lambda: leafy(9, oval(), 9, 0.7, 0.5, 18, 98, 46, (96, 88, 52), (0.7, 1.0)),
    "laurel": lambda: leafy(10, oval(), 6, 0.75, 0.46, 9, 230, 46, (92, 96, 50), (0.75, 1.0)),
}

# Laub der Hecken, das nahe der Kamera aus einzelnen Blättern besteht (src/ground/plants/shape.ts)
SINGLE = ("birch", "privet", "laurel")

if __name__ == "__main__":
    from concurrent.futures import ProcessPoolExecutor
    names = sys.argv[2:] or list(MAKERS)
    def run(name):
        twig = MAKERS[name]()
        save(name, twig)
        return name, plan(twig) if name in SINGLE else None
    import multiprocessing
    with multiprocessing.get_context("fork").Pool(4) as pool:
        plans = {name: found for name, found in pool.map(run, names, chunksize=1) if found}
    file = Path(__file__).parent / "sprigs.json"
    known = json.loads(file.read_text()) if file.exists() else {}
    file.write_text(json.dumps(dict(sorted({**known, **plans}.items())), separators=(",", ":")) + "\n")
