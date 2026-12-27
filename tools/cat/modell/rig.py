"""low.blend + farbe -> katze.blend / katze.glb: Zusatzteile, Skelett, Gewichte, Fellkarte."""
import bpy,numpy as np,json,math
from auge_form import ring,ml as mlf
from zehen import zehen
import bmesh
from mathutils import Vector,Matrix
J=json.load(open('augen.json'));EC,ER=np.array(J['eye']),J['er'];GROSS=1.09;N,U,Q,OP=(np.array(J[k]) for k in('N','U','Q','opn'))
bpy.ops.wm.open_mainfile(filepath='low.blend');o=bpy.data.objects['katze'];me=o.data
# Feineres Netz an den Zehen
bm_=bmesh.new();bm_.from_mesh(me);bm_.edges.ensure_lookup_table()
_p=np.array([q.co for q in bm_.verts]);_g=zehen(_p)[2]>.02
bmesh.ops.subdivide_edges(bm_,edges=[e for e in bm_.edges if _g[e.verts[0].index] and _g[e.verts[1].index]],cuts=1,use_grid_fill=True)
bmesh.ops.triangulate(bm_,faces=[f for f in bm_.faces if len(f.verts)>3]);bm_.to_mesh(me);bm_.free()
def arr(d,k,n,t=np.float32):
    a=np.empty(len(d)*n,t);d.foreach_get(k,a);return a.reshape(-1,n) if n>1 else a
v=arr(me.vertices,'co',3);F=arr(me.polygons,'vertices',3,np.int32);nn=arr(me.vertices,'normal',3);L=arr(me.attributes['region'].data,'value',1,np.int32)
_S=lambda a,lo,hi:np.clip((a-lo)/(hi-lo),0,1)**2*(3-2*np.clip((a-lo)/(hi-lo),0,1))
_e=(v[:,2]>.352)&(abs(v[:,0])>.017)&(v[:,1]>-.265);_t=np.where(_e,_S(v[:,2],.354,.387),0);_q=np.where(_e,np.clip((v[:,2]-.362)/.025,0,1),0)
_ax=np.stack([np.sign(v[:,0])*.0385,np.full(len(v),-.2375)],1);v[:,:2]+=(_ax-v[:,:2])*(.42*_q**1.9)[:,None];v[:,2]+=.0045*_t
x,y,z=v.T;ax=abs(x)
# ---- Material
me.materials.clear();mt=bpy.data.materials.new('haut');mt.use_nodes=True;nt=mt.node_tree;b=nt.nodes['Principled BSDF'];b.inputs['Roughness'].default_value=.75
t=nt.nodes.new('ShaderNodeTexImage');t.image=bpy.data.images.load('/root/work/farbe.png');nt.links.new(t.outputs[0],b.inputs[0]);me.materials.append(mt);ni=nt.nodes.new('ShaderNodeTexImage');ni.image=bpy.data.images.load('/root/work/normal.png');ni.image.colorspace_settings.name='Non-Color';nm=nt.nodes.new('ShaderNodeNormalMap');nt.links.new(ni.outputs[0],nm.inputs['Color']);nt.links.new(nm.outputs[0],b.inputs['Normal'])
def mat(n,c,r=.5,m=0):
    k=bpy.data.materials.new(n);k.use_nodes=True;p=k.node_tree.nodes['Principled BSDF'];p.inputs['Base Color'].default_value=(*c,1);p.inputs['Roughness'].default_value=r;return k
