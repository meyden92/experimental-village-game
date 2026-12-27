"""Pflanzen der Felder und Feldraine: python tools/fields/plants.py [Ordner mit den Vorlagen]

Schneidet die Blattbögen (Magenta als Hintergrund) aus, baut daraus Modelle in Metern und rendert für die
Ferne Bilder ganzer Pflanzen. Ergebnis in public/fields/: plants.webp (Farbe und Deckung), plants.bin, plants.json.
Braucht bpy 5.3, numpy, scipy und pillow, läuft rund eine Minute. Die Vorlagen liegen im Projektordner
unter felder/vorlagen, Buchung 11 in docs/budget.md.
"""
import json
import math
import random
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np
from PIL import Image
from scipy import ndimage

SOURCE = Path(sys.argv[1] if len(sys.argv) > 1 else '/mnt/project-files/felder/vorlagen')
OUT = Path(__file__).resolve().parents[2] / 'public/fields'
ATLAS = 2048
PAD = 6
# Grannen je Gerstenähre
AWNS = 11
# Maß der gerenderten Bilder: Breite und Höhe in Metern, Pixel
CARDS = {
    'potato-card': (0.6, 0.38, 380, 241), 'maize-card': (0.84, 0.62, 380, 280),
    'wheat-card': (0.62, 0.9, 384, 557), 'barley-card': (0.62, 1.0, 384, 619),
}

smooth = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))


