import numpy as np
from numba import njit
@njit(cache=True)
def fill(v,f,h,x0,y0,z0,nx,ny,nz):
    c=np.zeros((nx,ny,nz+1),np.int16)
    for t in range(len(f)):
        a,b,d=v[f[t,0]],v[f[t,1]],v[f[t,2]]
        ax=(a[0]-x0)/h;ay=(a[1]-y0)/h;bx=(b[0]-x0)/h;by=(b[1]-y0)/h;dx=(d[0]-x0)/h;dy=(d[1]-y0)/h
        ar=(bx-ax)*(dy-ay)-(dx-ax)*(by-ay)
        if abs(ar)<1e-12: continue
        for i in range(max(0,int(np.ceil(min(ax,bx,dx)))),min(nx-1,int(np.floor(max(ax,bx,dx))))+1):
            for j in range(max(0,int(np.ceil(min(ay,by,dy)))),min(ny-1,int(np.floor(max(ay,by,dy))))+1):
                w1=((i-ax)*(dy-ay)-(dx-ax)*(j-ay))/ar;w2=((bx-ax)*(j-ay)-(i-ax)*(by-ay))/ar
                if w1<0 or w2<0 or w1+w2>1: continue
                z=(a[2]+w1*(b[2]-a[2])+w2*(d[2]-a[2])-z0)/h
                k=int(np.ceil(z));k=min(max(k,0),nz)
                c[i,j,k]+= -1 if ar>0 else 1
    r=np.zeros((nx,ny,nz),np.uint8)
    for i in range(nx):
        for j in range(ny):
            s=0
            for k in range(nz):
                s+=c[i,j,k]
                if s>0: r[i,j,k]=1
    return r
