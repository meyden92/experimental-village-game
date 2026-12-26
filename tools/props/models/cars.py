"""Autos ohne Marke: Die Karosserie ist eine Haut über Querschnitten, deren Verlauf die Tabellen
in BODIES beschreiben. Scheiben, Fugen und Leuchten werden von der Seite, von vorn und von hinten
auf diese Haut gelegt. l läuft von der Front nach hinten, im Spiel zeigt die Front nach +z.
"""
import math
import numpy as np
from kit import Mesh, srgb

# Breite der Fugen zwischen Blechteilen (m)
GAP = 0.009
GLASS, RUBBER, CHROME = '#0c1114', '#141516', '#c9cdce'

# Verläufe als (l, Wert): top Mittellinie oben, belt Schulterlinie, wide halbe Breite, roof halbe Breite oben, sill Unterkante
BODIES = {
    'kompakt': dict(
        length=4.28, wheels=(0.86, 3.49), r=0.316, arch=0.362,
        top=[(0, .50), (.02, .60), (.07, .69), (.18, .755), (.5, .835), (.95, .92), (1.12, .965), (1.98, 1.375), (2.3, 1.445), (2.75, 1.46), (3.3, 1.435), (3.78, 1.365), (3.86, 1.335), (4.12, 1.0), (4.18, .93), (4.25, .74), (4.28, .56)],
        belt=[(0, .47), (.07, .63), (.18, .70), (.5, .785), (1.12, .885), (2, .925), (3.5, .985), (4.05, .965), (4.18, .86), (4.28, .52)],
        wide=[(0, .56), (.02, .66), (.07, .745), (.18, .81), (.45, .868), (.9, .89), (2, .893), (3.4, .893), (3.85, .865), (4.1, .815), (4.22, .745), (4.28, .62)],
        roof=[(0, .42), (.2, .62), (.6, .70), (1.12, .725), (1.98, .565), (2.6, .575), (3.6, .545), (3.86, .53), (4.12, .62), (4.28, .45)],
        sill=[(0, .29), (.06, .22), (.2, .195), (3.95, .21), (4.2, .26), (4.28, .33)],
        windows=[[(1.47, .955), (1.98, 1.275), (2.12, 1.325), (2.40, 1.36), (2.40, .968)], [(2.47, .972), (2.47, 1.362), (2.95, 1.358), (3.20, 1.318), (3.20, .998)],
                 [(3.25, 1.0), (3.25, 1.305), (3.42, 1.25), (3.60, 1.10), (3.62, 1.03)]],
        doors=[[(1.36, .84), (1.33, .55), (1.42, .33), (2.38, .31), (2.435, .42), (2.435, .94)], [(2.435, .42), (2.47, .31), (3.0, .31), (3.13, .56), (3.24, .72), (3.24, .97)]],
        handles=[(2.27, .855), (3.10, .88)], mirror=(1.60, .985),
        shield=[(-.56, .985), (.56, .985), (.47, 1.355), (-.47, 1.355)], back=[(-.52, 1.03), (.52, 1.03), (.43, 1.295), (-.43, 1.295)],
        lamp=[(-.02, .645), (.33, .60), (.36, .66), (.30, .735), (.05, .705)], tail=[(-.10, .80), (.22, .78), (.24, .92), (-.02, .945)],
        grille=[(-.38, .605), (.38, .605), (.42, .645), (-.42, .645)], intake=[(-.52, .30), (.52, .30), (.47, .46), (-.47, .46)], plate=(.52, .58)),
    'kombi': dict(
        length=4.63, wheels=(0.88, 3.57), r=0.322, arch=0.368,
        top=[(0, .50), (.02, .60), (.07, .69), (.18, .75), (.5, .82), (1.0, .905), (1.2, .955), (2.05, 1.365), (2.4, 1.44), (2.9, 1.465), (3.7, 1.445), (4.18, 1.395), (4.26, 1.365), (4.50, .99), (4.55, .92), (4.61, .72), (4.63, .56)],
        belt=[(0, .47), (.07, .63), (.18, .70), (.5, .775), (1.2, .875), (2, .915), (3.7, .965), (4.4, .955), (4.54, .85), (4.63, .52)],
        wide=[(0, .57), (.02, .67), (.07, .755), (.18, .82), (.45, .88), (.9, .905), (2, .91), (3.7, .908), (4.2, .88), (4.45, .83), (4.57, .76), (4.63, .64)],
        roof=[(0, .42), (.2, .63), (.6, .71), (1.2, .735), (2.05, .57), (2.7, .585), (3.9, .56), (4.26, .54), (4.50, .63), (4.63, .46)],
        sill=[(0, .28), (.06, .21), (.2, .185), (4.3, .20), (4.55, .26), (4.63, .33)],
        windows=[[(1.55, .945), (2.06, 1.27), (2.2, 1.32), (2.50, 1.362), (2.50, .955)], [(2.57, .958), (2.57, 1.365), (3.05, 1.372), (3.34, 1.352), (3.34, .982)],
                 [(3.40, .985), (3.40, 1.348), (3.9, 1.315), (4.08, 1.24), (4.17, 1.04), (4.14, 1.0)]],
        doors=[[(1.43, .83), (1.40, .55), (1.48, .32), (2.48, .30), (2.535, .42), (2.535, .93)], [(2.535, .42), (2.57, .30), (3.07, .30), (3.2, .56), (3.37, .72), (3.37, .96)]],
        handles=[(2.37, .845), (3.22, .865)], mirror=(1.69, .975), rails=(2.3, 4.1),
        shield=[(-.57, .975), (.57, .975), (.475, 1.345), (-.475, 1.345)], back=[(-.54, 1.02), (.54, 1.02), (.45, 1.325), (-.45, 1.325)],
        lamp=[(-.02, .64), (.36, .60), (.40, .65), (.32, .725), (.05, .695)], tail=[(-.12, .77), (.22, .76), (.22, .93), (-.03, .95)],
        grille=[(-.42, .56), (.42, .56), (.47, .655), (-.47, .655)], intake=[(-.55, .28), (.55, .28), (.5, .42), (-.5, .42)], plate=(.48, .62)),
    'klein': dict(
        length=3.60, wheels=(0.70, 3.06), r=0.288, arch=0.332,
        top=[(0, .52), (.02, .62), (.07, .71), (.16, .78), (.4, .86), (.72, .935), (.86, .985), (1.62, 1.41), (1.95, 1.485), (2.4, 1.50), (2.95, 1.475), (3.30, 1.42), (3.36, 1.39), (3.52, 1.0), (3.55, .9), (3.59, .72), (3.60, .56)],
        belt=[(0, .49), (.07, .65), (.16, .73), (.4, .81), (.86, .905), (1.7, .945), (3.0, .995), (3.44, .965), (3.54, .85), (3.60, .52)],
        wide=[(0, .54), (.02, .63), (.07, .70), (.16, .755), (.4, .805), (.8, .823), (1.8, .825), (2.9, .823), (3.3, .80), (3.48, .755), (3.56, .69), (3.60, .58)],
        roof=[(0, .40), (.2, .58), (.5, .65), (.86, .675), (1.62, .54), (2.2, .55), (3.1, .53), (3.36, .52), (3.52, .59), (3.60, .44)],
        sill=[(0, .30), (.06, .23), (.2, .205), (3.35, .22), (3.55, .27), (3.60, .33)],
        windows=[[(1.18, .975), (1.62, 1.29), (1.78, 1.355), (2.12, 1.395), (2.12, .985)], [(2.19, .99), (2.19, 1.398), (2.62, 1.395), (2.85, 1.345), (2.85, 1.02)]],
        doors=[[(1.08, .86), (1.05, .56), (1.12, .33), (2.10, .32), (2.155, .43), (2.155, .96)], [(2.155, .43), (2.19, .32), (2.63, .32), (2.75, .56), (2.88, .74), (2.88, .99)]],
        handles=[(2.0, .875), (2.74, .90)], mirror=(1.30, 1.005),
        shield=[(-.52, 1.005), (.52, 1.005), (.45, 1.39), (-.45, 1.39)], back=[(-.48, 1.04), (.48, 1.04), (.42, 1.345), (-.42, 1.345)],
        lamp=[(-.03, .64), (.24, .61), (.27, .68), (.21, .785), (.03, .77)], tail=[(-.06, .74), (.11, .73), (.11, 1.0), (-.02, 1.02)],
        grille=[(-.30, .60), (.30, .60), (.33, .635), (-.33, .635)], intake=[(-.45, .31), (.45, .31), (.41, .47), (-.41, .47)], plate=(.53, .60)),
    'suv': dict(
        length=4.49, wheels=(0.88, 3.54), r=0.350, arch=0.402, cladding=True,
        top=[(0, .60), (.02, .72), (.07, .82), (.18, .90), (.5, .975), (.95, 1.04), (1.14, 1.085), (1.90, 1.52), (2.25, 1.615), (2.75, 1.64), (3.5, 1.61), (4.02, 1.53), (4.1, 1.50), (4.34, 1.12), (4.40, 1.04), (4.47, .84), (4.49, .64)],
        belt=[(0, .56), (.07, .76), (.18, .84), (.5, .92), (1.14, 1.005), (2, 1.045), (3.6, 1.10), (4.25, 1.075), (4.39, .97), (4.49, .60)],
        wide=[(0, .60), (.02, .70), (.07, .785), (.18, .85), (.45, .905), (.9, .925), (2, .925), (3.5, .925), (4.05, .895), (4.3, .845), (4.43, .77), (4.49, .65)],
        roof=[(0, .44), (.2, .65), (.6, .73), (1.14, .755), (1.90, .59), (2.6, .60), (3.7, .575), (4.1, .555), (4.34, .64), (4.49, .47)],
        sill=[(0, .36), (.06, .28), (.2, .25), (4.15, .265), (4.4, .32), (4.49, .40)],
        windows=[[(1.48, 1.075), (1.96, 1.41), (2.12, 1.475), (2.44, 1.525), (2.44, 1.085)], [(2.51, 1.09), (2.51, 1.528), (3.0, 1.53), (3.28, 1.495), (3.28, 1.115)],
                 [(3.34, 1.12), (3.34, 1.485), (3.62, 1.42), (3.82, 1.25), (3.83, 1.15)]],
        doors=[[(1.36, .95), (1.33, .65), (1.42, .40), (2.42, .38), (2.475, .5), (2.475, 1.06)], [(2.475, .5), (2.51, .38), (3.04, .38), (3.17, .64), (3.31, .82), (3.31, 1.09)]],
        handles=[(2.31, .965), (3.16, .995)], mirror=(1.62, 1.105), rails=(2.15, 3.95),
        shield=[(-.59, 1.105), (.59, 1.105), (.50, 1.50), (-.50, 1.50)], back=[(-.55, 1.15), (.55, 1.15), (.46, 1.45), (-.46, 1.45)],
        lamp=[(-.03, .745), (.33, .72), (.37, .77), (.30, .855), (.04, .835)], tail=[(-.12, .92), (.24, .91), (.24, 1.03), (-.03, 1.055)],
        grille=[(-.40, .66), (.40, .66), (.45, .78), (-.45, .78)], intake=[(-.54, .37), (.54, .37), (.5, .52), (-.5, .52)], plate=(.59, .74)),
    'transporter': dict(
        length=4.90, wheels=(0.92, 3.92), r=0.335, arch=0.385,
        top=[(0, .60), (.02, .74), (.06, .87), (.15, .96), (.4, 1.06), (.62, 1.13), (.74, 1.20), (1.32, 1.74), (1.62, 1.90), (2.1, 1.955), (3, 1.97), (4.2, 1.955), (4.68, 1.93), (4.76, 1.88), (4.84, 1.2), (4.88, .9), (4.90, .62)],
        belt=[(0, .56), (.06, .80), (.15, .90), (.4, 1.0), (.74, 1.08), (1.4, 1.13), (4.5, 1.15), (4.78, 1.13), (4.86, .95), (4.90, .58)],
        wide=[(0, .66), (.02, .76), (.06, .835), (.15, .885), (.4, .925), (.9, .95), (2, .952), (4.3, .95), (4.65, .935), (4.80, .895), (4.87, .83), (4.90, .72)],
        roof=[(0, .5), (.15, .70), (.5, .79), (.74, .81), (1.32, .73), (1.7, .755), (2.4, .765), (4.4, .755), (4.76, .74), (4.86, .74), (4.90, .56)],
        sill=[(0, .32), (.06, .25), (.2, .22), (4.6, .24), (4.83, .28), (4.90, .36)],
        windows=[[(1.02, 1.17), (1.42, 1.60), (1.62, 1.72), (2.02, 1.745), (2.02, 1.17)]],
        doors=[[(.92 + .43, .62), (1.38, .36), (2.02, .34), (2.07, .45), (2.07, 1.80), (1.7, 1.79)], [(2.07, 1.80), (3.28, 1.81), (3.28, .34), (2.09, .34)]],
        handles=[(1.93, 1.02), (2.2, 1.03)], mirror=(1.28, 1.25), slide_rail=(3.3, 4.6, 1.14),
        shield=[(-.72, 1.225), (.72, 1.225), (.65, 1.715), (-.65, 1.715)], back=[(-.62, 1.2), (-.04, 1.2), (-.04, 1.66), (-.58, 1.66)],
        back2=[(.04, 1.2), (.62, 1.2), (.58, 1.66), (.04, 1.66)],
        lamp=[(-.02, .74), (.30, .72), (.33, .80), (.27, .93), (.04, .91)], tail=[(-.03, .74), (.08, .74), (.08, 1.14), (-.02, 1.14)],
        grille=[(-.44, .72), (.44, .72), (.48, .82), (-.48, .82)], intake=[(-.6, .33), (.6, .33), (.55, .50), (-.55, .50)], plate=(.56, .62)),
}