def cut_out(name):
    """Bild ohne Magenta, dazu die einzelnen Teile von links nach rechts und oben nach unten."""
    rgb = np.asarray(Image.open(SOURCE / f'{name}.png').convert('RGB')).astype(np.float32) / 255
    key = np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1]
    back = np.median(key[:40])
    alpha = 1 - smooth(0.18 * back, 0.62 * back, key)
    # Magenta, das durch Ränder schimmert, herausrechnen
    spill = np.clip(key, 0, None) * (alpha < 0.999)
    clean = rgb - np.stack([spill, np.zeros_like(spill), spill], -1)
    if name == 'aehren':
        # Schlagschatten auf dem Bogen
        alpha *= smooth(0.05, 0.14, clean[..., 1] - clean[..., 2] * 0.55)
    solid = ndimage.binary_dilation(alpha > 0.4, iterations=9 if name in ('aehren', 'rain') else 3)
    label, _ = ndimage.label(solid)
    boxes = [b for i, b in enumerate(ndimage.find_objects(label), 1) if (label[b] == i).sum() > 9000]
    rows = 2 if name == 'rain' else 1
    boxes.sort(key=lambda b: ((b[0].stop * rows - 1) // rgb.shape[0], b[1].start))
    pieces = []
    for b in boxes:
        own = label[b] == np.bincount(label[b][label[b] > 0]).argmax()
        a = alpha[b] * own
        rows_on, cols_on = np.where(a.max(1) > 0.4)[0], np.where(a.max(0) > 0.4)[0]
        crop = np.s_[rows_on[0]:rows_on[-1] + 1, cols_on[0]:cols_on[-1] + 1]
        image = np.dstack([clean[b][crop], a[crop]])
        pieces.append(Image.fromarray((np.clip(image, 0, 1) * 255).astype(np.uint8)))
    return pieces


def greened(image):
    """An Grannen und feinen Halmen bleibt Magenta im Halbdurchsichtigen: Rot und Blau an Grün binden."""
    a = np.asarray(image).copy()
    a[..., 0] = np.minimum(a[..., 0], a[..., 1] * 1.02)
    a[..., 2] = np.minimum(a[..., 2], a[..., 1] * 0.86)
    return Image.fromarray(a)


def evened(image):
    """Die Maisblätter der Vorlage tragen Schatten ihrer Wellen, im Spiel sähen sie wie dunkle Flecken aus."""
    a = np.asarray(image).astype(np.float32)
    mask = (a[..., 3] > 128).astype(np.float32)
    light = a[..., :3].mean(2) * mask
    height, width = mask.shape
    reach = (height * 0.02, width * 0.09)
    local = ndimage.gaussian_filter(light, reach) / np.maximum(ndimage.gaussian_filter(mask, reach), 1e-3)
    along = (height * 0.25, width * 0.09)
    usual = ndimage.gaussian_filter(light, along) / np.maximum(ndimage.gaussian_filter(mask, along), 1e-3)
    a[..., :3] *= np.clip(usual / np.maximum(local, 1), 0.6, 1.8)[..., None]
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def fresh_edge(image, share=0.06):
    """Maisblätter der Vorlage haben gelbbraune Ränder. Der Rand übernimmt die Farbe von weiter innen."""
    a = np.asarray(image).copy()
    depth = share * a.shape[1]
    core = ndimage.distance_transform_edt(a[..., 3] > 128) > depth
    near = ndimage.distance_transform_edt(~core, return_indices=True)[1]
    a[..., :3] = np.where(core[..., None], a[..., :3], a[near[0], near[1], :3])
    return Image.fromarray(a)


def bald(image):
    """Nur die Körner der Gerstenähre. Die Grannen sind im Modell echte dünne Streifen, als Bild hätten sie Treppen."""
    a = np.asarray(image).copy()
    solid = ndimage.binary_opening(a[..., 3] > 128, iterations=max(2, round(a.shape[1] * 0.085)))
    label, _ = ndimage.label(solid)
    solid = label == np.bincount(label[label > 0]).argmax()
    a[..., 3] = a[..., 3] * ndimage.binary_dilation(solid, iterations=2)
    # Ohne die feinen Grannen daneben wirken die Körner sonst grell.
    a[..., :3] = a[..., :3] * [0.86, 0.8, 0.86]
    rows, cols = np.where(a[..., 3].max(1) > 100)[0], np.where(a[..., 3].max(0) > 100)[0]
    return Image.fromarray(a[rows[0]:rows[-1] + 1, cols[0]:cols[-1] + 1])


def june(image):
    """Die Stauden der Vorlage blühen rostrot. Anfang Juni sind ihre Rispen erst grünlich braun."""
    a = np.asarray(image).astype(np.float32)
    ripe = np.clip((a[..., 0] / np.maximum(a[..., 1], 1) - 1.05) / 0.5, 0, 1)
    a[..., 0] *= 1 - 0.42 * ripe
    a[..., 1] *= 1 + 0.12 * ripe
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def warmed(image, red=1.08, blue=0.62):
    """Die Bögen zeigen Getreide blaugrün, im Schatten unter blauem Himmel wirkte es türkis."""
    a = np.asarray(image).astype(np.float32)
    a[..., 0] *= red
    a[..., 2] *= blue
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def whitened(image):
    a = np.asarray(image).copy()
    a[..., 1] = np.maximum(a[..., 1], np.minimum(a[..., 0], a[..., 2]))
    return Image.fromarray(a)


class Atlas:
    def __init__(self):
        self.image = np.zeros((ATLAS, ATLAS, 4), np.uint8)
        self.boxes = {}
        self.x = self.y = self.row = 0

    def add(self, name, image, width, height):
        if self.x + width + 2 * PAD > ATLAS:
            self.x, self.y, self.row = 0, self.y + self.row, 0
        if self.y + height + 2 * PAD > ATLAS:
            raise SystemExit(f'{name} passt nicht mehr in den Bogen')
        # Mit Deckung gewichtet verkleinern, sonst färbt der Hintergrund die Ränder
        a = np.asarray(image).astype(np.float32) / 255
        weighted = [Image.fromarray(a[..., c] * a[..., 3] if c < 3 else a[..., 3]).resize((width, height), Image.LANCZOS) for c in range(4)]
        w = [np.clip(np.asarray(i), 0, 1) for i in weighted]
        small = np.dstack([*(np.where(w[3] > 0.02, w[c] / np.maximum(w[3], 0.02), 0) for c in range(3)), w[3]])
        x, y = self.x + PAD, self.y + PAD
        self.image[y:y + height, x:x + width] = np.round(np.clip(small, 0, 1) * 255)
        self.boxes[name] = (x / ATLAS, y / ATLAS, (x + width) / ATLAS, (y + height) / ATLAS)
        self.x += width + 2 * PAD
        self.row = max(self.row, height + 2 * PAD)

    def bled(self):
        """Farbe läuft unter den durchsichtigen Rand, sonst werden Mipmaps dunkel."""
        near = ndimage.distance_transform_edt(self.image[..., 3] < 90, return_distances=False, return_indices=True)
        out = self.image.copy()
        out[..., :3] = self.image[..., :3][near[0], near[1]]
        return Image.fromarray(out)


class Model:
    def __init__(self):
        self.position, self.normal, self.uv, self.shade, self.index = [], [], [], [], []

    def vertex(self, p, n, uv, shade):
        self.position.append(p)
        self.normal.append(n / max(np.linalg.norm(n), 1e-6))
        self.uv.append(uv)
        self.shade.append(shade)
        return len(self.shade) - 1

    def ribbon(self, spine, across, widths, box, columns=1, fold=0.0, shade=lambda p: 1.0, flip=False):
        """Blatt entlang einer Mittellinie, u quer, v vom Stiel (unten im Bild) zur Spitze."""
        spine, n = np.array(spine, float), len(spine)
        length = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(spine, axis=0), axis=1))])
        u0, v0, u1, v1 = box
        if flip:
            u0, u1 = u1, u0
        rows = []
        for i in range(n):
            along = spine[min(i + 1, n - 1)] - spine[max(i - 1, 0)]
            side = np.array(across[i] if np.ndim(across) == 2 else across, float)
            up = np.cross(side, along)
            up /= max(np.linalg.norm(up), 1e-6)
            if up[1] < 0:
                up = -up
            row = []
            for c in range(columns + 1):
                s = c / columns * 2 - 1
                p = spine[i] + side * s * widths[i] / 2 + up * abs(s) * widths[i] / 2 * fold
                normal = up - side * s * fold * 0.8
                v = length[i] / length[-1]
                row.append(self.vertex(p, normal, (u0 + (u1 - u0) * (s + 1) / 2, v1 + (v0 - v1) * v), shade(p)))
            rows.append(row)
        for a, b in zip(rows, rows[1:]):
            for c in range(columns):
                self.index += [a[c], a[c + 1], b[c], a[c + 1], b[c + 1], b[c]]

    def awn(self, root, end, spot, rank, shade):
        """Granne als Linie ohne eigene Breite. Der Shader dreht sie zur Kamera und macht sie nie schmaler als ein Pixel.
        In `normal` steht ihre Richtung, in `shade` zusätzlich 2 * (1 + Seite + 2 * Rang), siehe AWN in src/fields/materials.ts."""
        a, b, c, d = (self.vertex(p, end - root, spot, shade(p) + 2 * (1 + side + 2 * rank)) for p in (root, end) for side in (0, 1))
        self.index += [a, b, c, b, d, c]

    def straw(self, foot, top, spot, shade):
        """Halm als eine Linie wie eine Granne. Rang 8 heißt: so breit wie ein Halm und immer da.
        Unten fast schwarz, denn ohne Rückseiten fehlt ihm dort das Dunkel eines runden Halms."""
        self.awn(foot, top, spot, 8, lambda p: 0.02 if p is foot else shade(p))

    def stalk(self, spine, radius, box, shade, sides=3):
        """Dünner Stängel, die Farbe kommt aus der Mitte eines Blatts."""
        u, v = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
        rings = []
        for i, p in enumerate(spine):
            r = radius[i]
            rings.append([self.vertex(np.array(p) + (math.cos(a) * r, 0, math.sin(a) * r), np.array([math.cos(a), 0.15, math.sin(a)]), (u, v), shade(p))
                          for a in (k * 2 * math.pi / sides for k in range(sides))])
        for a, b in zip(rings, rings[1:]):
            for k in range(sides):
                m = (k + 1) % sides
                self.index += [a[k], b[k], a[m], a[m], b[k], b[m]]


