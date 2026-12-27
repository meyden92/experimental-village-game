"""Stadel im Öxler Hof: Tenne mit Wagen, Lagerraum mit Geräten, darüber der offene Heuboden unter dem Ziegeldach.

Nach zwei Innenfotos von Calistemon (CC BY-SA 4.0, nur angesehen). Die Maße folgen dem Außenbau. Ergänzt sind die Stiege
zum Heuboden, die Bretterwand über dem Stall und die Lage der kleinen Geräte.
Achsen und Lage wie in oexler_hof.py: x nach Norden, z zum Hof. Das Tor steht offen.
"""
import numpy as np
from shapely import contains_properly, box as kasten
from shapely.geometry import Polygon, box as rect

from bau import Model, polygons, srgb, triangulate, unit
from innen import flaeche, rauschen, tuerblatt
from bauten.oexler_hof import FALL, FIRST, H, HINTERTOR, ORT as HOF, T, TOR, TRAUFE, UE, fall

IDS = []
NUR_NAH = True
ORT = HOF
X0, X1, V, Z = -14.36, -3.86, -0.4, -8.05            # Giebelwand, Stallwand, Hofseite, Westseite
INNEN = [[X0, X1, Z, V, 0.0, 6.9]]
B = 0.09                                             # Lehmboden
ZM = -T / 2
KIPP = (FIRST - TRAUFE) / (T / 2 + UE)               # Dachneigung
CO, SI = np.cos(np.arctan(KIPP)), np.sin(np.arctan(KIPP))
BODEN = 2.82                                         # Heuboden
KANTE = -8.0                                         # Rand des Heubodens zur Tenne
STIEGE = (-13.3, -10.3, -1.35)
GRAU, ALT, HELL, EISEN = '#86776a', '#6a5b4d', '#a8957c', '#55483f'


def unterm_dach(x, z):
    """Höhe der Ziegelunterseite"""
    return TRAUFE - fall(x) + KIPP * (UE + ZM + abs(z - ZM) * 0 + (T / 2 - abs(z - ZM))) - KIPP * ZM - 0.53


def balken(m: Model, a, b, w=0.18, h=None, farbe=GRAU, bevel=0.018, saat=0, mat='holz'):
    """Kantholz von a nach b, Breite w quer, Höhe h"""
    if m.lod == 2:
        return
    a, b, h = np.array(a, float), np.array(b, float), h or w
    x = unit(b - a)
    oben = np.array((0, 1.0, 0)) if abs(x[1]) < 0.9 else np.array((1.0, 0, 0))
    z = unit(np.cross(x, oben))
    y = np.cross(z, x)
    # Länge nach y: So läuft die Maserung am Holz entlang
    with m.at(tuple(a), axes=(tuple(-y), tuple(x), tuple(z))):
        ton = 0.9 + 0.2 * np.random.default_rng(abs(hash((round(a[0], 2), round(b[2], 2), saat))) % 2**31).random()
        m.box(mat, (-h / 2, 0, -w / 2), (h / 2, np.linalg.norm(b - a), w / 2), srgb(farbe) * ton, bevel=bevel)


def stange(m: Model, a, b, r=0.07, farbe=ALT, kopf='#c9ad84'):
    """Rundholz mit hellem Schnitt an beiden Enden"""
    m.tube('holz', [a, tuple((np.array(a) * 0.5 + np.array(b) * 0.5) + (0, 0.012, 0)), b], r, farbe, 9)
    if m.full:
        a, b = np.array(a, float), np.array(b, float)
        x = unit(b - a)
        s = unit(np.cross(x, (0, 1, 0)))
        o = np.cross(s, x)
        q = np.linspace(0, 2 * np.pi, 10)
        for c, n in ((b + x * 0.004, x), (a - x * 0.004, -x)):
            ring = np.array([c + (s * np.cos(t) + o * np.sin(t)) * r * 0.96 for t in (q if n @ x > 0 else -q)])
            P = np.array([p for i in range(9) for p in (c, ring[i], ring[i + 1])])
            if np.cross(P[1] - P[0], P[2] - P[0]) @ n < 0:
                P = P.reshape(-1, 3, 3)[:, ::-1].reshape(-1, 3)
            m.tris('holz', P, n, P[:, [2, 1]], srgb(kopf))


def mauer(m: Model, form, saat, dunkel=1.0):
    """Ziegelmauerwerk, dünn gekalkt und halb wieder abgewittert"""
    if not m.visible:
        m.plate('putzglatt', form, 0, 0, '#c4a895', sides=False)
        return
    L, hoch = form.bounds[2], form.bounds[3]
    licht = lambda P: dunkel * (0.8 + 0.2 * np.clip(P[:, 1] / 1.2, 0, 1))
    flaeche(m, 'putzglatt', form, 0, '#a99d90' if m.full else '#bfa595', saat, wolken=0.12, licht=licht)
    if not m.full:
        return
    g = np.random.default_rng(saat)
    b, h, f = 0.25, 0.076, 0.012
    toene = np.array([srgb(c) for c in ('#b39384', '#bda294', '#c8b3a6', '#d2c5ba', '#dad2c8', '#a68475')])
    kalk = rauschen(saat + 3)
    ganz, F = [], []
    for j in range(int(hoch / h) + 1):
        for i in range(-1, int(L / b) + 1):
            x, y = (i + 0.5 * (j % 2)) * b + g.normal(0, 0.003), j * h
            k = (x + f / 2, y + f / 2, x + b - f / 2, y + h - f / 2 + g.normal(0, 0.001))
            w = np.clip(0.5 + 0.55 * kalk(np.array([[x, y]]))[0] + g.normal(0, 0.22), 0, 1)
            c = toene[g.integers(6)] * g.uniform(0.86, 1.08) * (1 - 0.55 * w) + srgb('#ddd6cb') * 0.55 * w
            c = c * licht(np.array([[x, y]]))[0]
            stein = kasten(*k)
            if contains_properly(form, stein):
                ganz.append(k)
                F.append(c)
                continue
            for q in polygons(stein.intersection(form)):
                if q.area > 2e-4:
                    m.plate('putzglatt', q, 0.004, 0.004, c, sides=False)
    K, F = np.array(ganz), np.array(F)
    P = np.stack([K[:, [0, 1]], K[:, [2, 1]], K[:, [2, 3]], K[:, [0, 1]], K[:, [2, 3]], K[:, [0, 3]]], 1)
    e = g.uniform(0.92, 1.06, (len(K), 6, 1))
    m.tris('putzglatt', np.concatenate([P, np.full((len(K), 6, 1), 0.004)], -1).reshape(-1, 3), (0, 0, 1), P.reshape(-1, 2), (F[:, None] * e).reshape(-1, 3))


