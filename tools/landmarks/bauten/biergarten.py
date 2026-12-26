"""Biergarten am Rosinger Hof (Haus im Moos): Schankhütte, offene Remise, Tische unter den Kastanien, Willkommensbogen und Holzsteg.

Umrisse und Höhen der beiden Hütten nach den amtlichen Daten, alles andere nach Fotos von Calistemon (CC BY-SA 4.0, nur angesehen)
und dem amtlichen Luftbild. Wo genau Tische und Schirme stehen, ist erfunden. Die Werbung auf dem Bogen fehlt mit Absicht.
Lokale Achsen wie beim Rosinger Hof: x nach Norden, z nach Osten.
"""
import numpy as np
from shapely.geometry import Polygon, box as rect

from bau import Model, downpipe, gutter, lettering, srgb
from moos import bretter, first, kern, staketen, ziegel
from ort import Ort

IDS = ['DEBY_LOD2_101752154', 'DEBY_LOD2_101752156']
NUR_NAH = True
ORT = Ort((3546.74, 668.38), (3543.35, 659.9), -2.6)
ROT = ['#8f4a35', '#9a5540', '#83422f', '#a2604a', '#7a4232']
ALTGRAU = ['#76726a', '#69665f', '#827d73', '#5f5c56', '#8a857a']
DUNKEL, RINNE = '#4b4037', '#8b9094'
TISCH, STUHL, EISEN, SCHIRM = '#9c4a31', '#74372a', '#1d4a36', '#0d3b2e'
# Kastanien aus den Geodaten; dort steht kein Tisch
BAEUME = [(10.2, -15.5), (10.3, -4.1), (18.6, -21.6), (10.6, -8.9), (24.5, 2.1)]


