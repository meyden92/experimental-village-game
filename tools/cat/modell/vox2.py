"""Körper aus Versuch 1 und Kopf aus Versuch 2 -> ein symmetrisches Volumen."""
import numpy as np,trimesh,time,json
from numba import njit
from scipy import ndimage as nd
from skimage.measure import marching_cubes
import bpy
from auge_form import EC,ER,OP,U,Q,N,ring,ml
from vox_fill import fill
t0=time.time()
def mesh(f,n):
    bpy.ops.wm.open_mainfile(filepath=f);m=bpy.data.objects[n].data
    v=np.empty(len(m.vertices)*3,np.float32);m.vertices.foreach_get('co',v);F=np.empty(len(m.polygons)*3,np.int32);m.polygons.foreach_get('vertices',F);return v.reshape(-1,3).astype(float),F.reshape(-1,3)
h=.0007
nx=2*int(.078/h)+1;x0=-(nx//2)*h;y0,z0=-.302,-.006;ny=int(.777/h);nz=int(.408/h);e=np.array([1e-6,2e-6,0])
def hals(a):
    # Hals auf die Breite des Kopfes bringen
    v,F=a;s=.75*v[:,1]-.66*v[:,2];st=lambda lo,hi:(lambda t:t*t*(3-2*t))(np.clip((s-lo)/(hi-lo),0,1))
    b=(1-st(-.335,-.225))*(v[:,2]>.20);v=v.copy();v[:,0]*=1-.17*b*np.clip((v[:,2]-.20)/.05,0,1);return v+e,F
occ=fill(*hals(mesh('v1.blend','hoch')),h,x0,y0,z0,nx,ny,nz).astype(bool)
ky=int((-.150-y0)/h);kz=int((.225-z0)/h)
K=fill(*(lambda a:(a[0]+e,a[1]))(mesh('kopf_an.blend','kopf')),h,x0,y0,z0+kz*h,nx,ky,nz-kz).astype(bool)
print('fill',time.time()-t0)
X=(x0+np.arange(nx)*h)[:,None,None].astype(np.float32);Y=(y0+np.arange(ny)*h)[None,:,None].astype(np.float32);Z=(z0+np.arange(nz)*h)[None,None,:].astype(np.float32);ax=np.abs(X)
def opening(q,r): e=nd.distance_transform_edt(q)>r/h;return q&(nd.distance_transform_edt(~e)<=r/h)
R=lambda a,lo,hi:np.clip((a-lo)/(hi-lo),0,1)
S=lambda a,lo,hi:(lambda t:t*t*(3-2*t))(R(a,lo,hi))
sl=(slice(None),slice(0,ky),slice(kz,None));Yh,Zh=Y[:,:ky],Z[:,:,kz:]
# Fellzacken weg: dicke Reste nur dort, wo keine dünnen Teile sitzen (Ohren)
a=opening(K,.0008);b=opening(K,.0013)
ohr=S(Zh,.348,.356)*S(ax,.012,.018)
sd=lambda q:(nd.distance_transform_edt(q)-nd.distance_transform_edt(~q)).astype(np.float32)*h
def sym(s): return .5*(s+s[::-1])
sa,sb=sym(sd(a)),sym(sd(b));sk=sa*ohr+sb*(1-ohr)
B=occ[sl];B=opening(B,.0011);so=sym(sd(B))
w=S(.75*Yh-.66*Zh,-.386,-.358)
sk=sk*(1-w)+so*w
# Nacken: Kerbe hinter dem Schädel füllen, Buckel dahinter abtragen
A_,B_=np.array([-.196,.330]),np.array([-.130,.276]);D_=B_-A_;tt=np.clip(((Yh-A_[0])*D_[0]+(Zh-A_[1])*D_[1])/(D_@D_),0,1)
kap=.029-np.sqrt((ax*.85)**2+(Yh-A_[0]-tt*D_[0])**2+(Zh-A_[1]-tt*D_[1])**2)
smax=lambda a,b,k:(lambda q:a*(1-q)+b*q+k*q*(1-q))(np.clip(.5+.5*(b-a)/k,0,1))
sk=smax(sk,kap,.016)
nk=np.array([.60,.80]);eb=(-.170-Yh)*nk[0]+(.335-Zh)*nk[1];hint=S(.75*Yh-.66*Zh,-.392,-.37)
sk=sk*(1-hint)-smax(-sk,-eb,.018)*hint
print('sdf',time.time()-t0)
f1=.5*(occ.astype(np.float32)+occ[::-1]);f1[sl]=np.clip(.5+sk/(2*h),0,1)
f1=np.where((ax/.030)**2+((Y+.118)/.030)**2+((Z-.146)/.026)**2<1,1,f1).astype(np.float32)
# Augenhöhlen
P=np.stack(np.broadcast_arrays(ax[:]-OP[0],Yh-OP[1],Zh-OP[2]),-1);g_=f1[sl]
nah=(np.abs(P).max(-1)<.016);q=P[nah];rr=ring(q);en=q@N;r2=((q+OP-EC)**2).sum(1)
val=g_[nah];val[((rr<1)&(en>-.006)&(en<.008))|((r2<(ER+.0001)**2)&(rr<1.35))]=0;g_[nah]=val;f1[sl]=g_
g0=nd.gaussian_filter(f1,.7);g1=nd.gaussian_filter(f1,1.5);mz=1-S(.75*Y-.66*Z,-.410,-.392);g1=g1*(1-mz)+g0*mz;g2=nd.gaussian_filter(f1,2.9);g3=nd.gaussian_filter(f1,5.6);print('glatt',time.time()-t0)
head=1-S(.75*Y-.66*Z,-.392,-.366)
fine=np.maximum(head,1-R(Z,.015,.035))
w3=(1-fine)*R(Z,.115,.16)*(1-.8*R(Y,.17,.22))
w3=np.maximum(w3,(1-fine)*R(Y,.07,.10)*(1-R(Y,.17,.19))*R(Z,.075,.10));w3=np.maximum(w3,(1-fine)*R(-Y,.09,.13)*R(Z,.095,.115))
sn_=.75*Y-.66*Z;w3=np.maximum(w3,S(sn_,-.388,-.366)*(1-S(sn_,-.325,-.29))*S(Z,.22,.25));w2=np.clip((1-fine)*(1-w3),0,1);w1=0;w2=w2;w1=np.clip(1-w2-w3,0,1);g=(g1*w1+g2*w2+g3*w3)/(w1+w2+w3)
g=np.where((np.abs(Z-ml(ax,Y))<.0007)&(Y<-.265-.25*np.clip(ax-.004,0,1))&(ax<.0140),np.minimum(g,.02),g).astype(np.float32);np.save('feld.npy',g[sl])
vv,ff,_,_=marching_cubes(g,.5,spacing=(h,)*3);vv+=[x0,y0,z0]
m=trimesh.Trimesh(vv,ff,process=False);cs=m.split(only_watertight=False);m=max(cs,key=lambda c:len(c.faces));print(len(cs))
trimesh.smoothing.filter_taubin(m,lamb=.5,nu=.53,iterations=8)
if m.volume<0: m.invert()
print(m.bounds,len(m.faces),m.is_watertight,time.time()-t0);m.export('koerper.ply')
