"""Setzt den Hof der Neuburger Straße 19a zur Blender-Szene zusammen.

python tools/yard/scene.py <house.blend> <ziel.blend> [bild.png] [--samples 32]

Ursprung ist Spiel x -592, y 0, z -510: Blender X = x + 592, Y = -(z + 510), Z = y.
Fehlende Teile lässt das Skript weg und nimmt für den Boden Gelände und Luftbild.
"""
import argparse
import json
import math
import os
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]
YARD = ROOT / "public" / "yard"
WORLD = ROOT / "public" / "world" / "tiles"
SUN = Vector((-0.889, 0.062, 0.454))
AREA = (-660, -580, -520, -420)
PLANTS = json.loads((Path(__file__).parent / "plants" / "layout.json").read_text())


def spot(x, y, z):
    return Vector((x + 592, -(z + 510), y))


def heights():
    grid = {}
    for folder in WORLD.iterdir():
        ix, iz = map(int, folder.name.split("_"))
        if ix * 250 < AREA[2] and ix * 250 + 250 > AREA[0] and iz * 250 < AREA[3] and iz * 250 + 250 > AREA[1]:
            grid[ix, iz] = np.fromfile(folder / "terrain.bin", "<u2").reshape(251, 251) * 0.01 - 50
    return grid


def terrain(grid, collection):
    for (ix, iz), data in grid.items():
        z, x = np.mgrid[0:251, 0:251]
        wx, wz = x + ix * 250, z + iz * 250
        points = np.stack([wx + 592, -(wz + 510), data], -1).reshape(-1, 3)
        a = (z[:-1, :-1] * 251 + x[:-1, :-1]).reshape(-1)
        mid_x, mid_z = wx[:-1, :-1].reshape(-1) + 0.5, wz[:-1, :-1].reshape(-1) + 0.5
        inside = (mid_x > AREA[0]) & (mid_x < AREA[2]) & (mid_z > AREA[1]) & (mid_z < AREA[3])
        if (YARD / "ground.glb").exists():
            inside &= ~((mid_x > -615) & (mid_x < -570) & (mid_z > -535) & (mid_z < -490))
        a = a[inside]
        if len(a) == 0:
            continue
        faces = np.stack([a, a + 251, a + 252, a + 1], 1)
        used, index = np.unique(faces, return_inverse=True)
        me = bpy.data.meshes.new(f"Gelaende {ix}_{iz}")
        me.from_pydata(points[used].tolist(), [], index.reshape(-1, 4).tolist())
        layer = me.uv_layers.new(name="uv0")
        loops = np.empty(len(me.loops), np.int64)
        me.loops.foreach_get("vertex_index", loops)
        local = points[used][loops]
        u, v = (local[:, 0] - 592 - ix * 250) / 250, 1 - (-local[:, 1] - 510 - iz * 250) / 250
        layer.data.foreach_set("uv", np.stack([u, v], 1).reshape(-1))
        obj = bpy.data.objects.new(me.name, me)
        collection.objects.link(obj)
        mat = bpy.data.materials.new(me.name)
        mat.use_nodes = True
        shader = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        shader.inputs["Roughness"].default_value = 0.95
        image = mat.node_tree.nodes.new("ShaderNodeTexImage")
        image.image = bpy.data.images.load(str(WORLD / f"{ix}_{iz}" / "aerial.webp"))
        image.image.pack()
        mat.node_tree.links.new(image.outputs[0], shader.inputs["Base Color"])
        me.materials.append(mat)
        me.shade_smooth()


def height_at(grid, x, z):
    ix, iz = math.floor(x / 250), math.floor(z / 250)
    return float(grid[ix, iz][round(z - iz * 250), round(x - ix * 250)])