def potato(box, leaves, stems, segments, columns, seed):
    """Staude aus mehreren Trieben, Blätter ringsum, außen hängend."""
    r, m = random.Random(seed), Model()
    shade = lambda p: 0.42 + 0.58 * min(1, max(0, p[1]) / 0.2) * (0.75 + 0.25 * min(1, math.hypot(p[0], p[2]) / 0.12))
    for s in range(stems):
        turn = s * 2 * math.pi / stems + r.uniform(-0.3, 0.3)
        reach, tall = (0.0, 0.185) if s == 0 else (r.uniform(0.06, 0.12), r.uniform(0.15, 0.23))
        top = np.array([math.cos(turn) * reach, tall, math.sin(turn) * reach])
        foot = np.array([math.cos(turn) * 0.015, -0.03, math.sin(turn) * 0.015])
        if segments > 2:
            m.stalk([foot, (foot + top) / 2 * (1, 1.1, 1), top], [0.006, 0.005, 0.003], box('potato0', stalk=True), shade)
        for k in range(leaves):
            t = (k + 0.7) / leaves
            start = foot + (top - foot) * (0.25 + 0.75 * t)
            angle = turn + k * 2.4 + r.uniform(-0.35, 0.35)
            length = r.uniform(0.18, 0.25) * (1.08 - 0.3 * t)
            # Kein Blatt steht senkrecht, sonst sticht es aus dem Bestand heraus.
            rise = 0.25 + 0.42 * t + r.uniform(-0.12, 0.12)
            spine, p, pitch = [start], start.copy(), rise
            for _ in range(segments):
                p = p + np.array([math.cos(angle) * math.cos(pitch), math.sin(pitch), math.sin(angle) * math.cos(pitch)]) * length / segments
                pitch -= (1.15 + r.uniform(0, 0.3)) / segments
                spine.append(p.copy())
            roll = r.uniform(-0.3, 0.3)
            side = np.array([-math.sin(angle), roll, math.cos(angle)])
            m.ribbon(spine, side / np.linalg.norm(side), [length * 0.5] * len(spine), box(f'potato{r.randrange(4)}'), columns, 0.22, shade, r.random() < 0.5)
    return m


