"""Fertige CC0-Modelle von Poly Haven: laden, vereinfachen, in die Texturebenen einsortieren."""
import json
import os
import urllib.request
import numpy as np
import flowers
from kit import Mesh

UA = {'User-Agent': 'game-dev-script'}
# Name im Spiel: (Asset, Dreiecke je Stufe, Skalierung, Kollision als Quader-Anteile oder None)
ASSETS = {
    'fass': ('barrel_03', (1400, 400, 120), 1.0),
    'katzenfigur': ('concrete_cat_statue', (1500, 400, 90), 1.0),
    'auto-plane': ('covered_car', (6000, 1500, 350), 1.0),
    'fussball': ('dirty_football', (6000, 900, 120), 1.0),
    'gartenzwerg': ('tripo/gartenzwerg', (9000, 1500, 200), 1.0),
    'schaf-steht': ('tripo/schaf', (16000, 3000, 420), 1.0),
    'schaf-liegt': ('tripo/schaf-liegt', (14000, 2600, 360), 1.0),
    'gans': ('tripo/gans', (10000, 1800, 260), 1.0),
    'auto-kompakt': ('tripo/auto-kompakt', (30000, 7000, 1800), 1.0),
    'auto-suv': ('tripo/auto-suv', (30000, 7000, 1800), 1.0),
    'auto-klein': ('tripo/auto-klein', (30000, 7000, 1800), 1.0),
    'auto-kombi': ('tripo/auto-kombi', (30000, 7000, 1800), 1.0),
    'auto-alt': ('tripo/auto-alt', (30000, 7000, 1800), 1.0),
    'auto-transporter': ('tripo/auto-transporter', (30000, 7000, 1800), 1.0),
    'auto-limousine': ('tripo/auto-limousine', (30000, 7000, 1800), 1.0),
    'auto-van': ('tripo/auto-van', (30000, 7000, 1800), 1.0),
    'anhaenger': ('tripo/anhaenger', (14000, 3200, 700), 1.0),
    'wohnwagen': ('tripo/wohnwagen', (16000, 3600, 800), 1.0),
    'holzstapel': ('tripo/holzstapel', (16000, 3600, 600), 1.0),
    'regentonne': ('tripo/regentonne', (6000, 1400, 260), 1.0),
    'stuhl-holz': ('tripo/klappstuhl', (6000, 1300, 300), 1.0),
    'schubkarre': ('tripo/schubkarre', (8000, 1700, 350), 1.0),
    'grill-gas': ('tripo/gasgrill', (8000, 1600, 320), 1.0),
    'tonne-farbig': ('tripo/muelltonne', (6000, 1500, 420), 1.0),
    'gartenbank-guss': ('tripo/gartenbank-guss', (14000, 2400, 420), 1.0),
    'traktor': ('tripo/traktor', (30000, 7000, 1600), 1.0),
    'stuhl': ('tripo/stuhl', (7000, 1400, 300), 1.0),
    'liege': ('tripo/liege', (12000, 2000, 360), 1.0),
    'grill': ('tripo/grill', (8000, 1500, 300), 1.0),
    'hackstock': ('tripo/hackstock', (5000, 900, 160), 1.0),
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
    'gummistiefel': ('rubber_boots', (4200, 700, 120), 1.0, [('rubber_boots_dirt_r', 0.07, 0.02, 12, 1), ('rubber_boots_dirty_l', -0.09, -0.03, -8, 1)]),
    'besen': ('wooden_broom', (3600, 700, 120), 1.0),
    'hocker': ('wooden_stool_01', (2600, 600, 120), 1.0),
    'klapphocker': ('folding_wooden_stool', (2400, 600, 130), 1.0),
    'gartenschlauch': ('garden_hose_wall_mounted_01', (6000, 1400, 250), 1.0, [('garden_hose', 0, 0, 0, 1)]),
    'kanister': ('metal_jerrycan', (3000, 600, 90), 1.0),
    'zinktonne': ('metal_trash_can', (4600, 900, 160), 0.85, [('metal_trash_can|metal_trash_can_handle', 0, 0, 0, 1), ('metal_trash_can_lid', -0.42, 0.02, 6, 1)]),
    'rosttonne': ('metal_trash_can', (4600, 900, 160), 0.85, [('metal_trash_can_rust|metal_trash_can_rust_handle', 0, 0, 0, 1)]),
    'tontopf': ('planter_pot_clay', (1500, 350, 70), 1.35),
    'sukkulente': ('potted_plant_04', (4500, 900, 160), 1.2),
    'korb': ('wicker_basket_01', (7000, 1400, 220), 1.3),
    'holzkiste': ('wooden_crate_01', (3000, 700, 120), 0.8),
    'leiter': ('wooden_ladder', (4200, 1000, 200), 1.2),
    'axt': ('wooden_axe', (1500, 350, 60), 1.2),
    'luftpumpe': ('tire_pump', (2400, 500, 70), 1.0),
    'oelkanne': ('small_oil_can_01', (2600, 500, 60), 1.0),
    'brennnessel': ('nettle_plant', (12000, 3200, 700), 3.3, [
        ('nettle_plant_tall_a', 0, 0, 0, 1), ('nettle_plant_tall_b', 0.09, 0.03, 80, 1), ('nettle_plant_tall_a', -0.1, 0.02, 200, 0.86),
        ('nettle_plant_medium_a', 0.17, -0.02, 30, 1), ('nettle_plant_medium_b', -0.17, -0.01, 140, 1), ('nettle_plant_small_a', 0.05, 0.08, 10, 1)]),
    'loewenzahn': ('dandelion_01', (9000, 2200, 400), 1.25, [
        ('dandelion_01_a', 0, 0, 0, 1), ('dandelion_01_c', 0.24, 0.07, 60, 1.1), ('dandelion_01_d', -0.2, 0.1, 150, 1.2), ('dandelion_01_e', 0.08, -0.16, 230, 1)]),
    'unkraut': ('weed_plant_02', (6000, 1500, 260), 1.9, [
        ('weed_plant_02_a', 0, 0, 0, 1), ('weed_plant_02_b', 0.17, 0.06, 90, 1), ('weed_plant_02_d', -0.16, 0.05, 200, 1.1), ('weed_plant_02_e', 0.05, -0.14, 20, 1.2)]),
    'immergruen': ('periwinkle_plant', (9000, 2400, 520), 0.95, [
        ('periwinkle_plant_01', 0.02, 0.02, 0, 1), ('periwinkle_plant_02', -0.06, 0.03, 120, 0.95), ('periwinkle_plant_03', 0.06, -0.06, 220, 1), ('periwinkle_plant_04', -0.03, -0.07, 60, 1), ('periwinkle_plant_05', 0.09, 0.05, 300, 1)]),
    'mittagsgold': ('flower_gazania', (6500, 1700, 380), 0.85, [
        ('flower_gazania_h', 0, 0, 0, 1), ('flower_gazania_g', 0.05, 0.04, 130, 0.9), ('flower_gazania_e', -0.06, -0.03, 240, 1)]),
}
# Aus mehreren Modellen zusammengesetzt: (Modell, x, y, z, Drehung um y, Kippung um x, Maßstab)
COMPOSED = {
    'tontopf-immergruen': [('tontopf', 0, 0, 0, 0, 0, 1.1), ('immergruen', 0, 0.27, 0, 0, 0, 1.15)],
    'tontopf-gold': [('tontopf', 0, 0, 0, 40, 0, 1), ('mittagsgold', 0, 0.235, 0, 0, 0, 1.25)],
    'tontopf-geranie': [('tontopf', 0, 0, 0, 110, 0, 1), ('geranie', 0, 0.25, 0, 0, 0, 1)],
    'tontopf-hortensie': [('tontopf', 0, 0, 0, 200, 0, 1.12), ('hortensie', 0, 0.28, 0, 0, 0, 1)],
    'tontopf-liegend': [('tontopf', 0, 0.16, 0, 25, 97, 1)],
    'reifen-liegend': [('reifen', 0, 0.11, 0, 20, 90, 1)],
    'besen-lehnt': [('besen', 0, 0, 0, 0, -11, 1)],
    'spaten-lehnt': [('spaten', 0, 0, 0, 0, -13, 1)],
    'tontopf-stapel': [('tontopf', 0, 0, 0, 0, 0, 1), ('tontopf', 0.005, 0.085, 0.004, 70, 2, 0.97), ('tontopf', 0.31, 0, 0.09, 20, 0, 0.78)],
}
# Erde im Topf: (Halbmesser, Höhe)
FILLED = {'tontopf-geranie': (0.162, 0.25), 'tontopf-hortensie': (0.181, 0.283), 'tontopf-immergruen': (0.178, 0.28), 'tontopf-gold': (0.162, 0.25), 'tontopf-stapel': (0.115, 0.17)}
# Nur als Zutat für COMPOSED
INGREDIENTS = {'immergruen', 'mittagsgold', *flowers.PLANTS}
# Kleine Teile teilen sich eine Ebene: je ein Viertel
QUARTERS = [['reifen', 'spaten', 'giesskanne'], ['eimer', 'katzenfigur', 'gartenzwerg', 'pflanzkasten'],
            ['besen', 'hocker', 'klapphocker', 'gartenschlauch'], ['kanister', 'tontopf', 'sukkulente', 'korb'],
            ['holzkiste', 'leiter', 'axt', 'luftpumpe'], ['oelkanne', 'brennnessel', 'loewenzahn', 'unkraut'],
            ['immergruen', 'mittagsgold', 'gummistiefel', 'fussball'],
            ['stuhl', 'grill', 'hackstock', 'gans'], ['regentonne', 'stuhl-holz', 'schubkarre', 'grill-gas'], ['tonne-farbig']]