def halme(m: Model, mitte, streu, zahl, saat, flach=0.25, lang=(0.12, 0.34), hang=0.0):
    """Stroh: schmale Streifen, von beiden Seiten sichtbar"""
    if not m.full:
        return
    g = np.random.default_rng(saat)
    c = np.array(mitte) + g.normal(0, 1, (zahl, 3)) * np.array(streu)
    c[:, 1] = np.maximum(c[:, 1], mitte[1] - (hang * g.random(zahl) if hang else 0))
    w = g.uniform(0, 2 * np.pi, zahl)
    r = np.c_[np.cos(w), g.normal(0, flach, zahl) - (hang and 1.6), np.sin(w)]
    r /= np.linalg.norm(r, axis=1)[:, None]
    q = np.cross(r, g.normal(0, 1, (zahl, 3)))
    q /= np.linalg.norm(q, axis=1)[:, None]
    l, b = g.uniform(*lang, (zahl, 1)) / 2, g.uniform(0.0012, 0.0024, (zahl, 1))
    A, D, E, G = c - r * l - q * b, c + r * l - q * b, c + r * l + q * b, c - r * l + q * b
    P = np.stack([A, D, E, A, E, G, E, D, A, G, E, A], 1).reshape(-1, 3)
    f = np.array([srgb(k) for k in ('#cbb06a', '#b89a55', '#d9c383', '#a58a4d')])[g.integers(4, size=zahl)] * g.uniform(0.75, 1.15, (zahl, 1))
    m.tris('stoff', P, (0, 1, 0), P[:, [0, 2]], np.repeat(f, 12, 0))


def waende(m: Model):
    oben = lambda x: unterm_dach(x, V) + 0.03
    with m.facing((X1, V), (X0, V)) as L:                         # Hofseite
        form = Polygon([(0, 0), (L, 0), (L, oben(X0)), (0, oben(X1))]).difference(rect(X1 - TOR[1], -1, X1 - TOR[0], 2.93))
        mauer(m, form, 201)
        if m.visible:
            m.rim('putzglatt', rect(X1 - TOR[1], B, X1 - TOR[0], 2.93), -0.4, 0, '#c9b7a8', inward=True, skip_bottom=B)
    a, e = HINTERTOR
    with m.facing((X0, Z), (X1, Z)) as L:                         # Westseite
        loch = rect(a - X0, -1, e - X0, 2.75)
        form = Polygon([(0, 0), (L, 0), (L, oben(X1)), (0, oben(X0))])
        mauer(m, form if m.lod == 2 else form.difference(loch), 202)
        if m.visible:
            m.rim('putzglatt', rect(a - X0, B, e - X0, 2.75), -0.4, 0, '#c9b7a8', inward=True, skip_bottom=B)
    with m.facing((X0, V), (X0, Z)) as L:                         # Südgiebel
        mauer(m, Polygon([(0, 0), (L, 0), (L, oben(X0)), (V - ZM, unterm_dach(X0, ZM) + 0.03), (0, oben(X0))]), 203)
    with m.facing((X1, Z), (X1, V)) as L:                         # Stall, darüber Bretter
        mauer(m, rect(0, 0, L, 2.95), 204)
        giebel = Polygon([(0, 2.95), (L, 2.95), (L, oben(X1)), (V - ZM, unterm_dach(X1, ZM) + 0.03), (0, oben(X1))])
        if m.lod == 2:
            m.plate('holz', giebel, 0, 0, ALT, sides=False)
        else:
            m.plate('holz', giebel, -0.02, -0.02, '#1d1814', sides=False)
            g = np.random.default_rng(205)
            x = 0.0
            while m.full and x < L:
                b = g.uniform(0.16, 0.26)
                for q in polygons(rect(x, 0, x + b - 0.012, 9).intersection(giebel)):
                    m.plate('holz', q, -0.018, 0.0, srgb(ALT) * g.uniform(0.75, 1.15))
                x += b
    # gemauerte Pfeiler unter dem Rand des Heubodens
    for z0, z1, s in ((V - 0.55, V, 206), (Z, Z + 0.62, 207)):
        if m.lod == 2:
            m.box('putzglatt', (KANTE - 0.24, 0, z0), (KANTE + 0.24, 2.4, z1), '#c4a895', skip='y-')
            continue
        for p, q in (((KANTE - 0.24, z1), (KANTE + 0.24, z1)), ((KANTE + 0.24, z1), (KANTE + 0.24, z0)), ((KANTE + 0.24, z0), (KANTE - 0.24, z0)), ((KANTE - 0.24, z0), (KANTE - 0.24, z1))):
            with m.facing(p, q) as L:
                mauer(m, rect(0, 0, L, 2.4), s)
                s += 10
        m.quad('putzglatt', (KANTE - 0.24, 2.4, z1), (KANTE + 0.24, 2.4, z1), (KANTE + 0.24, 2.4, z0), (KANTE - 0.24, 2.4, z0), '#b9aa9b')
    # Lehmboden mit Staub
    with m.at((X0, B, V), axes=((1, 0, 0), (0, 0, -1), (0, 1, 0))):
        flaeche(m, 'putzglatt', rect(0, 0, X1 - X0, V - Z), 0, '#d3c3ab', 208, zelle=0.2, wolken=0.2)
    for (x0, x1), z0, z1 in ((TOR, V, 0.04), (HINTERTOR, Z - 0.42, Z)):
        m.box('putzglatt', (x0, -0.1, z0), (x1, B, z1), '#c4b59f', skip='y-')
    if m.full:
        g = np.random.default_rng(209)
        for _ in range(420):                                      # Steinchen und getrocknete Lehmbrocken
            x, z, r = g.uniform(X0 + 0.1, X1 - 0.1), g.uniform(Z + 0.1, V - 0.1), abs(g.normal(0, 0.012)) + 0.004
            t = np.linspace(0, 2 * np.pi, 7)[:-1]
            with m.at((x, B, z), axes=((1, 0, 0), (0, 0, -1), (0, 1, 0))):
                m.plate('putzglatt', Polygon(np.c_[r * 1.3 * np.cos(t), r * np.sin(t)] * g.uniform(0.7, 1.2, (6, 1))), 0, r * 0.7, srgb('#bfb09a') * g.uniform(0.7, 1.1))