S=lambda a,lo,hi:(lambda t:t*t*(3-2*t))(np.clip((a-lo)/(hi-lo),0,1))
# ---- Fell: Länge und Strich je Punkt
vl=np.zeros((len(v),20),bool)
for l in range(20): vl[np.unique(F[L==l]),l]=True
head=S(-y,.185,.235)*S(z,.25,.28)
ln=np.full(len(v),.0112)
ln=np.where(z<.20,ln+.0055*S(-z,-.19,-.14),ln)                     # Bauch länger
ch=S(-y,.12,.17)*(1-S(z,.27,.30));ln+=.0025*ch                       # Brust
leg=1-S(z,.09,.17);ln=ln*(1-leg)+(.0026+.0032*S(z,.04,.14))*leg
# Wo das Hinterbein an der Flanke vorbeischwingt, liegt das Fell dünn. Sonst stechen beide Pelze durcheinander.
falte=S(y,.000,.045)*(1-S(y,.160,.195))*S(z,.095,.125)*(1-S(z,.195,.245));ln*=1-.50*falte*S(nn[:,0]*np.sign(x),-.35,.1)
# Zwischen den Hinterbeinen und unter dem Schwanz ist es kurz. Beim Laufen faltet sich die Haut dort, langes Fell zerfällt.
innen=S(y,.045,.080)*(1-S(z,.205,.235))*S(-nn[:,0]*np.sign(x)+S(.022-ax,0,.014)*S(y,.13,.16),.0,.45);ln=ln*(1-innen)+np.minimum(ln,.0024+.0030*S(y,.105,.145))*innen
tail=S(y,.19,.22);ln=ln*(1-tail)+(.0152-.0045*S(y,.24,.42)+.0030*S(y,.435,.462))*tail
face=S(-y,.205,.262);hl=.0074*(1-face)+.0034*face;hl=np.where(z<.295,np.maximum(hl,.0078*(1-.42*S(-y,.225,.268))),hl)
hl*=1-.45*S(z,.335,.36);ln=ln*(1-head)+hl*head
pe=np.stack([ax,y,z],1)-OP;er=ring(pe);nahe=np.linalg.norm(pe,axis=1)<.02
# Um das Auge wird das Fell stetig kürzer, eine Stufe sieht man als Ring.
_rn=np.linalg.norm(pe,axis=1);_er=np.where(_rn<.03,er,9);_k=np.maximum(S(_er,1.03,2.0),S(_rn,.017,.026));ln=.0002*(1-_k)+ln*_k
nase=np.sqrt((x/.0088)**2+((y+.2895)/.0085)**2+((z-.3055)/.0065)**2);ln*=S(nase,.95,1.5)
mund=np.sqrt(np.maximum(ax-.0125,0)**2+np.maximum(-.262-y,-9)*0+(z-mlf(ax,y))**2);ln=np.where((y<-.262),np.minimum(ln,.0006+.0036*S(mund,.0002,.0020)),ln)
ln*=1-.30*S(z,.330,.345)*S(y,-.222,-.205)*(1-S(y,-.160,-.130))
ln*=1-.12*np.where(nahe&(pe@Q>.004),1-S(er,1.6,3.2),0)
eo=vl[:,2]|vl[:,3];ei=vl[:,4]|vl[:,5];ln[eo]=np.minimum(ln[eo],.0030);ln[ei]=.0014+.0120*S(-y[ei]-.20*(z[ei]-.352),.230,.243)*(1-S(z[ei],.368,.386))
ln[vl[:,12]|vl[:,13]|vl[:,14]]=0
# Die Lippe selbst gehört zu beiden Seiten. Ohne Haar blieb unter dem Mund ein glatter heller Streifen.
lippe=vl[:,14]&vl[:,1]&(y<-.255);ln[lippe]=.0016;print('lippe',lippe.sum())
zg,zk,zm=zehen(v);ln=ln*(1-zm)+(.0014+.0016*S(zg,.05,.35))*zm
sohle=(z<.0045)&(nn[:,2]<-.6);ln[sohle]=.0004
d=np.zeros_like(v)
d[:]=[0,1,-.35];d[:,0]=np.sign(x)*.10
d=d*(1-ch[:,None])+np.stack([np.sign(x)*.35,.15*np.ones_like(x),-np.ones_like(x)],1)*ch[:,None]
lg=1-S(z,.12,.19);d=d*(1-lg[:,None])+np.array([0,.25,-1])*lg[:,None]
pf=1-S(z,.012,.032);d=d*(1-pf[:,None])+np.array([0,-1,-.35])*pf[:,None]
tl=S(y,.17,.20);d=d*(1-tl[:,None])+np.array([0,1,-.28])*tl[:,None]
hd=v-np.array([0,-.300,.300]);hd[:,1]+=.02;hd/=np.linalg.norm(hd,axis=1)[:,None];d=d*(1-head[:,None])+hd*head[:,None]
e_=eo|ei;d[e_]=[0,.1,1];d[ei]=np.stack([np.sign(x[ei])*.8,.45+0*x[ei],.75+0*x[ei]],1)
d-=nn*(d*nn).sum(1)[:,None];d/=np.linalg.norm(d,axis=1)[:,None]+1e-9
_z=np.stack([np.sign(x)*.30,.10+0*x,-.95+0*x],1)   # an der Lippe fällt es nach unten
_z-=nn*(_z*nn).sum(1)[:,None];_z/=np.linalg.norm(_z,axis=1)[:,None]+1e-9;d[lippe]=_z[lippe]
# glätten über Kanten
E=arr(me.edges,'vertices',2,np.int32)
for _ in range(6):
    a=d.copy();np.add.at(a,E[:,0],d[E[:,1]]);np.add.at(a,E[:,1],d[E[:,0]]);a-=nn*(a*nn).sum(1)[:,None];d=a/(np.linalg.norm(a,axis=1)[:,None]+1e-9)
    if _<2:
        c=np.ones(len(v));s=ln.copy();np.add.at(s,E[:,0],ln[E[:,1]]);np.add.at(s,E[:,1],ln[E[:,0]]);np.add.at(c,E.ravel(),1);s/=c;ln=np.where(ln<.0012,ln,s)