# Helligkeit, zu der dunkler Lack im Bild angehoben wird
BRIGHT = 185
# Aufdrucke mit der Fläche daneben überdecken: (links, oben, rechts, unten, Versatz) als Anteil am Bild
COVERED = {'rubber_boots': [(0.41, 0.035, 0.51, 0.085, 0.11), (0.60, 0.375, 0.71, 0.425, -0.12)]}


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


def fill(image, mask):
    """Füllt die leere Fläche zwischen den UV-Inseln, sonst werden die Nähte in der Ferne dunkel."""
    steps = [(image * mask[..., None], mask)]
    while len(steps[-1][1]) > 1:
        c, m = steps[-1]
        steps.append(tuple(sum(v[i::2, j::2] for i in (0, 1) for j in (0, 1)) / 4 for v in (c, m)))
    out = steps[-1][0] / max(steps[-1][1][0, 0], 1e-9)
    for c, m in reversed(steps[:-1]):
        out = out.repeat(2, 0).repeat(2, 1)
        out = np.where(m[..., None] > 0, c / np.maximum(m, 1e-9)[..., None], out)
    return out


def islands(gltf, data, size):
    """1, wo die UV-Inseln liegen, ohne ihren vom Hintergrund verschmierten Rand"""
    from PIL import Image, ImageDraw, ImageFilter
    def read(index):
        a = gltf['accessors'][index]
        view = gltf['bufferViews'][a['bufferView']]
        kind = {5126: '<f4', 5125: '<u4', 5123: '<u2'}[a['componentType']]
        n = a['count'] * {'SCALAR': 1, 'VEC2': 2}[a['type']]
        return np.frombuffer(data, kind, n, view.get('byteOffset', 0) + a.get('byteOffset', 0))
    image = Image.new('L', (size, size))
    draw = ImageDraw.Draw(image)
    for mesh in gltf['meshes']:
        for part in mesh['primitives']:
            uv = read(part['attributes']['TEXCOORD_0']).reshape(-1, 2) * size
            for tri in uv[read(part['indices']).reshape(-1, 3)]:
                draw.polygon([tuple(p) for p in tri], fill=255)
    return np.asarray(image.filter(ImageFilter.MinFilter(3)), float) / 255


