"""Gartenstauden aus freigestellten Blättern und Blüten.

Die Vorlagen in tools/plants/garden/ sind Bilder aus fal.ai (docs/budget.md). Hier werden sie zu zwei
Bögen gepackt und auf gebogene Blätter, Blütenstiele und Blütenschalen gelegt. scatter.py ruft beides auf.
Maße in Metern, y zeigt hier nach oben.
"""
import math
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

SOURCE = Path(__file__).parents[2] / "plants/garden"
SIZE, PAD = 2048, 14
LEAVES = ["hosta", "mantle", "cranesbill", "peony", "rose", "blade", "sword", "feather"]
STEMS = ["lavender", "salvia", "delphinium", "foxglove", "daisy", "froth", "catmint", "yarrow"]
# So bunt wie auf den Vorlagen sind Blüten im Abendlicht nicht: Anteil der Sättigung und Helligkeit
TONE = {"stems": (0.82, 0.8), "blooms": (0.78, 0.82), "leaves": (0.9, 1.0), "vegetables": (0.92, 1.0)}
# Einfarbige Flecken in den leeren Ecken der Bögen, für Stäbe und Früchte
SPOTS = {"wood": (118, 98, 74), "tomato-red": (168, 40, 22), "tomato-green": (110, 128, 52), "berry": (160, 22, 26)}
BLOOMS = ["peony-bloom", "rose-bloom", "lily", "daisy-bloom", "cranesbill-bloom", "marigold", "primrose", "iris"]
VEGETABLES = ["lettuce", "kohlrabi", "tomato", "strawberry", "carrot", "rhubarb", "potato", "zucchini"]
# Bogen: Vorlage, Namen, Spalten und Zeilen der Vorlage, erste Zeile im Bogen, Zellen dort
PAGES = {
    "border": [("stems", STEMS, (8, 1), 0, (256, 1024)), ("leaves", LEAVES, (4, 2), 1024, (512, 512))],
    "vegetable": [("vegetables", VEGETABLES, (4, 2), 0, (512, 1024))],
    "blossom": [("blooms", BLOOMS, (4, 2), 0, (512, 512)), ("leaves", LEAVES, (4, 2), 1024, (512, 512))],
}


