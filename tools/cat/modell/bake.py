"""Farbe vom Rohmodell auf das Spielnetz. bake.py <px>"""
import bpy,numpy as np,sys,json,time
from scipy.spatial import cKDTree
import numba as nb,cv2
from hals import hals
T=time.time();P=int(sys.argv[-1])
def proben(DAT,NAM,KK):
    bpy.ops.wm.open_mainfile(filepath=DAT);h=bpy.data.objects[NAM];m=h.data;m.calc_loop_triangles()
    v=np.empty(len(m.vertices)*3,np.float32);m.vertices.foreach_get('co',v);v=v.reshape(-1,3)
    F=np.empty(len(m.loop_triangles)*3,np.int32);m.loop_triangles.foreach_get('vertices',F);F=F.reshape(-1,3)
    Lp=np.empty(len(F)*3,np.int32);m.loop_triangles.foreach_get('loops',Lp);Lp=Lp.reshape(-1,3)
    u=np.empty(len(m.loops)*2,np.float32);m.uv_layers.active.data.foreach_get('uv',u);u=u.reshape(-1,2)
    im=None
    for n in h.material_slots[0].material.node_tree.nodes:
        if n.type=='TEX_IMAGE' and n.outputs[0].links and n.outputs[0].links[0].to_socket.name=='Base Color': im=n.image
    if im is None: im=max(bpy.data.images,key=lambda i:i.colorspace_settings.name=='sRGB')
    W,H=im.size;px=np.empty(W*H*4,np.float32);im.pixels.foreach_get(px);px=px.reshape(H,W,4)[:,:,:3]
    Mw=np.array(h.matrix_world);v=v@Mw[:3,:3].T+Mw[:3,3];v=hals(v).astype(np.float32) if NAM=='hoch' else v
    A=.5*np.linalg.norm(np.cross(v[F[:,1]]-v[F[:,0]],v[F[:,2]]-v[F[:,0]]),axis=1)
    rng=np.random.default_rng(1);K=KK
    t=np.searchsorted(np.cumsum(A)/A.sum(),rng.random(K)).clip(0,len(F)-1)
    r1=np.sqrt(rng.random(K));r2=rng.random(K);b=np.stack([1-r1,r1*(1-r2),r1*r2],1).astype(np.float32)
    sp=(v[F[t]]*b[:,:,None]).sum(1);su=(u[Lp[t]]*b[:,:,None]).sum(1)
    fn=np.cross(v[F[:,1]]-v[F[:,0]],v[F[:,2]]-v[F[:,0]]);fn/=np.linalg.norm(fn,axis=1)[:,None]+1e-12;sn=fn[t].astype(np.float32)
    sc=cv2.remap(px,((su[:,0]%1)*W-.5).astype(np.float32).reshape(-1,1000),((su[:,1]%1)*H-.5).astype(np.float32).reshape(-1,1000),cv2.INTER_LINEAR,borderMode=cv2.BORDER_WRAP).reshape(-1,3)
    return sp,sn,sc
import os
def pr(*a):
    f='probe2_'+a[1]+'.npz'
    if not os.path.exists(f) or os.path.getmtime(f)<os.path.getmtime(a[0]): np.savez(f,*proben(*a))
    z=np.load(f);return [z[k] for k in z.files]
