"""Bestellte Felder der ganzen Gemeinde aus Luftbild, Bodenarten und Flurstücken: python tools/fields/build.py

Braucht numpy, scipy, pillow, opencv, scikit-image und shapely, läuft rund eine halbe Minute und schreibt
data/fields.json. Das Luftbild ist vom 23. Mai: Dunkle Flächen sind frisch bestellte Äcker
(Kartoffeln oder Mais), dunkelgrüne sind Getreide. Welche der beiden Arten auf einem Acker steht, ist
nicht belegt; die Wahl hängt fest an der Lage des Feldes, CHOSEN legt einzelne Felder von Hand fest.
"""
import hashlib
import heapq
import json
import math
from collections import Counter
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from scipy import ndimage
from shapely import make_valid
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union
from shapely.strtree import STRtree
from skimage.segmentation import watershed

ROOT = Path(__file__).resolve().parents[2]
WORLD = ROOT / 'public/world'
OUT = ROOT / 'data/fields.json'
TILE = 250
PIXEL = 2
PER_TILE = TILE // PIXEL
# Ab diesem Aufwand bleiben Nachbarflächen getrennt; innerhalb derselben Bestellung darf es mehr sein
SPLIT = 3.6
SPLIT_SAME = 6.5
MIN_AREA = 2200
# Meter, die am Rand für den Rain bleiben
MARGIN = 0.9
# Abstand der Saat von Fahrbahnen und Gebäuden
ROAD_GAP = 1.6
HOUSE_GAP = 3
BARE = (('potato', 0.56), ('maize', 0.44))
GREEN = (('wheat', 0.55), ('barley', 0.45))
# Feld an diesem Punkt (x, z) → Frucht. Kein Eintrag heißt: nach Lage verteilt.
CHOSEN = {
    (-700, -465): 'potato',  # Acker hinter der 19 und 19a
    (-810, -420): 'maize',  # jenseits des Feldwegs
    (-1010, -245): 'barley',
    (-930, -420): 'maize',  # westlich der Koppeln an der Neuburger Straße
    (921, 402): 'potato',  # hinter der Hauptstraße 93
}
# Baugebiet und andere Flächen, die nicht bestellt sind
NEVER = [(-350, -580)]
# Von Hand abgeschnitten, wo der Umriss über den Acker hinausläuft: Ringe aus x, z
CUT = [
    # Hauptstraße 41 bis 45b: Der Acker endet im Bogen, dahinter liegen Feldrand und Gärten.
    [(118, -8), (122, -3), (127, 4), (133, 10), (140, 15), (147, 18), (155, 19), (164, 17), (173, 13), (181, 7), (187, 0), (194, 0), (194, 62), (110, 62), (110, -8)],
    # Neuburger Straße: Der Grasstreifen am Graben hinter den Koppeln ist kein Acker.
    [(-938, -510), (-840, -412), (-840, -445), (-900, -515)],
    # Hauptstraße: Gehölze, Erdhaufen und Gerät hinter den Höfen, die im Luftbild dunkel wie Acker sind.
    [(246, 402), (243, 415), (250, 428), (270, 425), (270, 400)],
    [(283, 425), (290, 446), (312, 474), (345, 474), (345, 410), (300, 405)],
    [(412, 655), (425, 640), (433, 625), (442, 625), (440, 660)],
    [(628, 395), (645, 398), (662, 412), (662, 425), (645, 432), (668, 458), (668, 480), (625, 480)],
    [(747, 548), (765, 543), (783, 562), (780, 567), (745, 562)],
]
# Abstand der Saat von allem, was der Bestandsplan nennt; für Dinge und Stämme ab der Mitte, in Metern
SURVEY_GAP = {'ring': 0.6, 'line': 0.6, 'at': 1.4}
# Schmaler als doppelt so viel bleibt neben erfassten Flächen kein Streifen Acker stehen
SLIVER = 2


