"""Macht aus einem Tripo-Modell ein Spielmodell: echte Größe, weniger Dreiecke, Details als Normalen gebacken.

python tools/tripo/prepare.py <tools/tripo/models.json> <Name> <Rohdatei.glb> <Zielordner>

Ursprung unten mittig, Vorderseite nach +z, Farbe, Normale und ORM je einmal in 1024 und 2048.
Mit `paint` wird der Lack hellgrau und paint-*.png die Maske dazu (weiß = Lack). `kind` sagt, woran man ihn erkennt:
`metal` am Metallkanal, `green` am Grün, `light` an hellem Grau. Für `light` gibt es dazu: `belt` die Unterkante der
Fenster (oder [vorn, hinten]), `mirrors` der Abstand der Außenspiegel von der Mitte, `glass` die Helligkeit, ab der
etwas über `belt` Lack ist, `tone` wie bunt er unter `belt` sein darf. `wheels` sind Räder [y, z, Radius]. `keep` sind
Lampen, Grill und Kennzeichen, die nie Lack sind: ["front" oder "rear", "both" für beide Seiten gespiegelt oder "one",
dann Ecken [x, z]], gültig ab `reach` [vorn, hinten] Meter vor oder hinter der Mitte. Alles in Metern, vorn ist -y.
"""
import json
import math
import os
import sys
import bpy
import bmesh
import numpy as np
from scipy.ndimage import binary_closing, distance_transform_edt, label as spots_of, median_filter
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from mathutils import Matrix, Vector

BAKE_SIZE = 2048
CAGE = 0.012  # Anteil der größten Kante
SMOOTHING = 12  # Durchgänge beim Glätten der Richtungen für die UV-Inseln
SMALL = 0.004  # Inseln unter diesem Anteil der Fläche gehen in einer größeren auf


def unwrap(low):
    """Wenige große UV-Inseln: Flächen nach geglätteter Blickrichtung gruppieren, kleine Gruppen den Nachbarn geben."""
    mesh = low.data
    form = bmesh.new()
    form.from_mesh(mesh)
    form.faces.ensure_lookup_table()
    count = len(form.faces)
    pairs = np.array([[f.index for f in e.link_faces] for e in form.edges if len(e.link_faces) == 2], dtype=np.int64)
    lengths = np.array([e.calc_length() for e in form.edges if len(e.link_faces) == 2])
    area = np.array([f.calc_area() for f in form.faces])
    normals = np.array([f.normal[:] for f in form.faces])
    smooth = normals * area[:, None]
    for _ in range(SMOOTHING):
        total = smooth.copy()
        np.add.at(total, pairs[:, 0], smooth[pairs[:, 1]])
        np.add.at(total, pairs[:, 1], smooth[pairs[:, 0]])
        smooth = total / np.maximum(np.linalg.norm(total, axis=1), 1e-12)[:, None]
    axes = np.vstack([np.eye(3), -np.eye(3)])
    label = np.argmax(smooth @ axes.T, axis=1)
    for _ in range(60):
        same = label[pairs[:, 0]] == label[pairs[:, 1]]
        graph = coo_matrix((np.ones(same.sum()), (pairs[same, 0], pairs[same, 1])), shape=(count, count))
        parts, island = connected_components(graph, directed=False)
        size = np.bincount(island, area, parts)
        border = np.stack([island[pairs[~same, 0]], island[pairs[~same, 1]]], 1)
        shared = {}
        for (a, b), length in zip(border, lengths[~same]):
            shared.setdefault(a, {}).setdefault(b, 0)
            shared.setdefault(b, {}).setdefault(a, 0)
            shared[a][b] += length
            shared[b][a] += length
        small = [i for i in np.argsort(size) if size[i] < SMALL * area.sum() and i in shared]
        first = np.zeros(parts, dtype=np.int64)
        first[island] = label
        touched, moved = set(), False
        for i in small:
            if i in touched:
                continue
            into = max(shared[i], key=shared[i].get)
            if into in touched:
                continue
            first[i] = first[into]
            touched.update((i, into))
            moved = True
        label = first[island]
        if not moved:
            break
    middles = np.array([f.calc_center_median()[:] for f in form.faces])
    form.free()
    for attempt in range(7):
        lay_flat(mesh, island)
        bad = squeezed(mesh)
        share = np.bincount(island, area * bad) / np.maximum(np.bincount(island, area), 1e-12)
        broken = [i for i in np.flatnonzero(share > 0.03) if (island == i).sum() > 60]
        print('UV-Inseln', island.max() + 1, 'verzerrt', round(float((area * bad).sum() / area.sum()), 4))
        if not broken or attempt == 6:
            break
        # Eine Fläche mit Löchern (Kühlergrill) faltet sich beim Abwickeln: an der längsten Seite teilen
        for i in broken:
            own = np.flatnonzero(island == i)
            spread = middles[own]
            axis = np.argmax(np.ptp(spread, axis=0))
            island[own[spread[:, axis] > np.median(spread[:, axis])]] = island.max() + 1


