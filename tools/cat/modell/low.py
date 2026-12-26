"""Körper -> Spielnetz mit UV. Aufruf: low.py <Dreiecke> <aus.blend>"""
import bpy,numpy as np,sys,heapq,math
import json;J=json.load(open('augen.json'));EC,ER,EO=np.array(J['eye']),J['er'],np.array(J['opn']);UU,QQ,NN=(np.array(J[k]) for k in('U','Q','N'))
from auge_form import ring as ring_,ml
N=int(sys.argv[-2]);out=sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.ply_import(filepath='koerper.ply');o=bpy.context.object;o.name='katze';me=o.data
R=lambda a,lo,hi: np.clip((a-lo)/(hi-lo),0,1)
def co():
    v=np.empty(len(o.data.vertices)*3,np.float32);o.data.vertices.foreach_get('co',v);return v.reshape(-1,3)
def mod(ratio,vg=None,f=1.):
    m=o.modifiers.new('d','DECIMATE');m.ratio=ratio
    if vg: m.vertex_group=vg;m.invert_vertex_group=True;m.vertex_group_factor=f
    bpy.ops.object.modifier_apply(modifier='d')
HV=co();HN=np.empty(len(HV)*3,np.float32);me.vertices.foreach_get('normal',HN);HN=HN.reshape(-1,3).copy()
mod(200000/len(me.polygons))
v=co();x,y,z=v.T
d=np.full(len(v),.18)
head=1-R(y,-.235,-.19);d=np.maximum(d,head*.85);d=np.maximum(d,R(z,.345,.352)*.8)
pe=np.stack([abs(x),y,z],1)-EO;ring=ring_(pe);near_=np.linalg.norm(pe,axis=1)<.016
eye=np.where(near_,np.exp(-((ring-1)/.45)**2),0);d=np.maximum(d*np.where(near_&(ring<.7),.4,1),eye)
mu=np.exp(-((x**2+(y+.278)**2+(z-.299)**2)/.015**2))*.85;d=np.maximum(d,mu)
d=np.maximum(d,(1-R(z,.03,.045))*.75);d=np.maximum(d,(1-R(z,.11,.15))*.35)
g=o.vertex_groups.new(name='dichte')
q=np.round(d*50).astype(int)
for k in np.unique(q): g.add(np.nonzero(q==k)[0].tolist(),k/50,'REPLACE')
r=N/len(o.data.polygons)
for _ in range(3):
    mod(max(.02,(N/len(o.data.polygons))**(1/ (3-_)) ),'dichte',3.)