def schankhuette(m: Model):
    """verbretterte Hütte mit rotem Ziegeldach, zum Hof offen mit Theke und Markise"""
    x0, x1, zv, zh = 9.0, 27.2, -29.8, -35.8
    tr, fi, ue = 2.4, 4.74, 0.45
    t = zv - zh
    s = (fi - tr) / (t / 2 + ue)
    w = tr + s * ue - 0.08
    offen = (18.6, 26.4)
    with m.facing((x1, zv), (x1, zh)):
        giebel(m, t, w, fi, 1)
    with m.facing((x0, zh), (x0, zv)):
        giebel(m, t, w, fi, 2)
    # von Osten gesehen liegt Norden rechts
    for a, b, n in (((x1, zh), (x0, zh), 3), ((x0, zv), (x1, zv), 4)):
        with m.facing(a, b) as L:
            u = rect(0, -0.3, L, w)
            if n == 4:
                u = u.difference(rect(offen[0] - x0, 0.98, offen[1] - x0, 2.25)).difference(rect(1.6, 0.05, 2.6, 2.1))
            if m.lod == 2:
                m.plate('holz', u, 0, 0, DUNKEL, sides=False)
                continue
            m.plate('holz', u, -0.05, -0.03, '#2a231d', back=True)
            bretter(m, u, '#6d5140', saat=10 + n, breite=(0.14, 0.24))
            if n != 4:
                continue
            m.box('holz', (offen[0] - x0 - 0.1, 0.94, -0.1), (offen[1] - x0 + 0.1, 0.99, 0.42), '#a67a4c', bevel=0.01)
            for x in np.linspace(offen[0], offen[1], 4) - x0:
                m.box('holz', (x - 0.06, 0.98, -0.06), (x + 0.06, 2.26, 0.05), '#5a4434', bevel=0.008)
            # Tür
            m.plate('holz', rect(1.6, 0.05, 2.6, 2.1), -0.06, -0.02, '#54402f')
            if m.full:
                for i in range(6):
                    m.box('holz', (1.6 + i / 6 + 0.004, 0.05, -0.02), (1.6 + (i + 1) / 6 - 0.004, 2.1, 0.004), srgb('#5e4835') * (0.9 + 0.05 * (i % 3)))
                m.box('metall', (2.42, 1.0, 0.0), (2.5, 1.14, 0.03), '#8b9094')
            # ausgerollte helle Markise über der Theke
            p0, p1 = (offen[0] - x0 - 0.2, 2.32, 0.1), (offen[1] - x0 + 0.2, 2.02, 1.75)
            c = '#e3dccb'
            for up in (1, -1):
                q = [(p0[0], p1[1], p1[2]), (p1[0], p1[1], p1[2]), (p1[0], p0[1], p0[2]), (p0[0], p0[1], p0[2])]
                q = [(a_, b_ + 0.006 * up, c_) for a_, b_, c_ in q]
                m.quad('putzglatt', *(q if up > 0 else q[::-1]), c)
            m.box('putzglatt', (p0[0], 1.86, 1.745), (p1[0], 2.03, 1.755), c)
            for x in (p0[0] + 0.05, p1[0] - 0.05):
                m.tube('metall', [(x, 1.7, 0.05), (x, 2.0, 1.7)], 0.018, '#c9cbcb', 6)
    a, zm = 0.35, (zv + zh) / 2
    l, r = x0 - a, x1 + a
    ziegel(m, [(l, tr, zv + ue), (r, tr, zv + ue), (r, fi, zm), (l, fi, zm)], ROT, saat=21, flechte=0.12, breite=0.25, reihe=0.31)
    ziegel(m, [(r, tr, zh - ue), (l, tr, zh - ue), (l, fi, zm), (r, fi, zm)], ROT[:3] + ALTGRAU[:2], saat=22, flechte=0.4, breite=0.3, reihe=0.36)
    first(m, (l, fi + 0.03, zm), (r, fi + 0.03, zm), ROT)
    gutter(m, (l, tr - 0.05, zv + ue + 0.07), (r, tr - 0.05, zv + ue + 0.07), RINNE, r=0.06)
    if m.visible:
        downpipe(m, (l + 0.4, tr - 0.1, zv + ue + 0.07), (0, 0, 1), ue + 0.02, 0.02, RINNE, 0.042)
        # innen: Rückwand mit Regal und Zapfsäule, im Halbdunkel
        m.box('holz', (offen[0] - 0.2, 0, zv - 2.4), (offen[1] + 0.2, 2.3, zv - 2.3), '#4a3a2c')
        m.box('holz', (offen[0], 0.0, zv - 0.75), (offen[1], 0.92, zv - 0.12), '#5d4836', bevel=0.01)
        if m.full:
            for y in (1.2, 1.65):
                m.box('holz', (offen[0] + 0.2, y, zv - 2.3), (offen[1] - 0.2, y + 0.03, zv - 2.05), '#7b6248')
                for i in range(34):
                    x = offen[0] + 0.4 + i * 0.21
                    if (i * 7 + int(y * 10)) % 5:
                        m.lathe('glas', [(0.032, y + 0.03), (0.036, y + 0.15), (0.0, y + 0.15)], (x, 0, zv - 2.17), '#dfe6e4', 6)
            m.box('metall', (22.2, 0.92, zv - 0.5), (22.35, 1.32, zv - 0.35), '#b8bcbd', bevel=0.02)
            m.tube('metall', [(21.95, 1.33, zv - 0.42), (22.6, 1.33, zv - 0.42)], 0.045, '#c5c9ca', 10)
            for x in (22.05, 22.27, 22.5):
                m.tube('metall', [(x, 1.33, zv - 0.4), (x, 1.31, zv - 0.29), (x, 1.24, zv - 0.27)], 0.012, '#b8bcbd', 6)
                m.tube('lack', [(x, 1.36, zv - 0.42), (x, 1.5, zv - 0.38)], 0.014, '#26231f', 6)
    kern(m, x0, zh, x1, zv - 2.0, 2.0)


def giebel(m: Model, t, w, fi, n):
    g = Polygon([(0, -0.3), (t, -0.3), (t, w), (t / 2, fi - 0.09), (0, w)])
    if m.lod == 2:
        m.plate('holz', g, 0, 0, DUNKEL, sides=False)
        return
    m.plate('holz', g, -0.05, -0.03, '#2a231d', back=True, sides=False)
    bretter(m, g, '#6d5140', saat=30 + n, breite=(0.14, 0.24))


