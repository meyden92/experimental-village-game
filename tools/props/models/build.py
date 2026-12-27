"""Baut alle Modelle der Ausstattung.

    uv venv --python 3.13 .venv && uv pip install bpy==5.3.1 numpy pillow
    .venv/bin/python tools/props/models/build.py

Schreibt public/models/props/kit.glb und src/props/catalog.json, mit --textures auch
public/textures/props/*.webp. Die Vorlagen von Poly Haven landen in data/raw/polyhaven.
Danach verkleinert `npx @gltf-transform/cli meshopt` die Modelle, siehe docs/ausstattung.md.
"""
import json
import os
import sys

ROOT = os.path.abspath(f'{os.path.dirname(__file__)}/../../..')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402,F401  macht mathutils verfügbar
import numpy as np  # noqa: E402
import cars  # noqa: E402
import distant  # noqa: E402
import fences  # noqa: E402
import garden  # noqa: E402
import estate  # noqa: E402
import buildsite  # noqa: E402
import hamlet  # noqa: E402
import stoneyard  # noqa: E402
import polyhaven  # noqa: E402
import sport  # noqa: E402
import street  # noqa: E402
import structures  # noqa: E402
import variants  # noqa: E402
import textures  # noqa: E402
import trade  # noqa: E402
import vehicles  # noqa: E402
import works  # noqa: E402
import yardfleet  # noqa: E402
import yardworks  # noqa: E402
from kit import Mesh, write_glb  # noqa: E402

