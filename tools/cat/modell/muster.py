"""bake.npz, augen.json und public/cat/coat.webp -> public/cat/muster.webp: Karten, aus denen der Katzen-Editor jedes Fell mischt.
Aufruf im Bauordner: python muster.py <Projektordner>

Ein Graustufenbild, 2048 breit. Oben die feine Zeichnung der Strähnen in voller Größe, darunter Karten halber Größe,
zwei je Zeile, in der Reihenfolge von KARTEN. src/cat/model/coat-mix.ts liest sie in derselben Reihenfolge.
Achsen wie in farbe.py: x zur Seite, y nach hinten, z nach oben, Meter.
"""
import json, sys
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates
from scipy.spatial import cKDTree
from auge_form import ring

KARTEN = ['haut', 'hell', 'getigert', 'gestromt', 'gefleckt', 'weiss', 'flecken', 'points']
WEISS_HEUTE = .25   # So weit steht der Regler bei der roten Katze, die das Spiel mitbringt.
ziel = sys.argv[1]
z = np.load('bake.npz'); M, p, n, lab = z['M'], z['p'], z['n'], z['lab']; P = M.shape[0]
bild = np.asarray(Image.open(f'{ziel}/public/cat/coat.webp').convert('RGB'), np.float32)[::-1] / 255
c = bild[M]
S = lambda a, lo, hi: (lambda t: t * t * (3 - 2 * t))(np.clip((a - lo) / (hi - lo), 0, 1))
x, y, h = p[:, 0], p[:, 1], p[:, 2]; ax = abs(x); nx = n[:, 0] * np.sign(x)
wuerfel = np.random.default_rng(8).random((64, 64, 64)).astype(np.float32)
def rausch(sx, sy, sz, weg=0.):
    return map_coordinates(wuerfel, [x / sx + weg, y / sy + weg, h / sz + weg], order=1, mode='grid-wrap')
fein = .5 * (rausch(.0011, .006, .0035) - .5) + .5 * (rausch(.003, .012, .008, 5) - .5)      # ausgefranste Ränder entlang der Haare
grob = rausch(.035, .035, .035, 11) - .5

# ---------------------------------------------------------------- was keine Fellfarbe ist
J = json.load(open('augen.json')); q = p.copy(); q[:, 0] = ax; q -= np.array(J['opn'])
r = ring(q); r[np.linalg.norm(q, axis=1) > .02] = 9
rand = 1 - S(r, 1.0, 1.16)
rosa = S(c[:, 0] - c[:, 1], .16, .26) * S(c[:, 2] - c[:, 1], -.10, -.02)
nase = S(c[:, 0] - c[:, 1], .10, .2) * S(c[:, 2] - .72 * c[:, 1], -.02, .06) * S(-y, .266, .272) * (1 - S(ax, .012, .017)) * S(h, .290, .296)
ohr = np.isin(lab, [4, 5]).astype(float)
innen = np.isin(lab, [12, 13, 14]).astype(float)
haut = np.clip(np.maximum.reduce([rand, nase, ohr, innen]), 0, 1)

# ---------------------------------------------------------------- Strähnen und Streifen der Vorlage trennen
lu = c.mean(1); gut = haut < .1
lo = p.min(0); zelle = .003; ix = (p - lo) / zelle; form = tuple(np.ceil(ix.max(0)).astype(int) + 2)
ii = tuple(np.round(ix[gut]).astype(int).T)
summe = np.zeros(form, np.float32); np.add.at(summe, ii, lu[gut]); zahl = np.zeros(form, np.float32); np.add.at(zahl, ii, 1.)
mittel = lambda s: map_coordinates(gaussian_filter(summe, s) / (gaussian_filter(zahl, s) + 1e-6), ix.T, order=1)
nah, eng, weit = mittel(1.1), mittel(.62), mittel(7.)
detail = np.clip(lu / np.maximum(eng, .12), .5, 1.5)
sat = c.max(1) - c.min(1)
altweiss = (1 - S(sat, .10, .24)) * S(lu, .42, .6) * np.maximum(S(-y, .06, .10) * (1 - S(h, .30, .318)), (1 - S(h, .05, .08)) * S(-y, .05, .07)) * (1 - haut)
g = np.zeros(form, np.float32); np.add.at(g, ii, altweiss[gut]); altweiss = np.clip(1.5 * map_coordinates(gaussian_filter(g, .7) / (gaussian_filter(zahl, .7) + 1e-6), ix.T, order=1) - .25, 0, 1)
getigert = S(1 - nah / np.maximum(weit, .2), .0, .30) * (1 - altweiss)