def form():
    m=o.data;F=np.empty(len(m.polygons)*3,np.int32);m.polygons.foreach_get('vertices',F);F=F.reshape(-1,3);v=co()
    A=np.linalg.norm(np.cross(v[F[:,1]]-v[F[:,0]],v[F[:,2]]-v[F[:,0]]),axis=1);e=np.linalg.norm(v[F]-v[np.roll(F,1,1)],axis=2).max(1);q=np.sort(A/e**2);print('form',q[:3],q[len(q)//100])
form()
bpy.ops.object.mode_set(mode='EDIT')
for _ in range(2):
    bpy.ops.mesh.select_all(action='SELECT');bpy.ops.mesh.dissolve_degenerate(threshold=.00012);bpy.ops.mesh.quads_convert_to_tris();bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.beautify_fill(angle_limit=math.radians(25))
bpy.ops.object.mode_set(mode='OBJECT');form()
# tangential entspannen, dann zurück auf die Fläche
from scipy.spatial import cKDTree
HP=cKDTree(HV)
for _ in range(4):
    m=o.data;v=co();E=np.empty(len(m.edges)*2,np.int32);m.edges.foreach_get('vertices',E);E=E.reshape(-1,2)
    s_=np.zeros_like(v);k_=np.zeros(len(v));np.add.at(s_,E[:,0],v[E[:,1]]);np.add.at(s_,E[:,1],v[E[:,0]]);np.add.at(k_,E.ravel(),1)
    nv=np.empty(len(v)*3,np.float32);m.vertices.foreach_get('normal',nv);nv=nv.reshape(-1,3);dl=(s_/k_[:,None]-v)*.4;dl-=nv*(dl*nv).sum(1)[:,None]
    fz=(abs(v[:,0])<.018)&(v[:,1]<-.25)&(abs(v[:,2]-.295)<.005);dl[fz]=0
    w=v+dl;d_,j_=HP.query(w,k=4,workers=-1);h_=(HN[j_]*(w[:,None]-HV[j_])).sum(2).mean(1);w-=HN[j_].mean(1)*h_[:,None]
    m.vertices.foreach_set('co',w.ravel().astype(np.float32));m.update()
form()
# Lidrand auf den Augapfel legen, Ohren spitzer
v=co();pos0=v.copy();a_=o.data.attributes.new('pos0','FLOAT_VECTOR','POINT');a_.data.foreach_set('vector',pos0.ravel())
S2=lambda a,lo,hi:(lambda t:t*t*(3-2*t))(np.clip((a-lo)/(hi-lo),0,1))
for s in(1,-1):
    f=np.array([s,1,1.]);P=v*f-EO;rr=ring_(P);d=v*f-EC;dl=np.linalg.norm(d,axis=1);front=(d@NN)>0;nahe=(np.linalg.norm(P,axis=1)<.022)&(v[:,0]*s>0)
    socket=nahe&(((dl<ER*1.02)&(rr<.93))|~front)&(dl<ER*1.06)
    m=nahe&~socket&front
    # Rand auf die Kurve ziehen
    rand=m&(rr<1.12);k=np.where(rand,(1/np.maximum(rr,.3)-1)*(rr<1.05),0);Pn=P@NN;tang=P-Pn[:,None]*NN;P=P+tang*k[:,None]
    rr=ring_(P);d=P+EO-EC;dl=np.linalg.norm(d,axis=1)
    ziel=ER+.00025+np.maximum(rr-1,0)*.0024;w=1-S2(rr,1.0,1.22);neu=EC+d/dl[:,None]*(dl+(ziel-dl)*w)[:,None]
    v=np.where(m[:,None],neu*f,v);inn=(EC+(v*f-EC)*(.80*ER/np.maximum(np.linalg.norm(v*f-EC,axis=1),1e-6))[:,None])*f
    v=np.where(socket[:,None],inn,v)
    t=S2(v[:,2],.346,.366)*(v[:,0]*s>.008)*S2(v[:,0]*s,.010,.020)*S2(-v[:,1],.196,.212);fu=np.array([s*.0315,-.228,.348]);q=v;v=v+(q-v)*t[:,None]
o.data.vertices.foreach_set('co',v.ravel().astype(np.float32));o.data.update()
me=o.data;print('faces',len(me.polygons))
o.vertex_groups.clear()
# --- Regionen
v=pos0.copy();F=np.empty(len(me.polygons)*3,np.int32);me.polygons.foreach_get('vertices',F);F=F.reshape(-1,3)
c=v[F].mean(1);n=np.cross(v[F[:,1]]-v[F[:,0]],v[F[:,2]]-v[F[:,0]]);n/=np.linalg.norm(n,axis=1)[:,None]+1e-12
x,y,z=c.T;ax=abs(x);S=(x>0)
L=np.zeros(len(F),int)                                   # 0 Rumpf
L[(-.75*y+.66*z)>.33]=1                              # Kopf
er=(z>.349)&(ax>.018)&(y>-.254)
L[er&(z>.352)]=2                                         # Ohr außen
inner=er&(z>.354)&((n@np.array([0,-.55,0.])+np.where(S,1,-1)*n[:,0])>.10)
L[inner]=4
L[(z<.128)&(y<-.03)]=6;L[(z<.135)&(y>.05)]=8
L[(z<.034)&(y<-.03)]=16;L[(z<.030)&(y>.03)]=18
L[(z>.16)&((y>.186)|((y>.174)&(z>.2)))]=10
es=(((np.stack([ax,y,z],1)-EC)**2).sum(1)<(ER*1.03)**2)&(ring_(np.stack([ax,y,z],1)-EO)<1.0)|((((np.stack([ax,y,z],1)-EC)**2).sum(1)<(ER*1.03)**2)&((np.stack([ax,y,z],1)-EC)@NN<.002))&((n*(EC-np.stack([ax,y,z],1))*np.where(S,1,1)[:,None])[:,1:].sum(1)>-1)
L[es]=12
ms=(abs(z-ml(ax,y))<.0014)&(ax<.0148)&(y<-.2635)&(abs(n[:,2])>.5)
L[ms]=14
side=np.where(np.isin(L,(2,4,6,8,12,16,18)),S.astype(int),0);L=L+side
# kleine Inseln der Beschriftung aufräumen
ed={}
for i,t in enumerate(F):
    for a,b in((0,1),(1,2),(2,0)): ed.setdefault((min(t[a],t[b]),max(t[a],t[b])),[]).append(i)
nb=[[] for _ in F]
for k,fs in ed.items():
    if len(fs)==2: nb[fs[0]].append(fs[1]);nb[fs[1]].append(fs[0])
for _ in range(6):
    M=L.copy()
    for i,q in enumerate(nb):
        s=[L[j] for j in q]
        if s.count(L[i])<=1 and len(s)==3:
            t=max(set(s),key=s.count)
            if s.count(t)>=2: M[i]=t
    L=M
for _ in range(3):
    seen=np.zeros(len(F),bool);comps={}
    for i in range(len(F)):
        if seen[i]: continue
        st=[i];seen[i]=True;C=[]
        while st:
            a=st.pop();C.append(a)
            for b in nb[a]:
                if not seen[b] and L[b]==L[i]: seen[b]=True;st.append(b)
        comps.setdefault(L[i],[]).append(C)
    for l,Cs in comps.items():
        Cs.sort(key=len,reverse=True)
        for C in Cs[1:]:
            s=[L[b] for a in C for b in nb[a] if L[b]!=l]
            if s: L[C]=max(set(s),key=s.count)
print({int(l):int((L==l).sum()) for l in np.unique(L)})
# --- Nähte: Grenzen und ein Schnitt je Schlauch
seam={k for k,fs in ed.items() if len(fs)<2 or L[fs[0]]!=L[fs[1]]}
def cut(lab,start,goal,cost,ge=0):
    bd={i for k in seam if any(L[f]==lab for f in ed[k]) for i in k}
    adj={}
    for k,fs in ed.items():
        if any(L[f]==lab for f in fs):
            m=(v[k[0]]+v[k[1]])/2;w=np.linalg.norm(v[k[0]]-v[k[1]])*(1+cost(m))
            adj.setdefault(k[0],[]).append((k[1],w));adj.setdefault(k[1],[]).append((k[0],w))
    ids=np.array(list(adj));P=v[ids];B=np.array([0 if i in bd else 9 for i in ids]);s=ids[np.argmin(start(P)+B)];g=ids[np.argmin(goal(P)+B*ge)]
    D={s:0};pr={};h=[(0,s)]
    while h:
        d0,a=heapq.heappop(h)
        if a==g: break
        if d0>D[a]: continue
        for b,w in adj[a]:
            if d0+w<D.get(b,1e9): D[b]=d0+w;pr[b]=a;heapq.heappush(h,(d0+w,b))
    print('schnitt',lab,v[s].round(3),v[g].round(3),round(D.get(g,-1),3))
    while g!=s: seam.add((min(g,pr[g]),max(g,pr[g])));g=pr[g]
near=lambda p:(lambda P:((P-np.array(p))**2).sum(1))
cut(0,near((0,-.215,.255)),near((0,.180,.2)),lambda m:60*abs(m[0])/.02+max(0,m[2]-.14)*(300 if m[1]>-.1 else 0),1)
cut(1,near((0,-.215,.255)),near((0,-.283,.296)),lambda m:60*abs(m[0])/.02+max(0,m[2]-.2968)*1e5,1)
cut(10,near((0,.182,.2)),near((0,.464,.182)),lambda m:60*abs(m[0])/.02+max(0,m[2]-(.225-.13*(m[1]-.17)))*2000)
for s in(-1,1):
    k=int(s>0)
    inn=lambda m,s=s:max(0,(s*m[0]-.026))*1500
    cut(6+k,near((s*.012,-.095,.128)),near((s*.03,-.095,.034)),inn,1)
    cut(8+k,near((s*.012,.10,.135)),near((s*.03,.16,.030)),inn,1)
    cut(16+k,near((s*.034,-.092,.034)),near((s*.034,-.143,.006)),lambda m,s=s:300*abs(s*m[0]-.034)/.02+max(0,m[2]-.004)*500*(m[1]<-.1))
    cut(18+k,near((s*.034,.165,.030)),near((s*.036,.05,.006)),lambda m,s=s:300*abs(s*m[0]-.034)/.02+max(0,m[2]-.004)*500*(m[1]<.13))
for e in me.edges:
    a,b=e.vertices; e.use_seam=(min(a,b),max(a,b)) in seam
at=me.attributes.new('region','INT','FACE');at.data.foreach_set('value',L.astype(np.int32))
me.shade_smooth()
def guv():
    a=np.empty(len(o.data.loops)*2,np.float32);o.data.uv_layers.active.data.foreach_get('uv',a);return a.reshape(-1,3,2)
def lab_():
    a=np.empty(len(o.data.polygons),np.int32);o.data.attributes['region'].data.foreach_get('value',a);return a
l2=lab_();w_=co();F_=np.empty(len(l2)*3,np.int32);o.data.polygons.foreach_get('vertices',F_);F_=F_.reshape(-1,3);A_=np.linalg.norm(np.cross(w_[F_[:,1]]-w_[F_[:,0]],w_[F_[:,2]]-w_[F_[:,0]]),axis=1)
def de(u): a=u[:,1]-u[:,0];b=u[:,2]-u[:,0];return a[:,0]*b[:,1]-a[:,1]*b[:,0]
best={}
for name,k,mi in(('abf','ANGLE_BASED',0),('abf+','ANGLE_BASED',60),('abf++','ANGLE_BASED',400),('konf+','CONFORMAL',200),('slim','MINIMUM_STRETCH',0)):
    bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.unwrap(method=k,margin=.002,**(dict(iterations=60) if name=='slim' else {}))
    if mi: bpy.ops.uv.select_all(action='SELECT');bpy.ops.uv.minimize_stretch(fill_holes=True,blend=0,iterations=mi)
    bpy.ops.object.mode_set(mode='OBJECT');u_=guv();assert (lab_()==l2).all()
    for l_ in np.unique(l2):
        q=de(u_)[l2==l_];r_=np.percentile(np.sqrt(abs(q)/A_[l2==l_]),[.5,99.5]);sc_=(r_[1]/max(r_[0],1e-7))+300*(q<=0).mean()
        if l_ not in best or sc_<best[l_][0]: best[l_]=(sc_,name,u_[l2==l_])
u_=guv()
for l_,(q,n_,uu) in best.items(): u_[l2==l_]=uu+np.array([3+l_*2,3])
print('uv',{int(k):(round(float(x[0]),1),x[1]) for k,x in best.items()})
o.data.uv_layers.active.data.foreach_set('uv',u_.ravel());bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT');bpy.ops.uv.average_islands_scale();bpy.ops.object.mode_set(mode='OBJECT')
def reread():
    global me,F,L,v
    me=o.data;v=co();F=np.empty(len(me.polygons)*3,np.int32);me.polygons.foreach_get('vertices',F);F=F.reshape(-1,3)
    L=np.empty(len(F),np.int32);me.attributes['region'].data.foreach_get('value',L)
reread()
# Maul in Ruhe schließen
mv=np.nonzero((abs(v[:,2]-ml(abs(v[:,0]),v[:,1]))<.0021)&(v[:,1]<-.2655)&(abs(v[:,0])<.0150))[0];w=v.copy();dz=v[mv,2]-ml(abs(v[mv,0]),v[mv,1]);w[mv,2]=ml(abs(v[mv,0]),v[mv,1])+np.clip(dz,-.0021,.0021)*.06;me.vertices.foreach_set('co',w.ravel().astype(np.float32));me.update()
u=me.uv_layers.active;uv=np.empty(len(me.loops)*2,np.float32);u.data.foreach_get('uv',uv);uv=uv.reshape(-1,3,2)
sc=np.where(np.isin(L,(1,)),1.75,np.where(np.isin(L,(2,3,4,5)),1.35,np.where((L>=12)&(L<16),.7,1.)))
uv*=sc[:,None,None];u.data.foreach_set('uv',uv.ravel())
bpy.ops.object.mode_set(mode='EDIT');bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True,scale=True,margin_method='FRACTION',margin=.004,shape_method='CONCAVE');bpy.ops.object.mode_set(mode='OBJECT')
reread();u=me.uv_layers.active
u.data.foreach_get('uv',(uv:=np.empty(len(me.loops)*2,np.float32)));uv=uv.reshape(-1,3,2)
A=.5*np.linalg.norm(np.cross(v[F[:,1]]-v[F[:,0]],v[F[:,2]]-v[F[:,0]]),axis=1);e1=uv[:,1]-uv[:,0];e2=uv[:,2]-uv[:,0];B=.5*abs(e1[:,0]*e2[:,1]-e1[:,1]*e2[:,0])
r=np.sqrt(B/A);print('uv-dichte je m: body',np.percentile(r[L==0],[5,50,95]),'kopf',np.percentile(r[L==1],[5,50,95]),'fuell',B.sum(),'flaeche',A.sum())
for l in np.unique(L): print(l,(L==l).sum(),np.percentile(r[L==l],[1,10,50,90,99]).round(2),v[F[L==l]].reshape(-1,3).min(0).round(3),v[F[L==l]].reshape(-1,3).max(0).round(3))
bpy.ops.wm.save_as_mainfile(filepath=out)
import matplotlib;matplotlib.use('Agg');import matplotlib.pyplot as plt
from matplotlib.collections import PolyCollection
f=plt.figure(figsize=(9,9));a=f.add_axes([0,0,1,1]);a.add_collection(PolyCollection(uv,array=L,cmap='tab20',lw=.1,edgecolor='k'));a.set_xlim(0,1);a.set_ylim(0,1);f.savefig('uv.png',dpi=100)