def flechtwand(m: Model, a, b, y0, y1, saat):
    """Rautengitter aus Latten, unten Bretter: so sind die Wände der offenen Remise"""
    with m.facing(a, b) as L:
        if m.lod == 2:
            m.plate('holz', rect(0, -0.2, L, y1), 0, 0, DUNKEL, sides=False)
            return
        bretter(m, rect(0, 0.02, L, y0), '#6b5a4a', saat=saat, breite=(0.12, 0.2))
        m.plate('holz', rect(0, 0.0, L, y0), -0.025, -0.001, '#3a3028', back=True)
        if not m.full:
            m.plate('holz', rect(0, y0, L, y1), -0.02, 0.0, '#2b2520', back=True)
            return
        feld = rect(0, y0, L, y1)
        from shapely.geometry import LineString
        h = y1 - y0
        for r in (1, -1):
            x = -h
            while x < L:
                p = ((x, y0), (x + h, y1)) if r > 0 else ((x + h, y0), (x, y1))
                s = LineString(p).buffer(0.024, cap_style='flat').intersection(feld)
                if not s.is_empty:
                    z = -0.02 if r > 0 else 0.0
                    m.plate('holz', s, z, z + 0.02, '#5d5348', back=True)
                x += 0.34


def remise(m: Model):
    """Winkelförmige offene Remise im Norden: schwarzbraunes Holz, altes graues Ziegeldach"""
    tr, fi = 2.46, 4.41
    # langer Flügel: x 28.7 bis 34.5, z -31.8 bis -7.2; First längs
    x0, x1, za, zb = 29.4, 34.5, -7.3, -31.8
    zm = (x0 + x1) / 2
    ue = 0.4
    s = (fi - tr) / ((x1 - x0) / 2 + ue)
    w = tr + s * ue - 0.08
    n = 9
    if m.visible:
        for z in np.linspace(zb + 0.12, za - 0.12, n):
            for x in (x0 + 0.1, x1 - 0.1):
                m.box('holz', (x - 0.09, -0.3, z - 0.09), (x + 0.09, w - 0.12, z + 0.09), '#54483d', bevel=0.012)
                if m.full and x < zm:
                    for r in (-1, 1):
                        if zb < z + r * 0.7 < za:
                            m.tube('holz', [(x, w - 0.85, z + r * 0.05), (x, w - 0.2, z + r * 0.7)], 0.05, '#54483d', 5)
            if m.full:
                m.box('holz', (x0, w - 0.2, z - 0.07), (x1, w - 0.04, z + 0.07), '#4c4138')
        for x in (x0 + 0.1, x1 - 0.1):
            m.box('holz', (x - 0.09, w - 0.2, zb), (x + 0.09, w - 0.02, za), '#54483d', bevel=0.012)
    # geschlossene Rückseite im Norden, Brüstung mit Gitter zum Hof
    with m.facing((x1, za), (x1, zb)) as L:
        if m.lod == 2:
            m.plate('holz', rect(0, -0.3, L, w), 0, 0, DUNKEL, sides=False)
        else:
            m.plate('holz', rect(0, -0.3, L, w), -0.05, -0.03, '#2a231d', back=True)
            bretter(m, rect(0, -0.2, L, w), '#5f5145', saat=41, breite=(0.16, 0.28))
    flechtwand(m, (x0, -31.6), (x0, -20.0), 0.95, 2.2, 42)
    flechtwand(m, (x0, -16.8), (x0, -7.4), 0.95, 2.2, 43)
    for a, b, k in (((x0, za), (x1, za), 44), ((x1, zb), (x0, zb), 45)):
        with m.facing(a, b) as L:
            g = Polygon([(0, -0.3), (L, -0.3), (L, w), (L / 2, fi - 0.09), (0, w)])
            if m.lod == 2:
                m.plate('holz', g, 0, 0, DUNKEL, sides=False)
            else:
                m.plate('holz', g, -0.05, -0.03, '#2a231d', back=True)
                bretter(m, g, '#5b4c40', saat=k, breite=(0.14, 0.24))
    a, b = zb - 0.35, za + 0.35
    ziegel(m, [(x0 - ue, tr, a), (x0 - ue, tr, b), (zm, fi, b), (zm, fi, a)], ALTGRAU, sack=0.1, saat=46, flechte=0.5, breite=0.25, reihe=0.3)
    ziegel(m, [(x1 + ue, tr, b), (x1 + ue, tr, a), (zm, fi, a), (zm, fi, b)], ALTGRAU, sack=0.1, saat=47, flechte=0.6, breite=0.32, reihe=0.38)
    first(m, (zm, fi + 0.03, a), (zm, fi + 0.03, b), ['#7a5a48', '#6f5a4c'], 0.1)
    if m.visible:
        gutter(m, (x0 - ue - 0.07, tr - 0.05, a), (x0 - ue - 0.07, tr - 0.05, b), RINNE, r=0.06)
        for z in (-8.6, -19.0):
            downpipe(m, (x0 - ue - 0.07, tr - 0.1, z), (-1, 0, 0), ue + 0.05, 0.02, RINNE, 0.042)
        if m.full:
            # aufgesetztes Brennholz in einem Feld
            rng = np.random.default_rng(48)
            for j in range(10):
                for i in range(26):
                    r = rng.uniform(0.045, 0.07)
                    z, y = -27.0 + (i + j % 2 * 0.5) * 0.14, 0.07 + j * 0.122
                    q = np.linspace(0, 2 * np.pi, 7)[:-1] + rng.uniform(0, 1)
                    with m.facing((x1 - 1.2, z - 0.1), (x1 - 1.2, z + 0.1)):
                        m.plate('holz', Polygon(np.c_[0.1 + r * np.cos(q), y + r * np.sin(q)]), -0.4, rng.uniform(0, 0.08), srgb('#b39a78') * rng.uniform(0.6, 1.1))


