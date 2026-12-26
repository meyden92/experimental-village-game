# Kopf in Körpermaße: blickt nach -y, Augenmitte auf die alte Lage
import bpy,numpy as np
from mathutils import Matrix
from PIL import Image
bpy.ops.wm.open_mainfile(filepath='kopf_roh.blend')
o=bpy.data.objects['kopf_roh'];S=.1457
M=Matrix.Translation((0,-.2915+.4377*S,.3274-.064*S))@Matrix.Rotation(-np.pi/2,4,'Z')@Matrix.Scale(S,4)
o.data.transform(M);o.data.update();o.name='kopf'
bpy.ops.wm.save_as_mainfile(filepath='kopf_an.blend')
if "voll" in __import__("sys").argv: raise SystemExit
m=o.modifiers.new('d','DECIMATE');m.ratio=.3
bpy.context.view_layer.objects.active=o;o.select_set(True);bpy.ops.object.modifier_apply(modifier='d')
for i in list(bpy.data.images):
    if not i.size[0]: continue
    if i.name.startswith('ORM'):
        bpy.data.images.remove(i);continue
    p=f'/root/work/ks_{i.name[:5]}.png';i.filepath_raw=p;i.file_format='PNG';i.save()
    q=p[:-3]+'jpg';Image.open(p).convert('RGB').resize((3072,3072),3).save(q,quality=90)
    j=bpy.data.images.load(q);j.colorspace_settings.name=i.colorspace_settings.name;i.user_remap(j);bpy.data.images.remove(i);j.pack()
b=o.data.materials[0].node_tree.nodes['Principled BSDF']
for k in('Metallic','Roughness'):
    for l in list(b.inputs[k].links): o.data.materials[0].node_tree.links.remove(l)
b.inputs['Metallic'].default_value=0;b.inputs['Roughness'].default_value=.65
o.name='Kopf neu 1 (Zwischenstand)'
bpy.data.orphans_purge()
bpy.ops.wm.save_as_mainfile(filepath='/mnt/project-files/katze/blender/katze-kopf-neu-01.blend',compress=True)
v=np.array([x.co for x in o.data.vertices]);print(v.min(0),v.max(0))