def dach(m: Model):
    """Unterseite der Biberschwänze: Latten, Ziegel und die hellen Spließe unter den Fugen"""
    lang, hang = X1 - X0, (V - ZM) / CO
    s = FALL / (2 * H)
    for vorn in (True, False):
        z = V if vorn else Z
        a = (X1, unterm_dach(X1, z), z) if vorn else (X0, unterm_dach(X0, z), z)
        achsen = ((-1, -s, 0), (0, SI, -CO), (0, -CO, -SI)) if vorn else ((1, s, 0), (0, SI, CO), (0, -CO, SI))
        with m.at(a, axes=achsen):
            if m.lod == 2:
                m.plate('holz', rect(0, 0, lang, hang), 0, 0, ALT, sides=False)
                continue
            zum_tor = (0, 0.55, 0.83)                             # Rückstrahlung vom Boden rechnet das Spiel nicht
            flaeche(m, 'putzglatt', rect(0, -0.05, lang, hang), -0.004, '#3a2a22' if m.full else '#84604c', 210, wolken=0.1, normale=zum_tor)
            for x in np.linspace(0.3, lang - 0.3, 11 if m.full else 6):      # Sparren
                m.box('holz', (x - 0.065, -0.05, 0.035), (x + 0.065, hang + 0.02, 0.19), srgb(GRAU) * (0.82 + 0.2 * np.sin(x * 7) ** 2), bevel=0.015, skip='z-')
            if not m.full:
                continue
            g = np.random.default_rng(211 + vorn)
            reihe, breite = 0.17, 0.178
            j, i = np.meshgrid(np.arange(int(hang / reihe) + 1), np.arange(int(lang / breite) + 1), indexing='ij')
            i, j = i.ravel(), j.ravel()
            x, y = np.maximum((i - 0.5 * (j % 2)) * breite, 0), j * reihe
            n = len(x)
            toene = np.array([srgb(c) for c in ('#8d6353', '#99705f', '#7d5648', '#a68474', '#aca096', '#c2bab0', '#75564b')])
            wahl = g.choice(7, n, p=[0.24, 0.2, 0.15, 0.13, 0.1, 0.08, 0.1])
            def felder(x0, x1, y0, y1, tief, farbe):
                x1, y1 = np.minimum(x1, lang), np.minimum(y1, hang)
                d = np.broadcast_to(tief, x0.shape)
                P = np.stack([np.stack(p, -1) for p in ((x0, y0, d), (x1, y0, d), (x1, y1, d), (x0, y0, d), (x1, y1, d), (x0, y1, d))], 1)
                ok = (x1 - x0 > 0.01) & (y1 - y0 > 0.01)
                m.tris('putzglatt', P[ok].reshape(-1, 3), unit(np.array(zum_tor)), P[ok].reshape(-1, 3)[:, :2], np.repeat(farbe[ok], 6, 0))
            felder(x + 0.004, x + breite - 0.004, y, y + reihe, 0.002 + 0.003 * g.random(n), toene[wahl] * g.uniform(0.65, 1.12, (n, 1)))
            da = g.random(n) > 0.06                               # hier und da fehlt ein Spließ
            felder(x[da] - 0.024 + g.normal(0, 0.004, da.sum()), x[da] + 0.024, y[da], y[da] + reihe, 0.009,
                   np.array([srgb(c) for c in ('#b8965c', '#c4a56f', '#a5834f', '#b59d78')])[g.integers(4, size=da.sum())] * g.uniform(0.75, 1.12, (da.sum(), 1)))
            for y in np.arange(0, hang, reihe):
                m.box('holz', (0, y - 0.02, 0.0), (lang, y + 0.02, 0.034), srgb('#8d7a66') * g.uniform(0.75, 1.1), skip='z-x-x+')