def rohr(m, p, r=0.0095, farbe=EISEN):
    m.tube('lack', p, r, farbe, 4, caps=False)


def stuhl(m: Model, x, z, yaw, rng):
    """Klappstuhl: zwei Rückenlatten, sechs Sitzlatten, grüne gebogene Eisenbeine"""
    c = srgb(STUHL) * rng.uniform(0.75, 1.3)
    with m.at((x, 0, z), yaw):
        if not m.full:
            m.box('lack', (-0.21, 0.43, -0.2), (0.21, 0.46, 0.2), c, skip='y-')
            m.box('lack', (-0.21, 0.68, -0.27), (0.21, 0.86, -0.24), c, skip='y-')
            return
        for i in range(5):
            k = -0.19 + i * 0.077
            m.box('lack', (-0.21, 0.445, k), (0.21, 0.46, k + 0.062), c * rng.uniform(0.9, 1.1))
        for i in range(2):
            y = 0.69 + i * 0.1
            m.box('lack', (-0.21, y, -0.262 - i * 0.02), (0.21, y + 0.075, -0.246 - i * 0.02), c * rng.uniform(0.9, 1.1))
        for r in (-1, 1):
            a = r * 0.185
            rohr(m, [(a, 0.87, -0.3), (a, 0.6, -0.245), (a, 0.42, -0.17), (a, 0.26, 0.03), (a, 0.12, 0.2), (a, 0.0, 0.23)])
            rohr(m, [(a, 0.44, 0.2), (a, 0.33, 0.1), (a, 0.2, -0.1), (a, 0.08, -0.24), (a, 0.0, -0.26)])
        rohr(m, [(-0.185, 0.03, 0.225), (0.185, 0.03, 0.225)], 0.007)
        rohr(m, [(-0.185, 0.03, -0.255), (0.185, 0.03, -0.255)], 0.007)