def unpack(name, cache):
    """Holt die Bilder eines Tripo-Modells aus data/tripo/<name>.glb und liefert den Pfad und seine Beschreibung."""
    import io
    from PIL import Image, ImageFilter
    path = f'{os.path.dirname(os.path.abspath(__file__))}/../../../data/tripo/{name}.glb'
    data = open(path, 'rb').read()
    length = int.from_bytes(data[12:16], 'little')
    gltf = json.loads(data[20:20 + length])
    folder = f'{cache}/../tripo/{name}'
    os.makedirs(folder, exist_ok=True)
    pictures = []
    for image in gltf['images']:
        view = gltf['bufferViews'][image['bufferView']]
        start = 28 + length + view.get('byteOffset', 0)
        pictures.append(np.asarray(Image.open(io.BytesIO(data[start:start + view['byteLength']])).convert('RGB'), float))
    mask = islands(gltf, data[28 + length:], len(pictures[0]))
    for i, picture in enumerate(pictures):
        Image.fromarray(fill(picture, mask).round().astype(np.uint8)).save(f'{folder}/{i}.png')
        gltf['images'][i]['uri'] = f'{folder}/{i}.png'
    lacquer = path[:-4] + '-paint.png'
    if os.path.exists(lacquer):
        # Helle, farblose Säume neben dem Lack gehören dazu, sonst bleiben sie als weiße Kanten stehen.
        source, _, rough = material_images({'images': [{'uri': i} for i in range(len(pictures))], 'textures': gltf['textures']}, gltf['materials'][0])
        color = pictures[source]
        paint = Image.open(lacquer).convert('L').resize(color.shape[1::-1])
        near = np.asarray(paint.filter(ImageFilter.MaxFilter(7)), float) / 255
        pale = np.clip((color.min(-1) - 90) / 50, 0, 1) * np.clip((40 - np.ptp(color, axis=-1)) / 15, 0, 1)
        # Staub auf Reifen und dunkle Stellen sind kein Lack.
        full = np.maximum(np.asarray(paint, float) / 255 * np.clip((color.max(-1) - 40) / 30, 0, 1), near * pale)
        # Ins Bild gemalte Schatten auf dem Lack abschwächen, die Fugen bleiben dunkel.
        light = color.mean(-1)
        lift = np.maximum(BRIGHT / np.maximum(light, 45), 1) ** 0.55
        color = np.minimum(color * (1 + (lift - 1) * full)[..., None], 255)
        Image.fromarray(fill(color, mask).round().astype(np.uint8)).save(f'{folder}/{source}.png')
        # Überall gleich glatt, sonst stehen gemalte Spiegelungen als matte Flecken im Blech.
        gloss = pictures[rough]
        gloss[..., 1] += (np.median(gloss[..., 1][full > 0.9]) - gloss[..., 1]) * full * 0.85
        Image.fromarray(fill(gloss, mask).round().astype(np.uint8)).save(f'{folder}/{rough}.png')
        # Rand um die UV-Inseln wie die Farbe auffüllen
        full = fill(full[..., None], mask)[..., 0]
        Image.fromarray((full * 255).round().astype(np.uint8)).save(f'{folder}/lacquer.png')
        gltf['materials'][0]['lacquer'] = f'{folder}/lacquer.png'
    return path, gltf