np.savez('strich.npz',v=np.stack([x,y,z],1),d=d)                 # farbe.py zeichnet die Fellsträhnen entlang des Strichs
col=me.color_attributes.new('fell','FLOAT_COLOR','POINT')
# glTF: (x,z,-y)
col.data.foreach_set('color',np.stack([d[:,0]*.5+.5,d[:,2]*.5+.5,-d[:,1]*.5+.5,ln/.02],1).astype(np.float32).ravel());me.color_attributes.active_color=col;me.color_attributes.render_color_index=0
# ---- Skelett (x für links)
B=[];add=lambda n,h,t,p,df=True:B.append((n,h,t,p,df))
add('root',(0,0,0),(0,-.05,0),None,False)
add('hips',(0,.125,.245),(0,.062,.252),'root')
add('spine1',(0,.062,.252),(0,.005,.254),'hips');add('spine2',(0,.005,.254),(0,-.050,.250),'spine1');add('chest',(0,-.050,.250),(0,-.115,.246),'spine2')
add('neck1',(0,-.115,.246),(0,-.155,.268),'chest');add('neck2',(0,-.155,.268),(0,-.195,.305),'neck1');add('head',(0,-.195,.305),(0,-.280,.312),'neck2')
add('jaw',(0,-.226,.304),(0,-.280,.289),'head',False)
tz=lambda y:float(np.interp(y,[.17,.19,.22,.26,.30,.34,.38,.42,.46],[.250,.244,.236,.222,.209,.200,.192,.188,.186]))
ty=[.165,.202,.238,.274,.311,.348,.385,.422,.462]
for i in range(8): add(f'tail{i+1}',(0,ty[i],tz(ty[i])),(0,ty[i+1],tz(ty[i+1])),'hips' if i==0 else f'tail{i}')
for s,k in((1,'L'),(-1,'R')):
    P=lambda a,b,c:(s*a,b,c)
    add('scapula'+k,P(.020,-.080,.268),P(.037,-.138,.200),'chest')
    add('arm'+k,P(.037,-.138,.200),P(.037,-.090,.142),'scapula'+k);add('forearm'+k,P(.037,-.090,.142),P(.032,-.111,.044),'arm'+k)
    add('hand'+k,P(.032,-.111,.044),P(.031,-.121,.014),'forearm'+k);add('fingers'+k,P(.031,-.121,.014),P(.031,-.145,.010),'hand'+k)
    add('thigh'+k,P(.028,.112,.230),P(.040,.088,.140),'hips');add('shin'+k,P(.040,.088,.140),P(.038,.167,.084),'thigh'+k)
    add('foot'+k,P(.038,.167,.084),P(.040,.142,.018),'shin'+k);add('toes'+k,P(.040,.142,.018),P(.042,.112,.010),'foot'+k)
    # Schiebt die Flanke nach innen, wenn das Hinterbein an ihr vorbei nach vorn schwingt.
    add('flank'+k,P(.040,-.010,.170),P(.060,-.010,.170),'spine1',False)
    add('ear'+k,P(.032,-.226,.350),P(.040,-.236,.388),'head',False)
    ec=EC*[s,1,1];add('eye'+k,tuple(ec),tuple(ec+N*[s,1,1]*.01),'head',False);u=U*[s,1,1]
    add('lidUp'+k,tuple(ec),tuple(ec+N*[s,1,1]*.012),'head',False);add('lidLow'+k,tuple(ec),tuple(ec+N*[s,1,1]*.011),'head',False)