def tisch(m: Model, x, z, yaw, rng, lang=1.4):
    c = srgb(TISCH) * rng.uniform(0.85, 1.12)
    h = lang / 2
    with m.at((x, 0, z), yaw):
        if m.lod == 2:
            m.box('holz', (-h, 0.0, -0.4), (h, 0.75, 0.4), '#ffffff', skip='y-')
            return
        if not m.full:
            m.box('lack', (-h, 0.72, -0.4), (h, 0.75, 0.4), c)
            m.box('lack', (-0.4, 0, -0.03), (0.4, 0.72, 0.03), EISEN, skip='y+y-')
        else:
            for i in range(6):
                a = -0.4 + i * 0.134
                m.box('lack', (-h, 0.727, a), (h, 0.75, a + 0.129), c * rng.uniform(0.92, 1.08), bevel=0.003)
            for q in (-h * 0.62, h * 0.62):
                m.box('lack', (q - 0.02, 0.7, -0.37), (q + 0.02, 0.727, 0.37), EISEN)
                rohr(m, [(q, 0.71, -0.33), (q, 0.45, -0.12), (q, 0.3, 0.05), (q, 0.12, 0.27), (q, 0.0, 0.33)], 0.012)
                rohr(m, [(q, 0.71, 0.33), (q, 0.45, 0.12), (q, 0.3, -0.05), (q, 0.12, -0.27), (q, 0.0, -0.33)], 0.012)
            rohr(m, [(-h * 0.62, 0.36, 0), (h * 0.62, 0.36, 0)], 0.01)
        for s in (-1, 1):
            for q in ((-0.36, 0.36) if lang < 1.7 else (-0.62, 0.0, 0.62)):
                stuhl(m, q + rng.normal(0, 0.05), s * (0.62 + rng.uniform(-0.05, 0.14)), (180 if s > 0 else 0) + rng.normal(0, 9), rng)
        if rng.random() < 0.55:
            stuhl(m, h + 0.33 + rng.uniform(0, 0.1), rng.normal(0, 0.05), -90 + rng.normal(0, 8), rng)


def schirm(m: Model, x, z, saat):
    """zugeklappter dunkelgrüner Schirm mit Gurt, Holzmast und runder Betonplatte"""
    rng = np.random.default_rng(saat)
    if m.lod == 2:
        m.box('stein', (x - 0.4, 0, z - 0.4), (x + 0.4, 0.12, z + 0.4), '#ffffff', skip='y-')
        m.box('holz', (x - 0.12, 0.1, z - 0.12), (x + 0.12, 2.6, z + 0.12), '#ffffff', skip='y-')
        return
    n = 40 if m.full else 10
    m.lathe('stein', [(0.4, -0.05), (0.42, 0.08), (0.39, 0.13), (0.0, 0.14)], (x, 0, z), '#c9c6be', 28 if m.full else 10)
    m.lathe('holz', [(0.03, 0.1), (0.03, 0.9)], (x, 0, z), '#b98a4e', 12 if m.full else 5)
    m.lathe('metall', [(0.042, 0.13), (0.042, 0.4)], (x, 0, z), '#a9adad', 12 if m.full else 5)
    m.lathe('holz', [(0.022, 2.7), (0.035, 2.74), (0.03, 2.8), (0.0, 2.82)], (x, 0, z), '#b98a4e', 10)
    # Tuch in Falten: Radius schwankt um den Umfang, am Gurt eingeschnürt
    ys = np.array([0.82, 0.9, 1.05, 1.25, 1.45, 1.52, 1.6, 1.85, 2.15, 2.4, 2.52, 2.62, 2.68, 2.72])
    rs = np.array([0.17, 0.185, 0.2, 0.18, 0.135, 0.125, 0.135, 0.15, 0.14, 0.12, 0.15, 0.12, 0.05, 0.02])
    fa = np.array([0.3, 0.3, 0.27, 0.22, 0.13, 0.08, 0.13, 0.17, 0.15, 0.12, 0.2, 0.15, 0.05, 0.0])
    if not m.full:
        ys, rs, fa = ys[::3], rs[::3], fa[::3] * 0
    w = np.linspace(0, 2 * np.pi, n * 2 + 1 if m.full else n + 1)
    ph = rng.uniform(0, 6, 3)
    falte = 0.55 * np.cos(8 * w + ph[0]) + 0.3 * np.cos(16 * w + ph[1]) + 0.25 * np.cos(3 * w + ph[2])
    R = rs[:, None] * (1 + fa[:, None] * falte)
    drall = (ys[:, None] - 0.8) * 0.35
    W = w[None] - drall
    Y = np.repeat(ys[:, None], len(w), 1) + (ys[:, None] < 1.0) * 0.05 * np.cos(4 * w + ph[1])
    P = np.stack([x + R * np.cos(W), Y, z - R * np.sin(W)], -1)
    du, dv = np.gradient(P, axis=1), np.gradient(P, axis=0)
    du[:, 0] = du[:, -1] = (P[:, 1] - P[:, -2]) / 2
    N = np.cross(du, dv)
    N /= np.linalg.norm(N, axis=-1, keepdims=True) + 1e-9
    m.grid('putzglatt', P, N, SCHIRM, w * 0.15, ys)
    if m.full:
        g = [(x + 0.137 * np.cos(q), 1.52 + 0.012 * np.cos(q), z + 0.137 * np.sin(q)) for q in np.linspace(0, 2 * np.pi, 21)]
        for dy in (0, 0.014, 0.028):
            m.tube('lack', [(a, b + dy, c) for a, b, c in g], 0.008, '#b8b5a8' if saat % 3 else '#c4532b', 4, caps=False)


