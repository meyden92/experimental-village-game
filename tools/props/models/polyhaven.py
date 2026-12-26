"""Fertige CC0-Modelle von Poly Haven: laden, vereinfachen, in die Texturebenen einsortieren."""
import json
import os
import urllib.request
import numpy as np

UA = {'User-Agent': 'game-dev-script'}
# Name im Spiel: (Asset, Dreiecke je Stufe, Skalierung, Kollision als Quader-Anteile oder None)
ASSETS = {
    'fass': ('barrel_03', (1400, 400, 120), 1.0),
    'katzenfigur': ('concrete_cat_statue', (1500, 400, 90), 1.0),
    'auto-plane': ('covered_car', (6000, 1500, 350), 1.0),
    'fussball': ('dirty_football', (700, 180, 40), 1.0),
    'gartenzwerg': ('garden_gnome', (2600, 600, 120), 0.75),
    'reifen': ('old_tyre', (1200, 350, 90), 1.0),
    'bistro': ('outdoor_table_chair_set_01', (5000, 1400, 260), 1.0),
    'pflanzkasten': ('planter_box_02', (1500, 400, 90), 1.0),
    'plastikstuhl': ('plastic_monobloc_chair_01', (2200, 600, 150), 1.0),
    'topfpflanze-hoch': ('potted_plant_01', (9000, 2200, 500), 1.0),
    'topfpflanze': ('potted_plant_02', (7000, 1800, 420), 1.0),
    'picknicktisch': ('wooden_picnic_table', (2600, 700, 150), 0.82),
    'weinfass': ('wine_barrel_01', (2000, 500, 140), 1.0),
    'eimer': ('wooden_bucket_01', (1000, 260, 70), 0.75),
    'giesskanne': ('watering_can_metal_01', (1600, 400, 90), 1.4),
    'spaten': ('rusted_spade_01', (700, 200, 40), 1.0),
    'feuerstelle': ('stone_fire_pit', (1800, 500, 160), 0.8),
}
# Kleine Teile teilen sich eine Ebene: je ein Viertel
QUARTERS = [['fussball', 'reifen', 'spaten', 'giesskanne'], ['eimer', 'katzenfigur', 'gartenzwerg', 'pflanzkasten']]


def get(url):
    for attempt in range(3):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read()
        except OSError as e:
            error = e
    raise error


def download(asset, cache):
    path = f'{cache}/{asset}/{asset}.gltf'
    if not os.path.exists(path):
        entry = json.loads(get(f'https://api.polyhaven.com/files/{asset}'))['gltf']['1k']['gltf']
        for name, url in [*((k, v['url']) for k, v in entry['include'].items()), (f'{asset}.gltf', entry['url'])]:
            os.makedirs(os.path.dirname(f'{cache}/{asset}/{name}'), exist_ok=True)
            with open(f'{cache}/{asset}/{name}', 'wb') as f:
                f.write(get(url))
    return path


def material_images(gltf, material):
    """Dateinamen für Farbe, Normale und Rauheit eines Materials."""
    def uri(ref):
        return None if ref is None else gltf['images'][gltf['textures'][ref['index']]['source']]['uri']
    pbr = material.get('pbrMetallicRoughness', {})
    return uri(pbr.get('baseColorTexture')), uri(material.get('normalTexture')), uri(pbr.get('metallicRoughnessTexture'))


