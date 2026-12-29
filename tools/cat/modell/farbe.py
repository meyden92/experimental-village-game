"""bake.npz -> farbe.png (sRGB). Löcher füllen, Augenrand, Maul."""
import numpy as np,json,sys
from auge_form import ring,ml
from zehen import zehen
from scipy.ndimage import distance_transform_edt,gaussian_filter
from PIL import Image
z=np.load('bake.npz');M=z['M'];p,c,d,lab,n=z['p'],z['c'].copy(),z['d'],z['lab'],z['n'];P=M.shape[0]
J=json.load(open('augen.json'));q=p.copy();q[:,0]=abs(q[:,0]);q-=np.array(J['opn']);rn=np.linalg.norm(q,axis=1);UU,QQ=np.array(J['U']),np.array(J['Q']);r=ring(q);r[rn>.02]=9
bad=(d>.012)|(r<1.0)
# Füllen im Raum: nächste gute Punkte (nicht über UV-Nähte)
from scipy.spatial import cKDTree
g=np.nonzero(~bad)[0];g=g[::2];t=cKDTree(p[g]);b=np.nonzero(bad)[0]
dd,j=t.query(p[b],k=24,workers=-1);w=1/(dd+.0004)**2;c[b]=(c[g[j]]*w[:,:,None]).sum(1)/w.sum(1)[:,None]
# Helligkeit großräumig angleichen, Weiß weiß
if '--roh' not in sys.argv:
    from scipy.ndimage import map_coordinates
    SS=lambda a,lo,hi:np.clip((a-lo)/(hi-lo),0,1)**2*(3-2*np.clip((a-lo)/(hi-lo),0,1))
    sat=c.max(1)-c.min(1);weiss=(1-SS(sat,.16,.32))*SS(c.mean(1),.30,.5)*(p[:,1]<-.05)*(p[:,2]<.312);mau=SS(-p[:,1],.225,.25)*(p[:,2]<ml(abs(p[:,0]),p[:,1])+.001)*(1-SS(abs(p[:,0]),.017,.026));weiss=np.maximum(weiss,1.25*mau)
    fe=(~np.isin(lab,[4,5,12,13,14]))&(sat>.2);lo=p.min(0);h_=.004;ix=(p-lo)/h_;sh=tuple(np.ceil(ix.max(0)).astype(int)+2)
    bau=SS(p[:,1],-.11,-.07)*(1-SS(p[:,1],.16,.20))*(1-SS(p[:,2],.135,.175))*SS(p[:,2],.085,.105)*(1-SS(abs(p[:,0]),.030,.050));bau=np.maximum(bau,.0)*(1-SS(c.mean(1),.42,.60));c=c*(1-.85*bau[:,None])+np.array([.80,.66,.49])*.85*bau[:,None]
    lu=c.mean(1);ii=tuple(np.round(ix[fe]).astype(int).T);A_=np.zeros(sh);B_=np.zeros(sh);np.add.at(A_,ii,lu[fe]);np.add.at(B_,ii,1.)
    A_,B_=gaussian_filter(A_,3.5),gaussian_filter(B_,3.5);me=map_coordinates(A_/(B_+1e-6),ix.T,order=1);ga=np.clip((.57/np.maximum(me,.2))**.8,.85,1.7);ga=np.where(np.isin(lab,[4,5,12,13,14]),1,ga)[:,None]
    c=c*(1+(ga-1)*(1-weiss[:,None]));lu=c.mean(1)[:,None];c=c*(1-.62*weiss[:,None])+np.array([.90,.875,.835])*(.62*weiss[:,None])*np.clip(lu/.62,.75+.2*mau[:,None],1.1)