def material_images(gltf, material):
    """Dateinamen für Farbe, Normale und Rauheit eines Materials."""
    def uri(ref):
        return None if ref is None else gltf['images'][gltf['textures'][ref['index']]['source']]['uri']
    pbr = material.get('pbrMetallicRoughness', {})
    return uri(pbr.get('baseColorTexture')), uri(material.get('normalTexture')), uri(pbr.get('metallicRoughnessTexture'))


def used_material(gltf, index, picks):
    """Kommt das Material an einem der ausgewählten Objekte vor?"""
    names = [n for prefix, *_ in picks for n in prefix.split('|')]
    for node in gltf['nodes']:
        if 'mesh' in node and any(matches(node['name'], n) for n in names):
            if any(p.get('material') == index for p in gltf['meshes'][node['mesh']]['primitives']):
                return True
    return False


def matches(name, prefix):
    """Gleicher Name, auch mit angehängter Stufe, Seite oder Nummer"""
    rest = name[len(prefix):]
    return name.startswith(prefix) and (not rest or rest[0] in '.' or rest in ('_LOD0', '_left', '_right'))


def arrange(objects, picks):
    """Stellt ausgewählte Objekte neu zusammen: (Name, x, z, Drehung, Maßstab) in Metern vor der Skalierung."""
    import bpy
    import math
    from mathutils import Matrix, Vector
    bpy.context.view_layer.update()
    chosen = []
    for prefix, x, z, turn, size in picks:
        group = [o for o in objects if any(matches(o.name, n) for n in prefix.split('|'))]
        if not group:
            raise ValueError(f'{prefix} fehlt, vorhanden: {[o.name for o in objects]}')
        points = [o.matrix_world @ Vector(c) for o in group for c in o.bound_box]
        lo, hi = ([f(p[i] for p in points) for i in range(3)] for f in (min, max))
        middle = Vector(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, 0))
        # Blender rechnet mit z oben, das Spiel mit z nach Süden
        move = Matrix.Translation((x, -z, 0)) @ Matrix.Rotation(math.radians(turn), 4, 'Z') @ Matrix.Scale(size, 4) @ Matrix.Translation(-middle)
        for o in group:
            copy = o.copy()
            bpy.context.scene.collection.objects.link(copy)
            copy.parent = None
            copy.matrix_world = move @ o.matrix_world
            chosen.append(copy)
    bpy.context.view_layer.update()
    return chosen