def reshaped(name, long=1.0, wide=1.0, high=lambda y: y, **changes):
    """Andere Karosserie aus einer vorhandenen: gestreckt, verbreitert, in der Höhe umgerechnet."""
    b = BODIES[name]
    side = lambda pts: [(l * long, high(y)) for l, y in pts]
    face = lambda pts: [(x * wide, high(y)) for x, y in pts]
    out = dict(b, length=b['length'] * long, wheels=tuple(w * long for w in b['wheels']),
               top=side(b['top']), belt=side(b['belt']), sill=side(b['sill']),
               wide=[(l * long, w * wide) for l, w in b['wide']], roof=[(l * long, w * wide) for l, w in b['roof']],
               windows=[side(w) for w in b['windows']], doors=[side(d) for d in b['doors']], handles=side(b['handles']), mirror=side([b['mirror']])[0],
               plate=tuple(high(y) for y in b['plate']))
    for key in ('shield', 'back', 'back2', 'lamp', 'tail', 'grille', 'intake'):
        if key in b:
            out[key] = face(b[key])
    if 'rails' in b:
        out['rails'] = tuple(l * long for l in b['rails'])
    if 'slide_rail' in b:
        a, e, y = b['slide_rail']
        out['slide_rail'] = (a * long, e * long, high(y))
    return {**out, **changes}


