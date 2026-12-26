"""Augenöffnung: Umriss vom Rohkopf abgenommen, Augapfel in den Rand gelegt."""
import json,numpy as np
PX=np.array([(72,455),(95,385),(130,320),(180,262),(240,233),(300,226),(360,236),(410,258),(445,295),(456,330),(445,370),(420,415),(385,455),(340,485),(290,500),(230,503),(170,495),(115,478)],float)
def fit():
    import bpy
    from mathutils import Vector
    from scipy.optimize import least_squares
    bpy.ops.wm.open_mainfile(filepath='kopf_an.blend');o=bpy.data.objects['kopf']
    N=np.array([.5,-.86,.05]);N/=np.linalg.norm(N);t=np.array([.0193,-.262,.3274])
    m=np.array(Vector(-N).to_track_quat('-Z','Y').to_matrix());
    m=np.array((Vector(-N)).to_track_quat('-Z','Y').to_matrix());U,Q=m[:,0],m[:,1]
    P=np.c_[(PX[:,0]-350),(350-PX[:,1])]*.03/700;R=[]
    for f in(1,-1):
        for s_ in(1.0,1.06):
            c0=P.mean(0)
            for p in c0+(P-c0)*s_:
                q=t+U*p[0]+Q*p[1]+N*.05;h=o.ray_cast(Vector(q*[f,1,1]),Vector(-N*[f,1,1]));
                if h[0]: R.append(np.array(h[1])*[f,1,1])
    # Augapfel in die sichtbare Augenfläche des Rohkopfs legen, nicht auf den Lidrand
    R=[]
    for f in(1,-1):
        for a in np.linspace(-.0062,.0062,13):
            for b in np.linspace(-.0046,.0046,10):
                if (a/.0062)**2+(b/.0046)**2>1: continue
                q=t+U*(a-.0030)+Q*(b-.0005)+N*.05;h=o.ray_cast(Vector(q*[f,1,1]),Vector(-N*[f,1,1]))
                if h[0]: R.append(np.array(h[1])*[f,1,1])
    R=np.array(R);er=.0112
    r=least_squares(lambda c:np.linalg.norm(R-c,axis=1)-er,R.mean(0)-N*.009,loss='soft_l1',f_scale=.0003);ec=r.x;print('augapfel',ec,'rest',np.abs(r.fun).mean(),np.abs(r.fun).max())
    c=np.array([(275-350),(350-362)])*.03/700;b=t+U*c[0]+Q*c[1]
    w=b-ec;b_=w@N;op=b+N*(-b_+np.sqrt(b_*b_-w@w+er*er))
    pu=t+U*(290-350)*.03/700+Q*(350-352)*.03/700;w=pu-ec;b_=w@N;pu=pu+N*(-b_+np.sqrt(b_*b_-w@w+er*er));ga=(pu-ec)/er
    print('blick',ga,'mitte',op,'rohfläche',R.mean(0))
    P=(P-c)*[1.05,1.05]+np.where((P-c)[:,1:]>0,1,0)*[0,.0004];json.dump(dict(eye=ec.tolist(),er=er,opn=op.tolist(),N=N.tolist(),U=U.tolist(),Q=Q.tolist(),poly=P.tolist(),gaze=ga.tolist()),open('augen.json','w'))
if __name__=='__main__': fit()
J=json.load(open('augen.json'));EC,ER,OP=np.array(J['eye']),J['er'],np.array(J['opn']);U,Q,N=(np.array(J[k]) for k in'UQN')
_p=np.array(J['poly']);_g=[];
for a,b in zip(_p,np.roll(_p,-1,0)): _g+=[a+(b-a)*i/8 for i in range(8)]
_g=np.array(_g);_a=np.arctan2(_g[:,1],_g[:,0]);_o=np.argsort(_a);_a=_a[_o];_r=np.hypot(*_g[_o].T)
_a=np.r_[_a-2*np.pi,_a,_a+2*np.pi];_r=np.convolve(np.r_[_r,_r,_r],np.ones(17)/17,'same')
def ring(P):
    """1 auf dem Lidrand; P relativ zur Öffnungsmitte, linke Seite (x>0)"""
    u,q=P@U,P@Q;return np.hypot(u,q)/np.interp(np.arctan2(q,u),_a,_r)
def ml(ax,y):
    """Höhe der Maulspalte"""
    s=np.clip(ax/.0105,0,1);return .2966-.0036*s*s*(3-2*s)-.10*(y+.284)
