"""Zehen an den Pfoten: Rinnen zwischen vier Zehen, in Lagen des Modells vor der Verformung."""
import numpy as np
S=lambda a,lo,hi:np.clip((a-lo)/(hi-lo),0,1)**2*(3-2*np.clip((a-lo)/(hi-lo),0,1))
BREIT=.0100
def zehen(p):
    """Abstand zur nächsten Rinne in Zehenbreiten, Lage quer zur Pfote in Zehenbreiten, Anteil Zehe"""
    ax,y,z=abs(p[:,0]),p[:,1],p[:,2]
    vorn=y<0
    k=(ax-np.where(vorn,.0305,.0445))/BREIT
    # Die Rinnen laufen nach hinten leicht auseinander.
    tief=y-np.where(vorn,-.145,.112)
    k=k*(1-9*np.maximum(tief,0))
    g=np.min(np.abs(k[:,None]-np.array([-1,0,1])),1)
    # Die äußeren Zehen sitzen weiter hinten.
    weit=tief-.008*S(np.abs(k),.7,1.4)
    m=(1-S(weit,.008,.020))*(1-S(z,.013,.024))*(tief>-.02)*((y<-.09)|(y>.1))
    return g,k,m