def above(y0, k):
    return lambda y: y if y < y0 else y0 + (y - y0) * k


BODIES['limousine'] = dict(
    {k: v for k, v in BODIES['kombi'].items() if k != 'rails'}, length=4.71, wheels=(0.88, 3.62),
    top=[(0, .50), (.02, .60), (.07, .69), (.18, .75), (.5, .82), (1.0, .905), (1.2, .955), (2.05, 1.36), (2.4, 1.425), (2.85, 1.44), (3.25, 1.405), (3.52, 1.335), (4.08, 1.04), (4.58, 1.0), (4.63, .93), (4.69, .72), (4.71, .56)],
    belt=[(0, .47), (.07, .63), (.18, .70), (.5, .775), (1.2, .875), (2, .915), (3.6, .955), (4.4, .945), (4.6, .86), (4.71, .52)],
    wide=[(0, .57), (.02, .67), (.07, .755), (.18, .82), (.45, .88), (.9, .905), (2, .91), (3.7, .908), (4.25, .88), (4.52, .83), (4.65, .76), (4.71, .64)],
    roof=[(0, .42), (.2, .63), (.6, .71), (1.2, .735), (2.05, .57), (2.7, .58), (3.3, .555), (3.52, .55), (4.08, .69), (4.55, .66), (4.71, .46)],
    sill=[(0, .28), (.06, .21), (.2, .185), (4.38, .20), (4.63, .26), (4.71, .33)],
    windows=[[(1.55, .945), (2.06, 1.265), (2.2, 1.31), (2.50, 1.342), (2.50, .955)], [(2.57, .958), (2.57, 1.344), (2.95, 1.335), (3.24, 1.27), (3.24, .975)],
             [(3.30, .98), (3.30, 1.245), (3.45, 1.18), (3.64, 1.03), (3.62, .99)]],
    back=[(-.55, 1.075), (.55, 1.075), (.45, 1.30), (-.45, 1.30)], tail=[(-.14, .76), (.22, .75), (.22, .90), (-.05, .915)], plate=(.48, .66))
BODIES['van'] = reshaped('kompakt', 1.04, 1.01, above(.9, 1.34), rails=(2.2, 3.85))
BODIES['alt'] = reshaped('kompakt', .925, .93, above(.0, .965), r=.288, arch=.325,
                         lamp=[(-.02, .585), (.27, .575), (.27, .695), (-.02, .69)], tail=[(-.02, .70), (.17, .70), (.17, .90), (-.02, .90)],
                         grille=[(-.36, .585), (.36, .585), (.36, .675), (-.36, .675)], intake=[(-.42, .33), (.42, .33), (.42, .40), (-.42, .40)])
BODIES['kasten'] = reshaped('transporter', .885, .93, above(.95, .84), r=.31, arch=.355)


def curve(table, l):
    """Monotone kubische Interpolation (Fritsch-Carlson)."""
    x, y = np.array(table, float).T
    h, d = np.diff(x), np.diff(y) / np.diff(x)
    m = np.zeros_like(y)
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(x) - 1):
        if d[i - 1] * d[i] > 0:
            a, b = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (a + b) / (a / d[i - 1] + b / d[i])
    l = np.clip(np.asarray(l, float), x[0], x[-1])
    i = np.clip(np.searchsorted(x, l, 'right') - 1, 0, len(h) - 1)
    t = (l - x[i]) / h[i]
    return ((1 + 2 * t) * (1 - t) ** 2 * y[i] + t * (1 - t) ** 2 * h[i] * m[i] + t * t * (3 - 2 * t) * y[i + 1] + t * t * (t - 1) * h[i] * m[i + 1])


