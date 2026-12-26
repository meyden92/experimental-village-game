import numpy as np
def hals(v):
    """Hals auf die Breite des Kopfes bringen"""
    s=.75*v[:,1]-.66*v[:,2];t=np.clip((s+.335)/.11,0,1);b=(1-t*t*(3-2*t))*(v[:,2]>.20)
    v=v.copy();v[:,0]*=1-.17*b*np.clip((v[:,2]-.20)/.05,0,1);return v