def age_pots(models):
    """Kalkränder oben und in Bändern, Moos am Fuß. Die Eckenfarbe 0,5 lässt das Bild unverändert."""
    for level in models['tontopf']:
        for p, _, _, color, *_ in level.values():
            y = p[:, 1] / 0.29
            around = np.arctan2(p[:, 0], p[:, 2])
            wave = np.sin(3 * around + 5 * y) * 0.5 + np.sin(7 * around + 1.3) * 0.3 + np.sin(13 * around - 4 * y) * 0.2
            lime = np.clip(1 - np.abs(y - 0.72 - 0.05 * wave) / 0.1, 0, 1) * np.clip(0.55 + wave, 0, 1) + np.clip((y - 0.93) / 0.07, 0, 1) * 0.6
            moss = np.clip((0.34 + 0.2 * wave - y) / 0.2, 0, 1)
            for i, (white, green) in enumerate(((0.72, 0.2), (0.95, 0.42), (1.0, 0.2))):
                color[:, i] += (white - 0.5) * np.clip(lime, 0, 1) * 0.75
                color[:, i] = color[:, i] * (1 - 0.8 * moss) + green * 0.8 * moss

# Solange der Shader die Lackmaske nicht liest, färbt das Netz den Lack je Dreieck.
MASK_IN_SHADER = False
VAN_PLATE = (0, 0.499, 2.256),


def compose(models, sizes):
    import math
    age_pots(models)
    models.update(flowers.build())
    for name, parts in COMPOSED.items():
        lods = []
        for level in range(3):
            merged = {}
            for source, x, y, z, turn, tilt, size in parts:
                a, b = math.radians(turn), math.radians(tilt)
                ry = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
                rx = np.array([[1, 0, 0], [0, math.cos(b), -math.sin(b)], [0, math.sin(b), math.cos(b)]])
                turned = ry @ rx
                for part, data in models[source][level].items():
                    p, n, *rest, index = data
                    p, n = p @ turned.T * size + [x, y, z], n @ turned.T
                    if part in merged:
                        old = merged[part]
                        index = index + len(old[0])
                        merged[part] = [np.concatenate([o, v]) for o, v in zip(old, (p, n, *rest, index))]
                    else:
                        merged[part] = [p, n, *rest, index]
            if name in FILLED:
                r, y = FILLED[name]
                m = Mesh(level)
                m.mat('soil', '#4a382a', 1.0)
                at = (0.31, 0, 0.09) if name == 'tontopf-stapel' else (0, 0, 0)
                m.lathe([(r, y - 0.012), (r * 0.8, y), (r * 0.4, y + 0.006), (0, y + 0.012)], 20, at, crease=80)
                soil = m.merged('kit')
                if 'kit' in merged:
                    old = merged['kit']
                    soil = [np.concatenate([o, v]) for o, v in zip(old, (*soil[:5], soil[5] + len(old[0])))]
                merged['kit'] = soil
            if level == 0:
                points = np.concatenate([d[0] for d in merged.values()])
                lo, hi = points.min(0), points.max(0)
                sizes[name] = [round(float(v), 3) for v in hi - lo]
            for d in merged.values():
                d[0] = d[0] - [0, lo[1], 0]
            lods.append(merged)
        models[name] = lods
    for level, parts in enumerate(models['auto-van']):
        # Das Kennzeichen liegt im Bild in Splittern neben dem Lack, von weitem liefe die Farbe hinein.
        m = Mesh(level)
        m.push(*VAN_PLATE).mat('plain', '#17191a', 0.6).box((0.535, 0.125, 0.012), (0, 0, 0), bevel=0)
        m.mat('plain', '#d9dcda', 0.35).box((0.52, 0.11, 0.004), (0, 0, 0.007), bevel=0).pop()
        parts['kit'] = m.merged('kit')
    for name in INGREDIENTS:
        del models[name]
        sizes.pop(name, None)