def spline(points, n):
    """Zentripetale Catmull-Rom-Kurve, gleichmäßig auf die Abschnitte verteilt."""
    p = np.array(points, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(1, len(p) - 2):
        t = [0]
        for a, b in ((i - 1, i), (i, i + 1), (i + 1, i + 2)):
            t.append(t[-1] + max(np.linalg.norm(p[b] - p[a]) ** 0.5, 1e-4))
        for u in np.linspace(t[1], t[2], n, endpoint=False):
            a1 = (t[1] - u) / (t[1] - t[0]) * p[i - 1] + (u - t[0]) / (t[1] - t[0]) * p[i]
            a2 = (t[2] - u) / (t[2] - t[1]) * p[i] + (u - t[1]) / (t[2] - t[1]) * p[i + 1]
            a3 = (t[3] - u) / (t[3] - t[2]) * p[i + 1] + (u - t[2]) / (t[3] - t[2]) * p[i + 2]
            b1 = (t[2] - u) / (t[2] - t[0]) * a1 + (u - t[0]) / (t[2] - t[0]) * a2
            b2 = (t[3] - u) / (t[3] - t[1]) * a2 + (u - t[1]) / (t[3] - t[1]) * a3
            out.append((t[2] - u) / (t[2] - t[1]) * b1 + (u - t[1]) / (t[2] - t[1]) * b2)
    out.append(p[-2])
    return np.array(out)


class Skin:
    """Die Karosseriehaut als Dreiecksnetz, auf das sich Umrisse projizieren lassen."""

    def __init__(self, b, q):
        self.b = b
        L, half = b['length'], b['length'] / 2
        ls = set(np.round(np.concatenate([np.linspace(0, L, (58, 26, 14)[q]), [0, .01, .02, .04, .07, .11, .16, .22] if q < 2 else [0, .03, .12, .22],
                                          [L - v for v in ((0, .01, .02, .04, .07, .11, .16, .22) if q < 2 else (0, .03, .12, .22))]]), 4))
        k = (13, 6, 4)[q]
        for w in b['wheels']:
            ls = {v for v in ls if abs(v - w) > b['arch'] + 0.012}
            ls |= set(np.round(w + b['arch'] * np.cos(np.linspace(0, math.pi, k * 2 + 1)), 4)) | {w - b['arch'] - .012, w + b['arch'] + .012}
        ls = np.array(sorted(ls))
        rows = []
        for l in ls:
            W, R, belt, top, sill = (float(curve(b[n], l)) for n in ('wide', 'roof', 'belt', 'top', 'sill'))
            glass = max(top - belt, 0.012)
            f = min(1, glass / 0.30)  # 0 Haube, 1 Fahrgastraum
            pts = [(W - .055, sill), (W - .018, sill + .06), (W - .002, sill + (belt - sill) * .38), (W - .003, sill + (belt - sill) * .60), *(((W + .004, belt - .150), (W + .003, belt - .138), (W - .011, belt - .122)) if q < 2 else ()), (W - .016, belt - .045),
                   (W - .04 - .015 * f, belt + .004)]
            edge = top - glass * (.30 - .10 * f)
            pts += [(W - .055 + (R - W + .055) * .55, belt + (edge - belt) * (.55 + .02 * f)), (R + .012, edge), (R - .055, top - glass * (.13 - .085 * f)), (R * .5, top - glass * .03 * (1 - .6 * f)), (0, top)]
            s = spline(pts, (2, 1, 1)[q])
            for w in b['wheels']:
                if abs(l - w) <= b['arch'] + 1e-4:
                    lift = b['r'] + math.sqrt(max(0, b['arch'] ** 2 - (l - w) ** 2))
                    s[:, 1] = np.maximum(s[:, 1], np.minimum(lift, belt - .05))
            rows.append(np.column_stack([s[:, 0], s[:, 1], np.full(len(s), half - l)]))
        G = np.array(rows)
        n, k = G.shape[:2]
        P = G.reshape(-1, 3)
        I = []
        for i in range(n - 1):
            for j in range(k - 1):
                a, c = i * k + j, (i + 1) * k + j
                I += [[a, c, c + 1], [a, c + 1, a + 1]]
        for i in (0, n - 1):  # Front- und Heckfläche
            row = [i * k + j for j in range(k)]
            base = len(P)
            P = np.vstack([P, [[0, P[row[0]][1], P[row[0]][2]]]])
            for j in range(k - 1):
                t = [base, row[j], row[j + 1]]
                I.append(t if i == 0 else t[::-1])
        I = np.array(I)
        m = len(P)
        P = np.vstack([P, P * [-1, 1, 1]])
        I = np.vstack([I, I[:, ::-1] + m])
        # Mittelnaht zusammenlegen
        key = np.unique(P.round(4), axis=0, return_inverse=True)
        self.p, I = key[0], key[1].reshape(-1)[I]
        I = I[(I[:, 0] != I[:, 1]) & (I[:, 1] != I[:, 2]) & (I[:, 0] != I[:, 2])]
        area = np.cross(self.p[I[:, 1]] - self.p[I[:, 0]], self.p[I[:, 2]] - self.p[I[:, 0]])
        keep = np.linalg.norm(area, axis=1) > 1e-9
        self.i, area = I[keep], area[keep]
        self.n = np.zeros_like(self.p)
        for c in range(3):
            np.add.at(self.n, self.i[:, c], area)
        self.n /= np.maximum(np.linalg.norm(self.n, axis=1, keepdims=True), 1e-12)

    def cast(self, uv, right, view):
        """Trifft die Haut von außen entlang -view. uv: Punkte in der Bildebene (rechts, oben)."""
        right, view = np.array(right, float), np.array(view, float)
        up = np.cross(view, right)
        a, b, c = (np.column_stack([self.p[self.i[:, k]] @ right, self.p[self.i[:, k]] @ up]) for k in range(3))
        depth = self.p @ view
        den = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1])
        front = den > 1e-10
        idx = np.where(front)[0]
        a, b, c, den = a[idx], b[idx], c[idx], den[idx]
        P, N, ok = [], [], []
        for u, v in uv:
            wb = ((u - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (v - a[:, 1])) / den
            wc = ((b[:, 0] - a[:, 0]) * (v - a[:, 1]) - (u - a[:, 0]) * (b[:, 1] - a[:, 1])) / den
            wa = 1 - wb - wc
            hit = (wa > -1e-4) & (wb > -1e-4) & (wc > -1e-4)
            if not hit.any():
                P.append([0, 0, 0]), N.append([0, 1, 0]), ok.append(False)
                continue
            h = np.where(hit)[0]
            w = np.stack([wa[h], wb[h], wc[h]], 1)
            d = (w * depth[self.i[idx[h]]]).sum(1)
            j = np.argmax(d)
            t = self.i[idx[h[j]]]
            P.append(w[j] @ self.p[t])
            n = w[j] @ self.n[t]
            N.append(n / np.linalg.norm(n))
            ok.append(True)
        return np.array(P), np.array(N), np.array(ok)


    def cut(self, holes):
        """Die Haut ohne die Scheibenöffnungen. holes: [(konvexer Umriss, Ansicht)]. Gibt p, n, i zurück."""
        tris = [(self.p[t], self.n[t]) for t in self.i]
        for outline, view in holes:
            right, look = (np.array(v, float) for v in VIEWS[view])
            up = np.cross(look, right)
            o = np.array(outline, float)
            if (o[:, 0] * np.roll(o[:, 1], -1) - np.roll(o[:, 0], -1) * o[:, 1]).sum() < 0:
                o = o[::-1]
            lo, hi = o.min(0), o.max(0)
            out = []
            for P, N in tris:
                uv = np.column_stack([P @ right, P @ up])
                g = np.cross(P[1] - P[0], P[2] - P[0])
                if g @ look <= 0.12 * np.linalg.norm(g) or (uv.max(0) <= lo).any() or (uv.min(0) >= hi).any():
                    out.append((P, N))
                    continue
                poly = np.column_stack([uv, P, N])
                kept = []
                for a, b in zip(o, np.roll(o, -1, 0)):
                    e = b - a
                    d = e[0] * (poly[:, 1] - a[1]) - e[1] * (poly[:, 0] - a[0])
                    inside, outside = [], []
                    for i in range(len(poly)):
                        j = (i + 1) % len(poly)
                        (inside if d[i] >= 0 else outside).append(poly[i])
                        if (d[i] >= 0) != (d[j] >= 0):
                            x = poly[i] + (poly[j] - poly[i]) * d[i] / (d[i] - d[j])
                            inside.append(x), outside.append(x)
                    if len(outside) > 2:
                        kept.append(np.array(outside))
                    if len(inside) < 3:
                        poly = None
                        break
                    poly = np.array(inside)
                if poly is None:
                    out.append((P, N))
                    continue
                for piece in kept:
                    for k in range(1, len(piece) - 1):
                        t = piece[[0, k, k + 1]]
                        if np.linalg.norm(np.cross(t[1, 2:5] - t[0, 2:5], t[2, 2:5] - t[0, 2:5])) > 1e-8:
                            out.append((t[:, 2:5], t[:, 5:8]))
            tris = out
        both = np.round(np.concatenate([np.hstack(t) for t in tris]), 5)
        both, i = np.unique(both, axis=0, return_inverse=True)
        return both[:, :3], both[:, 3:], i.reshape(-1, 3)


VIEWS = {'links': ((0, 0, -1), (1, 0, 0)), 'rechts': ((0, 0, 1), (-1, 0, 0)), 'vorn': ((1, 0, 0), (0, 0, 1)), 'hinten': ((-1, 0, 0), (0, 0, -1)), 'oben': ((1, 0, 0), (0, 1, 0))}


def corner_view(front, side, yaw=48):
    a = math.radians(yaw)
    view = np.array([side * math.sin(a), 0, (1 if front else -1) * math.cos(a)])
    return np.cross([0, 1, 0], view), view


def patch(m, skin, outline, view, lift, step=0.075, part='car'):
    """Legt einen Umriss (Bildebene der Ansicht) auf die Haut, lift Meter darüber."""
    from mathutils.geometry import delaunay_2d_cdt
    right, look = VIEWS[view] if isinstance(view, str) else view
    step *= (1, 2.2, 4)[m.q]
    o = np.array(outline, float)
    if (o[:, 0] * np.roll(o[:, 1], -1) - np.roll(o[:, 0], -1) * o[:, 1]).sum() < 0:
        o = o[::-1]
    border = []
    for a, b in zip(o, np.roll(o, -1, 0)):
        n = max(1, math.ceil(np.linalg.norm(b - a) / step))
        border += [a + (b - a) * i / n for i in range(n)]
    border = np.array(border)
    lo, hi = border.min(0), border.max(0)
    inner = []
    for x in np.arange(lo[0] + step / 2, hi[0], step):
        for y in np.arange(lo[1] + step / 2, hi[1], step):
            e = np.roll(o, -1, 0) - o
            side = e[:, 0] * (y - o[:, 1]) - e[:, 1] * (x - o[:, 0])
            if (side / np.linalg.norm(e, axis=1)).min() > step * .35:
                inner.append((x, y))
    pts = [tuple(p) for p in border] + inner
    k = len(border)
    v, _, f, *_ = delaunay_2d_cdt(pts, [], [list(range(k))], 1, 1e-6)
    uv = np.array([tuple(p) for p in v])
    P, N, ok = skin.cast(uv, right, look)
    F = np.array([t for t in f if len(t) == 3 and ok[list(t)].all()])
    if len(F) == 0:
        return
    look = np.array(look, float)
    g = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    F = np.where((g @ look < 0)[:, None], F[:, ::-1], F)
    m.add(P + N * lift, N, uv, F, part)


def ribbon(m, skin, line, view, width=0.006, lift=0.002, closed=False):
    """Fuge oder Zierleiste entlang einer Linie."""
    if m.q > 1 or (m.q and width < GAP * .7):
        return
    right, look = VIEWS[view] if isinstance(view, str) else view
    p = np.array(line, float)
    if closed:
        p = np.vstack([p, p[:1]])
    pts = [p[0]]
    for a, b in zip(p, p[1:]):
        n = max(1, math.ceil(np.linalg.norm(b - a) / 0.05))
        pts += [a + (b - a) * i / n for i in range(1, n + 1)]
    pts = np.array(pts)
    if closed:
        t = np.roll(pts[:-1], -1, 0) - np.roll(pts[:-1], 1, 0)
        t = np.vstack([t, t[:1]])
    else:
        t = np.gradient(pts, axis=0)
    t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9)
    side = np.column_stack([-t[:, 1], t[:, 0]]) * width / 2
    k = len(pts)
    P, N, ok = skin.cast(np.vstack([pts + side, pts - side]), right, look)
    F = [f for i in range(k - 1) for f in ((i, i + 1, k + i + 1), (i, k + i + 1, k + i)) if ok[list(f)].all()]
    if not F:
        return
    F = np.array(F)
    g = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    F = np.where((g @ np.array(look, float) < 0)[:, None], F[:, ::-1], F)
    m.add(P + N * lift, N, np.zeros((2 * k, 2)), F, 'car')