def zimmerwerk(m: Model):
    """Unterzüge, Ständer mit Kopfbändern, Pfetten und der Bretterboden"""
    if m.lod == 2:
        x0, x1, z1 = STIEGE
        m.box('holz', (X0, 2.5, Z), (KANTE + 0.1, BODEN, z1), HELL)
        m.box('holz', (X0, 2.5, z1), (x0, BODEN, V), HELL)
        m.box('holz', (x1, 2.5, z1), (KANTE + 0.1, BODEN, V), HELL)
        for x, z, h in ((KANTE, -5.2, 2.5), (-11.2, -4.2, 2.5), (KANTE, -2.35, 5), (KANTE, -6.1, 5)):
            y = 0 if h < 3 else 2.5
            m.box('holz', (x - 0.12, y, z - 0.12), (x + 0.12, h, z + 0.12), HELL)
        return
    balken(m, (KANTE, 2.525, V - 0.02), (KANTE, 2.525, Z + 0.02), 0.25, 0.25, HELL, 0.03)
    balken(m, (-11.2, 2.52, V - 0.02), (-11.2, 2.52, Z + 0.02), 0.2, 0.2, ALT, 0.03)
    balken(m, (KANTE, B, -5.2), (KANTE, 2.4, -5.2), 0.22, 0.22, HELL, 0.03)
    balken(m, (-11.2, B, -4.2), (-11.2, 2.42, -4.2), 0.18, 0.18, ALT, 0.02)
    for r in (-1, 1):
        balken(m, (KANTE, 1.5, -5.2 + r * 0.06), (KANTE, 2.44, -5.2 + r * 0.92), 0.1, 0.13, HELL, 0.015)
        balken(m, (-11.2, 1.75, -4.2 + r * 0.05), (-11.2, 2.46, -4.2 + r * 0.7), 0.09, 0.11, ALT, 0.012)
    # Pfettenstuhl: drei Gebinde über Tenne und Heuboden
    zz = (-2.35, 2 * ZM + 2.35)
    pf = lambda x: unterm_dach(x, zz[0]) - 0.19 / CO - 0.1
    for z in zz:
        balken(m, (X0, pf(X0), z), (X1, pf(X1), z), 0.17, 0.2, GRAU, 0.025, 1)
    for x in (KANTE, -11.2, -4.05):
        unten = 2.65 if x < -5 else 2.95
        for z, r in zip(zz, (1, -1)):
            balken(m, (x, unten, z), (x, pf(x) - 0.1, z), 0.17, 0.17, GRAU, 0.02)
            for k in (-1, 1) if x < -5 else (-1,):                 # Kopfbänder zur Pfette
                balken(m, (x + k * 0.05, pf(x) - 0.85, z), (x + k * 0.7, pf(x) - 0.12, z), 0.08, 0.12, GRAU, 0.012)
            balken(m, (x, pf(x) - 0.62, z), (x, unterm_dach(x, V if r > 0 else Z) - 0.12, (V - 0.12) if r > 0 else (Z + 0.12)), 0.11, 0.15, GRAU, 0.015)
        balken(m, (x + 0.13, pf(x) - 0.3, zz[0] + 0.3), (x + 0.13, pf(x) - 0.3, zz[1] - 0.3), 0.1, 0.19, HELL if x == KANTE else GRAU, 0.02)
        for r in (-1, 1):                                          # Streben zum First
            balken(m, (x, pf(x) - 0.2, ZM + r * 1.1), (x, unterm_dach(x, ZM) - 0.32, ZM + r * 0.12), 0.1, 0.13, GRAU, 0.015)
    balken(m, (X0, unterm_dach(X0, ZM) - 0.3, ZM), (X1, unterm_dach(X1, ZM) - 0.3, ZM), 0.15, 0.17, GRAU, 0.02)
    for z in (V - 0.1, Z + 0.1):                                   # Mauerlatten
        balken(m, (X0, unterm_dach(X0, z) - 0.32, z), (X1, unterm_dach(X1, z) - 0.32, z), 0.18, 0.17, HELL, 0.02)
    # Rundhölzer, zur Tenne hin unterschiedlich lang, darauf lose Bretter
    g = np.random.default_rng(220)
    x0, x1, z1 = STIEGE
    for k, z in enumerate(np.arange(V - 0.2, Z + 0.1, -0.58 if m.full else -1.16)):
        r = g.uniform(0.055, 0.075)
        ab = x1 + 0.05 if z > z1 else X0 + 0.02
        stange(m, (ab, BODEN - 0.035 - r, z), (KANTE + 0.18 + g.uniform(0, 0.3), BODEN - 0.035 - r, z), r)
    x = X0
    while x < KANTE - 0.1:
        b = g.uniform(0.17, 0.27) if m.full else 1.2
        e = min(x + b, KANTE + 0.02)
        vorn = z1 if x0 - 0.1 < (x + e) / 2 < x1 else V
        m.box('holz', (x, BODEN - 0.032, Z), (e - 0.012, BODEN - g.uniform(0, 0.006), vorn), srgb('#8f8779') * g.uniform(0.72, 1.12), bevel=0.004, skip='z-')
        x = e


def stiege(m: Model):
    """Steile Holztreppe im Lagerraum hinauf zum Heuboden"""
    x0, x1, z1 = STIEGE
    n = 12
    for i in range(n):
        y = B + (i + 1) * (BODEN - B) / n
        x = x1 - i * (x1 - x0) / n
        if m.lod == 2:
            m.box('holz', (x - (x1 - x0) / n, y - 0.24, z1 + 0.05), (x, y, V - 0.02), HELL, skip='y-')
        elif i < n - 1:
            m.box('holz', (x - 0.285, y - 0.045, z1 + 0.1), (x, y, V - 0.08), srgb('#8f7c64') * (0.85 + 0.2 * (i % 3) / 2), bevel=0.008)
    if m.visible:
        for z in (z1 + 0.07, V - 0.06):
            balken(m, (x1 + 0.02, B + 0.05, z), (x0 + 0.02, BODEN - 0.12, z), 0.05, 0.25, ALT, 0.008)