# Zeichnung kräftigen, damit die Streifen auch bei 3 m lesbar bleiben; dunkler Aalstrich auf dem Rücken
if '--roh' not in sys.argv:
    wuerfel=np.random.default_rng(3).random((64,64,64))
    rausch=lambda sx,sy,sz:map_coordinates(wuerfel,[p[:,0]/sx,p[:,1]/sy,p[:,2]/sz],order=1,mode='grid-wrap')
    lu=c.mean(1);A_=np.zeros(sh);B_=np.zeros(sh);np.add.at(A_,ii,lu[fe]);np.add.at(B_,ii,1.)
    mittel=lambda s_:map_coordinates(gaussian_filter(A_,s_)/(gaussian_filter(B_,s_)+1e-6),ix.T,order=1)
    rumpf=SS(p[:,1],-.215,-.16)*(1-weiss)*fe*(.35+.65*SS(p[:,2],.12,.18))*(1-.9*SS(p[:,1],.17,.21))
    st=np.clip(mittel(.7)/np.maximum(mittel(4.),.2),.6,1.25);k=st**1.1
    # Die Streifen laufen von oben nach unten um den Körper. In dieser Richtung geglättet reißen sie nicht in Flecken auf.
    lang=map_coordinates(gaussian_filter(A_,(2.,.55,3.2))/(gaussian_filter(B_,(2.,.55,3.2))+1e-6),ix.T,order=1)/np.maximum(mittel(4.),.2)
    k=k*np.clip(1+(lang-1)*1.0,.75,1.1)**2.0
    quer=abs(p[:,0])+.016*(rausch(.012,.030,.03)-.5)+.004*(rausch(.002,.012,.01)-.5)
    aal=(1-SS(quer,.003,.017))*SS(n[:,2],.35,.8)*SS(p[:,1],-.235,-.17)*(1-SS(p[:,1],.17,.23))*SS(p[:,2],.2,.23)*fe
    k=np.clip(1+(k-1)*rumpf*1.35,.42,1.09)*(1-.36*aal*(.45+1.1*rausch(.003,.022,.02))*(.8+.4*rausch(.0015,.008,.008)))
    # An der Keule zerfallen die Streifen der Vorlage aus Spielabstand in Flecken: breite, durchgehende Bänder, die sich nach hinten hin senken.
    keule=SS(p[:,1],.055,.095)*(1-SS(p[:,1],.185,.205))*SS(p[:,2],.095,.120)*(1-SS(p[:,2],.200,.232))*SS(n[:,0]*np.sign(p[:,0])+.7*np.maximum(n[:,1],0),.05,.45)*fe
    hoch=p[:,2]+.42*(p[:,1]-.12)+.010*(rausch(.03,.035,.035)-.5)+.004*(rausch(.002,.006,.006)-.5)
    band=SS(np.cos(hoch*2*np.pi/.033),.10,.80)*(.75+.5*rausch(.02,.025,.02));k=k*(1-.75*keule)+np.clip(1.03-.40*band,.5,1.05)*.75*keule
    # Die Streifen der Vorlage sind an der Flanke schmal und hart, im Hof sieht das nach gemalten Rippeln aus:
    # breite, weiche Bänder von oben nach unten, die sich nach unten verlaufen. Die Vorlage bleibt als feine Zeichnung darin.
    flanke=SS(p[:,1],-.145,-.105)*(1-SS(p[:,1],.060,.100))*SS(p[:,2],.130,.165)*SS(abs(p[:,0]),.012,.030)*fe*(1-weiss)
    laengs=p[:,1]-.16*(p[:,2]-.20)+.018*(rausch(.05,.040,.05)-.5)+.004*(rausch(.003,.004,.012)-.5)
    breit=SS(np.cos(laengs*2*np.pi/.037),-.25,.95)*(.65+.7*rausch(.03,.028,.045))*(.55+.45*SS(p[:,2],.15,.20))
    k=k*(1-.7*flanke)+np.clip(1.04-.40*breit,.55,1.05)*k**.35*.7*flanke
    c=c*k[:,None]**np.array([.85,1.12,1.25])                          # dunkler heißt beim Rotfell auch satter
    # Weiß und Rot greifen an den Pfoten in Strähnen ineinander, statt an einer Kante zu enden.
    bein=np.nonzero((p[:,2]<.085)&(p[:,1]<-.08)&fe|(weiss>.3)&(p[:,2]<.085)&(p[:,1]<-.08))[0];q=p[bein].copy();q[:,2]+=(.016*(rausch(.0011,.0011,.03)-.5)+.007*(rausch(.004,.004,.03)-.5))[bein]*SS(p[bein,2],.012,.022)
    ji=cKDTree(p[bein]).query(q,k=3,workers=-1)[1];c[bein]=c[bein][ji].mean(1);weiss[bein]=weiss[bein][ji].mean(1)
    # Weiße Pfoten stehen meist im Schatten und werden vom Himmel blau, etwas Wärme gleicht das aus.
    c=c*(1+(np.array([1,.95,.85])-1)*(weiss*(1-SS(p[:,2],.05,.09)*(1-SS(p[:,1],-.17,-.13)*(1-SS(p[:,2],.17,.21)))))[:,None])
    # Unter dem Schwanz und in der Leiste zeigt die Vorlage rosa Haut. Beim Laufen leuchtet sie zwischen den Beinen heraus: Fellfarbe.
    rosa=np.maximum(SS(c[:,2]/(c[:,0]+1e-6),.50,.62)*SS(.90-c[:,1]/(c[:,0]+1e-6),.02,.08),SS(.36-(c[:,0]-c[:,2]),.04,.14))
    rosa=rosa*SS(p[:,1],-.09,-.04)*(1-weiss)*(1-SS(p[:,1],.205,.235))*(1-SS(p[:,2],.235,.255))*(p[:,2]>.012)
    c=c*(1-rosa[:,None])+np.array([.74,.50,.30])*np.clip(c.mean(1)/.6,.7,1.1)[:,None]*rosa[:,None]
    # Unter der Schwanzwurzel dunkler: Dort trifft die Sonne von hinten auf kurzes Fell.
    damm=SS(p[:,1],.115,.150)*(1-SS(p[:,2],.215,.240))*SS(p[:,2],.11,.14)*(1-SS(abs(p[:,0]),.012,.030));c=c*(1-damm[:,None]*np.array([.22,.32,.42]))
    # Hinter dem Ellbogen und an der unteren Flanke hat die Vorlage gemalten Schatten. Beim Traben schiebt sich die Haut dort zusammen,
    # aus dem Band wird ein dunkler Fleck. Den Schatten rechnet das Licht: hier nur Fellfarbe, die feinen Strähnen bleiben.
    achsel=SS(p[:,1],-.15,-.11)*(1-SS(p[:,1],.09,.13))*SS(p[:,2],.110,.135)*(1-SS(p[:,2],.170,.205))*(1-weiss)*fe
    lu=c.mean(1);A_=np.zeros(sh);np.add.at(A_,ii,lu[fe]);heb=np.clip(.57/np.maximum(mittel(1.3),.2),1,1.9);matt=np.clip((heb-1)*2.2,0,1)*achsel
    c=c*(1+(heb-1)*.85*achsel)[:,None];c=c*(1-.6*matt[:,None])+c.mean(1)[:,None]*np.array([1.36,.98,.62])*.6*matt[:,None]
    # Innenseiten der Beine und Pfoten sah kein Bild, dort ist die Farbe glatt: Strähnen und ein Hauch der Streifen
    glatt=(1-SS(p[:,2],.17,.21))*(p[:,1]>-.17)*(1-weiss)*fe;innen_=glatt*SS(-n[:,0]*np.sign(p[:,0]),-.1,.5)
    streif=SS(np.sin((p[:,2]+.010*(rausch(.02,.02,.03)-.5)-.10*p[:,1])*2*np.pi/.024),.1,.9)*SS(p[:,2],.05,.08)
    c=c*(1+glatt*(.26*(rausch(.0009,.0011,.005)-.5)+.14*(rausch(.004,.004,.012)-.5)))[:,None]*(1-.26*innen_*streif)[:,None]**np.array([.8,1.15,1.3])
    # Innen am Schenkel und hinten am Lauf ist Rotfell cremefarben.
    creme=SS(p[:,1],.05,.09)*(1-SS(p[:,2],.17,.21))*SS(p[:,2],.015,.03)*np.maximum(SS(-n[:,0]*np.sign(p[:,0]),.1,.7),.8*SS(n[:,1],.3,.85)*(1-SS(p[:,2],.09,.12)))*(1-weiss)*fe
    c=c*(1-.55*creme[:,None])+np.array([1.22,1.0,.74])*c.mean(1)[:,None]*1.12*.55*creme[:,None]
    # Fell liegt in Strähnen, die sich wie Schindeln überdecken: am Ansatz dunkler, zur Spitze heller, jede mit eigenem Ton.
    # Ohne sie wirkt das Fell aus Spielabstand gemalt, denn einzelne Haare sind dort schmaler als ein Bildpunkt.
    import os
    if os.path.exists('strich.npz'):
        Z=np.load('strich.npz');rich=Z['d'][cKDTree(Z['v']).query(p,workers=-1)[1]];rich=rich-(rich*n).sum(1)[:,None]*n;rich/=np.linalg.norm(rich,axis=1)[:,None]+1e-6
        zufall=np.random.default_rng(5);BR,LA=.0040,.0150
        wahl=np.nonzero(fe)[0];kern=p[zufall.choice(wahl,min(len(wahl),60000),replace=False)]
        # Ausdünnen auf etwa eine Strähne je 45 mm²
        zelle=np.unique(np.floor(kern/.0066).astype(int),axis=0,return_index=True)[1];kern=kern[zelle];ton=zufall.random(len(kern))
        best=np.full(len(p),9.);lage=np.zeros(len(p));eigen=np.full(len(p),.5)
        _,nb=cKDTree(kern).query(p,k=10,workers=-1)
        for m_ in range(10):
            e_=p-kern[nb[:,m_]];l_=(e_*rich).sum(1);q_=np.sqrt(np.maximum((e_**2).sum(1)-l_**2,0));t_=l_/LA
            ab_=np.hypot(q_/BR*(1+.6*np.clip(t_,0,1)),t_)+.12*ton[nb[:,m_]];nimm=ab_<best;best[nimm]=ab_[nimm];lage[nimm]=t_[nimm];eigen[nimm]=ton[nb[nimm,m_]]
        koerper=fe*SS(p[:,1],-.235,-.17)*(.45+.55*SS(p[:,2],.06,.15))
        straehne=.05*(eigen-.5)+.19*np.clip(lage*1.3,-.5,.5)-.07*SS(best,.55,.95)
        c=c*(1+koerper*straehne)[:,None]**np.array([.85,1.1,1.25])
    # Rotfell hat keine braunen Streifen: Sie sind ein tieferes Orange auf hellem Sandton. Dunkles wird heller, der Farbton bleibt satt.
    hell=c.mean(1);heben=np.clip((.60/np.maximum(hell,.1))**.42,1,1.55)-1
    c=c*(1+heben*(.35+.65*SS(p[:,1],-.235,-.17))*(1-weiss)*fe)[:,None]
    # Der Ton liegt bei Ingwer, nicht bei Lachs: im Abendlicht kippt er sonst ins Rosa.
    rot=((.4+.6*SS(p[:,1],-.235,-.17))*(1-weiss)*fe)[:,None];c=c*(1+(np.array([.975,1.025,.93])-1)*rot)
    # Weißes Fell ist nie eine glatte Fläche: feine Strähnen nach hinten unten
    c=c*(1+weiss*(.26*(rausch(.0009,.005,.0022)-.5)+.12*(rausch(.003,.012,.006)-.5)))[:,None]