def wheel(m, r, side, style):
    """Rad mit Mitte im Ursprung, Außenseite nach +x · side."""
    w, rim = 0.205, r * 0.69
    m.push(rot=(0, 0, -90 * side))
    m.mat('plain', '#17181a', 0.88)
    h = w / 2
    m.lathe([(rim, -h + .012), (rim + .02, -h), (r - .035, -h + .002), (r - .008, -h + .022), (r, -h + .045), (r, h - .045), (r - .008, h - .022), (r - .035, h - .002), (rim + .02, h), (rim, h - .012)], 30, crease=50)
    m.mat('plain', '#26282a', 0.6, 0.4).lathe([(rim, h - .012), (rim - .018, h - .02), (rim - .03, -.02), (0, -.03)], 22, crease=30)
    color = ('#b7bbbd', '#b7bbbd', '#4a4e51', '#a6a9a8')[style]
    m.mat('plain', color, 0.32, 0.75)
    m.lathe([(rim + .004, h - .008), (rim - .008, h - .006), (rim - .024, h - .03), (rim - .03, h - .05)][::-1], 30, crease=60)
    if style == 3:
        # Stahlfelge mit Radkappe
        m.mat('plain', color, 0.45, 0.35).lathe([(rim - .012, h - .04), (rim - .03, h - .022), (rim * .55, h - .012), (rim * .5, h - .018), (.03, h - .014), (0, h - .014)], (26, 16, 10)[m.q], crease=25)
        m.mat('plain', '#1b1c1d', 0.8)
        for i in range(10 if m.q == 0 else 0):
            a = i * math.tau / 10
            m.box((.045, .006, .02), (rim * .76 * math.sin(a), h - .0155, rim * .76 * math.cos(a)), (0, math.degrees(a), 0), bevel=0)
    elif m.q < 2:
        n = (5, 7, 5)[style]
        for i in range(n):
            m.push(rot=(0, i * 360 / n, 0))
            if style == 0:
                for s in (-1, 1):
                    m.box((.026, .022, rim - .05), (s * .024 + s * .012, h - .038, (rim - .03) / 2 + .02), (-3, s * 5, 0), bevel=.006)
            else:
                m.box((.05 if style == 1 else .062, .022, rim - .05), (0, h - .036, (rim - .03) / 2 + .02), (-3, 0, 0), bevel=.007)
            m.pop()
        m.lathe([(.075, h - .05), (.07, h - .024), (.032, h - .018), (.028, h - .012), (0, h - .011)], 18)
    else:
        m.lathe([(rim - .03, h - .045), (0, h - .02)], 12)
    m.pop()