OWN_LAYERS = 19
# Kollision der Poly-Haven-Modelle: Quader (Mitte, Größe) als Anteil der Außenmaße, dazu kletterbar
BLOCKS = {
    'fass': [((0, .5, 0), (.85, 1, .85), 0)], 'katzenfigur': [((0, .5, 0), (.7, 1, .7), 0)],
    'auto-plane': [((0, .35, 0), (1, .5, .97), 0), ((0, .75, -.05), (.75, .48, .5), 0)],
    'fussball': [((0, .5, 0), (.7, .9, .7), 0)], 'gartenzwerg': [((0, .4, 0), (.7, .8, .7), 0)], 'schaf-steht': [((0, .6, -.08), (.75, .55, .7), 1), ((0, .8, .38), (.4, .35, .22), 0)],
    'reifen': [((0, .5, 0), (.9, .95, 1), 0)], 'bistro': [((0, .8, 0), (.95, .06, .42), 0), ((0, .5, .37), (.55, .06, .22), 0), ((0, .5, -.37), (.55, .06, .22), 0)],
    'pflanzkasten': [((0, .5, 0), (1, 1, 1), 1)], 'plastikstuhl': [((0, .47, .05), (.8, .07, .75), 0), ((0, .7, -.42), (.8, .5, .12), 0)],
    'topfpflanze-hoch': [((0, .2, 0), (.55, .4, .55), 0)], 'topfpflanze': [((0, .22, 0), (.6, .44, .6), 0)],
    'picknicktisch': [((0, .96, 0), (.4, .08, .8), 1), ((.4, .58, 0), (.14, .08, .8), 1), ((-.4, .58, 0), (.14, .08, .8), 1)],
    'weinfass': [((0, .5, 0), (.85, 1, .85), 1)], 'eimer': [((0, .35, 0), (.8, .7, .8), 0)], 'giesskanne': [((0, .4, 0), (.8, .8, .5), 0)],
    'spaten': [], 'besen': [], 'axt': [], 'gartenschlauch': [], 'brennnessel': [], 'loewenzahn': [], 'unkraut': [], 'luftpumpe': [],
    'hocker': [((0, .95, 0), (.9, .1, .9), 0)], 'klapphocker': [((0, .95, 0), (.95, .08, .95), 0)], 'korb': [((0, .2, 0), (.95, .4, .95), 0)],
    'leiter': [((0, .5, 0), (.5, 1, .8), 1)], 'tontopf-immergruen': [((0, .25, 0), (.75, .5, .75), 0)], 'tontopf-geranie': [((0, .28, 0), (.62, .56, .62), 0)], 'tontopf-hortensie': [((0, .28, 0), (.62, .56, .62), 0)], 'tontopf-gold': [((0, .3, 0), (.6, .6, .6), 0)],
    'feuerstelle': [((0, .4, 0), (.9, .8, .9), 0)],
    'auto-suv': [((0, 0.388, 0), (0.873, 0.475, 0.967), 0), ((0, 0.536, 0.356), (0.742, 0.12, 0.229), 0), ((0, 0.804, -0.157), (0.655, 0.356, 0.456), 0), ((0, 0.705, 0.143), (0.655, 0.171, 0.126), 0), ((-0.377, 0.21, 0.301), (0.099, 0.398, 0.116), 0), ((0.377, 0.21, 0.301), (0.099, 0.398, 0.116), 0), ((-0.377, 0.21, -0.285), (0.099, 0.398, 0.116), 0), ((0.377, 0.21, -0.285), (0.099, 0.398, 0.116), 0)],
    'auto-klein': [((0, 0.379, 0), (0.855, 0.488, 0.959), 0), ((0, 0.505, 0.359), (0.726, 0.13, 0.208), 0), ((0, 0.799, -0.181), (0.641, 0.351, 0.447), 0), ((0, 0.705, 0.133), (0.641, 0.175, 0.156), 0), ((-0.363, 0.187, 0.301), (0.109, 0.355, 0.118), 0), ((0.363, 0.187, 0.301), (0.109, 0.355, 0.118), 0), ((-0.363, 0.187, -0.345), (0.109, 0.355, 0.118), 0), ((0.363, 0.187, -0.345), (0.109, 0.355, 0.118), 0)],
    'auto-kombi': [((0, 0.367, 0), (0.875, 0.485, 0.968), 0), ((0, 0.499, 0.354), (0.744, 0.133, 0.235), 0), ((0, 0.793, -0.171), (0.656, 0.367, 0.444), 0), ((0, 0.694, 0.129), (0.656, 0.18, 0.136), 0), ((-0.377, 0.215, 0.307), (0.101, 0.408, 0.103), 0), ((0.377, 0.215, 0.307), (0.101, 0.408, 0.103), 0), ((-0.377, 0.215, -0.268), (0.101, 0.408, 0.103), 0), ((0.377, 0.215, -0.268), (0.101, 0.408, 0.103), 0)],
    'auto-alt': [((0, 0.378, 0), (0.861, 0.492, 0.962), 0), ((0, 0.506, 0.349), (0.732, 0.139, 0.233), 0), ((0, 0.801, -0.171), (0.646, 0.353, 0.403), 0), ((0, 0.708, 0.116), (0.646, 0.178, 0.149), 0), ((-0.365, 0.2, 0.295), (0.109, 0.38, 0.108), 0), ((0.365, 0.2, 0.295), (0.109, 0.38, 0.108), 0), ((-0.365, 0.2, -0.311), (0.109, 0.38, 0.108), 0), ((0.365, 0.2, -0.311), (0.109, 0.38, 0.108), 0)],
    'auto-transporter': [((0, 0.337, 0), (0.865, 0.453, 0.97), 0), ((0, 0.476, 0.408), (0.735, 0.099, 0.129), 0), ((0, 0.769, -0.063), (0.649, 0.412, 0.572), 0), ((0, 0.647, 0.275), (0.649, 0.179, 0.088), 0), ((-0.376, 0.166, 0.309), (0.095, 0.315, 0.102), 0), ((0.376, 0.166, 0.309), (0.095, 0.315, 0.102), 0), ((-0.376, 0.166, -0.297), (0.095, 0.315, 0.102), 0), ((0.376, 0.166, -0.297), (0.095, 0.315, 0.102), 0)],
    'auto-limousine': [((0, 0.367, 0), (0.875, 0.485, 0.968), 0), ((0, 0.499, 0.354), (0.744, 0.133, 0.235), 0), ((0, 0.793, -0.171), (0.656, 0.367, 0.444), 0), ((0, 0.694, 0.129), (0.656, 0.18, 0.136), 0), ((-0.377, 0.215, 0.307), (0.101, 0.408, 0.103), 0), ((0.377, 0.215, 0.307), (0.101, 0.408, 0.103), 0), ((-0.377, 0.215, -0.268), (0.101, 0.408, 0.103), 0), ((0.377, 0.215, -0.268), (0.101, 0.408, 0.103), 0)],
    'auto-van': [((0, 0.388, 0), (0.873, 0.475, 0.967), 0), ((0, 0.536, 0.356), (0.742, 0.12, 0.229), 0), ((0, 0.804, -0.157), (0.655, 0.356, 0.456), 0), ((0, 0.705, 0.143), (0.655, 0.171, 0.126), 0), ((-0.377, 0.21, 0.301), (0.099, 0.398, 0.116), 0), ((0.377, 0.21, 0.301), (0.099, 0.398, 0.116), 0), ((-0.377, 0.21, -0.285), (0.099, 0.398, 0.116), 0), ((0.377, 0.21, -0.285), (0.099, 0.398, 0.116), 0)],
    'anhaenger': [((0, .5, -.12), (.72, .12, .62), 1), ((-.4, .72, -.12), (.05, .4, .64), 0), ((.4, .72, -.12), (.05, .4, .64), 0), ((0, .72, -.44), (.8, .4, .03), 0), ((0, .72, .2), (.8, .4, .03), 0), ((0, .45, .36), (.12, .12, .26), 0)],
    'wohnwagen': [((0, .57, -.1), (.94, .8, .76), 0), ((0, .22, .4), (.14, .1, .2), 0)],
    'holzstapel': [((0, .47, 0), (.96, .94, .9), 1)], 'regentonne': [((0, .5, 0), (.85, 1, .85), 1)],
    'stuhl-holz': [((0, .48, .05), (.9, .06, .75), 0), ((0, .75, -.36), (.9, .5, .12), 0)], 'schubkarre': [((0, .55, .1), (.85, .8, .6), 1)],
    'grill-gas': [((0, .5, 0), (.6, .95, .85), 0), ((0, .82, 0), (1, .06, .8), 1)], 'tonne-farbig': [((0, .5, 0), (.9, 1, .85), 1)],
    'gartenbank-guss': [((0, 0.253, 0.036), (1, 0.517, 0.836), 0), ((0, 0.759, -0.418), (1, 0.483, 0.145), 0)],
    'auto-kompakt': [((0, .38, 0), (.87, .44, .965), 0), ((0, .62, .34), (.76, .14, .24), 0), ((0, .8, -.17), (.66, .38, .5), 0), ((0, .7, .13), (.66, .2, .14), 0),
                     ((-.38, .2, .3), (.11, .4, .12), 0), ((-.38, .2, -.31), (.11, .4, .12), 0), ((.38, .2, .3), (.11, .4, .12), 0), ((.38, .2, -.31), (.11, .4, .12), 0)],
    'traktor': [((0, .37, .26), (.3, .34, .5), 0), ((0, .7, -.09), (.6, .5, .4), 0), ((-.38, .3, -.2), (.22, .6, .32), 0), ((.38, .3, -.2), (.22, .6, .32), 0), ((-.34, .18, .37), (.15, .35, .2), 0), ((.34, .18, .37), (.15, .35, .2), 0)],
    'schaf-liegt': [((0, .38, -.05), (.9, .76, .8), 1), ((0, .8, .32), (.4, .4, .26), 0)], 'gans': [((0, .45, -.08), (.7, .5, .7), 0)],
    'stuhl': [((0, .45, .05), (.9, .05, .75), 0), ((0, .72, -.42), (.88, .54, .1), 0)], 'liege': [((0, .22, .14), (.85, .44, .7), 0), ((0, .5, -.35), (.8, .55, .28), 0)],
    'grill': [((0, .74, 0), (.75, .44, .72), 0), ((0, .28, 0), (.6, .55, .6), 0)], 'hackstock': [((0, .3, 0), (.6, .6, .7), 1)],
}