def maize(box, leaves, segments, columns, seed):
    """Junger Mais: Blätter wechselständig in einer Ebene, bogig überhängend."""
    r, m = random.Random(seed), Model()
    shade = lambda p: 0.5 + 0.5 * min(1, max(0, p[1]) / 0.28)
    tall = 0.29
    spine, radius = [(0, -0.03, 0)], [0.0115]
    if columns > 1:
        # Jede Blattscheide umhüllt den Stängel und endet mit einer kleinen Stufe.
        for k in range(leaves - 2):
            h = tall * (0.16 + 0.82 * k / (leaves - 1))
            wide = 0.0112 - 0.0055 * h / tall
            spine += [(0, h - 0.003, 0), (0, h + 0.004, 0)]
            radius += [wide + 0.0016, wide - 0.0008]
    m.stalk([*spine, (0, tall, 0)], [*radius, 0.0045], box('maize0', stalk=True), shade, 6 if columns > 1 else 3)
    for k in range(leaves):
        t = k / (leaves - 1)
        angle = (k % 2) * math.pi + r.uniform(-0.35, 0.35)
        length = 0.2 + 0.32 * math.sin(math.pi * (0.2 + 0.62 * t)) + r.uniform(-0.03, 0.03)
        p, pitch = np.array([0, tall * (0.16 + 0.82 * t), 0.0]), 0.75 + 0.62 * t + r.uniform(-0.1, 0.1)
        bend = (1.75 - 0.75 * t) / segments
        spine = [p]
        for s in range(segments):
            p = p + np.array([math.cos(angle) * math.cos(pitch), math.sin(pitch), math.sin(angle) * math.cos(pitch)]) * length / segments
            pitch -= bend * (0.5 + s / segments)
            spine.append(p)
        twist = r.uniform(-0.5, 0.5)
        across = [[-math.sin(angle) * math.cos(twist * i / segments), math.sin(twist * i / segments), math.cos(angle) * math.cos(twist * i / segments)] for i in range(segments + 1)]
        m.ribbon(spine, across, [0.058] * (segments + 1), box(f'maize{k % 3}'), columns, 0.35, shade, r.random() < 0.5)
    return m