def grow(outline, by):
    """Umriss um by Meter nach außen versetzt."""
    p = np.array(outline, float)
    c = p.mean(0)
    return [tuple(q + (q - c) / np.linalg.norm(q - c) * by) for q in p]


def cabin(m, b, body, kind):
    """Innenraum: dunkle Innenseite der Haut, Armaturenbrett, Lenkrad, Sitze."""
    P, N, I = body
    half = b['length'] / 2
    floor = float(curve(b['sill'], 2)) + .1
    cowl, belt = b['top'][6][0], float(curve(b['belt'], 2))
    end = b['length'] - .12
    l = half - P[I][:, :, 2]
    within = (l.min(1) > cowl - .05) & (l.max(1) < end) & (P[I][:, :, 1].min(1) > belt - .28)
    m.mat('plain', '#3c3b39', 0.95)
    m.add(P - N * .006, -N, P[:, [2, 1]], I[within][:, ::-1])
    W = float(curve(b['wide'], 2))
    m.mat('plain', '#151515', 0.95).box((W * 2 - .16, .02, end - cowl - .2), (0, belt - .27, half - (cowl + end) / 2), bevel=0)
    dash = half - cowl - .42
    m.mat('plain', '#1d1d1e', 0.8).box((W * 2 - .22, .2, .42), (0, belt - .06, dash), (8, 0, 0), bevel=.05)
    seat = belt - .27
    front = half - b['doors'][0][2][0] - .82
    rows = [(front, (-.37, .37))]
    if kind != 'transporter':
        rows.append((front - .86, (-.42, 0, .42)))
    for z, seats in rows:
        for x in seats:
            m.mat('plain', '#2b2b2c', 0.95)
            m.box((.46 if len(seats) == 2 else .42, .5, .13), (x, seat + .28, z), (-14, 0, 0), bevel=.045)
            m.box((.25, .16, .09), (x, seat + .60, z - .09), (-10, 0, 0), bevel=.035)
            if len(seats) == 2:
                m.box((.46, .12, .48), (x, seat + .04, z + .24), bevel=.04)
    # Lenkrad links
    m.push((.37, belt + .05, dash - .27), (62, 0, 0))
    m.mat('plain', '#101011', 0.6)
    n = (18, 9)[m.q]
    m.tube([[.18 * math.cos(a), 0, .18 * math.sin(a)] for a in (i * math.tau / n for i in range(n))], .014, (7, 4)[m.q], closed=True)
    m.box((.34, .03, .05), (0, 0, 0), bevel=.01)
    m.pop()