# Kein Muster ist mit dem Zirkel gezogen: Die Zeichnungen rechnen mit verbogenen Koordinaten.
biege = lambda w: .030 * (rausch(.045, .045, .045, w) - .5) + .013 * (rausch(.016, .016, .016, w + 1) - .5) + .004 * fein
ys, hs = y + biege(40), h + biege(50)
satt = np.clip(.62 + .75 * rausch(.03, .03, .03, 60), 0, 1)               # nicht überall gleich dunkel

# ---------------------------------------------------------------- gemeinsame Teile der Zeichnung
kopf = S(-y, .150, .185) * S(h, .235, .265)
schwanz = S(y, .175, .20) * S(h, .16, .19)
beine = 1 - S(h, .125, .165)
bauch = S(-n[:, 2], .15, .75) * S(h, .10, .14) * (1 - kopf) * (1 - schwanz)
rumpf = (1 - beine) * (1 - kopf) * (1 - schwanz)
hell = np.clip(np.maximum.reduce([bauch, .8 * S(-y, .10, .15) * S(-n[:, 1], .2, .8) * (1 - S(h, .27, .30)), .75 * beine * S(-nx, -.1, .6),
    kopf * S(-y, .245, .262) * (1 - S(h, .298, .312)), .8 * (1 - S(h, .012, .03)) * .6]) + .15 * grob, 0, 1)
ringe = S(np.cos((h + .7 * biege(110) + .1 * y) * 2 * np.pi / .027), .15, .9) * S(nx, -.5, .2) * S(h, .035, .06)
schwanzringe = np.maximum(S(np.cos((y + .5 * biege(120) + .06 * h) * 2 * np.pi / .036), -.1, .8), S(y, .435, .445))
stirn = getigert * kopf

# ---------------------------------------------------------------- gestromt: große Wirbel auf der Flanke, drei Linien am Rücken
wy, wz = (ys - .008 + 1.5 * biege(130)) * .88, (hs - .226 + 1.5 * biege(140)) * 1.1
weg = np.hypot(wy, wz) + .0035 * np.arctan2(wz, wy)
bogen = lambda a, b: S(weg, a - .005, a + .005) * (1 - S(weg, b - .006, b + .006))
wirbel = np.maximum.reduce([bogen(-1, .017), bogen(.036, .062), bogen(.086, .110), bogen(.138, .160)])
seite = S(nx, .15, .5)
quer = ax + .004 * fein + .5 * biege(70)
ruecken = np.maximum(1 - S(quer, .0035, .007), S(quer, .013, .0165) * (1 - S(quer, .024, .029))) * S(n[:, 2], .15, .6)
gestromt = rumpf * np.maximum(seite * wirbel * (1 - .8 * bauch), ruecken)
gestromt = np.maximum.reduce([gestromt * satt, beine * ringe, schwanz * schwanzringe, stirn])