SOLID = [((0, .5, 0), (.85, 1, .85), 0)]


def main():
    meshes, catalog = {}, {}
    for module in (fences, street, garden, structures, variants, cars, vehicles, yardworks, trade, works, sport, yardfleet, hamlet, stoneyard, estate, buildsite):
        for name, make in module.MODELS.items():
            tris = []
            for q in range(3):
                m = Mesh(q)
                make(m)
                parts = {part: m.merged(part) for part in m.parts}
                parts = {k: v for k, v in parts.items() if v is not None}
                tris.append(sum(len(d[5]) for d in parts.values()))
                if tris[q]:
                    meshes[f'{name}@{q}'] = parts
                if q == 0:
                    p = np.concatenate([d[0] for d in parts.values()])
                    size, boxes = np.ptp(p, axis=0), m.boxes
            if name == 'baukran':
                # Der Ausleger schwebt hoch über allem, am Boden zählt nur der Kreuzfuß.
                size = [4.3, size[1], 4.3]
            catalog[name] = {'size': [round(float(v), 2) for v in size], 'triangles': tris, 'boxes': boxes}
    models, layers, sizes, scans = polyhaven.load(f'{ROOT}/data/raw/polyhaven')
    for name, lods in models.items():
        for q, parts in enumerate(lods):
            meshes[f'{name}@{q}'] = parts
        s = sizes[name]
        boxes = [[round(c[i] * s[i], 3) for i in range(3)] + [round(d[i] * s[i], 3) for i in range(3)] + [0, climb] for c, d, climb in BLOCKS.get(name, SOLID)]
        catalog[name] = {'size': [round(v, 2) for v in s], 'triangles': [sum(len(d[5]) for d in p.values()) for p in lods], 'boxes': boxes}
    for name, entry in catalog.items():
        far = distant.distant(meshes.get(f'{name}@2', {}))
        if far:
            meshes[f'{name}@3'] = far
            entry['triangles'].append(sum(len(d[5]) for d in far.values()))
        else:
            entry['triangles'].append(entry['triangles'][2])
    os.makedirs(f'{ROOT}/public/models/props', exist_ok=True)
    write_glb(f'{ROOT}/public/models/props/kit.glb', meshes)
    with open(f'{ROOT}/src/props/catalog.json', 'w') as f:
        rows = ',\n'.join(f'  {json.dumps(k)}: {json.dumps(v, separators=(",", ":"))}' for k, v in sorted(catalog.items()))
        f.write('{\n' + rows + '\n}\n')
    if '--textures' in sys.argv:
        os.makedirs(f'{ROOT}/public/textures/props', exist_ok=True)
        textures.build(f'{ROOT}/data/raw/polyhaven/texturen', f'{ROOT}/public/textures/props', OWN_LAYERS, layers, scans)
    total = np.sum([v['triangles'] for v in catalog.values()], 0)
    print(f'{len(catalog)} Modelle, {OWN_LAYERS} + {scans} Texturebenen, Dreiecke je Stufe {total.tolist()}')


main()
