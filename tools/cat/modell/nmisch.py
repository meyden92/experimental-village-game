import numpy as np
from PIL import Image
z=np.load('bake.npz');M,p=z['M'],z['p'];P=M.shape[0]
w=np.clip((.75*p[:,1]-.66*p[:,2]+.386-.034*np.clip((p[:,2]-.262)/.03,0,1))/.028,0,1);W=np.zeros((P,P),np.float32);W[M]=w*w*(3-2*w)
a,b=[np.load(f'n_{k}.npy').astype(np.float32)*2-1 for k in('hoch','kopf')]
for x in(a,b): x[(np.linalg.norm(x,axis=2)<.5)|(x[:,:,2]<.55)]=[0,0,1]
n=a*W[...,None]+b*(1-W[...,None]);n[~M]=[0,0,1];n/=np.linalg.norm(n,axis=2)[...,None]
Image.fromarray(((n[::-1]*.5+.5)*255+.5).astype(np.uint8)).save('normal.png')
