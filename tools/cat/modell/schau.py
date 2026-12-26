import bpy
bpy.ops.wm.open_mainfile(filepath='katze.blend')
m=bpy.data.materials['auge'];nt=m.node_tree;b=nt.nodes['Principled BSDF'];t=nt.nodes.new('ShaderNodeTexImage');t.image=bpy.data.images.load('/root/work/auge.png');t.extension='EXTEND'
mp=nt.nodes.new('ShaderNodeMapping');mp.inputs['Scale'].default_value=(1/.6,1/.6,1);mp.inputs['Location'].default_value=(.5-.5/.6,.5-.5/.6,0);uv=nt.nodes.new('ShaderNodeTexCoord');nt.links.new(uv.outputs['UV'],mp.inputs[0]);nt.links.new(mp.outputs[0],t.inputs[0]);nt.links.new(t.outputs[0],b.inputs[0])
b.inputs['Roughness'].default_value=.08;b.inputs['Coat Weight'].default_value=.55;b.inputs['Specular IOR Level'].default_value=0;b.inputs['Coat IOR'].default_value=1.376;b.inputs['Coat Roughness'].default_value=.02
bpy.data.objects['skelett'].hide_render=True;bpy.data.objects['skelett'].show_in_front=False

from PIL import Image;Image.open('farbe.png').save('farbe.jpg',quality=93)
hm=bpy.data.materials['haut'];tn=[n for n in hm.node_tree.nodes if n.type=='TEX_IMAGE' and 'farbe' in n.image.name][0];tn.image=bpy.data.images.load('/root/work/farbe.jpg')
for i in bpy.data.images:
    if i.users and i.filepath: i.pack()
bpy.data.orphans_purge()
bpy.ops.wm.save_as_mainfile(filepath='schau.blend')