def pack():
    """Bögen und je Bogen und Name: Ausschnitt (u0, v0, u1, v1), v von unten, und Breite zu Höhe"""
    pages, cells = {}, {}
    for page, parts in PAGES.items():
        sheet = np.zeros((SIZE, SIZE, 4), np.uint8)
        cells[page] = {}
        for source, names, (columns, rows), top, (w, h) in parts:
            image = Image.open(SOURCE / f"{source}.webp").convert("RGBA")
            cw, ch = image.width / columns, image.height / rows
            for i, name in enumerate(names):
                c, r = i % columns, i // columns
                own = image.crop((round(c * cw), round(r * ch), round((c + 1) * cw), round((r + 1) * ch)))
                box = own.getchannel("A").point(lambda a: 255 * (a > 60)).getbbox()
                own = own.crop(box)
                # Farbe über den Rand hinaus fortsetzen, sonst säumen helle Kanten jedes Blatt
                a = np.asarray(own).copy()
                near = ndimage.distance_transform_edt(a[..., 3] < 200, return_distances=False, return_indices=True)
                a[..., :3] = a[..., :3][tuple(near)]
                rich, bright = {"delphinium": (0.92, 0.76), "froth": (0.55, 0.66)}.get(name, TONE[source])
                grey = a[..., :3] @ np.array([0.3, 0.59, 0.11])
                a[..., :3] = np.clip((grey[..., None] + (a[..., :3] - grey[..., None]) * rich) * bright, 0, 255)
                if name == "delphinium":
                    # Die Vorlage ist hellblau und bleicht im Abendlicht aus. Im Garten steht meist die dunkelblaue Sorte
                    petal = a[..., 2] > a[..., 1] * 1.08
                    a[petal, :3] = (a[petal, :3] * [0.55, 0.6, 0.9]).astype(np.uint8)
                    # Die Spitze trägt geschlossene, grünlich graue Knospen, auf der Vorlage leuchten sie fast weiß
                    high = np.linspace(1, 0, len(a))[:, None]
                    bud = np.clip((high - 0.45) / 0.3, 0, 1) * ~petal
                    a[..., :3] = (a[..., :3] * (1 - bud[..., None] * [0.52, 0.42, 0.55])).astype(np.uint8)
                iw, ih = w - 2 * PAD, h - 2 * PAD
                color = Image.fromarray(a[..., :3]).resize((iw, ih), Image.LANCZOS)
                alpha = Image.fromarray(a[..., 3]).resize((iw, ih), Image.LANCZOS)
                x, y = (i % (SIZE // w)) * w + PAD, top + (i // (SIZE // w)) * h + PAD
                full = np.pad(np.asarray(color), ((PAD, PAD), (PAD, PAD), (0, 0)), mode="edge")
                sheet[y - PAD:y + ih + PAD, x - PAD:x + iw + PAD, :3] = full
                sheet[y:y + ih, x:x + iw, 3] = np.asarray(alpha)
                cells[page][name] = ((x / SIZE, 1 - (y + ih) / SIZE, (x + iw) / SIZE, 1 - y / SIZE), own.width / own.height)
        w, h = parts[0][4]
        for i, (name, color) in enumerate(SPOTS.items()):
            x, y = (i + 1) * w, SIZE - PAD
            sheet[y:y + PAD, x - PAD:x + PAD] = (*color, 255)
            cells[page][name] = ((x / SIZE, 1 - (y + PAD * 0.6) / SIZE, (x + 1) / SIZE, 1 - (y + PAD * 0.5) / SIZE), 1.0)
        pages[page] = sheet
    return pages, cells


class Plant:
    def __init__(self, cells, seed):
        self.cells, self.points, self.uvs, self.triangles = cells, [], [], []
        self.r = np.random.default_rng(seed)

    def grid(self, points, uvs, columns):
        start = len(self.points)
        self.points += [tuple(p) for p in points]
        self.uvs += [tuple(u) for u in uvs]
        for j in range(len(points) // columns - 1):
            for i in range(columns - 1):
                a = start + j * columns + i
                self.triangles += [(a, a + 1, a + columns), (a + 1, a + columns + 1, a + columns)]

    def leaf(self, name, foot, yaw, lean, length, bend=0.6, fold=0.25, wide=1.0, steps=3):
        """Blatt, das unter `lean` (0 senkrecht) startet und sich um `bend` überneigt; `fold` hebt die Ränder."""
        (u0, v0, u1, v1), aspect = self.cells[name]
        half = length * aspect * wide / 2
        out, side = np.array([math.cos(yaw), 0, math.sin(yaw)]), np.array([-math.sin(yaw), 0, math.cos(yaw)])
        p, points, uvs = np.array(foot, float), [], []
        for j in range(steps + 1):
            t = j / steps
            angle = lean + bend * t
            along = out * math.sin(angle) + np.array([0, math.cos(angle), 0])
            up = -out * math.cos(angle) + np.array([0, math.sin(angle), 0])
            for s in (-1, 0, 1):
                points.append(p + side * s * half * (1 - 0.12 * fold) + up * abs(s) * half * fold)
                uvs.append((u0 + (u1 - u0) * (s + 1) / 2, v0 + (v1 - v0) * t))
            p = p + along * length / steps
        self.grid(points, uvs, 3)

    def stem(self, name, foot, yaw, lean, height, wide=1.0, steps=2):
        """Blütenstiel aus zwei gekreuzten Flächen"""
        (u0, v0, u1, v1), aspect = self.cells[name]
        half = height * aspect * wide / 2
        out = np.array([math.cos(yaw), 0, math.sin(yaw)])
        turn = self.r.uniform(0, math.pi)
        for k in range(2):
            side = np.array([math.cos(turn + k * math.pi / 2), 0, math.sin(turn + k * math.pi / 2)])
            points, uvs = [], []
            for j in range(steps + 1):
                t = j / steps
                spine = np.array(foot, float) + out * math.sin(lean) * height * t * (0.55 + 0.45 * t) + np.array([0, height * t * math.cos(lean * 0.7), 0])
                for s in (-1, 1):
                    points.append(spine + side * s * half)
                    uvs.append((u0 + (u1 - u0) * (s + 1) / 2, v0 + (v1 - v0) * t))
            self.grid(points, uvs, 2)

    def stalk(self, foot, tip, width=0.007):
        """Dünner Stiel, Farbe aus der Mitte des schmalen Blatts"""
        if "blade" not in self.cells:
            (u0, v0, _, _), _ = self.cells["tomato-green"]
            u1, v1 = u0, v0
        else:
            (u0, v0, u1, v1), _ = self.cells["blade"]
        u, foot, tip = (u0 + u1) / 2, np.array(foot, float), np.array(tip, float)
        middle = foot * 0.5 + tip * 0.5 + (tip - foot) * [-0.12, 0.04, -0.12]
        for side in ([1, 0, 0], [0, 0, 1]):
            points = [p + np.array(side) * s * width / 2 for p in (foot, middle, tip) for s in (-1, 1)]
            self.grid(points, [(u + s * (u1 - u0) * 0.12, v0 + (v1 - v0) * t) for t in (0.3, 0.5, 0.7) for s in (-1, 1)], 2)

    def pole(self, foot, height, width=0.014, name="wood"):
        (u0, v0, _, _), _ = self.cells[name]
        for side in ([1, 0, 0], [0, 0, 1]):
            points = [np.array(foot, float) + [0, y, 0] + np.array(side) * s * width / 2 for y in (0, height) for s in (-1, 1)]
            self.grid(points, [(u0, v0)] * 4, 2)

    def fruit(self, name, at, radius):
        """Kugel aus acht Dreiecken"""
        (u0, v0, _, _), _ = self.cells[name]
        start = len(self.points)
        self.points += [tuple(np.array(at, float) + np.array(d) * radius) for d in ([1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1], [0, 1, 0], [0, -1, 0])]
        self.uvs += [(u0, v0)] * 6
        for k in range(4):
            a, b = start + k, start + (k + 1) % 4
            self.triangles += [(b, a, start + 4), (a, b, start + 5)]

    def bloom(self, name, at, yaw, lean, radius, dish=0.3, share=1.0):
        """Schale aus acht Dreiecken; `lean` 0 schaut nach oben. `share` < 1 nimmt nur die Mitte des Bildes."""
        (u0, v0, u1, v1), aspect = self.cells[name]
        n = np.array([math.sin(lean) * math.cos(yaw), math.cos(lean), math.sin(lean) * math.sin(yaw)])
        a = np.cross(n, [0.3, 0.1, 0.95])
        a /= np.linalg.norm(a)
        b = np.cross(n, a)
        turn, start = self.r.uniform(0, 6.3), len(self.points)
        self.points.append(tuple(np.array(at, float) - n * dish * radius))
        self.uvs.append(((u0 + u1) / 2, (v0 + v1) / 2))
        for k in range(8):
            w = turn + k * math.pi / 4
            reach = 1.07 * radius
            self.points.append(tuple(np.array(at, float) + (a * math.cos(w) + b * math.sin(w)) * reach + n * self.r.uniform(-0.1, 0.1) * radius))
            self.uvs.append(((u0 + u1) / 2 + math.cos(w) * (u1 - u0) / 2 * 1.05 * share, (v0 + v1) / 2 + math.sin(w) * (v1 - v0) / 2 * 1.05 * share))
        self.triangles += [(start, start + 1 + (k + 1) % 8, start + 1 + k) for k in range(8)]

    # ---- Bausteine

    def around(self, count, spread):
        """Gleichmäßig verteilte Füße, innen nach außen: Lage, Richtung nach außen, Abstand 0 bis 1"""
        for i in range(count):
            d = math.sqrt((i + 0.5) / count)
            yaw = i * 2.39996 + self.r.uniform(-0.35, 0.35)
            yield (math.cos(yaw) * d * spread, -0.01, math.sin(yaw) * d * spread), yaw, d

    def foliage(self, name, count, spread, length, lean=(0.15, 1.0), bend=0.7, **more):
        for foot, yaw, d in self.around(count, spread):
            size = length * self.r.uniform(0.75, 1.15)
            self.leaf(name, foot, yaw + self.r.uniform(-0.4, 0.4), lean[0] + (lean[1] - lean[0]) * d, size, bend * self.r.uniform(0.6, 1.3), **more)

    def shrub(self, name, stems, spread, height, leaves, length, low=0.25):
        """Stiele, die nach außen kippen und bis zur Spitze wechselständig beblättert sind"""
        for foot, yaw, d in self.around(stems, spread * 0.4):
            tip = np.array([foot[0] * 2.5, height * self.r.uniform(0.82, 1.1) * (1 - 0.3 * d * d), foot[2] * 2.5])
            self.stalk(foot, tip, 0.006)
            for k in range(leaves):
                t = low + (1 - low) * k / (leaves - 1)
                at = np.array(foot) + (tip - foot) * t
                last = k == leaves - 1
                self.leaf(name, at, yaw + k * 2.4 + self.r.uniform(-0.4, 0.4), 0.25 if last else self.r.uniform(0.7, 1.1), length * self.r.uniform(0.8, 1.15) * (1.1 - 0.3 * t), 0.7, fold=0.25)

    def spikes(self, name, count, spread, height, lean=0.3, **more):
        for foot, yaw, d in self.around(count, spread):
            self.stem(name, foot, yaw, lean * d * self.r.uniform(0.6, 1.3), height * self.r.uniform(0.78, 1.12), **more)

    def heads(self, name, count, spread, height, radius, full=1, foot=0.4, dish=0.3, nod=(0.1, 0.9)):
        """Blüten auf Stielen, `full` Schalen ineinander für gefüllte Blüten"""
        for (x, y, z), yaw, d in self.around(count, spread):
            tip = np.array([x, height * self.r.uniform(0.8, 1.1) * (1 - 0.2 * d * d), z])
            self.stalk((x * foot, 0, z * foot), tip)
            lean = nod[0] + (nod[1] - nod[0]) * d * self.r.uniform(0.5, 1.2)
            size = radius * self.r.uniform(0.82, 1.12)
            n = np.array([math.sin(lean) * math.cos(yaw), math.cos(lean), math.sin(lean) * math.sin(yaw)])
            for k in range(full):
                self.bloom(name, tip + n * size * (0.05 + 0.24 * k), yaw, lean, size * (1 - 0.24 * k), dish - 0.32 * k, 1 - 0.24 * k)


def lavender(p):
    p.foliage("blade", 26, 0.12, 0.2, (0.1, 0.95), 0.3, wide=0.5, steps=2)
    p.spikes("lavender", 30, 0.14, 0.44, 0.48, wide=0.8)

def salvia(p):
    p.foliage("mantle", 20, 0.14, 0.15, (0.2, 1.2))
    p.spikes("salvia", 13, 0.13, 0.52, 0.42, wide=0.8)

def catmint(p):
    p.foliage("cranesbill", 12, 0.16, 0.12, (0.5, 1.25))
    p.spikes("catmint", 20, 0.18, 0.38, 0.6, wide=0.8)

def delphinium(p):
    p.foliage("cranesbill", 26, 0.13, 0.21, (0.15, 1.1), fold=0.3)
    # Zwei hohe Kerzen in voller Blüte, dazu späte Seitentriebe, kürzer und etwas schräger
    p.spikes("delphinium", 2, 0.05, 0.92, 0.1, wide=0.54, steps=3)
    p.spikes("delphinium", 2, 0.12, 0.72, 0.16, wide=0.58, steps=3)
    p.spikes("delphinium", 2, 0.15, 0.48, 0.26, wide=0.6, steps=3)

def foxglove(p):
    p.foliage("hosta", 16, 0.08, 0.2, (0.5, 1.25), wide=0.75)
    p.spikes("foxglove", 4, 0.09, 0.9, 0.12, steps=3)

def yarrow(p):
    p.foliage("feather", 20, 0.13, 0.2, (0.2, 1.0), wide=0.7)
    p.spikes("yarrow", 10, 0.13, 0.6, 0.32, wide=0.8)

def mantle(p):
    p.foliage("mantle", 24, 0.17, 0.19, (0.15, 1.1), 0.75, fold=0.4)
    p.spikes("froth", 8, 0.17, 0.33, 0.7)

def hosta(p):
    p.foliage("hosta", 34, 0.12, 0.27, (0.15, 1.05), 0.95, fold=0.3, steps=4)

def peony(p):
    p.shrub("peony", 15, 0.24, 0.52, 7, 0.17)
    p.heads("peony-bloom", 5, 0.24, 0.55, 0.042, full=3)

def rose(p):
    for foot, yaw, d in p.around(9, 0.1):
        tip = (math.cos(yaw) * (0.1 + 0.22 * d), p.r.uniform(0.5, 0.8), math.sin(yaw) * (0.1 + 0.22 * d))
        p.stalk(foot, tip, 0.011)
        for k in range(9):
            t = 0.2 + 0.095 * k
            p.leaf("rose", [foot[0] + (tip[0] - foot[0]) * t, tip[1] * t, foot[2] + (tip[2] - foot[2]) * t], yaw + k * 2.4, 0.7, 0.115, 0.7)
    p.heads("rose-bloom", 7, 0.3, 0.78, 0.028, full=3, foot=0.7)

def daylily(p):
    p.foliage("blade", 34, 0.1, 0.62, (0.08, 0.6), 1.5, fold=0.6, wide=0.75, steps=4)
    p.heads("lily", 8, 0.2, 0.68, 0.036, foot=0.2, dish=0.6, nod=(0.5, 1.2))

def daisy(p):
    p.foliage("feather", 26, 0.16, 0.26, (0.1, 1.1), wide=0.6)
    p.heads("daisy-bloom", 22, 0.24, 0.56, 0.028, foot=0.45, dish=0.1)

def cranesbill(p):
    p.foliage("cranesbill", 34, 0.24, 0.2, (0.1, 1.1), 0.8, fold=0.35)
    p.heads("cranesbill-bloom", 22, 0.29, 0.35, 0.021, foot=0.7, dish=0.35)

def marigold(p):
    p.foliage("hosta", 26, 0.11, 0.14, (0.1, 1.1), 0.5, wide=0.55, steps=2)
    p.heads("marigold", 9, 0.14, 0.32, 0.023, full=2, foot=0.5, dish=0.15)

def iris(p):
    p.foliage("sword", 20, 0.12, 0.52, (0.05, 0.4), 0.3, wide=0.7, fold=0.15)
    p.heads("iris", 5, 0.13, 0.7, 0.044, full=1, foot=0.6, dish=0.2, nod=(1.1, 1.45))


def lettuce(p):
    p.foliage("lettuce", 9, 0.03, 0.17, (0.75, 1.15), 0.35, fold=0.5)
    p.foliage("lettuce", 9, 0.025, 0.14, (0.2, 0.7), 0.1, fold=0.8)

def kohlrabi(p):
    p.foliage("kohlrabi", 11, 0.035, 0.32, (0.15, 0.75), 0.7, fold=0.35)

def tomato(p):
    """An einem Stab gezogen"""
    p.pole((0.02, 0, 0), 1.4)
    for k in range(34):
        t = (k + 1) / 35
        p.leaf("tomato", (0, 0.1 + 1.1 * t, 0), k * 2.4, p.r.uniform(0.6, 1.0), 0.33 * (1 - 0.4 * t), 0.9, fold=0.3)
    for k in range(6):
        yaw, y = k * 2.1, 0.26 + 0.13 * k
        for j in range(3):
            p.fruit("tomato-red" if k < 4 else "tomato-green", (math.cos(yaw) * 0.09 + p.r.uniform(-0.025, 0.025), y - j * 0.045, math.sin(yaw) * 0.09 + p.r.uniform(-0.025, 0.025)), 0.027)

def strawberry(p):
    p.foliage("strawberry", 20, 0.07, 0.19, (0.25, 1.15), 0.5, fold=0.45)
    for foot, yaw, d in p.around(6, 0.15):
        p.fruit("berry", (foot[0], 0.018, foot[2]), 0.014)

def carrot(p):
    p.foliage("carrot", 7, 0.012, 0.27, (0.1, 0.6), 0.6, fold=0.3)

def rhubarb(p):
    p.foliage("rhubarb", 15, 0.1, 0.58, (0.3, 0.9), 0.75, fold=0.3, steps=4)

def potato(p):
    p.shrub("potato", 7, 0.22, 0.42, 7, 0.17, low=0.15)

def zucchini(p):
    p.foliage("zucchini", 16, 0.06, 0.46, (0.15, 0.95), 0.8, fold=0.35, steps=4)


# Modell: Bogen und Bauplan
PLANTS = {
    "border": [lavender, salvia, catmint, delphinium, foxglove, yarrow, mantle, hosta],
    "vegetable": [lettuce, kohlrabi, tomato, strawberry, carrot, rhubarb, potato, zucchini],
    "blossom": [peony, rose, daylily, daisy, cranesbill, marigold, iris],
}
MODELS = {f"garden-{f.__name__}": page for page, plans in PLANTS.items() for f in plans}


def grow():
    """Je Modell: Bogen, Punkte (n,3), Dreiecke (m,3), Texturlage (n,2)"""
    _, cells = pack()
    for page, plans in PLANTS.items():
        for i, plan in enumerate(plans):
            p = Plant(cells[page], 700 + i * 13 + len(page))
            plan(p)
            yield f"garden-{plan.__name__}", page, np.array(p.points), np.array(p.triangles), np.array(p.uvs)
