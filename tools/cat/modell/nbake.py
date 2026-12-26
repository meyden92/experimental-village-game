"""Feine Formen des Rohmodells als Normalenkarte. nbake.py <hoch|kopf> <px>"""
import bpy,numpy as np,sys
from hals import hals
nam,px=sys.argv[-2],int(sys.argv[-1]);dat={'hoch':'v1.blend','kopf':'kopf_an.blend'}[nam]
bpy.ops.wm.open_mainfile(filepath='low.blend');o=bpy.data.objects['katze'];m=o.data
p=np.empty(len(m.vertices)*3,np.float32);m.attributes['pos0'].data.foreach_get('vector',p);m.vertices.foreach_set('co',p);m.update()
with bpy.data.libraries.load('/root/work/'+dat) as (a,b): b.objects=[nam]
h=b.objects[0];bpy.context.scene.collection.objects.link(h)
if nam=='hoch':
    v=np.empty(len(h.data.vertices)*3,np.float32);h.data.vertices.foreach_get('co',v);h.data.vertices.foreach_set('co',hals(v.reshape(-1,3)).ravel().astype(np.float32));h.data.update()
h.data.shade_smooth()
m.materials.clear();mt=bpy.data.materials.new('n');mt.use_nodes=True;t=mt.node_tree.nodes.new('ShaderNodeTexImage');i=bpy.data.images.new('n',px,px,float_buffer=True);i.colorspace_settings.name='Non-Color';t.image=i;mt.node_tree.nodes.active=t;m.materials.append(mt)
s=bpy.context.scene;s.render.engine='CYCLES';s.cycles.samples=4;s.cycles.device='CPU';s.render.threads_mode='FIXED';s.render.threads=2
bpy.ops.object.select_all(action='DESELECT');h.select_set(True);o.select_set(True);bpy.context.view_layer.objects.active=o
bpy.ops.object.bake(type='NORMAL',use_selected_to_active=True,cage_extrusion=.004,max_ray_distance=.009,margin=8,normal_space='TANGENT')
a=np.empty(px*px*4,np.float32);i.pixels.foreach_get(a);np.save(f'n_{nam}.npy',a.reshape(px,px,4)[:,:,:3].astype(np.float16));print('fertig',nam)