A=bpy.data.armatures.new('skelett');ao=bpy.data.objects.new('skelett',A);bpy.context.collection.objects.link(ao)
bpy.context.view_layer.objects.active=ao;bpy.ops.object.mode_set(mode='EDIT');eb={}
for n,h,t,p,df in B:
    e=A.edit_bones.new(n);e.head=h;e.tail=t;e.roll=0;e.use_deform=df
    if p: e.parent=eb[p]
    eb[n]=e
bpy.ops.object.mode_set(mode='OBJECT')
p0=arr(me.attributes['pos0'].data,'vector',3);me.vertices.foreach_set('co',p0.ravel());me.update()
bpy.ops.object.select_all(action='DESELECT');o.select_set(True);ao.select_set(True);bpy.context.view_layer.objects.active=ao
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
# ---- Feinschliff der Form; alle Masken oben gelten für die Lage davor.
vd=v.copy();sg=np.sign(x)
# Mundwinkel anheben, damit die Katze nicht mürrisch schaut
mw=S(-y,.255,.268)*S(ax,.004,.0115)*(1-S(ax,.017,.026))*np.exp(-((z-mlf(ax,y))/.0065)**2);vd[:,2]+=.0032*mw
# Augen etwas größer, die Lider wachsen mit
for s in(1,-1):
    c=EC*[s,1,1];r_=np.linalg.norm(v-c,axis=1)/ER;w=(1-S(r_,1.5,3.0))*(s*x>0);vd+=(v-c)*((GROSS-1)*w)[:,None]
# Vier Zehen als Ellipsoide, die mittleren weiter vorn: Vom Inneren der Pfote aus wandert jeder Punkt auf die vorderste Zehe.
for vorn,cx_,y0 in((True,.0305,-.1455),(False,.0445,.1110)):
    i_=np.nonzero(((y<-.09) if vorn else (y>.09))&(z<.036))[0]
    p_=np.stack([ax[i_],y[i_],z[i_]],1);C=np.array([cx_,y0+.0245,.0085]);w_=p_-C;r0=np.linalg.norm(w_,axis=1);w_/=r0[:,None]+1e-9
    # Der Pfotenrücken bleibt rund, nur vorn unten trennen kurze Rinnen die Zehen. Tiefe, lange Rinnen sehen aus wie Finger.
    hit=[r0*(.90+.09*S(z[i_],.009,.019))]
    for kk in(-1.5,-.5,.5,1.5):
        aus=abs(kk)>1;M=np.array([cx_+kk*.0098,y0+(.0170 if aus else .0115),.0084]);R=np.array([.0068,.0112 if not aus else .0108,.0082 if aus else .0088])
        a_=((w_/R)**2).sum(1);b_=(w_*((C-M)/R**2)).sum(1);c_=(((C-M)/R)**2).sum()-1;D=b_*b_-a_*c_
        hit.append(np.where(D>0,(-b_+np.sqrt(np.maximum(D,0)))/a_,0))
    H=np.array(hit);kx=1500.;neu=np.log(np.exp(H*kx-H.max(0)*kx).sum(0))/kx+H.max(0)
    g_=(1-S(p_[:,1]-y0,.013,.027))*(1-S(p_[:,2],.017,.032));q_=C+w_*(r0+(neu-r0)*g_)[:,None];q_[:,2]=np.maximum(q_[:,2],np.minimum(p_[:,2],.0008))
    vd[i_,0]+=sg[i_]*(q_[:,0]-p_[:,0]);vd[i_,1]+=q_[:,1]-p_[:,1];vd[i_,2]+=q_[:,2]-p_[:,2]