def cut_paint(P, N, uv, tris, mi, mask, splits):
    """Schneidet Dreiecke entlang der Kante der Lackmaske. Liefert die Netze ergänzt um Kennzahlen: 1 Lack, 0 blank."""
    size = len(mask)

    def value(u):
        x, y = u[:, 0] % 1 * size - 0.5, (1 - u[:, 1]) % 1 * size - 0.5
        i, j = np.floor(x).astype(int), np.floor(y).astype(int)
        a, b = x - i, y - j
        at = lambda r, c: mask[r % size, c % size]
        return (at(j, i) * (1 - a) + at(j, i + 1) * a) * (1 - b) + (at(j + 1, i) * (1 - a) + at(j + 1, i + 1) * a) * b - 0.5

    def between(a, b, t):
        nonlocal P, N, uv
        t = t[:, None]
        first = len(P)
        P = np.concatenate([P, P[a] * (1 - t) + P[b] * t])
        n = N[a] * (1 - t) + N[b] * t
        N = np.concatenate([N, n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)])
        uv = np.concatenate([uv, uv[a] * (1 - t) + uv[b] * t])
        return np.arange(first, len(P))

    def mixed():
        w = np.array([[1, 0, 0], [0, 1, 0], [0, 0, 1], [.5, .5, 0], [0, .5, .5], [.5, 0, .5], [1 / 3, 1 / 3, 1 / 3]])
        inside = np.stack([value((uv[tris] * k[None, :, None]).sum(1)) > 0 for k in w], 1)
        return inside.any(1) & ~inside.all(1)

    for _ in range(splits):
        m = mixed()
        a, b, c = tris[m].T
        half = np.full(m.sum(), 0.5)
        ab, bc, ca = between(a, b, half), between(b, c, half), between(c, a, half)
        tris = np.concatenate([tris[~m], *(np.stack(s, 1) for s in ((a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca)))])
        mi = np.concatenate([mi[~m], np.tile(mi[m], 4)])
    v = value(uv)
    side = v[tris] > 0
    count = side.sum(1)
    out, kind, flag = [tris[(count == 0) | (count == 3)]], [mi[(count == 0) | (count == 3)]], [count[(count == 0) | (count == 3)] / 3]
    for lone, value_lone in ((1, 1.0), (2, 0.0)):
        m = count == lone
        odd = np.argmax(side[m] if lone == 1 else ~side[m], 1)
        r = np.arange(m.sum())
        a, b, c = (tris[m][r, (odd + k) % 3] for k in range(3))
        ab, ac = between(a, b, v[a] / (v[a] - v[b])), between(a, c, v[a] / (v[a] - v[c]))
        out += [np.stack([a, ab, ac], 1), np.stack([ab, b, c], 1), np.stack([ab, c, ac], 1)]
        kind += [mi[m]] * 3
        flag += [np.full(len(a), value_lone), np.full(len(a), 1 - value_lone), np.full(len(a), 1 - value_lone)]
    return P, N, uv, np.concatenate(out), np.concatenate(kind), np.concatenate(flag)


