import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
P=1024;SS=2;n=P*SS;g=(np.arange(n)+.5)/n-.5;X,Y=np.meshgrid(g,-g);Z=.26  # Ausschnitt: uv .5±.13*2 -> Winkel bis .8168*... 
A=np.hypot(X,Y)*2*Z*np.pi*1.0;A=np.hypot(X,Y)*.6*np.pi;T=np.arctan2(Y,X)   # Bild deckt uv .5±.3 ab
rng=np.random.default_rng(3);R0=.86
def fas(k,s,rad):
    m=rng.random((64,k));m=gaussian_filter(m,(rad,s),mode='wrap');m=(m-m.min())/(m.max()-m.min());i=(A/R0*63).clip(0,63);j=((T/(2*np.pi)+.5)*k)%k
    from scipy.ndimage import map_coordinates
    return map_coordinates(m,[i,j],order=1,mode='wrap')
f=.55*fas(420,1.1,7)+.3*fas(150,1.2,5)+.15*fas(900,.8,3)
r=A/R0
c0=np.array([.62,.55,.27]);c1=np.array([.74,.54,.24]);c2=np.array([.30,.23,.09])   # grün-gold, innen bernstein
S=lambda a,lo,hi:(lambda t:t*t*(3-2*t))(np.clip((a-lo)/(hi-lo),0,1))
c=c1[None,None]*(1-S(r,.25,.62))[...,None]+c0*S(r,.25,.62)[...,None];c=c*(1-.55*S(r,.75,.98))[...,None]+c2*(.35*S(r,.75,.98))[...,None]
c*=(.55+.85*f)[...,None]
c=c*(1-S(r,.93,1.03))[...,None]+np.array([.045,.03,.02])*S(r,.93,1.03)[...,None]
s=S(r,1.10,1.35)[...,None];c=c*(1-s)+np.array([.42,.33,.27])*s
c=c*(.62+.5*S(-Y/.5,-.62,.45))[...,None]
im=(np.clip(c,0,1)*255).astype(np.uint8);Image.fromarray(im).resize((P,P),Image.LANCZOS).save('iris.png')
x_,y_=A*np.cos(T),A*np.sin(T);pu=np.abs(x_)/np.maximum(.215*(1-np.clip(np.abs(y_)/.47,0,1)**2),1e-3)+(np.abs(y_)>.47)*9;p=1-S(pu,.90,1.08)
c=c*(1-p)[...,None]+.004*p[...,None];Image.fromarray((np.clip(c,0,1)*255).astype(np.uint8)).resize((P,P),Image.LANCZOS).save('auge.png')