def rad(m: Model, mitte, yaw, R=0.5, speichen=12, farbe='#7d6c58', breit=0.065):
    """Wagenrad mit Eisenreifen; die Achse zeigt bei yaw 0 nach x"""
    if not m.visible:
        return
    c, s = np.cos(np.radians(yaw)), np.sin(np.radians(yaw))
    with m.at(tuple(mitte), axes=((0, 1, 0), (c, 0, -s), tuple(np.cross((0, 1, 0), (c, 0, -s))))):
        seg = 32 if m.full else 12
        b = breit / 2
        ring = lambda r0, r1, h: [(r0, -h), (r1, -h), (r1, h), (r0, h), (r0, -h)]
        m.lathe('holz', ring(R - 0.075, R - 0.01, b), (0, 0, 0), farbe, seg)
        m.lathe('metall', ring(R - 0.012, R, b * 1.04), (0, 0, 0), EISEN, seg)
        m.lathe('holz', [(0, -0.14), (0.055, -0.14), (0.075, -0.05), (0.085, 0), (0.075, 0.05), (0.055, 0.14), (0, 0.14)], (0, 0, 0), farbe, 14 if m.full else 6)
        if m.full:
            for r in (0.1, -0.1):
                m.lathe('metall', ring(0.05, 0.068, 0.012), (0, r, 0), EISEN, 14)
        for w in np.linspace(0, 2 * np.pi, speichen + 1)[:-1] if m.full else np.linspace(0, 2 * np.pi, 7)[:-1]:
            p = np.array((np.cos(w), 0, np.sin(w)))
            m.tube('holz', [tuple(p * 0.06), tuple(p * (R - 0.06))], 0.021 if m.full else 0.031, farbe, 6, caps=False)


def gestell(m: Model, x, z, yaw):
    """Vorder- und Hinterwagen ohne Aufbau, mit Rungen und Deichselarmen"""
    with m.at((x, B, z), yaw):
        if m.lod == 2:
            m.box('holz', (-0.72, 0, -1.35), (0.72, 0.72, 1.35), ALT, skip='y-')
            return
        for k, (zz, R) in enumerate(((0.9, 0.46), (-0.9, 0.52))):
            for s in (-1, 1):
                rad(m, (s * 0.6, R, zz), 0, R)
            m.tube('metall', [(-0.78, R, zz), (0.78, R, zz)], 0.024, EISEN, 8)
            balken(m, (-0.5, R + 0.02, zz), (0.5, R + 0.02, zz), 0.13, 0.15, GRAU)
            balken(m, (-0.56, R + 0.2, zz), (0.56, R + 0.2, zz), 0.12, 0.13, HELL)
            for s in (-1, 1):                                      # Rungen
                balken(m, (s * 0.47, R + 0.24, zz), (s * 0.62, R + 0.72 - 0.2 * k, zz + 0.03), 0.055, 0.075, GRAU, 0.01)
        balken(m, (0, 0.5, 1.15), (0, 0.55, -1.3), 0.1, 0.11, GRAU)
        for s in (-1, 1):
            balken(m, (s * 0.12, 0.42, 0.5), (s * 0.26, 0.4, 1.62), 0.07, 0.09, GRAU, 0.012)
            balken(m, (s * 0.1, 0.56, -0.2), (s * 0.4, 0.56, -0.9), 0.06, 0.08, GRAU, 0.012)
        balken(m, (-0.42, 0.4, 1.6), (0.42, 0.4, 1.6), 0.1, 0.1, '#6d5547')
        if m.full:
            m.tube('metall', [(-0.3, 0.47, 1.6), (-0.1, 0.5, 1.55), (0.12, 0.49, 1.62), (0.3, 0.47, 1.6)], 0.012, '#4a3e37', 6)
            for s in (-1, 1):
                m.tube('metall', [(s * 0.42, 0.34, 1.6), (s * 0.42, 0.46, 1.6)], 0.055, EISEN, 10)


def leiterwagen(m: Model, x, z, yaw):
    """Wagen mit schräg gestellten Bretterseiten und eisernem Zugbügel"""
    with m.at((x, B, z), yaw):
        if m.lod == 2:
            m.box('holz', (-0.72, 0, -1.5), (0.72, 0.8, 1.5), ALT, skip='y-')
            for s in (-1, 1):
                m.box('holz', (s * 0.55, 0.8, -1.45), (s * 0.68, 1.2, 1.45), ALT)
            return
        for zz, R in ((1.0, 0.46), (-0.95, 0.5)):
            for s in (-1, 1):
                rad(m, (s * 0.62, R, zz), 0, R)
            m.tube('metall', [(-0.8, R, zz), (0.8, R, zz)], 0.024, EISEN, 8)
            balken(m, (-0.52, R + 0.05, zz), (0.52, R + 0.05, zz), 0.13, 0.17, GRAU)
            balken(m, (-0.6, 0.72, zz), (0.6, 0.72, zz), 0.11, 0.11, GRAU)
        g = np.random.default_rng(230)
        for i in range(4):
            m.box('holz', (-0.42 + i * 0.212, 0.775, -1.5), (-0.42 + i * 0.212 + 0.2, 0.805, 1.45), srgb('#a79a87') * g.uniform(0.85, 1.08), bevel=0.006)
        for s in (-1, 1):
            n = np.array((s * 0.42, 0.9, 0)) / np.hypot(0.42, 0.9)
            for i in range(2):
                a = np.array((s * 0.45, 0.82, 0)) + n * (0.115 + i * 0.225)
                with m.at((a[0], a[1], -1.5), axes=((0, 0, 1), tuple(n), tuple(np.cross((0, 0, 1), n)))):
                    m.box('holz', (0, -0.108, -0.015), (2.9, 0.108, 0.015), srgb('#988a76') * g.uniform(0.8, 1.1), bevel=0.006)
            for zz in (-0.95, 1.0):
                balken(m, (s * 0.5, 0.72, zz), (s * 0.75, 1.36, zz), 0.05, 0.07, GRAU, 0.01)
        if m.full:                                                 # Bügel mit Ring, Zugscheit
            for s in (-1, 1):
                m.tube('metall', [(s * 0.3, 0.7, 1.5), (s * 0.22, 1.15, 1.5), (s * 0.05, 1.6, 1.46), (0, 1.68, 1.45)], 0.015, '#6a5a4e', 7)
            t = np.linspace(0, 2 * np.pi, 15)
            m.tube('metall', [(0.055 * np.cos(q), 1.74 + 0.055 * np.sin(q), 1.45) for q in t], 0.012, '#6a5a4e', 6, caps=False)
            for s in (-1, 1):
                balken(m, (s * 0.12, 0.52, 1.1), (s * 0.13, 0.5, 1.95), 0.07, 0.08, '#8c7b66', 0.012)
            balken(m, (-0.2, 0.57, 1.8), (0.2, 0.57, 1.8), 0.07, 0.05, '#8c7b66', 0.01)
        halme(m, (0, 0.812, 0), (0.18, 0.004, 0.7), 260, 231, 0.05)