if '--roh' not in sys.argv:
    hp=SS(p[:,1],.05,.07)*(1-SS(p[:,2],.045,.07))*(1-SS(sat,.22,.40))*(~np.isin(lab,[4,5]))*.9
    c=c*(1-hp[:,None])+np.array([.80,.55,.33])*hp[:,None]*np.clip(c.mean(1)/.6,.6,1.15)[:,None]
if '--roh' not in sys.argv:
    S=lambda a,lo,hi:np.clip((a-lo)/(hi-lo),0,1)**2*(3-2*np.clip((a-lo)/(hi-lo),0,1))
    lid=1-S(r,1.01,1.13);c=c*(1-lid[:,None])+np.array([.13,.07,.055])*lid[:,None]     # Lidrand
    zg,_,zm=zehen(p);c*=(1-.16*zm*(1-S(p[:,2],.008,.017))*np.exp(-(zg/.12)**2)*S(n[:,2],-.6,.1))[:,None]
    # Maul: Am Rand der Mundhöhle geht die Fellfarbe weiter, sonst stehen dunkle Zacken neben der Lippe.
    innen=np.nonzero(lab==14)[0];aussen=np.nonzero((lab==1)&(p[:,1]<-.255)&~bad)[0];ab,ji=cKDTree(p[aussen]).query(p[innen],k=8);ab=ab[:,0]
    nah_=(1-S(ab,.0018,.0045))[:,None];c[innen]=c[aussen][ji].mean(1)*nah_+np.array([.30,.13,.12])*(1-nah_)
    spalt=np.hypot(np.maximum(abs(p[:,0])-.0125,0),p[:,2]-ml(abs(p[:,0]),p[:,1]))
    c*=(1-(p[:,1]<-.262)*np.array([.50,.62,.64])[:,None]*np.exp(-(spalt/.00075)**2)).T
    c*=1+(np.array([1,.955,.88])-1)*(mau*(1-S(abs(p[:,0]),.02,.03)))[:,None]
    # Unterlippe: feine Strähnen nach unten und ein warmer Ton, sonst steht dort ein glatter grauer Streifen.
    tief=ml(abs(p[:,0]),p[:,1])-p[:,2];lipp=S(tief,.0002,.0012)*(1-S(tief,.006,.011))*S(-p[:,1],.248,.258)
    haar=.42*(rausch(.00042,.00060,.0042)-.5)+.22*(rausch(.0012,.0016,.006)-.5)
    c=c*(1+lipp*haar)[:,None]*(1+(np.array([.98,.90,.79])-1)*lipp[:,None])
    s=(lab==12)|(lab==13);c[s]=[.17,.085,.07]
im=np.zeros((P,P,3),np.float32);im[M]=c
i=distance_transform_edt(~M,return_distances=False,return_indices=True);im=im[i[0],i[1]]
Image.fromarray((np.clip(im[::-1],0,1)*255+.5).astype(np.uint8)).save('farbe.png')
