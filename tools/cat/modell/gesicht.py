"""Gesicht neben die Zielbilder: vorn, links, halb. Aufruf: gesicht.py out.jpg [blend]"""
import bpy,sys,math,subprocess,os
from mathutils import Vector
if len(sys.argv)>3:
    v=sys.argv[-1];bpy.ops.wm.open_mainfile(filepath=sys.argv[-2]);s=bpy.context.scene;w=bpy.data.worlds.new('w');s.world=w;w.use_nodes=True
    nt=w.node_tree;bg=nt.nodes['Background'];g=nt.nodes.new('ShaderNodeTexGradient');tc=nt.nodes.new('ShaderNodeTexCoord');mp=nt.nodes.new('ShaderNodeMapping');mp.inputs['Rotation'].default_value=(0,1.5708,0);r=nt.nodes.new('ShaderNodeValToRGB');r.color_ramp.elements[0].color=(.25,.25,.25,1);r.color_ramp.elements[1].color=(1.1,1.1,1.1,1)
    nt.links.new(tc.outputs['Generated'],mp.inputs[0]);nt.links.new(mp.outputs[0],g.inputs[0]);nt.links.new(g.outputs[0],r.inputs[0]);nt.links.new(r.outputs[0],bg.inputs[0])
    l=bpy.data.lights.new('s','AREA');l.energy=14;l.size=1.2;o=bpy.data.objects.new('s',l);o.location=(.7,-1.3,1.3);o.rotation_euler=(Vector((0,-.25,.3))-o.location).to_track_quat('-Z','Y').to_euler();s.collection.objects.link(o)
    s.render.engine='CYCLES';s.cycles.samples=16;s.cycles.use_denoising=True;s.render.resolution_x=s.render.resolution_y=640;s.view_settings.view_transform='Standard'
    c=bpy.data.cameras.new('c');c.lens=100;co=bpy.data.objects.new('c',c);s.collection.objects.link(co);s.camera=co
    d,t,k={'vorn':((0,-1,.06),(0,-.24,.325),.165),'links':((1,0,.0),(0,-.215,.325),.165),'halb':((.6,-1,.2),(0,-.23,.325),.165)}[v]
    d=Vector(d).normalized();co.location=Vector(t)+d*(k*100/36);co.rotation_euler=(-d).to_track_quat('-Z','Y').to_euler();s.render.filepath=f'/root/work/g_{v}.png';bpy.ops.render.render(write_still=True);sys.exit()
from PIL import Image
f=sys.argv[-2] if sys.argv[-1].endswith('.blend') and False else os.environ.get('BL','schau.blend')
roh='--roh' in sys.argv
ps=[subprocess.Popen([sys.executable,'gesicht.py','x',f,v],stdout=-3,stderr=-3) for v in('vorn','links','halb')];[p.wait() for p in ps]
if not os.path.exists('r_vorn.png'):
    for v in('vorn','links','halb'): os.rename(f'g_{v}.png',f'x_{v}.png')
    [q.wait() for q in[subprocess.Popen([sys.executable,'gesicht.py','x','kopf_an.blend',v],stdout=-3,stderr=-3) for v in('vorn','links','halb')]]
    for v in('vorn','links','halb'): os.rename(f'g_{v}.png',f'r_{v}.png');os.rename(f'x_{v}.png',f'g_{v}.png')
R='/mnt/project-files/karlshuld-stil/original/'
a=Image.open(R+'katze-b-rot-vorn.png').convert('RGB').crop((1000,170,1500,670)).resize((1000,1000),3)
b=Image.open(R+'katze-b-rot-links.png').convert('RGB')
box=eval(os.environ.get('LB','(200,200,900,900)'))
b=b.crop(box).resize((1000,1000),3)
o=Image.new('RGB',(3000,3000),(90,90,90));o.paste(a,(0,0));o.paste(b,(1000,0))
for i,v in enumerate(('vorn','links','halb')): o.paste(Image.open(f'g_{v}.png').convert('RGB').resize((1000,1000),3),(1000*i,2000));o.paste(Image.open(f'r_{v}.png').convert('RGB'),(1000*i,1000))
o.resize((1500,1500)).save(sys.argv[1],quality=90)