# Pfoten schmaler, vier Zehen
fu=1-S(z,.028,.060);cx=np.where(y<0,.0305,.0445);vd[:,0]-=sg*(sg*vd[:,0]-cx)*.15*fu*((y<-.09)|(y>.1))
# Schnurrhaarkissen leicht gewölbt
for s in(1,-1):
    r_=np.linalg.norm((v-np.array([s*.0105,-.2835,.3015]))/[.0085,.012,.0058],axis=1);vd+=nn*(.0021*(1-S(r_,.15,1.15))*(z>mlf(ax,y)-.0002)*(vl[:,14]==0))[:,None]
# Unterarm wird nach unten schlanker, am Handgelenk am schmalsten. Darunter wölbt sich die Pfote wieder vor.
hg=np.exp(-((z-.047)/np.where(z<.047,.013,.034))**2)*(y<-.08);vd[:,0]-=sg*(ax-.0315)*.24*hg;vd[:,1]-=(y+.111)*.20*hg
# Ballen der Handwurzel hinten am Handgelenk
vd[:,1]+=.0022*np.exp(-((z-.040)/.006)**2-((ax-.0325)/.007)**2)*(y<-.08)*S(nn[:,1],.1,.7)
# Muskeln: Von hinten trugen dünne Stelzen ein Rohr. Oberschenkel, Sprunggelenk und Schultern bekommen Umfang.
aus=S(nn[:,0]*sg,-.1,.6)
keule=S(y,.030,.075)*(1-S(y,.165,.200))*S(z,.085,.135)*(1-S(z,.200,.250));vd[:,0]+=sg*.0085*keule*aus
vd[:,1]+=.0060*S(y,.12,.17)*S(z,.095,.135)*(1-S(z,.185,.225))*S(nn[:,1],0,.7)*S(ax,.008,.025)
ferse=S(y,.08,.10)*S(z,.030,.050)*(1-S(z,.095,.120));vd[:,0]+=sg*(ax-.040)*.20*ferse
# Unter dem Sprunggelenk schlank, sonst stehen von hinten zwei Pfosten da.
lauf=S(y,.09,.11)*S(z,.020,.040)*(1-S(z,.062,.084));vd[:,0]-=sg*(ax-.039)*.24*lauf;vd[:,1]-=(y-.158)*.12*lauf
# Schwanz zur Spitze hin dünner, sonst wirkt er wie ein Rohr
duenn=.21*S(y,.195,.25)+.17*S(y,.25,.46);vd[:,0]-=x*duenn;vd[:,2]-=(z-np.array([tz(q) for q in y]))*duenn
schulter=S(-y,.060,.095)*(1-S(-y,.150,.185))*S(z,.120,.165)*(1-S(z,.215,.250));vd[:,0]+=sg*.0060*schulter*aus
arm_=S(-y,.06,.08)*S(z,.055,.080)*(1-S(z,.115,.150));vd[:,0]+=sg*(ax-.034)*.12*arm_
me.vertices.foreach_set('co',vd.ravel());me.update()
# Gewichte als Matrix, nachbessern
G=[b[0] for b in B];W=np.zeros((len(v),len(G)),np.float32);gi={g.index:G.index(g.name) for g in o.vertex_groups if g.name in G}
for i,vv in enumerate(me.vertices):
    for g in vv.groups:
        if g.group in gi: W[i,gi[g.group]]=g.weight
print('ohne gewicht',(W.sum(1)<.01).sum())
none=W.sum(1)<.01
if none.any():
    from scipy.spatial import cKDTree
    k=np.nonzero(~none)[0];W[none]=W[k[cKDTree(v[k]).query(v[none])[1]]]
W/=W.sum(1)[:,None];I={n:i for i,n in enumerate(G)}
# Kopf fest: vor der Kehle alles auf head
hb=S(-(y-.35*(z-.31)),.200,.232);hb=hb*S(z,.255,.285);W=W*(1-hb[:,None]);W[:,I['head']]+=hb
# Körperhälften nicht über die Mitte ziehen
for i,n in enumerate(G):
    if n[-1] in'LR' and n[:-1] in('scapula','arm','forearm','hand','fingers','thigh','shin','foot','toes'):
        s=1 if n[-1]=='L' else -1;h_=S(z,.10,.14);W[:,i]*=S(s*x,-.012,.012)*(1-h_)+S(s*x,-.002,.030)*h_
