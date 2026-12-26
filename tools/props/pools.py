"""Sucht aufgestellte Becken im Luftbild: pools.py → data/props/pools.json  (Liste [x, z, Radius])

Erkannt werden runde türkise Flächen von 2 bis 6 m Durchmesser. Braucht numpy, pillow und scipy.
"""
import json
import math
from multiprocessing import Pool
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
WORLD = ROOT / 'public/world'
PIXEL = 0.25


def search(tile):
    folder = WORLD / 'tiles' / tile['id']
    rgb = np.asarray(Image.open(folder / 'aerial.webp').convert('RGB')).astype(int)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    ground = np.asarray(Image.open(folder / 'ground.png'))
    # Türkis und hell; blaue Dächer und Solarzellen sind dunkler oder liegen auf Gebäuden.
    water = (b > 120) & (g > 115) & (b - r > 35) & (g - r > 22) & (ground != 0)
    labels, count = ndimage.label(ndimage.binary_opening(water, iterations=1))
    found = []
    for i, box in enumerate(ndimage.find_objects(labels), 1):
        h, w = (s.stop - s.start for s in box)
        area = int((labels[box] == i).sum())
        if not (7 <= min(h, w) and max(h, w) <= 25 and max(h, w) / min(h, w) < 1.35):
            continue
        if area < 0.68 * h * w:
            continue
        cz, cx = ndimage.center_of_mass(labels[box] == i)
        found.append([round(tile['ix'] * 250 + (box[1].start + cx + 0.5) * PIXEL, 2),
                      round(tile['iz'] * 250 + (box[0].start + cz + 0.5) * PIXEL, 2),
                      round(math.sqrt(area / math.pi) * PIXEL + 0.15, 2)])
    return found


if __name__ == '__main__':
    tiles = [t for t in json.loads((WORLD / 'index.json').read_text())['tiles'] if t['built']]
    with Pool(4) as pool:
        pools = sorted(p for found in pool.map(search, tiles) for p in found)
    (ROOT / 'data/props/pools.json').write_text('[\n' + ',\n'.join(json.dumps(p) for p in pools) + '\n]\n')
    print(len(pools), 'Becken')