def lay_flat(mesh, island):
    form = bmesh.new()
    form.from_mesh(mesh)
    form.faces.ensure_lookup_table()
    for edge in form.edges:
        faces = edge.link_faces
        edge.seam = len(faces) != 2 or bool(island[faces[0].index] != island[faces[1].index])
    form.to_mesh(mesh)
    form.free()
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=0.004)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.004, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')


def squeezed(mesh):
    """Dreiecke, die in der Textur geklappt sind oder viel zu wenig Platz haben."""
    uv = np.empty(len(mesh.loops) * 2)
    mesh.uv_layers.active.data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 3, 2)
    area = np.empty(len(mesh.polygons))
    mesh.polygons.foreach_get('area', area)
    one, two = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]
    flat = (one[:, 0] * two[:, 1] - one[:, 1] * two[:, 0]) / 2
    ratio = flat / np.maximum(area, 1e-12)
    return ratio < np.median(ratio) * 0.15


def pixels(image):
    values = np.empty(len(image.pixels), dtype=np.float32)
    image.pixels.foreach_get(values)
    return values.reshape(image.size[1], image.size[0], 4)


def fill(baked):
    """Leere Stellen (kein Treffer beim Backen und der Hintergrund) bekommen den nächsten gültigen Wert."""
    empty = pixels(baked['normal'])[:, :, :3].max(axis=2) < 0.02
    nearest = distance_transform_edt(empty, return_distances=False, return_indices=True)
    for image in baked.values():
        image.pixels.foreach_set(pixels(image)[nearest[0], nearest[1]].ravel())
        image.update()