# Bauch und Flanken gehören zum Rumpf, sonst fällt er beim Sitzen und Liegen zusammen
bm=S(y,-.090,-.040)*(1-S(y,.040,.095)*(.0+1*S(.250-z,.0,.05)))*S(z,.095,.120)
for i,n in enumerate(G):
    if n[-1] in'LR' and n[:-1] in('scapula','arm','forearm','hand','fingers','thigh','shin','foot','toes'): W[:,i]*=1-bm
rs=1-W.sum(1);yk=np.array([.125,.062,.005,-.050,-.115]);nk=['hips','hips','spine1','spine2','chest']
mt_=.5*(yk[1:]+yk[:-1]);jj=np.array([[max(0,1-abs(q-c)/.055) for c in(.094,.034,-.022,-.082)] for q in np.clip(y,-.082,.094)]);jj/=jj.sum(1)[:,None]
for k_,n in enumerate(['hips','spine1','spine2','chest']): W[:,I[n]]+=np.maximum(rs,0)*jj[:,k_]
W/=W.sum(1)[:,None]
def laplace(W,m,it):
    for _ in range(it):
        a=W.copy();c=np.ones(len(W));np.add.at(a,E[:,0],W[E[:,1]]);np.add.at(a,E[:,1],W[E[:,0]]);np.add.at(c,E.ravel(),1);W=np.where(m[:,None],a/c[:,None],W)
    return W
# Keule: Die Muskeln hinten am Oberschenkel gehen mit dem Bein, sonst bleibt beim Vorschwingen ein Stumpf am Becken stehen.
for s_,k_ in((1,'L'),(-1,'R')):
    kw=S(y,.075,.120)*(1-S(y,.195,.215))*S(z,.100,.130)*(1-S(z,.205,.258))*S(s_*x,-.002,.020)
    q=W[:,I['hips']]*kw;W[:,I['thigh'+k_]]+=q;W[:,I['hips']]-=q
W=laplace(W,(z>.10)&(y>-.2),10)
# Kniefalte: Vor dem Oberschenkel weit überblenden, sonst schiebt sich das vorschwingende Bein durch die Flanke.
W=laplace(W,(z>.13)&(z<.275)&(y>.015)&(y<.150)&(ax>.012),40)
# Flanke: gibt dem vorschwingenden Oberschenkel nach
rumpf=[I[n] for n in('hips','spine1','spine2','chest')]
for s_,k_ in((1,'L'),(-1,'R')):
    fl=S(y,-.135,-.035)*(1-S(y,.045,.110))*S(z,.095,.120)*(1-S(z,.185,.258))*S(s_*x,.004,.040)
    q=W[:,rumpf]*fl[:,None];W[:,I['flank'+k_]]=q.sum(1);W[:,rumpf]-=q
# Kiefer
ml=mlf(ax,y);unten=np.where(y<-.262,(z<ml).astype(float),1-S(z,.283,.293))
jw=unten*S(-y,.226,.262)*(1-S(ax,.016,.030)*(y>-.262));jw=np.where((y>-.262)&(z>ml-.001),0,jw);h=W[:,I['head']].copy()
W[:,I['jaw']]=h*jw;W[:,I['head']]=h*(1-jw)
# Ohren
for s,k in((1,'L'),(-1,'R')):
    w=S(z,.349,.362)*S(s*x,.012,.022)*S(-y,.180,.200);q=W[:,I['head']]*w;W[:,I['ear'+k]]=W[:,I['ear'+k]]*0+q;W[:,I['head']]-=q
idx=np.argsort(-W,1)[:,4:];np.put_along_axis(W,idx,0,1);W[W<.004]=0;W/=W.sum(1)[:,None]
o.vertex_groups.clear();gs=[o.vertex_groups.new(name=n) for n in G]
q=np.round(W*400).astype(int)
for j,g in enumerate(gs):
    for k in np.unique(q[:,j]):
        if k: g.add(np.nonzero(q[:,j]==k)[0].tolist(),k/400,'REPLACE')
