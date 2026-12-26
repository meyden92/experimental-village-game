"""Echte Haare für die Ansicht in Blender: schau.blend -> fell.blend. haare.py <Anzahl>"""
import bpy,numpy as np,sys
n=int(sys.argv[-1]);bpy.ops.wm.open_mainfile(filepath='schau.blend');o=bpy.data.objects['katze'];m=o.data
g=lambda d,k,c,t=np.float32:(lambda a:(d.foreach_get(k,a),a)[1])(np.empty(len(d)*c,t)).reshape(-1,c)
v=g(m.vertices,'co',3);nn=g(m.vertices,'normal',3);F=g(m.polygons,'vertices',3,np.int32);uv=g(m.uv_layers.active.data,'uv',2).reshape(-1,3,2)
z=np.load('gewichte.npz');ln,d=z['ln'],z['d']
im=bpy.data.images.load('/root/work/farbe.png');W,H=im.size;px=np.empty(W*H*4,np.float32);im.pixels.foreach_get(px);px=px.reshape(H,W,4)[:,:,:3]
A=.5*np.linalg.norm(np.cross(v[F[:,1]]-v[F[:,0]],v[F[:,2]]-v[F[:,0]]),axis=1);w=A*(1+3.5*(v[F].mean(1)[:,1]<-.19))*(ln[F].mean(1)>.0009)
r=np.random.default_rng(2);t=np.searchsorted(np.cumsum(w)/w.sum(),r.random(n)).clip(0,len(F)-1);a=np.sqrt(r.random(n));b=r.random(n);B=np.stack([1-a,a*(1-b),a*b],1)
mix=lambda q:(q[F[t]]*B.reshape(n,3,*([1]*(q.ndim-1)))).sum(1)
p,N,D,L=mix(v),mix(nn),mix(d),mix(ln);U=(uv[t]*B[:,:,None]).sum(1)
c=px[(U[:,1]*H).astype(int).clip(0,H-1),(U[:,0]*W).astype(int).clip(0,W-1)];c=np.where(c<.04045,c/12.92,((c+.055)/1.055)**2.4);ohr=(p[:,2]>.352)&(L>.004)&(N[:,1]<.3)&(p[:,1]<-.226)&(abs(p[:,0])>.018);c=np.where(ohr[:,None],c*.25+np.array([.90,.80,.68])*.75,c);weg=ohr&(r.random(n)<.62)
# Büschel: Haare neigen sich zu gemeinsamen Punkten
from scipy.spatial import cKDTree
k=r.choice(n,n//28,replace=False);_,j=cKDTree(p[k]).query(p,workers=2);zu=(p[k][j]-p);zu-=N*(zu*N).sum(1)[:,None]
L=np.where(ohr,L*(.35+1.0*r.random(n)),L*(.6+.5*r.random(n)));L=np.where(weg,.0004,L);q=5;T=np.linspace(0,1,q)
jit=r.normal(0,.13,(n,3))
P=np.stack([p-N*.0004+(D*(s**1.25*1.0)+N*(s*.62-.24*s*s)+jit*s*s)[:]*L[:,None]+zu*(.55*s*s) for s in T],1)
hc=bpy.data.hair_curves.new('Fell');hc.add_curves([q]*n);hc.points.foreach_set('position',P.astype(np.float32).ravel())
rad=np.array([1,.95,.8,.55,.12])*.000055;rr=np.broadcast_to(rad,(n,q));fak=np.where(L[:,None]<.004,1.15,1);at=hc.attributes.new('radius','FLOAT','POINT');at.data.foreach_set('value',(rr*fak).astype(np.float32).ravel())
mt_=np.array([.56,.30,.115]);kw=(c[:,:1]*.0+1)*np.clip((c[:,0]-c[:,2])/.25,0,1)[:,None];c=c*(1-kw)+kw*mt_*(np.maximum(c,1e-3)/mt_)**1.2;c=np.clip(c,0,1)**.74*np.where(kw>.4,[1.06,1.07,.95],[1.06,1.05,1.04]);gr=(1-np.clip((kw-.35)/.3,0,1))*(~ohr[:,None])*(p[:,1:2]>-.285);c=c*(1-.85*gr)+c.mean(1)[:,None]*np.array([1.06,1.0,.92])*.85*gr;c=c*(1+r.normal(0,.10,(n,1)));C=np.concatenate([c,np.ones((n,1))],1);at=hc.attributes.new('farbe','FLOAT_COLOR','CURVE');at.data.foreach_set('color',C.astype(np.float32).ravel())
ob=bpy.data.objects.new('Fell',hc);bpy.context.collection.objects.link(ob)
mt=bpy.data.materials.new('Fell');mt.use_nodes=True;nt=mt.node_tree;bs=nt.nodes['Principled BSDF'];an=nt.nodes.new('ShaderNodeAttribute');an.attribute_name='farbe';hi=nt.nodes.new('ShaderNodeHairInfo');mr=nt.nodes.new('ShaderNodeMapRange');mr.inputs['To Min'].default_value=.82;mr.inputs['To Max'].default_value=1.38;nt.links.new(hi.outputs['Intercept'],mr.inputs[0]);mu=nt.nodes.new('ShaderNodeVectorMath');mu.operation='SCALE';nt.links.new(an.outputs['Color'],mu.inputs[0]);nt.links.new(mr.outputs[0],mu.inputs['Scale']);nt.links.new(mu.outputs[0],bs.inputs['Base Color']);bs.inputs['Roughness'].default_value=.55;bs.inputs['Specular IOR Level'].default_value=.3;tl=nt.nodes.new('ShaderNodeBsdfTranslucent');nt.links.new(mu.outputs[0],tl.inputs[0]);ms=nt.nodes.new('ShaderNodeMixShader');ms.inputs[0].default_value=.38;nt.links.new(bs.outputs[0],ms.inputs[1]);nt.links.new(tl.outputs[0],ms.inputs[2]);nt.links.new(ms.outputs[0],nt.nodes['Material Output'].inputs[0])
hc.materials.append(mt);bpy.ops.wm.save_as_mainfile(filepath='fell.blend',compress=True);print('haare',n)
