"""Misst die Helligkeit jeder asphaltierten Straße im Luftbild und schreibt data/road-tones.json.

Aufruf: python tools/roads/tones.py (braucht public/world, numpy und Pillow).
Wert je Straße: Verhältnis zur Neuburger Straße, 1 heißt gleich hell. Schatten und Autos fallen durch die Quantile weg.
"""
import glob
import json
import os
from collections import defaultdict

import numpy as np
from PIL import Image

TILE = 250
REFERENCE = 'Neuburger Straße'
# Unter so vielen Bildpunkten entscheidet der Zufall
LEAST = 60
RANGE = (0.6, 1.35)


def linear(v):
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


seen, names = defaultdict(list), {}
for folder in sorted(glob.glob('public/world/tiles/*')):
    with open(f'{folder}/tile.json') as file:
        roads = [r for r in json.load(file)['roads'] if r.get('surface') in ('asphalt', 'concrete') and r['cls'] != 'service' and not r.get('bridge')]
    if not roads:
        continue
    image = np.asarray(Image.open(f'{folder}/aerial.webp').convert('RGB')) / 255
    size = len(image)
    corner = np.array([int(n) * TILE for n in os.path.basename(folder).split('_')])
    for road in roads:
        line = np.array(road['line'])[:, [0, 2]]
        for a, b in zip(line, line[1:]):
            long = np.hypot(*(b - a))
            if long < 0.1:
                continue
            along = (b - a) / long
            aside = np.array([-along[1], along[0]]) * road['width']
            points = np.concatenate([a + np.arange(0, long, 0.5)[:, None] * along + aside * s for s in (-0.3, -0.15, 0.15, 0.3)])
            at = np.floor((points - corner) / TILE * size).astype(int)
            at = at[((at >= 0) & (at < size)).all(1)]
            seen[road['id']].append(linear(image[at[:, 1], at[:, 0]]) @ [0.21, 0.72, 0.07])
            names[road['id']] = road.get('name')

tones = {}
for road, parts in seen.items():
    light = np.concatenate(parts)
    if len(light) >= LEAST:
        low, high = np.percentile(light, [45, 80])
        tones[road] = (float(light[(light >= low) & (light <= high)].mean()), len(light))
own = [tones[road] for road in tones if names[road] == REFERENCE]
reference = sum(t * n for t, n in own) / sum(n for _, n in own)
result = {road: round(min(max(t / reference, RANGE[0]), RANGE[1]), 2) for road, (t, _) in sorted(tones.items())}
with open('data/road-tones.json', 'w') as file:
    file.write('{\n' + ',\n'.join(f'  "{road}": {tone}' for road, tone in result.items()) + '\n}\n')
print(len(result), 'Straßen, Neuburger Straße', round(reference, 3))