def moebel(m: Model):
    rng = np.random.default_rng(5)
    zeilen = []
    for x in (8.0, 12.9, 16.2):
        for z in np.arange(-27.0, -1.5, 3.2):
            if x > 15 and z > -9.5:
                continue
            q = (x + rng.normal(0, 0.12), z + rng.normal(0, 0.15))
            if min(np.hypot(q[0] - a, q[1] - b) for a, b in BAEUME) < 1.7:
                continue
            zeilen.append(q)
    for i, (x, z) in enumerate(zeilen):
        tisch(m, x, z, 90 + rng.normal(0, 4), rng, 1.4 if i % 4 else 2.0)
    for i, (x, z) in enumerate(((10.4, -25.4), (10.6, -19.2), (10.5, -12.2), (14.6, -6.4), (14.7, -16.0), (14.5, -23.8))):
        schirm(m, x, z, i)


def bogen(m: Model):
    """Willkommensbogen: gewölbte Tafel auf zwei verzinkten Rohren, zum Hof weiß, nach außen dunkelgrün"""
    x0, x1, z = 7.0, 11.8, 1.7
    if m.visible:
        for x in (x0, x1):
            m.tube('metall', [(x, -0.4, z), (x, 3.5, z)], 0.045, '#a3a9ab', 12 if m.full else 6)
    else:
        for x in (x0, x1):
            m.box('metall', (x - 0.08, -0.3, z - 0.08), (x + 0.08, 3.4, z + 0.08), '#ffffff', skip='y-')
        return
    t = np.linspace(0, 1, 25 if m.full else 7)
    # nach außen in Fassadenrichtung +z, x läuft dort nach rechts
    unten = [(x0 - 0.08 + (x1 - x0 + 0.16) * q, 3.0 + 0.34 * 4 * q * (1 - q)) for q in t]
    oben_ = [(a, b + 0.88) for a, b in unten]
    tafel = Polygon(unten + oben_[::-1])
    with m.at((0, 0, z + 0.05)):
        m.plate('lack', tafel, 0, 0.012, '#12402f')
        if m.full:
            for text, y in (('Herzlich', 3.86), ('Willkommen', 3.52)):
                with m.at((0, 0, 0.013)):
                    lettering(m, text, (x0 + x1) / 2, y, 0.22, '#eef0ea', 0.001)
    with m.at(((x0 + x1), 0, z - 0.05), 180):
        # x gespiegelt: die Tafel ist symmetrisch zur Mitte
        m.plate('lack', tafel, 0, 0.012, '#f1f1ee')
        if m.full:
            for text, y in (('Herzlich', 3.86), ('Willkommen', 3.52)):
                with m.at((0, 0, 0.013)):
                    lettering(m, text, (x0 + x1) / 2, y, 0.22, '#1d5b3c', 0.001)