def load(cache, first_layer):
    """Liefert ({Name: [Teile je Stufe]}, [Ebenen als (Ziel, Bilder)], {Name: Größe})."""
    import bpy
    layers, models, sizes = [], {}, {}
    quarter = {n: (i, j) for i, group in enumerate(QUARTERS) for j, n in enumerate(group)}
    slots = {}
    count = len(QUARTERS)
    for name, (asset, targets, scale) in ASSETS.items():
        path = download(asset, cache)
        gltf = json.load(open(path))
        folder = os.path.dirname(path)
        used = {}
        for i, material in enumerate(gltf['materials']):
            images = [None if u is None else f'{folder}/{u}' for u in material_images(gltf, material)]
            key = material['name']
            if name in quarter:
                layer, q = quarter[name]
                rect = (q % 2 / 2, q // 2 / 2, 0.5)
            else:
                layer, rect = count, (0, 0, 1)
                count += 1
            slots[(name, key)] = (first_layer + layer, rect, material.get('alphaMode', 'OPAQUE') != 'OPAQUE')
            layers.append((first_layer + layer, rect, images))
        lods = []
        for target in targets:
            bpy.ops.wm.read_factory_settings(use_empty=True)
            bpy.ops.import_scene.gltf(filepath=path)
            objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
            total = sum(len(p.vertices) - 2 for o in objects for p in o.data.polygons)
            parts = {'kit': [], 'cut': []}
            for o in objects:
                bpy.context.view_layer.objects.active = o
                if target < total:
                    mod = o.modifiers.new('d', 'DECIMATE')
                    mod.ratio = target / total
                dep = bpy.context.evaluated_depsgraph_get()
                ev = o.evaluated_get(dep)
                me = ev.to_mesh()
                me.calc_loop_triangles()
                n = len(me.loops)
                if not n or not me.uv_layers:
                    continue
                vi = np.empty(n, int)
                me.loops.foreach_get('vertex_index', vi)
                co = np.empty(len(me.vertices) * 3)
                me.vertices.foreach_get('co', co)
                co = co.reshape(-1, 3)
                nor = np.array([c.vector[:] for c in me.corner_normals])
                uv = np.empty(n * 2)
                me.uv_layers[0].data.foreach_get('uv', uv)
                uv = uv.reshape(-1, 2)
                mw = np.array(o.matrix_world)
                P = co[vi] @ mw[:3, :3].T + mw[:3, 3]
                N = nor @ np.linalg.inv(mw[:3, :3])
                N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
                # Blender (z oben) nach Spiel (y oben)
                P, N = P[:, [0, 2, 1]] * [1, 1, -1] * scale, N[:, [0, 2, 1]] * [1, 1, -1]
                tris = np.array([t.loops[:] for t in me.loop_triangles])
                mi = np.array([t.material_index for t in me.loop_triangles])
                for k in np.unique(mi):
                    key = o.material_slots[k].material.name
                    layer, (u0, v0, s), cut = slots.get((name, key)) or slots[(name, key.rsplit('.', 1)[0])]
                    t = tris[mi == k]
                    ids, inverse = np.unique(t.reshape(-1), return_inverse=True)
                    # gleiche Ecken zusammenlegen
                    U = uv[ids].copy()
                    U[:, 1] = 1 - U[:, 1]
                    if s < 1:
                        U = np.clip(U, 0.004, 0.996) * s + [u0, v0]
                    table = np.concatenate([P[ids].round(5), N[ids].round(2), U.round(5)], 1)
                    uniq, back = np.unique(table, axis=0, return_inverse=True)
                    idx = back.reshape(-1)[inverse].reshape(-1, 3)
                    m = len(uniq)
                    parts['cut' if cut else 'kit'].append((uniq[:, :3], uniq[:, 3:6], uniq[:, 6:], np.full((m, 3), 0.5),
                                                           np.tile([layer, 1.0, 0.0, 0.0], (m, 1)), idx))
            merged = {}
            for part, chunks in parts.items():
                if not chunks:
                    continue
                base, cols = 0, [[] for _ in range(6)]
                for chunk in chunks:
                    for c, v in zip(cols, chunk):
                        c.append(v)
                    cols[5][-1] = cols[5][-1] + base
                    base += len(chunk[0])
                merged[part] = [np.concatenate(c) for c in cols]
            pts = np.concatenate([d[0] for d in merged.values()])
            if not lods:
                lo, hi = pts.min(0), pts.max(0)
                shift = np.array([(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2])
                sizes[name] = [round(float(v), 3) for v in hi - lo]
            for d in merged.values():
                d[0] = d[0] - shift
            lods.append(merged)
        models[name] = lods
    return models, layers, sizes, count