QU=[pr('v1.blend','hoch',4_000_000),pr('kopf_an.blend','kopf',4_000_000)]
print('proben',time.time()-T)
bpy.ops.wm.open_mainfile(filepath='low.blend');o=bpy.data.objects['katze'];m=o.data
v=np.empty(len(m.vertices)*3,np.float32);m.vertices.foreach_get('co',v);v=v.reshape(-1,3)
m.attributes['pos0'].data.foreach_get('vector',(v:=np.empty(len(m.vertices)*3,np.float32)));v=v.reshape(-1,3)
nn=np.empty(len(m.vertices)*3,np.float32);m.vertices.foreach_get('normal',nn);nn=nn.reshape(-1,3)
F=np.empty(len(m.polygons)*3,np.int32);m.polygons.foreach_get('vertices',F);F=F.reshape(-1,3)
L=np.empty(len(F),np.int32);m.attributes['region'].data.foreach_get('value',L)
u=np.empty(len(m.loops)*2,np.float32);m.uv_layers.active.data.foreach_get('uv',u);u=u.reshape(-1,3,2)
@nb.njit
def rast(u,P):
    I=np.full((P,P),-1,np.int32);B=np.zeros((P,P,3),np.float32)
    for f in range(len(u)):
        a=u[f]*P-.5;d=(a[1,0]-a[0,0])*(a[2,1]-a[0,1])-(a[2,0]-a[0,0])*(a[1,1]-a[0,1])
        if d==0: continue
        for y in range(max(0,int(a[:,1].min())),min(P,int(a[:,1].max())+2)):
            for x in range(max(0,int(a[:,0].min())),min(P,int(a[:,0].max())+2)):
                w1=((x-a[0,0])*(a[2,1]-a[0,1])-(a[2,0]-a[0,0])*(y-a[0,1]))/d
                w2=((a[1,0]-a[0,0])*(y-a[0,1])-(x-a[0,0])*(a[1,1]-a[0,1]))/d
                w0=1-w1-w2;e=-.001
                if w0>=e and w1>=e and w2>=e: I[y,x]=f;B[y,x,0]=w0;B[y,x,1]=w1;B[y,x,2]=w2
    return I,B
I,B=rast(u.astype(np.float64),P);M=I>=0;f=I[M];bb=B[M]
p=(v[F[f]]*bb[:,:,None]).sum(1);n=(nn[F[f]]*bb[:,:,None]).sum(1);n/=np.linalg.norm(n,axis=1)[:,None]
print('raster',M.mean(),time.time()-T)
def holen(p,n,sp,sn,sc):
    tr=cKDTree(sp,balanced_tree=False,compact_nodes=False);
    d,j=tr.query(p,k=24,workers=-1,distance_upper_bound=.03)
    ok=np.isfinite(d);j=np.where(ok,j,0);al=(sn[j]*n[:,None]).sum(2)
    w=np.where(ok&(al>.2),1/(d-d[:,:1]+.12*d[:,:1]+.00007)**4,0);ws=w.sum(1)
    c=(sc[j]*w[:,:,None]).sum(1)/np.maximum(ws,1e-9)[:,None];dist=np.where(ws>0,np.where(w>0,d,9).min(1),9)
    return c,dist
w_=np.clip((.75*p[:,1]-.66*p[:,2]+.386-.034*np.clip((p[:,2]-.262)/.03,0,1))/.028,0,1);w_=w_*w_*(3-2*w_)
c=np.zeros_like(p);dist=np.zeros(len(p))
for i_,ww in((0,w_),(1,1-w_)):
    ww=np.maximum(ww,np.where((.75*p[:,1]-.66*p[:,2]>-.40)&(.75*p[:,1]-.66*p[:,2]<-.30),.02,0));m_=ww>0;c_,d_=holen(p[m_],n[m_],*QU[i_]);bd=d_>1;ww=ww[m_]*np.where(bd,1e-5,1e-4+np.exp(-(np.minimum(d_,1)/.0035)**2));c[m_]+=c_*ww[:,None];dist[m_]+=ww*np.minimum(d_,.02);
    if i_==0: su_=np.zeros(len(p))
    su_[m_]+=ww
c/=su_[:,None];dist/=su_
lab=L[f]
np.savez('bake.npz',I=I,p=p.astype(np.float32),n=n.astype(np.float32),c=c.astype(np.float32),d=dist.astype(np.float32),lab=lab,M=M)
print('weit weg',(dist>.0015).mean(),time.time()-T)