np.savez('gewichte.npz',W=W,v=v,ln=ln,d=d,vd=vd,E=E,G=G,F=np.array([p.vertices[:] for p in me.polygons if len(p.vertices)==3]))
# ---- Zusatzteile
def link(name,V,Fa,m,bone,uv=None):
    k=bpy.data.meshes.new(name);k.from_pydata([tuple(map(float,p)) for p in V],[],[tuple(map(int,f)) for f in Fa]);k.materials.append(m);k.shade_smooth();ob=bpy.data.objects.new(name,k);bpy.context.collection.objects.link(ob)
    if uv is not None:
        l=k.uv_layers.new(name='UVMap');
        for lp in k.loops: l.data[lp.index].uv=uv[lp.vertex_index]
    ob.parent=ao;ob.parent_type='BONE';ob.parent_bone=bone;bn=ao.data.bones[bone];ob.matrix_parent_inverse=(ao.matrix_world@bn.matrix_local@Matrix.Translation((0,bn.length,0))).inverted();return ob
def sph(c,r,ax_,ux,qx,a0,a1,na,nb,b0=0,b1=2*math.pi,bulge=None):
    """Kugelteil um Achse ax_: Winkel a0..a1 ab Achse, b um die Achse"""
    V=[];UVs=[];Fa=[]
    for i in range(na+1):
        a=a0+(a1-a0)*i/na
        for j in range(nb+1):
            b_=b0+(b1-b0)*j/nb;rr=r+(bulge(a) if bulge else 0);V.append(c+rr*(math.cos(a)*ax_+math.sin(a)*(math.cos(b_)*ux+math.sin(b_)*qx)));UVs.append((.5+a/math.pi*math.cos(b_),.5+a/math.pi*math.sin(b_)))
    for i in range(na):
        for j in range(nb): p=i*(nb+1)+j;Fa.append((p,p+nb+1,p+nb+2,p+1))
    return np.array(V),Fa,UVs
ER*=GROSS
mA=mat('auge',(.5,.36,.08),.05);mL=mat('lid',(.62,.36,.18),.7);mB=mat('barthaar',(.95,.93,.88),.35);mZ=mat('zunge',(.70,.28,.28),.4);mT=mat('zahn',(.93,.9,.8),.25)
for s,k in((1,'L'),(-1,'R')):
    f=np.array([s,1,1.]);c=EC*f;n_,u_,q_=N*f,U*f,Q*f
    bul=lambda a:.0009*max(0,1-(a/.62)**2)
    n_=np.array(J['gaze'])*f
    zq=np.array([0,0,1.])-n_*n_[2];zq/=np.linalg.norm(zq);zu=np.cross(zq,n_);zu*=np.sign(zu[0]*s)
    V,Fa,uv=sph(c,ER,n_,zu,zq,0,1.75,26,40,bulge=bul);Fa=[t if s>0 else t[::-1] for t in Fa];link('auge'+k,V,Fa,mA,'eye'+k,uv)
    n_=N*f
    # Lider: Kugelschalen um die U-Achse, 0 = Blickrichtung, + = oben
    for nm,lo,hi in(('lidUp',.60,2.1),('lidLow',-.84,-2.1)):
        V=[];Fa=[];uv=[];na,nb=14,20
        for i in range(na+1):
            a=lo+(hi-lo)*i/na
            for j in range(nb+1):
                t=-1.25+2.5*j/nb;r=ER+.00022
                aa=a+(.16*math.sin(t) if nm=='lidUp' else .05*math.sin(t))   # außen höher
                V.append(c+r*(math.sin(t)*u_+math.cos(t)*(math.cos(aa)*n_+math.sin(aa)*q_)));uv.append((j/nb,i/na))
        for i in range(na):
            for j in range(nb):
                p=i*(nb+1)+j;t=(p,p+1,p+nb+2,p+nb+1);Fa.append(t if (s>0)==(nm=='lidUp') else t[::-1])
        link(nm+k+'_',V,Fa,mL,nm+k,uv)