def cereal(box, kind, stems, size, seed, lean_to=0):
    """Horst aus Halmen mit Ähre und zwei bis drei Blättern, steht auf einem Quadrat der Kante `size`.
    `lean_to` 1 ist die sparsame Form ab einigen Metern, 2 die für den Schatten. Jeder Halm steht dort, wo er in der vollen Form steht."""
    steps = 2 if lean_to else 4
    r, m = random.Random(seed), Model()
    tall = 0.72 if kind == 'wheat' else 0.76
    shade = lambda p: 0.2 + 0.8 * min(1, max(0, p[1]) / (tall * 0.9)) ** 1.3
    for s in range(stems):
        x, z = ((s * 0.7549 + r.random() * 0.1) % 1 - 0.5) * size, ((s * 0.5698 + r.random() * 0.1) % 1 - 0.5) * size
        high, turn = tall * r.uniform(0.84, 1.08), r.uniform(0, 2 * math.pi)
        if kind == 'barley':
            # Reife Gerste nickt in eine Richtung, scatter.ts dreht sie je Feld mit dem Wind.
            turn = r.gauss(0, 0.9)
        lean = r.uniform(0.02, 0.13)
        at = lambda t: np.array([x + math.cos(turn) * lean * t * t, high * t, z + math.sin(turn) * lean * t * t])
        if lean_to:
            m.straw(at(0) - (0, 0.03, 0), at(1), box('blade0', stalk=True)[:2], shade)
        else:
            m.stalk([at(0) - (0, 0.03, 0), at(0.55), at(1)], [0.0022, 0.002, 0.0014], box('blade0', stalk=True), shade)
        ear = 0.092 if kind == 'wheat' else 0.085
        ratio = box.ratio(f'{kind}0')
        nod = 0.0 if kind == 'wheat' else r.uniform(0.05, 0.85)
        tip = at(1) + np.array([math.cos(turn) * math.sin(nod), math.cos(nod), math.sin(turn) * math.sin(nod)]) * ear
        spin, name = r.uniform(0, math.pi), f'{kind}{r.randrange(3)}'
        for k in range(2):
            side = np.array([math.cos(spin + k * math.pi / 2), 0, math.sin(spin + k * math.pi / 2)])
            m.ribbon([at(0.985), tip], side, [ear * ratio] * 2, box(name), 1, 0, shade)
        if kind == 'barley':
            u0, v0, u1, v1 = box(name)
            spot = ((u0 + u1) / 2, v0 + (v1 - v0) * 0.3)
            axis = (tip - at(0.985)) / np.linalg.norm(tip - at(0.985))
            for k in range(AWNS):
                a, t = spin + k * 2.39996, (k + 0.5) / AWNS
                out = np.array([math.cos(a), 0, math.sin(a)])
                out -= axis * out.dot(axis)
                root = at(0.985) + (tip - at(0.985)) * (0.15 + 0.83 * t) + out * 0.003
                end = root + (axis + out * r.uniform(0.08, 0.26)) * r.uniform(0.09, 0.125)
                # Der Shader blendet mit der Entfernung hohe Ränge aus, die sparsamen Formen lassen sie gleich weg.
                if k * 5 % 8 < (8, 5, 2)[lean_to]:
                    m.awn(root, end, spot, k * 5 % 8, shade)
        for k in range(3 if s % 2 else 2):
            angle, t = turn + k * 2.6 + r.uniform(-0.5, 0.5), 0.86 - 0.26 * k
            length = r.uniform(0.15, 0.23)
            p, pitch = at(t), r.uniform(0.7, 1.15)
            spine = [p]
            for _ in range(4):
                p = p + np.array([math.cos(angle) * math.cos(pitch), math.sin(pitch), math.sin(angle) * math.cos(pitch)]) * length / 4
                pitch -= r.uniform(0.35, 0.6)
                spine.append(p)
            if k < (3, 2, 2)[lean_to]:
                m.ribbon(spine[::4 // steps], np.array([-math.sin(angle), 0.15, math.cos(angle)]), [0.0125] * (steps + 1), box(f'blade{k}'), 1, 0, shade)
    return m


def crossed(box, name, width, height, planes, rows=2, shade=lambda p: 1.0):
    """Gekreuzte Bilder einer ganzen Pflanze, leicht gewölbt."""
    m = Model()
    for k in range(planes):
        a = k * math.pi / planes + 0.3
        side = np.array([math.cos(a), 0, math.sin(a)])
        out = np.array([-math.sin(a), 0, math.cos(a)]) * width * 0.08
        spine = [np.array([0, height * i / rows - 0.01, 0]) + out * math.sin(math.pi * i / rows * 0.7) for i in range(rows + 1)]
        first = len(m.shade)
        m.ribbon(spine, side, [width] * (rows + 1), box(name), 1, 0, shade)
        for i in range(first, len(m.shade)):
            m.normal[i] = np.array([m.position[i][0], 0.35 + height * 0.5, m.position[i][2]]) / np.linalg.norm([m.position[i][0], 0.35 + height * 0.5, m.position[i][2]])
    return m


def tussock(box, name, ratio, height, count, seed):
    """Horst aus vielen schmalen Bildern, ringsum nach außen geneigt. Das Bild allein hätte viel zu grobe Rispen."""
    r, m = random.Random(seed), Model()
    for k in range(count):
        a, tall = k * 2.39996, height * r.uniform(0.62, 1.05)
        out = np.array([math.cos(a), 0, math.sin(a)])
        foot, lean = out * 0.03 * math.sqrt(k), r.uniform(0.05, 0.24) * tall
        spine = [foot + out * lean * t * t + np.array([0, tall * t - 0.01, 0]) for t in (0, 0.55, 1)]
        turn = a + r.uniform(0.6, 2.4)
        first = len(m.shade)
        m.ribbon(spine, np.array([math.cos(turn), 0, math.sin(turn)]), [tall * ratio * 0.42] * 3, box(name), 1, 0, lambda p: 0.4 + 0.6 * min(1, max(0, p[1]) / height / 0.6), r.random() < 0.5)
        for i in range(first, len(m.shade)):
            n = np.array([m.position[i][0], 0.7, m.position[i][2]])
            m.normal[i] = n / np.linalg.norm(n)
    return m


def render(models, atlas_image, name, folder):
    """Bild einer Reihe von Modellen von der Seite, nur Farbe und Deckung. `models`: Modell und Lage x, z, Drehung."""
    width, height, px, py = CARDS[name]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    path = folder / 'atlas.png'
    if not path.exists():
        atlas_image.save(path)
    material = bpy.data.materials.new('p')
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    new = tree.nodes.new
    texture, emission, clear, mix, out, tone, times = (new(f'ShaderNode{n}') for n in ('TexImage', 'Emission', 'BsdfTransparent', 'MixShader', 'OutputMaterial', 'VertexColor', 'VectorMath'))
    texture.image = bpy.data.images.load(str(path))
    tone.layer_name, times.operation = 'shade', 'MULTIPLY'
    link = tree.links.new
    link(texture.outputs['Color'], times.inputs[0])
    link(tone.outputs['Color'], times.inputs[1])
    link(times.outputs[0], emission.inputs['Color'])
    link(texture.outputs['Alpha'], mix.inputs[0])
    link(clear.outputs[0], mix.inputs[1])
    link(emission.outputs[0], mix.inputs[2])
    link(mix.outputs[0], out.inputs['Surface'])
    for i, (model, x, z, turn) in enumerate(models):
        mesh = bpy.data.meshes.new(str(i))
        p = np.array(model.position)
        c, s = math.cos(turn), math.sin(turn)
        points = np.stack([p[:, 0] * c + p[:, 2] * s + x, -(p[:, 2] * c - p[:, 0] * s) - z, p[:, 1]], 1)
        # Grannen stehen im Modell als Linien, hier bekommen sie ihre Breite quer zur Kamera.
        n, tone_of = np.array(model.normal), np.array(model.shade)
        code = np.floor(tone_of / 2)
        side = np.where(code > 0, ((code - 1) % 2) * 2 - 1, 0) * 0.0005
        flat = np.stack([-n[:, 1], n[:, 0] * c + n[:, 2] * s], 1)
        flat /= np.maximum(np.linalg.norm(flat, axis=1, keepdims=True), 1e-6)
        points[:, 0] += flat[:, 0] * side
        points[:, 2] += flat[:, 1] * side
        faces = np.array(model.index).reshape(-1, 3)
        mesh.from_pydata(points.tolist(), [], faces.tolist())
        uv, color = mesh.uv_layers.new(name='uv'), mesh.color_attributes.new('shade', 'FLOAT_COLOR', 'POINT')
        for loop in mesh.loops:
            u, v = model.uv[loop.vertex_index]
            uv.data[loop.index].uv = (u, 1 - v)
        for k, value in enumerate(tone_of - code * 2):
            color.data[k].color = (value, value, value, 1)
        mesh.materials.append(material)
        scene.collection.objects.link(bpy.data.objects.new(str(i), mesh))
    camera = bpy.data.cameras.new('c')
    camera.type, camera.ortho_scale = 'ORTHO', max(width, height)
    eye = bpy.data.objects.new('c', camera)
    eye.location, eye.rotation_euler = (0, -5, height / 2 - 0.01), (math.pi / 2, 0, 0)
    scene.collection.objects.link(eye)
    scene.camera = eye
    scene.render.engine = 'CYCLES'
    scene.cycles.samples, scene.cycles.use_denoising, scene.cycles.transparent_max_bounces = 24, False, 24
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y = px * 2, py * 2
    scene.view_settings.view_transform = 'Standard'
    scene.render.filepath = str(folder / f'{name}.png')
    scene.render.image_settings.color_mode = 'RGBA'
    bpy.ops.render.render(write_still=True)
    return Image.open(folder / f'{name}.png').convert('RGBA')


def main():
    atlas = Atlas()
    leaves = cut_out('kartoffel')
    straps = cut_out('blaetter')
    ears = cut_out('aehren')
    wild = cut_out('rain')
    print('Teile:', len(leaves), len(straps), len(ears), len(wild))
    assert (len(leaves), len(straps), len(ears), len(wild)) == (4, 6, 6, 8)
    straps[:3] = [fresh_edge(evened(i)) for i in straps[:3]]
    leaves, straps, ears = ([greened(i) for i in group] for group in (leaves, straps, ears))
    straps[:3] = [warmed(i, 0.92, 0.95) for i in straps[:3]]
    straps[3:], ears = [warmed(i) for i in straps[3:]], [warmed(i, 0.84, 0.78) for i in ears]
    for i in (3, 7):
        wild[i] = greened(wild[i])
    for i in (1, 2, 3):
        wild[i] = warmed(wild[i], 1.04, 0.7)
    for i in (0, 6):
        wild[i] = whitened(wild[i])
    for i, image in enumerate(leaves):
        # Vom langen Stiel bleibt nur ein kurzes Stück
        atlas.add(f'potato{i}', image.crop((0, 0, image.width, round(image.height * 0.93))), 232, 512)
    for i, image in enumerate(straps):
        atlas.add(f'maize{i}' if i < 3 else f'blade{i - 3}', image, 88 if i < 3 else 34, 640)
    for i, image in enumerate(ears):
        cut = image.crop((0, 0, image.width, round(image.height * (0.82 if i < 3 else 0.84))))
        cut = cut if i < 3 else bald(cut)
        high = 300
        atlas.add(f'wheat{i}' if i < 3 else f'barley{i - 3}', cut, round(high * cut.width / cut.height), high)
    names = ('parsley', 'dock', 'nettle', 'cocksfoot', 'poppy', 'cornflower', 'daisy', 'tuft')
    shapes = {}
    for name, image in zip(names, wild):
        shapes[name] = image.width / image.height
        atlas.add(name, june(image) if name in ('parsley', 'dock', 'nettle', 'cocksfoot') else image, round(440 * shapes[name]), 440)

    def box(name, stalk=False):
        u0, v0, u1, v1 = atlas.boxes[name]
        if not stalk:
            return u0, v0, u1, v1
        # ein Fleck neben der Mittelrippe
        u, v = u0 + (u1 - u0) * 0.4, v0 + (v1 - v0) * (0.2 if name.startswith('potato') else 0.55)
        return u, v, u, v
    box.ratio = lambda name: (atlas.boxes[name][2] - atlas.boxes[name][0]) / (atlas.boxes[name][3] - atlas.boxes[name][1])

    models = {
        'potato-0': potato(box, 6, 6, 3, 2, 3), 'potato-1': potato(box, 4, 4, 2, 1, 5),
        'maize-0': maize(box, 7, 9, 2, 1), 'maize-1': maize(box, 6, 3, 1, 1),
        'wheat-0': cereal(box, 'wheat', 13, 0.25, 2), 'barley-0': cereal(box, 'barley', 12, 0.25, 4),
        **{f'{kind}-0{part}': cereal(box, kind, stems, 0.25, seed, lean_to) for lean_to, part in ((1, 'b'), (2, 's')) for kind, stems, seed in (('wheat', 13, 2), ('barley', 12, 4))},
    }
    with tempfile.TemporaryDirectory() as folder:
        folder, sheet, r = Path(folder), atlas.bled(), random.Random(9)
        stand = lambda name: [(models[f'{name}-0'], (i % 5 - 2) * 0.12, (i // 5) * 0.14, r.uniform(0, 6)) for i in range(10)]
        views = {
            'potato-card': [(models['potato-0'], 0, 0, 0.5)], 'maize-card': [(models['maize-0'], 0, 0, 0.7)],
            'wheat-card': stand('wheat'), 'barley-card': stand('barley'),
        }
        for name, view in views.items():
            width, height, px, py = CARDS[name]
            atlas.add(name, render(view, sheet, name, folder), px, py)
    card = lambda name, planes: crossed(box, name, *CARDS[name][:2], planes)
    models |= {'potato-2': card('potato-card', 2), 'maize-2': card('maize-card', 2), 'wheat-1': card('wheat-card', 2), 'barley-1': card('barley-card', 2)}
    heights = {'parsley': 0.95, 'dock': 0.8, 'nettle': 0.85, 'cocksfoot': 0.9, 'poppy': 0.5, 'cornflower': 0.5, 'daisy': 0.5, 'tuft': 0.62}
    for name in names:
        models[name] = crossed(box, name, heights[name] * shapes[name], heights[name], 3, 3, lambda p, h=heights[name]: 0.45 + 0.55 * min(1, max(0, p[1]) / h / 0.45))

    models['cocksfoot'] = tussock(box, 'cocksfoot', shapes['cocksfoot'], 0.72, 9, 6)

    parts, blob, at = {}, b'', 0
    for name, m in models.items():
        arrays = [np.array(m.position, np.float32), np.array(m.normal, np.float32), np.array(m.uv, np.float32), np.array(m.shade, np.float32)]
        index = np.array(m.index, np.uint32)
        data = b''.join(a.tobytes() for a in arrays) + index.tobytes()
        parts[name] = {'offset': at, 'vertices': len(m.shade), 'indices': len(index)}
        blob += data
        at += len(data)
        print(name, len(index) // 3, 'Dreiecke, Höhe', round(float(arrays[0][:, 1].max()), 2))
    OUT.mkdir(parents=True, exist_ok=True)
    atlas.bled().save(OUT / 'plants.webp', quality=88, alpha_quality=90, method=6, exact=True)
    (OUT / 'plants.bin').write_bytes(blob)
    linear = lambda c: ((c / 255 + 0.055) / 1.055) ** 2.4
    colors = {}
    for name in CARDS:
        u0, v0, u1, v1 = (round(v * ATLAS) for v in atlas.boxes[name])
        part = atlas.image[v0:v1, u0:u1].astype(float)
        part = part[: round(len(part) * 0.45)]
        solid = part[..., 3] > 128
        colors[name.split('-')[0]] = [round(float(v), 4) for v in linear(part[solid][:, :3]).mean(0)]
    (OUT / 'plants.json').write_text(json.dumps({'parts': parts, 'colors': colors}, separators=(',', ':')) + '\n')
    print('Farben von oben:', colors, (OUT / 'plants.webp').stat().st_size // 1000, 'KB')


main()