def steg(m: Model):
    """Bohlensteg über den Graben vor dem Zaun, Geländer aus Rundholz"""
    # Richtung vom Tor zum Hauptweg, leicht schräg wie im Luftbild
    a, b = np.array((6.3, 10.6)), np.array((7.0, 15.8))
    r = (b - a) / np.linalg.norm(b - a)
    L = float(np.linalg.norm(b - a))
    with m.at((a[0], 0, a[1]), np.degrees(np.arctan2(r[0], r[1]))):
        # lokal: z läuft über den Steg, x quer
        y = 0.1
        if m.lod == 2:
            m.box('holz', (-1.0, y - 0.3, 0), (1.0, y + 0.05, L), '#ffffff')
            for s in (-1, 1):
                m.box('holz', (s * 0.98 - 0.05, y, 0.1), (s * 0.98 + 0.05, 1.0, L - 0.1), '#ffffff')
            return
        rng = np.random.default_rng(9)
        for s in (-0.8, 0.8):
            m.box('holz', (s - 0.1, y - 0.28, 0), (s + 0.1, y, L), '#5a5046')
        n = 26 if m.full else 5
        for i in range(n):
            z0, z1 = L * i / n + 0.004, L * (i + 1) / n - 0.004
            h = rng.uniform(0, 0.008)
            m.box('holz', (-1.02 + rng.normal(0, 0.012), y, z0), (1.02 + rng.normal(0, 0.012), y + 0.045 + h, z1), srgb('#9a9184') * rng.uniform(0.8, 1.15), bevel=0.004)
        k = 7 if m.full else 5
        for s in (-1, 1):
            q = s * 1.0
            m.tube('holz', [(q, 1.03, -0.25), (q + 0.01 * s, 1.06, L / 2), (q, 1.03, L + 0.25)], 0.055, '#7c7265', k)
            m.tube('holz', [(q, 0.55, 0.15), (q, 0.54, L - 0.15)], 0.04, '#6f665a', k)
            for z in (0.35, L / 2, L - 0.35):
                m.tube('holz', [(q, -0.6, z), (q, 1.02, z)], 0.06, '#5f564b', k)
                if m.full:
                    m.tube('holz', [(q + s * 0.42, -0.2, z), (q + s * 0.05, 0.6, z)], 0.045, '#5f564b', k)


def zaun(m: Model):
    """Staketenzaun am Graben mit zweiflügligem Tor am Steg"""
    z = 9.6
    staketen(m, [(-9.0, z), (4.9, z)], h=1.05, farbe='#8a7a66', saat=81, alt=0.8)
    staketen(m, [(7.7, z), (26.0, z)], h=1.05, farbe='#8a7a66', saat=82, alt=0.8)
    if not m.visible:
        return
    # Tor steht nach innen offen
    for x, w in ((4.95, 100), (7.65, -98)):
        s = 1 if x < 6 else -1
        with m.at((x, 0, z - 0.05), w if s > 0 else w):
            a, b = sorted((0.0, 1.3 * s))
            for y in (0.25, 0.85):
                m.box('holz', (a, y - 0.04, -0.02), (b, y + 0.04, 0.01), '#857b6d', bevel=0.005)
            if m.full:
                m.tube('holz', [(a + 0.03, 0.27, -0.03), (b - 0.03, 0.85, -0.03)], 0.03, '#857b6d', 4)
            n = 11 if m.full else 4
            for i in range(n):
                q = a + (b - a) * (i + 0.5) / n
                m.box('holz', (q - 0.02, 0.08, 0.01), (q + 0.02, 1.05, 0.03), srgb('#8b8173') * (0.88 + 0.07 * (i % 4)))


def radstaender(m: Model):
    """verzinkter Fahrradständer mit sechs Bügeln am Rand des Kieshofs"""
    if not m.visible:
        return
    with m.at((21.5, 0, 0.6), 0):
        rohr(m, [(-1.6, 0.05, 0.25), (1.6, 0.05, 0.25)], 0.02, '#a3a9ab')
        rohr(m, [(-1.6, 0.05, -0.25), (1.6, 0.05, -0.25)], 0.02, '#a3a9ab')
        if m.full:
            for i in range(6):
                x, h = -1.35 + i * 0.54, 0.62 if i % 2 else 0.42
                for d in (-0.045, 0.045):
                    m.tube('metall', [(x + d, 0.05, 0.25), (x + d, h * 0.7, 0.2), (x + d, h, 0.0), (x + d, h * 0.7, -0.18), (x + d, 0.05, -0.25)], 0.009, '#a9afb1', 5, caps=False)


def bauen(m: Model):
    schankhuette(m)
    remise(m)
    moebel(m)
    bogen(m)
    steg(m)
    zaun(m)
    radstaender(m)