# ---------------------------------------------------------------- gefleckt: einzelne Tupfen in Reihen, längs des Körpers gestreckt
wahl = np.random.default_rng(4); quelle = p[wahl.choice(len(p), 90000, replace=False)] * [1, .72, 1.05]
kerne = []
abstand = .0235
raster = {}
for k in quelle:                                                          # Mindestabstand, sonst laufen Tupfen zusammen
    key = tuple((k // abstand).astype(int)); frei = True
    for a in range(-1, 2):
        for b in range(-1, 2):
            for e in range(-1, 2):
                for m in raster.get((key[0] + a, key[1] + b, key[2] + e), ()):
                    if ((m - k) ** 2).sum() < abstand ** 2: frei = False
    if frei: raster.setdefault(key, []).append(k); kerne.append(k)
kerne = np.array(kerne); groesse = wahl.uniform(.0045, .0105, len(kerne))
d, k = cKDTree(kerne).query((p + np.c_[biege(80), biege(90), biege(100)] * .8) * [1, .72, 1.05], k=1, workers=-1)
tupfen = 1 - S(d + .0045 * fein + .004 * grob - groesse[k], -.0014, .0014)
ruecken1 = (1 - S(quer, .005, .009)) * S(n[:, 2], .3, .7) * (.55 + .9 * rausch(.02, .016, .02, 7))
gefleckt = np.maximum.reduce([(rumpf + beine * S(h, .06, .09)) * tupfen * satt * (1 - .35 * bauch), rumpf * np.clip(ruecken1, 0, 1), beine * ringe * (1 - S(h, .06, .09)), schwanz * schwanzringe, stirn])

# ---------------------------------------------------------------- Weiß breitet sich mit dem Regler aus: Kinn, Latz, Pfoten, Bauch, Beine, Flanken, Rücken
mitte = S(ax, .0, .05)
latz = .30 + .9 * np.maximum(0, y + .125) + .5 * S(h, .235, .33) + .45 * S(n[:, 2], -.1, .7) + .16 * S(nx, .2, .9)
unten = .42 + 1.1 * np.maximum(0, h - .135) + .20 * S(n[:, 2], -.6, .6)
fuss = np.where(y < 0, .27, .33) + 2.1 * np.maximum(0, h - .030)
blesse = .44 + 9. * np.maximum(0, ax - (.006 + .10 * np.maximum(0, .318 - h))) + 1.6 * np.maximum(0, h - .335) + 3. * np.maximum(0, y + .20)
schnauze = .27 + 4. * np.maximum(0, h - .300) + 2.5 * np.maximum(0, ax - .018) + 6. * np.maximum(0, y + .235)
koerper = np.minimum.reduce([latz, unten, fuss, .68 + 1.1 * np.maximum(0, h - .20)])
gesicht_ = np.minimum.reduce([blesse, schnauze, latz + .1, .76 + 1.0 * np.maximum(0, h - .30)])
feld = koerper * (1 - kopf) + gesicht_ * kopf
feld = np.where(schwanz > .5, .86 + .25 * S(y, .2, .4), feld) + .11 * grob + .035 * fein
feld = np.clip(feld, WEISS_HEUTE + .035, .97)
weiss = np.where(altweiss > .5, (WEISS_HEUTE - .02) * (1 - .9 * S(altweiss, .5, 1.) * (.35 + .65 * rausch(.03, .03, .03, 21))), feld)

# ---------------------------------------------------------------- Flecken für Schildpatt, Points für Siam
def wolken(g, sx, sy, sz):                                                # gedreht und weich, sonst zeigen die Flecken das Raster des Würfels
    a, b, c_ = .8 * x + .6 * h + biege(g), .5 * x + .7 * y - .51 * h + biege(g + 3), -.45 * x + .6 * y + .66 * h + biege(g + 6)
    return map_coordinates(wuerfel, [a / sx + g, b / sy + g, c_ / sz + g], order=3, mode='grid-wrap')
wolke = .55 * wolken(31, .052, .052, .052) + .30 * wolken(17, .024, .026, .024) + .15 * wolken(2, .011, .013, .011) + .05 * fein
flecken = np.argsort(np.argsort(wolke)) / len(wolke)                      # gleich verteilt: Wert = Anteil der Fläche
beinpunkt = 1 - S(h + .02 * grob, .055, .150)
gesicht = S(-y, .205, .262) * (1 - S(np.hypot(ax, (h - .312) * .9), .026, .050))
points = np.clip(np.maximum.reduce([beinpunkt, gesicht, np.isin(lab, [2, 3, 4, 5]).astype(float), S(y, .165, .235) * S(h, .15, .18)]) + .10 * S(n[:, 2], .3, .9) * rumpf + .05 * grob, 0, 1)

werte = dict(haut=haut, hell=hell, getigert=getigert, gestromt=gestromt, gefleckt=gefleckt, weiss=weiss, flecken=flecken, points=points)
def flaeche(w):
    im = np.zeros((P, P), np.float32); im[M] = w
    i = distance_transform_edt(~M, return_distances=False, return_indices=True) if not hasattr(flaeche, 'i') else flaeche.i
    flaeche.i = i
    return im[i[0], i[1]][::-1]
halb = P // 2
aus = np.zeros((P + halb * (len(KARTEN) // 2), P), np.float32)
aus[:P] = flaeche(detail - .5)
for k, name in enumerate(KARTEN):
    klein = flaeche(np.clip(werte[name], 0, 1)).reshape(halb, 2, halb, 2).mean((1, 3))
    aus[P + (k // 2) * halb:P + (k // 2 + 1) * halb, (k % 2) * halb:(k % 2 + 1) * halb] = klein
Image.fromarray((np.clip(aus, 0, 1) * 255 + .5).astype(np.uint8)).save(f'{ziel}/public/cat/muster.webp', quality=88, method=6)