def load():
    entries = [(t['ix'], t['iz']) for t in json.loads((WORLD / 'index.json').read_text())['tiles']]
    names = json.loads((WORLD / 'index.json').read_text())['groundClasses']
    west, north = min(e[0] for e in entries), min(e[1] for e in entries)
    columns, rows = max(e[0] for e in entries) - west + 1, max(e[1] for e in entries) - north + 1
    rgb = np.zeros((rows * PER_TILE, columns * PER_TILE, 3), np.uint8)
    kinds = np.full(rgb.shape[:2], 255, np.uint8)
    use = np.zeros(rgb.shape[:2], np.uint8)
    tiles = []
    for ix, iz in entries:
        folder = WORLD / f'tiles/{ix}_{iz}'
        at = np.s_[(iz - north) * PER_TILE:(iz - north + 1) * PER_TILE, (ix - west) * PER_TILE:(ix - west + 1) * PER_TILE]
        rgb[at] = np.array(Image.open(folder / 'aerial.webp').convert('RGB').resize((PER_TILE, PER_TILE), Image.BOX))
        step = 4 * PIXEL
        kinds[at] = np.array(Image.open(folder / 'ground.png'))[step // 2::step, step // 2::step]
        tiles.append(json.loads((folder / 'tile.json').read_text()))
    origin = np.array([west * TILE, north * TILE])
    for plot in (p for t in tiles for p in t['plots']):
        if plot.get('use') in ('field', 'meadow'):
            ring = (np.array(plot['ring']) - origin) / PIXEL
            cv2.fillPoly(use, [np.round(ring * 16).astype(np.int32)], 1 if plot['use'] == 'field' else 2, shift=4)
    allowed = [names.index(n) for n in ('field', 'meadow', 'lawn', 'soil')]
    return rgb, (use > 0) & np.isin(kinds, allowed), use, tiles, origin


def segment(rgb, mask):
    """Teilt die Flur in einheitliche Flächen: Wasserscheide auf den Farbkanten, danach ähnliche Nachbarn vereinen."""
    lab = cv2.cvtColor(rgb.astype(np.float32) / 255, cv2.COLOR_RGB2LAB)
    soft = np.stack([cv2.bilateralFilter(lab[..., 0], 7, 12, 4), *(cv2.GaussianBlur(lab[..., c], (0, 0), 1.5) for c in (1, 2))], -1)
    soft *= np.array([0.7, 1.6, 1.2], np.float32)
    edge = np.zeros(mask.shape, np.float32)
    for c in range(3):
        edge += cv2.Sobel(soft[..., c], cv2.CV_32F, 1, 0, scale=0.125) ** 2 + cv2.Sobel(soft[..., c], cv2.CV_32F, 0, 1, scale=0.125) ** 2
    edge = np.sqrt(edge)
    edge[~mask] = 9
    calm = cv2.distanceTransform((edge < 0.9).astype(np.uint8), cv2.DIST_L2, 5)
    parts = watershed(edge, ndimage.label(calm > 3.5)[0], mask=mask)
    n = parts.max() + 1
    area = np.bincount(parts.ravel(), minlength=n).astype(float)
    mean = np.stack([np.bincount(parts.ravel(), soft[..., c].ravel(), n) for c in range(3)], 1) / np.maximum(area, 1)[:, None]
    adjacent = [{} for _ in range(n)]
    for a, b, ea, eb in ((parts[:, :-1], parts[:, 1:], edge[:, :-1], edge[:, 1:]), (parts[:-1], parts[1:], edge[:-1], edge[1:])):
        touch = (a != b) & (a > 0) & (b > 0)
        low, high = np.minimum(a[touch], b[touch]).astype(np.int64), np.maximum(a[touch], b[touch])
        keys, inverse = np.unique(low * n + high, return_inverse=True)
        total, count = np.bincount(inverse, np.maximum(ea[touch], eb[touch])), np.bincount(inverse)
        for key, s, c in zip(keys, total, count):
            i, j = divmod(int(key), n)
            old = adjacent[i].get(j, (0, 0))
            adjacent[i][j] = adjacent[j][i] = (old[0] + s, old[1] + c)

    parent, version, alive = np.arange(n), np.zeros(n, int), np.ones(n, bool)
    bare = lambda i: mean[i, 1] / 1.6 > -7

    def cost(i, j):
        s, c = adjacent[i][j]
        value = np.linalg.norm(mean[i] - mean[j]) * 0.55 + s / c * 1.3
        if bare(i) == bare(j):
            value *= SPLIT / SPLIT_SAME if bare(i) else 0.8
        return value * min(1, (min(area[i], area[j]) / 250) ** 0.35)

    heap = [(cost(i, j), i, j, 0, 0) for i in range(1, n) for j in adjacent[i] if i < j]
    heapq.heapify(heap)
    while heap:
        c, i, j, vi, vj = heapq.heappop(heap)
        if c > SPLIT:
            break
        if not (alive[i] and alive[j]) or version[i] != vi or version[j] != vj:
            continue
        if area[i] < area[j]:
            i, j = j, i
        mean[i] = (mean[i] * area[i] + mean[j] * area[j]) / (area[i] + area[j])
        area[i] += area[j]
        alive[j], parent[j] = False, i
        version[i] += 1
        adjacent[i].pop(j)
        adjacent[j].pop(i)
        for k, (s, m) in adjacent[j].items():
            adjacent[k].pop(j)
            old = adjacent[i].get(k, (0, 0))
            adjacent[i][k] = adjacent[k][i] = (old[0] + s, old[1] + m)
        for k in adjacent[i]:
            heapq.heappush(heap, (cost(i, k), i, k, version[i], version[k]))

    def root(i):
        while parent[i] != i:
            i = parent[i]
        return i

    return np.array([root(i) for i in range(n)])[parts], lab


def surveyed():
    """Alles aus data/survey, worauf nichts gesät wird. Hof, Garten und Lagerplatz gehen dem Umriss aus dem Luftbild vor."""
    shapes = []
    for file in sorted((ROOT / 'data/survey').glob('*.json')):
        blocks = json.loads(file.read_text())
        for block in blocks if isinstance(blocks, list) else [blocks]:
            for item in block['items']:
                if item['kind'] == 'marking' or item.get('ground') in ('crop', 'peat'):
                    continue
                if item.get('ring'):
                    shapes.append(make_valid(Polygon(item['ring'])).buffer(SURVEY_GAP['ring']))
                elif len(item.get('line') or []) > 1:
                    shapes.append(LineString(item['line']).buffer((item.get('w') or 0) / 2 + SURVEY_GAP['line']))
                elif item.get('at'):
                    shapes.append(Point(item['at'][:2]).buffer(SURVEY_GAP['at']))
    return shapes


def outline(pixels, corner, origin):
    """Geglätteter Umriss in Weltmetern."""
    grown = np.kron(np.pad(pixels, 2).astype(np.uint8), np.ones((2, 2), np.uint8))
    contours, hierarchy = cv2.findContours(grown, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    shell, holes = [], []
    for ring, (_, _, _, inside) in zip(contours, hierarchy[0]):
        if len(ring) < 8:
            continue
        points = ((ring[:, 0] + 0.5) / 2 - 2 + corner) * PIXEL + origin
        (shell if inside < 0 else holes).append(Polygon(points))
    # Löcher unter 60 m² sind einzelne Bäume oder Störungen
    shape = make_valid(unary_union(shell)).difference(unary_union([h for h in holes if h.area > 60]))
    return shape.buffer(-5).buffer(9).buffer(-4).simplify(2.2)


def direction(shape):
    """Reihen laufen längs, parallel zu den langen geraden Kanten."""
    box = shape.minimum_rotated_rectangle.exterior.coords
    sides = [(math.dist(a, b), math.atan2(b[1] - a[1], b[0] - a[0])) for a, b in zip(box, box[1:])]
    long = max(sides)[1]
    turn = lambda angle: (angle - long + math.pi / 2) % math.pi - math.pi / 2
    edges = [(math.dist(a, b), turn(math.atan2(b[1] - a[1], b[0] - a[0]))) for a, b in zip(shape.exterior.coords, shape.exterior.coords[1:])]
    edges = [e for e in edges if e[0] > 12 and abs(e[1]) < 0.35]
    if not edges:
        return long % math.pi
    near = lambda at: [e for e in edges if abs(e[1] - at) < 0.05]
    best = near(max((sum(e[0] for e in near(a)), a) for _, a in edges)[1])
    return (long + sum(l * a for l, a in best) / sum(l for l, _ in best)) % math.pi


def pick(shares, seed):
    value = int(hashlib.sha1(seed.encode()).hexdigest()[:8], 16) / 2**32
    for name, share in shares:
        value -= share
        if value < 0:
            return name
    return shares[-1][0]


def main():
    rgb, mask, use, tiles, origin = load()
    mask = cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3))) > 0
    parts, lab = segment(rgb, mask)
    blocked = [LineString([(p[0], p[2]) for p in r['line']]).buffer(r['width'] / 2 + ROAD_GAP) for t in tiles for r in t['roads']]
    blocked += [make_valid(Polygon(b['footprint'])).buffer(HOUSE_GAP) for t in tiles for b in t['buildings']]
    blocked += [LineString([(p[0], p[2]) for p in w['line']]).buffer(w['width'] / 2 + 1.5) for t in tiles for w in t['waters'] if w['kind'] == 'line']
    blocked += [Polygon(ring) for ring in CUT]
    tree = STRtree(blocked)
    known = surveyed()
    known_tree = STRtree(known)
    fields = []
    for label, window in enumerate(ndimage.find_objects(parts), 1):
        if window is None:
            continue
        inside = parts[window] == label
        if inside.sum() * PIXEL**2 < MIN_AREA:
            continue
        light, red, yellow = (float(lab[window][..., c][inside].mean()) for c in range(3))
        rough = float(lab[window][..., 0][inside].std())
        arable = (use[window][inside] == 1).mean() > 0.5
        if red > -7:
            shares = BARE
            if rough > 13 or (not arable and yellow > 3):
                continue
        elif arable and rough < 7 and red > -15.5 and yellow < 6:
            shares = GREEN
        else:
            continue
        shape = outline(inside, np.array([window[1].start, window[0].start]), origin)
        shape = shape.difference(unary_union([blocked[i] for i in tree.query(shape)])).buffer(-MARGIN - 1.5).buffer(1.5).simplify(0.4)
        for piece in getattr(shape, 'geoms', [shape]):
            if piece.area < MIN_AREA or any(piece.contains(Point(p)) for p in NEVER) or piece.area / piece.length < 5:
                continue
            # Zerfranste grüne Stücke sind Gebüsch oder Wiese
            if shares is GREEN and piece.area / piece.minimum_rotated_rectangle.area < 0.6 and piece.area < 30000:
                continue
            chosen = [crop for at, crop in CHOSEN.items() if piece.contains(Point(at))]
            middle = piece.representative_point()
            crop, angle = chosen[0] if chosen else pick(shares, f'{middle.x // 40}_{middle.y // 40}'), round(direction(piece), 4)
            near = [known[i] for i in known_tree.query(piece) if known[i].intersects(piece)]
            # Frucht und Richtung gelten für das ganze Feld, erst danach fällt weg, was der Bestandsplan anders kennt.
            left = piece.difference(unary_union(near)).buffer(-SLIVER).buffer(SLIVER).intersection(piece).simplify(0.4) if near else piece
            for part in getattr(left, 'geoms', [left]):
                if part.geom_type != 'Polygon' or part.area < 300:
                    continue
                fields.append({
                    'crop': crop,
                    'angle': angle,
                    'ring': [[round(x, 1), round(y, 1)] for x, y in part.exterior.coords[:-1]],
                    'holes': [[[round(x, 1), round(y, 1)] for x, y in h.coords[:-1]] for h in part.interiors if Polygon(h).area > 20 or near],
                    'light': round(light),
                })
    fields.sort(key=lambda f: (f['ring'][0][0], f['ring'][0][1]))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({'fields': fields}, separators=(',', ':')) + '\n')
    hectares = Counter()
    for f in fields:
        hectares[f['crop']] += Polygon(f['ring']).area / 1e4
    print(len(fields), 'Felder,', {k: f'{v:.0f} ha' for k, v in hectares.items()}, OUT.stat().st_size // 1000, 'KB')


main()