def fass(m: Model, x, z):
    """Verzinkter Dämpfkessel mit Deckel"""
    with m.at((x, B, z)):
        if m.lod == 2:
            m.box('metall', (-0.4, 0, -0.4), (0.4, 1.3, 0.4), '#9a9b97', skip='y-')
            return
        seg = 32 if m.full else 12
        m.box('holz', (-0.45, 0, -0.4), (0.45, 0.3, 0.4), ALT, bevel=0.01, skip='y-')
        m.lathe('metall', [(0.36, 0.3), (0.38, 0.33), (0.38, 0.62), (0.39, 0.63), (0.39, 0.65), (0.38, 0.66), (0.38, 1.14), (0.41, 1.16), (0.41, 1.2), (0.36, 1.24), (0.2, 1.3), (0, 1.32)], (0, 0, 0), '#a0a19c', seg)
        if m.full:
            t = np.linspace(0, np.pi, 13)
            m.tube('metall', [(0.4 * np.cos(q), 1.16 + 0.28 * np.sin(q), 0) for q in t], 0.013, '#5b564f', 6)
            m.tube('metall', [(0, 1.02, 0.38), (0, 1.04, 0.45), (0.02, 0.62, 0.43)], 0.014, '#5b564f', 6)
            for q in (0.5, 2.6):
                m.box('metall', (0.36 * np.cos(q), 1.1, 0.36 * np.sin(q)), (0.36 * np.cos(q) + 0.05, 1.22, 0.36 * np.sin(q) + 0.05), '#6d6860', bevel=0.004)


def haecksler(m: Model, x, z):
    """Futterschneider am Rand des Heubodens, rote Beine und ein großes Schwungrad"""
    with m.at((x, BODEN, z)):
        if m.lod == 2:
            m.box('holz', (-0.35, 0, -0.45), (0.45, 1.1, 0.45), ALT)
            return
        rot = '#96585a'
        for zz in (-0.32, 0.32):
            for s in (-1, 1):
                balken(m, (s * 0.38, 0, zz), (s * 0.2, 0.62, zz), 0.055, 0.07, rot, 0.008)
            balken(m, (-0.34, 0.62, zz), (0.34, 0.62, zz), 0.055, 0.08, rot, 0.008)
        t = np.linspace(-0.3, np.pi + 0.3, 13)
        haube = Polygon([(-0.4, 0.62)] + [(-0.36 * np.cos(q), 0.78 + 0.3 * np.sin(q)) for q in t] + [(0.4, 0.62)])
        with m.at((0, 0, 0)):
            m.plate('holz', haube, -0.27, 0.27, '#75685b', back=True)
        m.box('holz', (-1.15, 0.62, -0.2), (-0.3, 0.8, 0.2), '#7d6d5b', bevel=0.01)
        rad(m, (0.02, 0.8, 0.42), 90, 0.46, 4, '#8b7a63', 0.09)
        m.tube('metall', [(0.02, 0.8, -0.35), (0.02, 0.8, 0.5)], 0.02, EISEN, 8)
        if m.full:
            m.tube('metall', [(0.3, 1.05, 0.47), (0.3, 1.05, 0.62)], 0.016, EISEN, 7)


def leiter(m: Model, u, breit, hoch, fuss, farbe=ALT):
    """An die Wand gelehnte Leiter in Fassadenachsen"""
    p = lambda s, t: (u + s * (breit / 2 - 0.05 * t), B + hoch * t, 0.06 + fuss * (1 - t))
    for s in (-1, 1):
        balken(m, p(s, 0), p(s, 1), 0.045, 0.07, farbe, 0.008)
    for t in np.arange(0.12, 0.95, 0.3 / hoch) if m.full else ():
        balken(m, p(-1, t), p(1, t), 0.035, 0.045, farbe, 0.006)