def car(kind, style=0, mono_roof=False):
    b = BODIES[kind]

    def build(m):
        L, half = b['length'], b['length'] / 2
        skin = Skin(b, m.q)
        m.mat('plain', '#bcbcbc', 0.36, 0.0, tint=1.0)
        # Nah sind die Scheiben echte Öffnungen mit Glas und Innenraum, fern dunkle Flächen auf der Haut.
        real = m.q < 2
        holes = [([((l - half) * s, y) for l, y in w], view) for view, s in (('links', 1), ('rechts', -1)) for w in b['windows']]
        holes += [(b[name], view) for name, view in (('shield', 'vorn'), ('back', 'hinten'), ('back2', 'hinten')) if name in b]
        body = skin.cut(holes) if real else (skin.p, skin.n, skin.i)
        m.add(body[0], body[1], body[0][:, [2, 1]], body[2], 'car')
        if real:
            cabin(m, b, body, kind)

        def glass(outline, view, lift, rear=False):
            if not real:
                m.mat('plain', GLASS, 0.05)
                patch(m, skin, outline, view, lift)
                return
            m.mat('plain', '#0a0f10', 0.04, 0, .78 if rear else .5)
            patch(m, skin, outline, view, .001, .1, 'veil')

        def both(fn):
            """l,y von links gesehen; rechts spiegelbildlich."""
            for view, s in (('links', 1), ('rechts', -1)):
                fn(view, lambda pts: [((l - half) * s, y) for l, y in pts], s)

        # Scheiben mit Gummirand
        def windows(view, at, s):
            # schwarze Säulen: gemeinsames Band hinter allen Scheiben
            if not real:
                band = [b['windows'][0][0]] + [w[-1] for w in b['windows'][:1]]
                for w in b['windows'][1:]:
                    band += [w[0], w[-1]]
                for w in reversed(b['windows']):
                    band += list(reversed(w[1:-1]))
                m.mat('plain', RUBBER, 0.3)
                patch(m, skin, at(band), view, .0025)
            for k, w in enumerate(b['windows']):
                if not real:
                    m.mat('plain', RUBBER, 0.5)
                    c = np.mean(w, 0)
                    big = [tuple(c + (np.array(p) - c) * (1 + .022 / np.linalg.norm(np.array(p) - c))) for p in w]
                    patch(m, skin, at(big), view, .0035)
                glass(at(w), view, .0055, k > 0)
                if real:
                    m.mat('plain', '#060707', 1.0)
                    ribbon(m, skin, at(grow(w, .007)), view, .030, .004, closed=True)
            if real:
                # B-Säule schwarz zwischen den Scheiben
                for v, w in zip(b['windows'], b['windows'][1:]):
                    m.mat('plain', RUBBER, 0.3)
                    patch(m, skin, at([v[-1], w[0], w[1], v[-2]]), view, .0022)
            m.mat('plain', '#060707', 0.9)
            for d in b['doors']:
                ribbon(m, skin, at(d), view, GAP)
            # Stoßfänger: Fuge vom Radlauf zur Leuchte
            f, r = b['wheels']
            y = float(curve(b['belt'], .3)) - .19
            ribbon(m, skin, at([(f - b['arch'] * .97, b['r'] + .13), (f - b['arch'] - .05, y - .04), (.24, y)]), view, GAP * .8)
            y = float(curve(b['belt'], L - .25)) - .26
            ribbon(m, skin, at([(r + b['arch'] * .97, b['r'] + .13), (r + b['arch'] + .05, y - .02), (L - .2, y)]), view, GAP * .8)
            top = [(l, float(curve(b['top'], l)) - .055) for l in np.linspace(b['windows'][0][1][0], b['length'] - .75, 12)]
            ribbon(m, skin, at(top), view, .008)
            if 'slide_rail' in b:
                a, e, y = b['slide_rail']
                ribbon(m, skin, at([(a, y), (e, y)]), view, .018, .002)
            # Tankklappe
            if s < 0:
                l0, y0 = b['wheels'][1] + .12, float(curve(b['belt'], b['wheels'][1])) - .10
                ribbon(m, skin, at([(l0 + .075 * math.cos(a), y0 + .075 * math.sin(a)) for a in np.linspace(0, math.tau, 17)[:-1]]), view, .004, closed=True)
            # Schweller oder Kunststoffplanken
            m.mat('plain', '#1d1f20', 0.65)
            f, r = b['wheels']
            sill = float(curve(b['sill'], 2))
            deep = .15 if b.get('cladding') else .045
            patch(m, skin, at([(f + b['arch'] + .02, sill + .012), (r - b['arch'] - .02, sill + .012), (r - b['arch'] - .02, sill + deep), (f + b['arch'] + .02, sill + deep)]), view, .004)
            for w in b['wheels']:
                a = np.linspace(.16, math.pi - .16, 24)
                k = b['arch'] + (.034 if b.get('cladding') else .010)
                ribbon(m, skin, at([(w + k * math.cos(t), b['r'] + k * math.sin(t)) for t in a]), view, .06 if b.get('cladding') else .012, .004)
        both(windows)

        for name, view in (('shield', 'vorn'), ('back', 'hinten'), ('back2', 'hinten')):
            if name in b:
                w = np.array(b[name])
                c = w.mean(0)
                m.mat('plain', RUBBER, 0.35)
                if real:
                    m.mat('plain', '#060707', 1.0)
                    ribbon(m, skin, grow(w, .012), view, .034, .003, closed=True)
                else:
                    patch(m, skin, c + (w - c) * 1.035, view, .005)
                glass(w, view, .0085, name != 'shield')

        # Front und Heck
        m.mat('plain', '#121314', 0.6)
        patch(m, skin, b['intake'], 'vorn', .006), patch(m, skin, b['grille'], 'vorn', .006)
        if m.q == 0:
            y0, y1 = b['grille'][0][1], b['grille'][2][1]
            m.mat('plain', '#3a3e40', 0.4, 0.5)
            for i in range(1, 3 if y1 - y0 < .07 else 4):
                y = y0 + (y1 - y0) * i / (3 if y1 - y0 < .07 else 4)
                ribbon(m, skin, [(b['grille'][0][0] + .02, y), (b['grille'][1][0] - .02, y)], 'vorn', .008, .012)
            for i in range(1, 4):
                y = b['intake'][0][1] + (b['intake'][2][1] - b['intake'][0][1]) * i / 4
                ribbon(m, skin, [(-.46, y), (.46, y)], 'vorn', .009, .012)
        front, rear = half, -half
        for y, z, s in ((b['plate'][0], front, 1), (b['plate'][1], rear, -1)):
            P, _, ok = skin.cast([(0, y)], *VIEWS['vorn' if s > 0 else 'hinten'])
            z = P[0][2] if ok[0] else z
            m.mat('plain', '#e9e9e4', 0.35).box((.52, .11, .008), (0, y, z + s * .010), bevel=.002)
            m.mat('plain', '#20408a', 0.4).box((.042, .108, .009), (.238 * s, y, z + s * .0102), bevel=0)
            m.mat('plain', '#1a1b1c', 0.6).box((.535, .125, .008), (0, y, z + s * .005), bevel=.002)
        for s in (-1, 1):
            view = corner_view(True, s)
            # Leuchten: x läuft im Umriss von der Mitte nach außen
            offset = skin_offset(skin, view, b, True)
            lamp = [(s * -x + s * offset, y) for x, y in b['lamp']]
            m.mat('plain', '#14181b', 0.06)
            patch(m, skin, lamp, view, .006, .03)
            c = np.mean(lamp, 0)
            m.mat('plain', '#8d979d', 0.12, 0.6)
            patch(m, skin, [tuple(c + (np.array(p) - c) * [.86, .62]) for p in lamp], view, .0085, .03)
            m.mat('plain', '#20272b', 0.05)
            patch(m, skin, [tuple(c + (np.array(p) - c) * [.80, .46]) for p in lamp], view, .0105, .03)
            # Tagfahrlicht als Lichtkante unten, zwei kleine Linsen
            m.mat('plain', '#f4f6f4', 0.1)
            lo = sorted(lamp, key=lambda p: p[1])[:2]
            e0, e1 = (c + (np.array(p) - c) * [.84, .74] for p in lo)
            ribbon(m, skin, [tuple(e0), tuple(e1)], view, .011, .0125)
            for t in (-.32, .22):
                q = c + np.array([t * (max(p[0] for p in lamp) - min(p[0] for p in lamp)) * .8, .006])
                m.mat('plain', '#b9c3c8', 0.05, 0.5)
                patch(m, skin, [(q[0] + .026 * math.cos(a), q[1] + .021 * math.sin(a)) for a in np.linspace(0, math.tau, 13)[:-1]], view, .0125, .03)
            view = corner_view(False, s)
            offset = skin_offset(skin, view, b, False)
            tail = [(s * x - s * offset, y) for x, y in b['tail']]
            m.mat('plain', '#7d0d0b', 0.12)
            patch(m, skin, tail, view, .006, .035)
            c = np.mean(tail, 0)
            m.mat('plain', '#c41b14', 0.1)
            patch(m, skin, [tuple(c + (np.array(p) - c) * [.8, .42] + [0, .018]) for p in tail], view, .009, .035)
            m.mat('plain', '#cfc6bd', 0.12)
            patch(m, skin, [tuple(c + (np.array(p) - c) * [.55, .2] - [0, (max(q[1] for q in tail) - min(q[1] for q in tail)) * .26]) for p in tail], view, .009, .035)
        m.mat('plain', '#060707', 0.9)
        lb = max(p[0] for p in b['back'] + b.get('back2', []))
        y0 = b['plate'][1] - .13
        ribbon(m, skin, [(-lb - .12, b['back'][0][1] - .12), (-lb - .09, y0), (lb + .09, y0), (lb + .12, b['back'][0][1] - .12)], 'hinten', GAP)
        ribbon(m, skin, [(-.60, curve(b['top'], .16) - .045), (.60, curve(b['top'], .16) - .045)], 'vorn', GAP)
        if 'back2' in b:
            ribbon(m, skin, [(0, .45), (0, 1.86)], 'hinten', .008)
        # Motorhaube
        cowl = half - b['top'][6][0]
        for s in (-1, 1):
            ribbon(m, skin, [(s * .69, -(cowl - .02)), (s * .67, -(half - .55)), (s * .60, -(half - .24))], 'oben', GAP)

        # Griffe, Spiegel, Wischer, Antenne
        if m.q < 2:
            for s in (-1, 1):
                view = 'links' if s > 0 else 'rechts'
                for l, y in b['handles']:
                    P, N, ok = skin.cast([((l - half) * s, y)], *VIEWS[view])
                    if ok[0]:
                        m.mat('plain', '#bcbcbc', 0.34, 0.0, tint=1.0).box((.022, .024, .17), (P[0][0] + s * .017, y, half - l), bevel=.009)
                        m.mat('plain', '#17191a', 0.6).box((.006, .05, .10), (P[0][0] + s * .003, y - .004, half - l), bevel=.002)
                l, y = b['mirror']
                P, N, ok = skin.cast([((l - half) * s, y)], *VIEWS[view])
                x = P[0][0] if ok[0] else s * .8
                m.mat('plain', '#17191a', 0.55).box((.10, .03, .05), (x + s * .04, y - .035, half - l), (0, 0, s * 12), bevel=.008)
                big = 1.35 if kind in ('transporter', 'kasten') else 1
                m.push((x + s * .15, y + .03 * big, half - l + .01), (0, s * -12, 0))
                m.mat('plain', '#bcbcbc', 0.36, 0.0, tint=1.0 if kind not in ('transporter', 'kasten') else 0)
                if kind in ('transporter', 'kasten'):
                    m.mat('plain', '#1f2224', 0.6)
                m.box((.19, .125 * big, .085), bevel=.036)
                m.mat('plain', '#aeb9bf', 0.03, 1.0).box((.155, .095 * big, .004), (0, 0, -.0445), bevel=.001)
                m.pop()
        if m.q == 0:
            zc = cowl - .035
            yc = float(curve(b['top'], half - zc)) + .008
            m.mat('plain', '#141516', 0.6)
            for x0, x1 in ((.50, -.08), (-.02, -.55)):
                P, _, ok = skin.cast([(x0, -zc), (x1, -(zc - .06))], *VIEWS['oben'])
                if ok.all():
                    m.tube([P[0] + [0, .012, 0], (P[0] + P[1]) / 2 + [0, .02, 0], P[1] + [0, .012, 0]], .006, 4)
            za = -half + (L - curve_x(b['top'], 'max')) - .1
            P, _, ok = skin.cast([(0, half * .52)], *VIEWS['oben'])
            if ok[0]:
                m.box((.045, .05, .12), P[0] + [0, .018, 0], (-14, 0, 0), bevel=.018)
        if 'rails' in b and m.q < 2:
            m.mat('plain', '#2a2d2f', 0.4, 0.4)
            a, e = b['rails']
            for s in (-1, 1):
                ls = np.linspace(a, e, 9)
                P, _, ok = skin.cast([(s * .515, -(half - l)) for l in ls], *VIEWS['oben'])
                P[1:-1, 1] += .035
                m.tube(P, .013, 7)
        # Unterboden, Radhäuser, Räder
        m.mat('plain', '#101112', 0.95)
        sill = float(curve(b['sill'], 2))
        W = float(curve(b['wide'], 2))
        f, r = b['wheels']
        m.box((W * 2 - .5, .10, L - .5), (0, sill + .06, 0), bevel=0)
        m.box((W * 2 - .12, .08, r - f - 2 * b['arch'] - .02), (0, sill + .05, half - (f + r) / 2), bevel=0)
        for l in b['wheels']:
            for s in (-1, 1):
                k = (16, 9, 5)[m.q]
                a = np.linspace(-.25, math.pi + .25, k)
                x0, x1 = s * (W - .42), s * (W - .012)
                R = b['arch'] - .002
                P = [[x, b['r'] + R * math.sin(t), half - l + R * math.cos(t)] for t in a for x in (x0, x1)]
                N = [[0, -math.sin(t), -math.cos(t)] for t in a for _ in (0, 1)]
                I = []
                for i in range(k - 1):
                    q = [2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2]
                    n = np.cross(np.subtract(P[q[1]], P[q[0]]), np.subtract(P[q[3]], P[q[0]]))
                    I += [q[0], q[1], q[2], q[0], q[2], q[3]] if n @ np.array(N[q[0]]) > 0 else [q[0], q[2], q[1], q[0], q[3], q[2]]
                m.add(P, N, np.zeros((len(P), 2)), I)
                m.push((s * (W - .125), b['r'], half - l))
                wheel(m, b['r'], s, style)
                m.pop()
        m.mat('metal', '#8d9294', 0.35, 0.9).cyl(.026, .14, (.42, sill + .04, -half + .10), (-90, 0, 0), 12)

        # Kollision: Wanne, Haube, Dach
        top = float(max(y for _, y in b['top']))
        cw, sh = b['top'][6][0], b['top'][7][0]
        belt = float(curve(b['belt'], 2))
        tail = b['back'][0][1]
        m.solid((0, (sill + belt) / 2, 0), (W * 2, belt - sill, L - .1))
        hood = float(curve(b['top'], cw * .55))
        m.solid((0, hood - .1, half - cw / 2 - .06), (W * 1.7, .2, cw - .1))
        rear_l = b['top'][-6][0]
        m.solid((0, (belt + top) / 2, half - (sh + rear_l) / 2), (W * 1.5, top - belt, rear_l - sh - .05))
        run, rise = sh - cw, float(curve(b['top'], sh)) - belt
        m.solid((0, belt + rise * .28, half - (cw + sh) / 2 - run * .1), (W * 1.5, rise * .6, run * .75))
        for l in b['wheels']:
            for s in (-1, 1):
                m.solid((s * (W - .125), b['r'], half - l), (.21, b['r'] * 1.9, b['r'] * 1.5))
    return build


def curve_x(table, _):
    return max(table, key=lambda t: t[1])[0]


def skin_offset(skin, view, b, front):
    """Lage der Fahrzeugecke in der schrägen Ansicht: Punkt der Haut mit größter Tiefe auf Leuchtenhöhe."""
    right, look = np.array(view[0]), np.array(view[1])
    y = np.mean([p[1] for p in b['lamp' if front else 'tail']])
    near = skin.p[np.abs(skin.p[:, 1] - y) < .06]
    corner = near[np.argmax(near @ look)]
    return abs(corner @ right) * np.sign(corner @ right) * (1 if (view[1][0] > 0) else -1) * (-1 if not front else 1)


MODELS = {'auto-kompakt': car('kompakt', 0), 'auto-kombi': car('kombi', 1), 'auto-klein': car('klein', 1), 'auto-suv': car('suv', 2), 'auto-transporter': car('transporter', 0),
          'auto-limousine': car('limousine', 1), 'auto-van': car('van', 0), 'auto-alt': car('alt', 3), 'auto-kasten': car('kasten', 3)}
