"""Macht aus einem Tripo-Modell ein Spielmodell: echte Größe, weniger Dreiecke, Details als Normalen gebacken.

python tools/tripo/prepare.py <tools/tripo/models.json> <Name> <Rohdatei.glb> <Zielordner>

Ursprung unten mittig, Vorderseite nach +z, Farbe, Normale und ORM je einmal in 1024 und 2048.
"""
import json
import math
import os
import sys
import bpy
import numpy as np
from mathutils import Matrix, Vector

BAKE_SIZE = 2048
CAGE = 0.012  # Anteil der größten Kante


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
    scale = spec['height'] / size[2] if 'height' in spec else spec['length'] / size[1]
    middle = (low_corner + high_corner) / 2
    high.matrix_world = Matrix.Scale(scale, 4) @ Matrix.Translation(Vector((-middle[0], -middle[1], -low_corner[2])))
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
    bake.cage_extrusion = float(max(size)) * CAGE
    bake.max_ray_distance = float(max(size)) * CAGE * 2.5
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
    for pixels in (2048, 1024):
        for kind, image in baked.items():
            if pixels != image.size[0]:
                image.scale(pixels, pixels)
            image.filepath_raw = f'{out}/{name}/{kind}-{pixels}.png'
            image.file_format = 'PNG'
            image.save()
        bpy.ops.export_scene.gltf(filepath=f'{out}/{name}/{name}-{pixels}.glb', use_selection=True, export_format='GLB',
                                  export_image_format='JPEG', export_image_quality=92, export_animations=False)
    triangles = sum(len(p.vertices) - 2 for p in low.data.polygons)
    info = {'size': [round(float(size[i]), 3) for i in (0, 2, 1)], 'triangles': triangles}
    json.dump(info, open(f'{out}/{name}/info.json', 'w'))
    print('fertig', name, info)


main(*sys.argv[1:])