def geraete(m: Model):
    """Lagerraum unter dem Heuboden"""
    if m.lod == 2:
        m.box('holz', (X0, 0, -7.0), (X0 + 0.75, 1.0, -1.9), ALT, skip='y-')
        m.box('holz', (-13.3, 0, Z), (-11.0, 0.9, Z + 0.75), ALT, skip='y-')
        m.box('holz', (-9.5, 0, Z), (-8.4, 0.6, Z + 0.55), ALT, skip='y-')
        m.box('lack', (-9.6, 0, -2.35), (-8.5, 0.95, -1.6), '#2f7476', skip='y-')
        return
    with m.facing((X0, V), (X0, Z)):                               # Giebelwand: Leitern, Sense, Bohlen, Pflug
        leiter(m, 2.85, 0.5, 2.05, 0.45)
        leiter(m, 5.1, 0.42, 2.2, 0.35, '#776552')
        balken(m, (3.55, B, 0.3), (3.5, 2.25, 0.06), 0.16, 0.03, '#5d5046', 0.004)
        balken(m, (3.8, B, 0.36), (3.75, 1.95, 0.06), 0.14, 0.03, '#6b5c4e', 0.004)
        if m.full:
            m.tube('holz', [(4.15, B, 0.4), (4.2, 1.1, 0.22), (4.15, 2.1, 0.07)], 0.016, '#8b775d', 7)      # Sense
            m.tube('metall', [(4.15, 2.08, 0.08), (4.45, 2.2, 0.08), (4.8, 2.1, 0.08), (4.98, 1.92, 0.08)], 0.012, '#6c6a66', 5)
            for i, u in enumerate((5.75, 5.9, 6.08)):              # Rechen und Gabeln
                m.tube('holz', [(u, B, 0.42), (u + 0.04, 1.85, 0.07)], 0.014, '#93805f', 6)
                m.box('holz', (u - 0.22, 1.83, 0.05), (u + 0.26, 1.87, 0.09), '#7c6a51', bevel=0.004)
                for k in np.linspace(-0.2, 0.24, 9):
                    m.tube('holz', [(u + k, 1.84, 0.07), (u + k, 1.75, 0.13)], 0.006, '#93805f', 4)
        # Pflug: Grindel, Schar, Vorderkarre
        with m.at((4.5, B, 0.85), 12):
            balken(m, (-0.9, 0.5, 0), (0.75, 0.42, 0), 0.08, 0.1, '#6b4a3c')
            for s in (-1, 1):
                rad(m, (-0.62, 0.27, s * 0.24), 90, 0.27, 6, EISEN, 0.035)
                m.tube('holz', [(0.6, 0.2, s * 0.06), (1.0, 0.55, s * 0.16), (1.35, 0.92, s * 0.24)], 0.022, '#84705a', 7)
            if m.full:
                P = [np.array([(0.1 + 0.5 * a, 0.02 + 0.32 * h, 0.04 + 0.2 * a * h + 0.05 * a) for a in np.linspace(0, 1, 7)]) for h in np.linspace(0, 1, 5)]
                N = np.broadcast_to(np.array((-0.3, 0.2, 0.93)), (5, 7, 3))
                m.grid('metall', np.array(P), N, '#77716a', np.linspace(0, 0.5, 7), np.linspace(0, 0.3, 5))
                m.grid('metall', np.array(P)[::-1], -N, '#655f58', np.linspace(0, 0.5, 7), np.linspace(0, 0.3, 5))
            balken(m, (0.2, 0.05, 0), (0.25, 0.45, 0), 0.06, 0.09, EISEN)
        # Bock mit Latten und Stielen
        for s in (0, 1):
            for k in (-1, 1):
                balken(m, (1.75 + k * 0.32, B, 0.25 + s * 0.7), (1.75, 1.35, 0.25 + s * 0.7), 0.05, 0.07, ALT, 0.008)
        g = np.random.default_rng(240)
        for k in range(12 if m.full else 4):
            y, z = 0.42 + 0.27 * (k % 4), 0.28 + g.uniform(0, 0.62)
            balken(m, (1.0 - g.uniform(0, 0.25), y, z), (2.4 + g.uniform(0, 0.3), y + g.normal(0, 0.03), z + g.normal(0, 0.05)), 0.05, 0.035, g.choice([ALT, GRAU, '#8f7e68']), 0.006, k)
    with m.facing((X0, Z), (X1, Z)):                               # Westwand: Siebreifen, Rüttelsieb, Bohlenstapel
        for u, y, R in ((2.75, 1.8, 0.29), (4.15, 1.78, 0.31), (4.75, 1.6, 0.24)):
            with m.at((u, y, 0.05), axes=((1, 0, 0), (0, 0, 1), (0, -1, 0))):
                seg = 32 if m.full else 12
                m.lathe('holz', [(R - 0.012, 0), (R, 0), (R, 0.11), (R - 0.012, 0.11), (R - 0.012, 0)], (0, 0, 0), '#8a745a', seg)
            if m.full:
                for k in np.linspace(-0.85, 0.85, 13) * R:
                    w = np.sqrt(R * R - k * k) - 0.012
                    m.box('metall', (u + k - 0.0015, y - w, 0.06), (u + k + 0.0015, y + w, 0.063), '#6f6a62')
                    m.box('metall', (u - w, y + k - 0.0015, 0.063), (u + w, y + k + 0.0015, 0.066), '#6f6a62')
        for x in (1.3, 3.0):                                       # Rüttelsieb
            for z in (0.12, 0.62):
                balken(m, (x, B, z), (x, 0.86 - 0.12 * (x > 2), z), 0.07, 0.08, ALT)
        for z in (0.12, 0.62):
            balken(m, (1.1, 0.88, z), (3.3, 0.66, z), 0.05, 0.16, GRAU)
        balken(m, (1.15, 0.86, 0.37), (3.25, 0.64, 0.37), 0.46, 0.02, '#57493d', 0.003)
        for x in (1.5, 2.1, 2.7):
            balken(m, (x, 0.45, 0.12), (x, 0.45, 0.62), 0.05, 0.07, ALT)
        for i in range(9):                                         # dunkle Bohlen
            u = 4.95 + i * 0.085
            balken(m, (u, B, 0.5 - i * 0.012), (u - 0.02, 2.1 - (i * 37 % 5) * 0.05, 0.07), 0.03, 0.16, '#4b433c', 0.004, i)
        m.box('holz', (3.65, B, 0.12), (4.55, 0.42, 0.55), '#8a7a66', bevel=0.01)
        if m.full:
            m.box('holz', (3.69, 0.415, 0.16), (4.51, 0.422, 0.51), '#2c2520')
    # blaugrüne Sämaschine
    with m.at((-9.05, B, -1.98), 8):
        blau = '#2c5f60'
        m.box('lack', (-0.5, 0.45, -0.28), (0.5, 0.82, 0.28), blau, bevel=0.03)
        m.box('lack', (-0.54, 0.82, -0.31), (0.54, 0.86, 0.31), '#356c6d', bevel=0.012)
        m.box('lack', (-0.42, 0.12, -0.16), (0.42, 0.45, 0.2), '#264f50', bevel=0.02)
        for s in (-1, 1):
            rad(m, (s * 0.58, 0.32, -0.02), 0, 0.32, 8, '#54646a', 0.05)
        m.tube('metall', [(-0.66, 0.32, -0.02), (0.66, 0.32, -0.02)], 0.018, EISEN, 7)
    if m.full:
        # Eggen, Ketten und eine Latte als Kante zum Lager
        balken(m, (X0 + 1.45, B + 0.03, -1.7), (X0 + 1.45, B + 0.03, -7.2), 0.09, 0.06, HELL, 0.01)
        balken(m, (X0 + 1.45, B + 0.03, -7.2), (KANTE - 0.6, B + 0.03, -7.2), 0.09, 0.06, HELL, 0.01)
        m.tube('metall', [(-7.86, 2.41, -6.6), (-7.86, 2.2, -6.6)], 0.006, EISEN, 5)
        t = np.linspace(0, 2 * np.pi, 13)
        m.tube('metall', [(-7.86, 2.15 + 0.045 * np.cos(q), -6.6 + 0.045 * np.sin(q)) for q in t], 0.008, EISEN, 5, caps=False)