def plant_material(name, part):
    mat = bpy.data.materials.new(f"{name} {part}")
    mat.use_nodes = True
    tree = mat.node_tree
    shader = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    image = tree.nodes.new("ShaderNodeTexImage")
    image.image = bpy.data.images.load(str(YARD / "plants" / f"{name}_{part}_c.webp"))
    image.image.pack()
    tree.links.new(image.outputs[0], shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value = 0.6 if part == "leaf" else 0.9
    if part == "leaf":
        cut = tree.nodes.new("ShaderNodeMath")
        cut.operation = "GREATER_THAN"
        cut.inputs[1].default_value = 0.42
        tree.links.new(image.outputs[1], cut.inputs[0])
        tree.links.new(cut.outputs[0], shader.inputs["Alpha"])
        glow = tree.nodes.new("ShaderNodeBsdfTranslucent")
        clear = tree.nodes.new("ShaderNodeBsdfTransparent")
        lit = tree.nodes.new("ShaderNodeMixShader")
        both = tree.nodes.new("ShaderNodeMixShader")
        both.inputs[0].default_value = 0.35
        tree.links.new(image.outputs[0], glow.inputs[0])
        tree.links.new(shader.outputs[0], both.inputs[1])
        tree.links.new(glow.outputs[0], both.inputs[2])
        tree.links.new(cut.outputs[0], lit.inputs[0])
        tree.links.new(clear.outputs[0], lit.inputs[1])
        tree.links.new(both.outputs[0], lit.inputs[2])
        tree.links.new(cut.outputs[0], shader.inputs["Alpha"]) if False else None
        shader.inputs["Alpha"].default_value = 1
        for link in list(shader.inputs["Alpha"].links):
            tree.links.remove(link)
        out = next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL")
        tree.links.new(lit.outputs[0], out.inputs[0])
    return mat


def plants(grid, collection):
    raw = Path(os.environ.get("YARD_CACHE", "/tmp/karlshuld-yard")) / "glb"
    library = {}
    for item in PLANTS:
        name = item["species"]
        if not (raw / f"{name}.glb").exists():
            continue
        if name not in library:
            before = set(bpy.data.objects)
            bpy.ops.import_scene.gltf(filepath=str(raw / f"{name}.glb"))
            parts = {}
            for obj in set(bpy.data.objects) - before:
                obj.data.transform(obj.matrix_world)
                obj.data.materials.clear()
                part = obj.name.split(".")[0].split("_")[2]
                if part not in bpy.data.materials:
                    parts.setdefault("materials", {})
                materials = parts["materials"]
                if part not in materials:
                    materials[part] = plant_material(name, part)
                obj.data.materials.append(materials[part])
                parts[obj.name.split(".")[0]] = obj.data
                bpy.data.objects.remove(obj)
            library[name] = parts
        parts = library[name]
        tall = max((v.co.z for v in parts[f"v{item['variant']}_l0_leaf"].vertices), default=1)
        size = item["h"] / tall
        ground = height_at(grid, item["x"], item["z"]) - 0.05
        where = Matrix.Translation(spot(item["x"], ground, item["z"])) @ Matrix.Rotation(item["yaw"], 4, "Z") @ Matrix.Diagonal((size * item.get("wide", 1), size * item.get("wide", 1), size, 1))
        for key, data in parts.items():
            if key.startswith(f"v{item['variant']}_l0"):
                obj = bpy.data.objects.new(f"{name} {key}", data)
                obj.matrix_world = where
                collection.objects.link(obj)


def house_colors():
    for mat in bpy.data.materials:
        mat.use_nodes = True
        tree = mat.node_tree
        shader = next((n for n in tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if shader is None:
            continue
        if mat.name.startswith("glas"):
            shader.inputs["Base Color"].default_value = (0.02, 0.025, 0.03, 1)
            shader.inputs["Roughness"].default_value = 0.03
            continue
        color = tree.nodes.new("ShaderNodeVertexColor")
        color.layer_name = "Color"
        tree.links.new(color.outputs[0], shader.inputs["Base Color"])
        shader.inputs["Roughness"].default_value = 0.8


def folder(name):
    collection = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(collection)
    return collection


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("house")
    parser.add_argument("target")
    parser.add_argument("image", nargs="?")
    parser.add_argument("--samples", type=int, default=32)
    parser.add_argument("--size", default="960x540")
    parser.add_argument("--camera", default="ort-1-hof-19a")
    args = parser.parse_args()
    bpy.ops.wm.open_mainfile(filepath=args.house)
    scene = bpy.context.scene
    house_colors()
    grid = heights()
    terrain(grid, folder("Boden"))
    plants(grid, folder("Pflanzen"))
    light = bpy.data.objects.new("Sonne", bpy.data.lights.new("Sonne", "SUN"))
    light.data.energy, light.data.angle, light.data.color = 4.2, math.radians(0.6), (1, 0.86, 0.68)
    light.rotation_euler = (-SUN).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(light)
    scene.world = bpy.data.worlds.new("Himmel")
    scene.world.use_nodes = True
    tree = scene.world.node_tree
    background = next(n for n in tree.nodes if n.type == "BACKGROUND")
    sky = tree.nodes.new("ShaderNodeTexSky")
    sky.sun_disc = False
    sky.sun_elevation = math.asin(SUN.z)
    sky.sun_rotation = math.atan2(SUN.x, SUN.y)
    tree.links.new(sky.outputs[0], background.inputs[0])
    background.inputs[1].default_value = 0.16
    for view in json.loads((ROOT / "data" / "cameras.json").read_text()):
        if not -620 < view["position"][0] < -560 or not -560 < view["position"][2] < -480:
            continue
        camera = bpy.data.objects.new(view["id"], bpy.data.cameras.new(view["id"]))
        scene.collection.objects.link(camera)
        x, y, z = view["position"]
        tx, ty, tz = view["target"]
        eye = spot(x, height_at(grid, x, z) + y, z)
        camera.location = eye
        camera.rotation_euler = (spot(tx, height_at(grid, tx, tz) + ty, tz) - eye).to_track_quat("-Z", "Y").to_euler()
        camera.data.sensor_fit, camera.data.angle = "VERTICAL", math.radians(view["fov"])
        camera.data.clip_start = 0.05
        if view["id"] == args.camera:
            scene.camera = camera
    scene.render.engine = "CYCLES"
    scene.cycles.samples, scene.cycles.use_denoising = args.samples, True
    scene.render.resolution_x, scene.render.resolution_y = map(int, args.size.split("x"))
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(Path(args.target).resolve()), compress=True)
    if args.image:
        scene.render.filepath = str(Path(args.image).resolve())
        bpy.ops.render.render(write_still=True)


main()
