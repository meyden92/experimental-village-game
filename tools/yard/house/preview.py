"""Schnelles Kontrollbild des Blender-Modells mit Cycles.

Aufruf: python tools/yard/house/preview.py house.blend bild.png x,y,z tx,ty,tz [fov] [mask.png|uv] (Spielkoordinaten)
"""
import math
import sys

import bpy
from mathutils import Vector

source, target, eye, at = sys.argv[1:5]
fov = float(sys.argv[5]) if len(sys.argv) > 5 else 60
bpy.ops.wm.open_mainfile(filepath=source)
scene = bpy.context.scene


def point(text):
    x, y, z = map(float, text.split(','))
    return Vector((x + 592, -(z + 510), y))


for mat in bpy.data.materials:
    mat.use_nodes = True
    tree = mat.node_tree
    shader = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    shader.inputs['Roughness'].default_value = 0.8
    color = tree.nodes.new('ShaderNodeVertexColor')
    color.layer_name = 'Color'
    if len(sys.argv) > 6:
        uv = tree.nodes.new('ShaderNodeUVMap')
        uv.uv_map = 'uv1'
        image = tree.nodes.new('ShaderNodeTexImage')
        image.image = bpy.data.images.load(sys.argv[6])
        tree.links.new(uv.outputs[0], image.inputs[0])
        color = image
    tree.links.new(color.outputs[0], shader.inputs['Base Color'])

bpy.ops.mesh.primitive_plane_add(size=300, location=(0, 0, 0.62))
sun = bpy.data.objects.new('Sonne', bpy.data.lights.new('Sonne', 'SUN'))
sun.data.energy, sun.data.angle = 4, 0.01
sun.rotation_euler = (-Vector((-0.93, 0.06, 0.45))).to_track_quat('-Z', 'Y').to_euler()
scene.collection.objects.link(sun)
scene.world = scene.world or bpy.data.worlds.new('Himmel')
scene.world.use_nodes = True
next(n for n in scene.world.node_tree.nodes if n.type == 'BACKGROUND').inputs[0].default_value = (0.35, 0.5, 0.8, 1)
camera = bpy.data.objects.new('Kamera', bpy.data.cameras.new('Kamera'))
scene.collection.objects.link(camera)
camera.location = point(eye)
camera.rotation_euler = (point(at) - point(eye)).to_track_quat('-Z', 'Y').to_euler()
camera.data.sensor_fit = 'VERTICAL'
camera.data.angle = math.radians(fov)
camera.data.clip_start = 0.02
scene.camera = camera
scene.render.engine = 'CYCLES'
scene.cycles.samples, scene.cycles.max_bounces = 24, 3
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
scene.view_settings.view_transform = 'AgX'
scene.render.filepath = target
bpy.ops.render.render(write_still=True)