def load(cache):
    """Liefert ({Name: [Teile je Stufe]}, [Ebenen als (Ziel, Bilder)], {Name: Größe}, Zahl der Ebenen)."""
    import bpy
    from PIL import Image, ImageFilter
    layers, models, sizes = [], {}, {}
    quarter = {n: (i, j) for i, group in enumerate(QUARTERS) for j, n in enumerate(group)}
    slots, masks = {}, {}
    count = len(QUARTERS)
    for name, (asset, targets, scale, *picks) in ASSETS.items():
        if asset.startswith('tripo/'):
            path, gltf = unpack(asset[6:], cache)
        else:
            path = download(asset, cache)
            gltf = json.load(open(path))
        folder = os.path.dirname(path)
        used = {}
        pictures = {}
        for i, material in enumerate(gltf['materials']):
            images = [None if u is None else os.path.join(folder, u) for u in material_images(gltf, material)] + [material.get('lacquer')]
            key = material['name']
            if tuple(images) in pictures:
                # Mehrere Materialien mit denselben Bildern teilen sich den Platz.
                layer, rect = pictures[tuple(images)]
            elif any(picks) and not used_material(gltf, i, picks[0]):
                continue
            elif name in quarter:
                layer, q = quarter[name]
                rect = (q % 2 / 2, q // 2 / 2, 0.5)
            else:
                layer, rect = count, (0, 0, 1)
                count += 1
            pictures[tuple(images)] = (layer, rect)
            if not MASK_IN_SHADER and 'lacquer' in material:
                masks[name] = np.asarray(Image.open(material['lacquer']).convert('L').filter(ImageFilter.GaussianBlur(0.8)), float) / 255
            slots[(name, key)] = (layer, rect, material.get('alphaMode', 'OPAQUE') != 'OPAQUE', float('lacquer' in material))
            layers.append((layer, rect, images))
        lods = []
        for target in targets:
            bpy.ops.wm.read_factory_settings(use_empty=True)
            bpy.ops.import_scene.gltf(filepath=path, merge_vertices=True)
            objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
            if picks:
                objects = arrange(objects, picks[0])
            total = sum(len(p.vertices) - 2 for o in objects for p in o.data.polygons)
            parts = {'scan': [], 'scancut': []}
            for o in objects:
                bpy.context.view_layer.objects.active = o
                if name == 'fussball':
                    # Die Flächen hängen im Original nicht zusammen, beim Vereinfachen gäbe das Löcher.
                    o.modifiers.new('w', 'WELD').merge_threshold = 0.0006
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
                if name == 'fussball':
                    # Im Original zeigt ein Teil der Flächen nach innen.
                    corner = P[tris]
                    inward = (np.cross(corner[:, 1] - corner[:, 0], corner[:, 2] - corner[:, 0]) * (corner.mean(1) - P.mean(0))).sum(1) < 0
                    tris[inward] = tris[inward][:, ::-1]
                    N = P - P.mean(0)
                    N /= np.linalg.norm(N, axis=1, keepdims=True)
                shine = None
                if name in masks:
                    P, N, uv, tris, mi, shine = cut_paint(P, N, uv, tris, mi, masks[name], 1 if target == targets[0] else 0)
                for k in np.unique(mi):
                    key = o.material_slots[k].material.name
                    layer, (u0, v0, s), cut, lacquer = slots.get((name, key)) or slots[(name, key.rsplit('.', 1)[0])]
                    for t, lacquer in [(tris[mi == k], lacquer)] if shine is None else [(tris[(mi == k) & (shine == f)], f) for f in (1.0, 0.0)]:
                        ids, inverse = np.unique(t.reshape(-1), return_inverse=True)
                        # gleiche Ecken zusammenlegen
                        U = uv[ids].copy()
                        U[:, 1] = 1 - U[:, 1]
                        if s < 1:
                            # Wiederholte Texturen je Dreieck in die Kachel zurückholen
                            U = np.where((U < -0.01) | (U > 1.01), U % 1, U)
                            U = np.clip(U, 0.004, 0.996) * s + [u0, v0]
                        table = np.concatenate([P[ids].round(5), N[ids].round(2), U.round(5)], 1)
                        uniq, back = np.unique(table, axis=0, return_inverse=True)
                        idx = back.reshape(-1)[inverse].reshape(-1, 3)
                        m = len(uniq)
                        parts['scancut' if cut else 'scan'].append((uniq[:, :3], uniq[:, 3:6], uniq[:, 6:], np.full((m, 3), 0.5),
                                                               np.tile([layer, 1.0, 0.0, lacquer], (m, 1)), idx))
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
    compose(models, sizes)
    return models, layers, sizes, count