def neutral_paint(baked, place, paint):
    """Lack wird hellgrau, dazu eine Maske (weiß = Lack), damit das Spiel jede Farbe darauf legen kann."""
    color, orm = pixels(baked['color']), pixels(baked['orm'])
    rgb = color[:, :, :3]
    light = rgb @ np.array([0.3, 0.6, 0.1], dtype=np.float32)
    colorful = (rgb.max(2) - rgb.min(2)) / np.maximum(rgb.max(2), 0.02)
    if paint['kind'] == 'metal':
        mask = (orm[:, :, 2] > 0.6) & (light > 0.3) & (colorful < 0.25)
    elif paint['kind'] == 'light':
        # unter der Fensterkante gibt es kein Glas, dort zählt auch Lack im Schatten
        front, rear = paint['belt'] if isinstance(paint['belt'], list) else (paint['belt'], paint['belt'])
        belt = np.interp(place[:, :, 1], [-1, 1.2], [front, rear])
        mirror = (place[:, :, 2] > belt) & (np.abs(place[:, :, 0]) > paint['mirrors'])
        low = (place[:, :, 2] < belt) | mirror
        glass = paint.get('glass', 0.5)
        mask = light > np.where(mirror, 0.18, np.where(low, 0.31, glass))
        mask &= colorful < np.where(light > np.where(low, 0.5, glass + 0.08), 0.2, np.where(low, paint.get('tone', 0.11), 0.075))
        mask |= binary_closing(mask, iterations=3) & (light > 0.2) & (colorful < 0.14)
        spots, _ = spots_of(mask)
        mask &= (np.bincount(spots.ravel())[spots] > 400) | mirror
    else:
        mask = (rgb[:, :, 1] > rgb[:, :, 0] * 1.03) & (rgb[:, :, 1] > rgb[:, :, 2] * 1.05) & (light > 0.14)
        mask = binary_closing(mask, iterations=9) & (light > 0.12) & (rgb[:, :, 0] < rgb[:, :, 1] * 1.12)
    for y, z, radius in paint['wheels']:
        mask &= np.hypot(place[:, :, 1] - y, place[:, :, 2] - z) > radius
    for end, side, *corners in paint.get('keep', []):
        across, up = place[:, :, 0], place[:, :, 2]
        if side == 'both':
            across = np.abs(across)
        inside = np.zeros(mask.shape, bool)
        for (x0, z0), (x1, z1) in zip(corners, corners[1:] + corners[:1]):
            if z0 != z1:
                inside ^= ((up > z0) != (up > z1)) & (across < x0 + (up - z0) * (x1 - x0) / (z1 - z0))
        mask &= ~(inside & (place[:, :, 1] * (-1 if end == 'front' else 1) > paint['reach'][end == 'rear']))
    mask = median_filter(mask.astype(np.float32), 7)
    middle = np.median(rgb[mask > 0.5], axis=0)
    gray = np.clip(light / np.median(light[mask > 0.5]) * 0.78, 0, 1)
    color[:, :, :3] = rgb * (1 - mask[:, :, None]) + gray[:, :, None] * mask[:, :, None]
    baked['color'].pixels.foreach_set(color.ravel())
    image = bpy.data.images.new('paint', BAKE_SIZE, BAKE_SIZE, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(np.dstack([mask, mask, mask, np.ones_like(mask)]).astype(np.float32).ravel())
    baked['paint'] = image
    return '#' + ''.join(f'{round(float(c) * 255):02x}' for c in middle)


def main(config, name, raw, out):
    spec = json.load(open(config))['models'][name]
    os.makedirs(f'{out}/{name}', exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(raw))
    high = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in high:
        o.select_set(True)
    bpy.context.view_layer.objects.active = high[0]
    if len(high) > 1:
        bpy.ops.object.join()
    high = bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    # Tripo schaut nach +x, das Spiel nach +z (in Blender -y)
    high.matrix_world = Matrix.Rotation(math.radians(-90 + spec.get('turn', 0)), 4, 'Z') @ high.matrix_world
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    points = np.empty(len(high.data.vertices) * 3)
    high.data.vertices.foreach_get('co', points)
    points = points.reshape(-1, 3)
    low_corner, high_corner = points.min(0), points.max(0)
    size = high_corner - low_corner
    if 'size' in spec:  # Breite, Höhe, Tiefe einzeln, wenn Tripo die Verhältnisse verfehlt
        scale = np.array([spec['size'][0], spec['size'][2], spec['size'][1]]) / size
    else:
        scale = np.full(3, spec['height'] / size[2] if 'height' in spec else spec['length'] / size[1])
    middle = (low_corner + high_corner) / 2
    high.matrix_world = Matrix.Diagonal((*map(float, scale), 1)) @ Matrix.Translation(Vector((-middle[0], -middle[1], -low_corner[2])))
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    size = size * scale

    low = high.copy()
    low.data = high.data.copy()
    bpy.context.scene.collection.objects.link(low)
    bpy.ops.object.select_all(action='DESELECT')
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    weld = low.modifiers.new('w', 'WELD')
    weld.merge_threshold = float(max(size)) * 1e-5
    decimate = low.modifiers.new('d', 'DECIMATE')
    decimate.ratio = spec['triangles'] / sum(len(p.vertices) - 2 for p in high.data.polygons)
    decimate.use_collapse_triangulate = True
    for modifier in ('w', 'd'):
        bpy.ops.object.modifier_apply(modifier=modifier)
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bpy.ops.object.shade_smooth()
    unwrap(low)

    source = high.data.materials[0]
    nodes, links = source.node_tree.nodes, source.node_tree.links
    shader = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    images = {n.image.name.split('_')[0]: n for n in nodes if n.type == 'TEX_IMAGE'}
    output = next(n for n in nodes if n.type == 'OUTPUT_MATERIAL')
    emission = nodes.new('ShaderNodeEmission')

    material = bpy.data.materials.new(name)
    material.use_nodes = True
    low.data.materials.clear()
    low.data.materials.append(material)
    target = material.node_tree.nodes.new('ShaderNodeTexImage')
    material.node_tree.nodes.active = target
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 4
    bake = scene.render.bake
    bake.use_selected_to_active = True
    bake.cage_extrusion = float(max(size)) * spec.get('cage', CAGE)
    bake.max_ray_distance = float(max(size)) * spec.get('cage', CAGE) * 2.5
    bake.margin = 12
    bpy.ops.object.select_all(action='DESELECT')
    high.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    baked = {}
    for kind, picture in (('color', 'Color'), ('orm', 'ORM'), ('normal', None)):
        image = bpy.data.images.new(f'{name}-{kind}', BAKE_SIZE, BAKE_SIZE, alpha=False)
        image.colorspace_settings.name = 'sRGB' if kind == 'color' else 'Non-Color'
        target.image = image
        if picture:
            links.new(images[picture].outputs['Color'], emission.inputs['Color'])
            links.new(emission.outputs['Emission'], output.inputs['Surface'])
            bpy.ops.object.bake(type='EMIT')
        else:
            links.new(shader.outputs['BSDF'], output.inputs['Surface'])
            bpy.ops.object.bake(type='NORMAL')
        baked[kind] = image

    fill(baked)
    shade = None
    if 'paint' in spec:
        place = bpy.data.images.new('place', BAKE_SIZE, BAKE_SIZE, float_buffer=True, alpha=False)
        place.colorspace_settings.name = 'Non-Color'
        target.image = place
        where = material.node_tree.nodes.new('ShaderNodeNewGeometry')
        glow = material.node_tree.nodes.new('ShaderNodeEmission')
        end = next(n for n in material.node_tree.nodes if n.type == 'OUTPUT_MATERIAL')
        before = end.inputs['Surface'].links[0].from_socket
        material.node_tree.links.new(where.outputs['Position'], glow.inputs['Color'])
        material.node_tree.links.new(glow.outputs['Emission'], end.inputs['Surface'])
        bake.use_selected_to_active = False
        bpy.ops.object.select_all(action='DESELECT')
        low.select_set(True)
        bpy.ops.object.bake(type='EMIT')
        material.node_tree.links.new(before, end.inputs['Surface'])
        shade = neutral_paint(baked, pixels(place), spec['paint'])

    tree = material.node_tree
    principled = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    target.image = baked['color']
    tree.links.new(target.outputs['Color'], principled.inputs['Base Color'])
    orm = tree.nodes.new('ShaderNodeTexImage')
    orm.image = baked['orm']
    split = tree.nodes.new('ShaderNodeSeparateColor')
    tree.links.new(orm.outputs['Color'], split.inputs['Color'])
    tree.links.new(split.outputs['Green'], principled.inputs['Roughness'])
    tree.links.new(split.outputs['Blue'], principled.inputs['Metallic'])
    normal = tree.nodes.new('ShaderNodeTexImage')
    normal.image = baked['normal']
    bump = tree.nodes.new('ShaderNodeNormalMap')
    tree.links.new(normal.outputs['Color'], bump.inputs['Color'])
    tree.links.new(bump.outputs['Normal'], principled.inputs['Normal'])

    low.name = low.data.name = name
    bpy.data.objects.remove(high)
    bpy.ops.object.select_all(action='DESELECT')
    low.select_set(True)
    scene.render.image_settings.file_format = 'PNG'
    for side in (2048, 1024):
        for kind, image in baked.items():
            if side != image.size[0]:
                image.scale(side, side)
            image.filepath_raw = f'{out}/{name}/{kind}-{side}.png'
            image.file_format = 'PNG'
            image.save()
        bpy.ops.export_scene.gltf(filepath=f'{out}/{name}/{name}-{side}.glb', use_selection=True, export_format='GLB',
                                  export_image_format='JPEG', export_image_quality=92, export_animations=False)
    triangles = sum(len(p.vertices) - 2 for p in low.data.polygons)
    info = {'size': [round(float(size[i]), 3) for i in (0, 2, 1)], 'triangles': triangles}
    if shade:
        info['paint'] = shade
    json.dump(info, open(f'{out}/{name}/info.json', 'w'))
    print('fertig', name, info)


main(*sys.argv[1:])