# Schnurrhaare: Bänder mit 3 Seiten
rng=np.random.default_rng(7);from scipy.spatial import cKDTree;tr=cKDTree(vd)
V=[];Fa=[];uv=[]
def hair(p,dr,bend,l,r,ns=10):
    p=p.copy();dr=dr/np.linalg.norm(dr);sd=np.cross(dr,[0,0,1.]);sd/=np.linalg.norm(sd);up=np.cross(sd,dr);b0=len(V)
    for i in range(ns+1):
        t=i/ns;c=p+dr*l*t+bend*l*t*t;rr=r*(1-t)**.7+.00002
        for a in range(3): w=a*2.0944;V.append(c+rr*(math.cos(w)*sd+math.sin(w)*up));uv.append((a/3,t))
    for i in range(ns):
        for a in range(3): p_=b0+i*3;Fa.append((p_+a,p_+(a+1)%3,p_+3+(a+1)%3,p_+3+a))
for s in(1,-1):
    for row in range(4):
        for i in range(4 if row in(1,2) else 3):
            g=np.array([s*(.0125+.0035*i),-.2795+.0052*i+.001*row,.3020-.0028*row-.0004*i]);_,j=tr.query(g);p=vd[j]-nn[j]*.0005
            dr=np.array([s*(1.0),.18+.22*i+rng.normal(0,.05),.30-.22*row+rng.normal(0,.04)]);hair(p,dr,np.array([0,.16+.05*rng.random(),-.20]),(.046+.010*rng.random())*(1-.1*abs(row-1.5))*(.72+.12*i),.00021)
    for i in range(3):
        g=np.array([s*(.0125+.003*i),-.2690+.0025*i,.3420+.0015*(i%2)]);_,j=tr.query(g);p=vd[j]-nn[j]*.0005;hair(p,np.array([s*(.55+.15*i),-.45+.1*i,1.]),np.array([s*.25,.75,-.35]),.022+.006*rng.random(),.00010)
link('barthaare',np.array(V),Fa,mB,'head',uv)
# Haarbüschel in den Ohren: vom vorderen inneren Rand schräg über die Öffnung nach außen oben
for s,k in((1,'L'),(-1,'R')):
    V=[];Fa=[];uv=[];rand=np.nonzero(ei&(s*x>0))[0]
    for i in range(110):
        h_=rng.random()**1.4;zz=.3525+.021*h_;innen_=.0235+.30*(zz-.3525)+.0035*rng.random()
        g=np.array([s*innen_,-.2475+.35*(zz-.3525),zz]);j=rand[np.argmin(np.linalg.norm(v[rand]-g,axis=1))];p=vd[j]-nn[j]*.0004
        dr=np.array([s*(.42+.2*rng.normal()),-.16+.12*rng.normal(),.95+.2*rng.normal()]);hair(p,dr,np.array([s*(.25+.2*rng.random()),.30,.05]),(.0095+.007*rng.random())*(1-.35*h_),.00013+.00006*rng.random(),5)
    link('ohrhaare'+k,np.array(V),Fa,mB,'ear'+k,uv)
# Zunge und Zähne
V,Fa,uv=sph(np.zeros(3),1,np.array([0,0,1.]),np.array([1.,0,0]),np.array([0,1.,0]),0,math.pi,10,16);V=V*[.0055,.0095,.0013]+[0,-.2640,.2888];link('zunge',V,Fa,mZ,'jaw',uv)
def cone(p,h,r):
    b0=len(V2);[V2.append(np.array(p)+[r*math.cos(a*math.pi/4),r*math.sin(a*math.pi/4),0]) for a in range(8)];V2.append(np.array(p)+[0,.0006,h]);[F2.append((b0+a,b0+(a+1)%8,b0+8) if h>0 else (b0+(a+1)%8,b0+a,b0+8)) for a in range(8)]
for nm,bn,zz,h in(('zaehneOben','head',.2958,-.0030),('zaehneUnten','jaw',.2888,.0036)):
    V2=[];F2=[]
    for s in(1,-1): cone((s*(.0058 if h<0 else .0046),-.2725,zz),h,.0010)
    for i in range(6): cone(((i-2.5)*.0013,-.2745,zz),h*.25,.0006)
    link(nm,V2,F2,mT,bn)
bpy.ops.wm.save_as_mainfile(filepath='katze.blend')
bpy.ops.export_scene.gltf(filepath='katze_roh.glb',export_yup=True,export_animations=False,export_vertex_color='ACTIVE',export_all_vertex_colors=True,export_image_format='NONE',export_skins=True,export_influence_nb=4,export_def_bones=False,export_normals=True)
print('punkte',len(v),'flaechen',len(F))