def tore(m: Model):
    if m.visible:
        a, e = HINTERTOR
        g = np.random.default_rng(250)                             # Westtor aus rohen Schwarten, durch die Ritzen fällt Licht
        x = a + 0.01
        while x < e - 0.05:
            b = min(g.uniform(0.11, 0.17) if m.full else 0.4, e - x)
            m.box('holz', (x, B + g.uniform(0, 0.05), Z - 0.36), (x + b, 2.55 + g.uniform(0, 0.17), Z - 0.335), srgb('#6d5f52') * g.uniform(0.7, 1.15))
            x += b + (g.uniform(0.012, 0.04) if m.full else 0.02)
        for y in (0.5, 1.32, 2.35):
            balken(m, (a, y, Z - 0.29), (e, y, Z - 0.29), 0.08, 0.1, ALT, 0.01)
        for p, q in (((a + 0.1, 0.5), (a + 1.5, 2.3)), ((e - 0.1, 0.5), (e - 1.5, 2.3))):
            balken(m, (p[0], p[1], Z - 0.22), (q[0], q[1], Z - 0.22), 0.05, 0.11, ALT, 0.01)
    # Hoftor: ein Flügel innen an der Stallwand, der andere außen an der Mauer
    b = (TOR[1] - TOR[0]) / 2 - 0.03
    tuerblatt(m, (TOR[1] - 0.09, V - 0.05), 92, b, 2.8, B, '#4c6446', bretter=True)
    if m.lod != 1:
        tuerblatt(m, (TOR[0] - 0.02, 0.07), 180, b, 2.8, B, '#3b3631', bretter=True)


def bauen(m: Model):
    waende(m)
    dach(m)
    zimmerwerk(m)
    stiege(m)
    gestell(m, -6.85, -4.0, -9)
    leiterwagen(m, -5.0, -5.75, 4)
    fass(m, -6.7, -6.75)
    haecksler(m, -8.75, -5.75)
    geraete(m)
    tore(m)
    # Stroh: Haufen am Ende des Heubodens, hängt über die Kante und auf die Stallwand
    if m.visible:
        for x, z, r, h in ((-9.1, -7.35, 0.62, 0.3), (-10.4, -7.2, 0.8, 0.36), (-12.6, -6.6, 1.0, 0.42)):
            n, k = (24, 7) if m.full else (8, 3)
            w, t = np.meshgrid(np.linspace(0, 2 * np.pi, n + 1), np.linspace(0, np.pi / 2, k))
            beule = 1 + 0.13 * np.sin(3 * w + x) * np.cos(t) + 0.08 * np.sin(5 * w + 2 * x + 4 * t) * np.cos(t)
            N = np.stack([np.cos(t) * np.cos(w), np.sin(t) + 0.7, np.cos(t) * np.sin(w)], -1)
            P = np.stack([x + r * beule * np.cos(t) * np.cos(w), BODEN + h * beule * np.sin(t), z + r * beule * np.cos(t) * np.sin(w)], -1)
            m.grid('stoff', P[:, ::-1], N[:, ::-1] / np.linalg.norm(N, axis=-1, keepdims=True)[:, ::-1], '#c4ae7c', w[0], t[:, 0])
            halme(m, (x, BODEN + h * 0.55, z), (r * 0.55, h * 0.4, r * 0.46), 2300, int(-x * 10), 0.35)
    halme(m, (-7.9, BODEN + 0.02, -7.25), (0.12, 0.03, 0.3), 1100, 261, 0.5, (0.3, 0.7), hang=0.75)
    halme(m, (-3.93, 3.0, -6.6), (0.05, 0.03, 0.55), 500, 262, 0.5, (0.25, 0.55), hang=0.4)
    halme(m, (-5.9, B + 0.006, -4.2), (1.2, 0.002, 2.2), 1300, 263, 0.03)
    halme(m, (-11.0, BODEN + 0.012, -4.5), (1.8, 0.004, 1.8), 700, 264, 0.04)
