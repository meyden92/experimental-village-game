"""Bauteile für Läden, Tankstellen und Gaststätten: Schaufenster mit Verkaufsraum, Schilder, Plakate, Einkaufswagen, Fahnen.

Namen stehen in schlichter Schrift, Logos der Marken gibt es nicht. Was hinter den Scheiben steht, ist erfunden.
"""
import numpy as np
from shapely.geometry import box as rect

from bau import Model, bars, lettering, ring, srgb

#: Verpackungen im Regal, bunt gemischt, aber nie grell
WARE = ['#b8352c', '#d8a628', '#2f6ea3', '#e6e1d4', '#4d8a45', '#c96a2b', '#7d3f6b', '#e9e9e6', '#8c5a34', '#3c4f8a', '#c9c17a', '#9b2f3f']
BROT = ['#b9803f', '#a5662b', '#c99655', '#8f5526', '#d2a869']


def farbe(code, mal):
    """dieselbe Farbe heller oder dunkler, linear"""
    return np.clip(srgb(code) * mal, 0, 1)


def flaeche(m: Model, mat, x0, y0, x1, y1, z, c):
    """Rechteck, das nach vorn zeigt; ohne Triangulierung, damit volle Regale schnell gebaut sind"""
    if x1 - x0 > 1e-3 and y1 - y0 > 1e-3:
        m.quad(mat, (x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z), c)


def regal(m: Model, x0, x1, y0, y1, z, r, ware=WARE, abstand=0.38, preise=True):
    """Regal mit Ware von x0 bis x1, die Böden liegen im Abstand übereinander"""
    flaeche(m, 'schaufenster', x0, y0, x1, y1, z - 0.24, '#8d8a82')
    y = y0 + 0.12
    while y + abstand * 0.7 < y1:
        flaeche(m, 'schaufenster', x0, y - 0.035, x1, y, z, '#d9d8d2')
        x = x0 + 0.02
        while x < x1 - 0.06:
            sorte, b = ware[r.integers(len(ware))], r.uniform(0.06, 0.17)
            h = abstand * r.uniform(0.45, 0.85)
            for _ in range(r.integers(2, 6)):
                if x + b > x1:
                    break
                flaeche(m, 'schaufenster', x, y, x + b - 0.008, y + h, z - 0.03 - r.uniform(0, 0.06), farbe(sorte, r.uniform(0.75, 1.1)))
                if h > 0.16:
                    flaeche(m, 'schaufenster', x + b * 0.15, y + h * 0.35, x + b * 0.8, y + h * 0.65, z - 0.024, farbe('#efeade', r.uniform(0.6, 1)))
                x += b
            x += r.uniform(0, 0.05)
        if preise:
            for q in np.arange(x0 + 0.1, x1 - 0.1, 0.31):
                flaeche(m, 'schaufenster', q, y - 0.034, q + 0.07, y - 0.004, z + 0.006, '#f3e27a' if r.random() < 0.2 else '#f4f3ee')
        y += abstand
    for x in (x0, x1 - 0.03):
        flaeche(m, 'schaufenster', x, y0, x + 0.03, y1, z + 0.004, '#c4c3bd')


def verkaufsraum(m: Model, x0, y0, x1, y1, tiefe=0.62, saat=1, art='regal', wand='#a9a293'):
    """Blick durch die Scheibe in einen hellen Laden. art: regal, brot, theke, gast, mode, buero"""
    r = np.random.default_rng(saat)
    if not m.full:
        flaeche(m, 'schaufenster', x0, y0, x1, y1, 0, '#6d675b')
        return
    M, t = 'schaufenster', -tiefe
    flaeche(m, M, x0, y0, x1, y1, t, wand)
    m.quad(M, (x0, y0, 0), (x1, y0, 0), (x1, y0, t), (x0, y0, t), '#b1a996')
    m.quad(M, (x0, y1, t), (x1, y1, t), (x1, y1, 0), (x0, y1, 0), '#d8d6cf')
    m.quad(M, (x0, y0, 0), (x0, y0, t), (x0, y1, t), (x0, y1, 0), farbe(wand, 0.8))
    m.quad(M, (x1, y0, t), (x1, y0, 0), (x1, y1, 0), (x1, y1, t), farbe(wand, 0.8))
    for x in np.arange(x0 + 0.4, x1 - 0.5, 1.7) if art != 'gast' else ():               # Leuchtbänder unter der Decke
        flaeche(m, M, x, y1 - 0.14, min(x + 1.25, x1), y1 - 0.09, -0.2, '#ffffff')
    if art == 'regal':
        x = x0 + r.uniform(0.05, 0.3)
        while x < x1 - 0.5:
            b = min(r.uniform(0.9, 1.35), x1 - x)
            regal(m, x, x + b, y0, min(y0 + r.uniform(1.5, 2.0), y1 - 0.25), t + 0.26, r)
            x += b + (0.02 if r.random() < 0.6 else r.uniform(0.4, 0.9))
    elif art == 'brot':
        regal(m, x0 + 0.1, x1 - 0.1, y0 + 1.05, min(y0 + 2.2, y1 - 0.2), t + 0.2, r, BROT, 0.36, False)
        theke(m, x0 + 0.1, x1 - 0.1, y0, -0.22, r, BROT)
    elif art == 'theke':
        for y in np.arange(y0 + 1.0, y1 - 0.4, 0.15):           # Fliesen
            flaeche(m, M, x0, y, x1, y + 0.004, t + 0.004, '#c9c7c0')
        m_ = np.arange(x0 + 0.3, x1 - 0.2, 0.22)
        flaeche(m, M, x0 + 0.2, y0 + 1.95, x1 - 0.2, y0 + 1.98, t + 0.08, '#c4c8c9')
        for x in m_:
            if r.random() < 0.75:
                h = r.uniform(0.2, 0.42)
                flaeche(m, M, x, y0 + 1.95 - h, x + r.uniform(0.05, 0.1), y0 + 1.95, t + 0.1, ['#7e2c22', '#a4513c', '#5d2a20'][r.integers(3)])
        theke(m, x0 + 0.1, x1 - 0.1, y0, -0.22, r, ['#a8433a', '#c47a6c', '#8a3027', '#d9b6a6', '#5f7a3c'])
    elif art == 'mode':
        flaeche(m, M, x0, y0 + 1.75, x1, y0 + 1.79, t + 0.2, '#8f9294')
        for x in np.arange(x0 + 0.1, x1 - 0.1, 0.09):
            flaeche(m, M, x, y0 + 1.72 - r.uniform(0.65, 1.0), x + 0.1, y0 + 1.72, t + 0.16 + r.uniform(0, 0.05), farbe(WARE[r.integers(len(WARE))], 0.7))
    elif art == 'gast':
        # Gaststube: Holztäfelung, Bilder, gedeckte Tische und Hängelampen
        flaeche(m, M, x0, y0, x1, y0 + 0.85, t + 0.006, '#4d3524')
        for x in np.arange(x0 + 0.15, x1, 0.3):
            flaeche(m, M, x, y0, x + 0.012, y0 + 0.85, t + 0.012, '#2f2017')
        for x in np.arange(x0 + 0.45, x1 - 0.4, 0.95):
            flaeche(m, M, x, y0 + 1.1, x + 0.36, y0 + 1.42, t + 0.012, '#3a2a1c')
            flaeche(m, M, x + 0.04, y0 + 1.14, x + 0.32, y0 + 1.38, t + 0.018, farbe(['#7a8a6a', '#8f7a55', '#6d7d8c'][r.integers(3)], 0.9))
        for x in np.arange(x0 + 0.35, x1 - 0.6, 1.25):
            flaeche(m, M, x, y0 + 0.14, x + 0.85, y0 + 0.2, t + 0.34, '#8a5f38')
            flaeche(m, M, x + 0.24, y0 + 0.2, x + 0.6, y0 + 0.215, t + 0.36, '#d9d2c0')
            for q in (0.12, 0.66):
                flaeche(m, M, x + q, y0 + 0.2, x + q + 0.07, y0 + 0.36, t + 0.35, '#d9a441')
            m.tube(M, [(x + 0.42, y1, t + 0.32), (x + 0.42, y1 - 0.5, t + 0.32)], 0.006, '#2a2420', 4)
            m.lathe(M, [(0.17, -0.12), (0.05, 0.02), (0.0, 0.03)], (x + 0.42, y1 - 0.52, t + 0.32), '#ffd98c', 12)
    else:
        flaeche(m, M, x0 + 0.3, y0 + 0.72, x1 - 0.3, y0 + 0.77, t + 0.3, '#7b5c40')
        for x in np.arange(x0 + 0.5, x1 - 0.5, 1.1):
            flaeche(m, M, x, y0 + 0.8, x + 0.5, y0 + 1.12, t + 0.28, '#23262a')


def theke(m: Model, x0, x1, y0, z, r, ware):
    """gläserne Auslage mit zwei Etagen"""
    M = 'schaufenster'
    flaeche(m, M, x0, y0, x1, y0 + 0.62, z, '#cfcbc2')
    flaeche(m, M, x0, y0 + 0.62, x1, y0 + 1.08, z - 0.1, '#e8e6df')
    for y in (y0 + 0.64, y0 + 0.86):
        x = x0 + 0.03
        while x < x1 - 0.1:
            b = r.uniform(0.09, 0.2)
            flaeche(m, M, x, y, min(x + b, x1), y + r.uniform(0.05, 0.12), z - 0.03, farbe(ware[r.integers(len(ware))], r.uniform(0.8, 1.15)))
            x += b + 0.015
        flaeche(m, M, x0, y - 0.02, x1, y, z, '#c4c8c9')
    flaeche(m, M, x0, y0 + 1.06, x1, y0 + 1.1, z + 0.01, '#aeb3b5')


def schaufenster(rahmen='#3a3d40', teile=3, kaempfer=None, saat=1, art='regal', tuer=None, breite=0.06, tiefe=0.62, plakate=0, farben=('#d9382c', '#f2c417')):
    """Füllung für wall(): Rahmen, Pfosten und dahinter der Laden. tuer: Nummer des Felds, das eine Glastür ist"""

    def build(m: Model, f):
        x0, y0, x1, y1 = f.bounds
        with m.at((0, 0, -0.05)):
            verkaufsraum(m, x0, y0, x1, y1, tiefe, saat, art)
        w = breite if m.full else breite * 1.6
        gitter = f.difference(f.buffer(-w, join_style='mitre')).union(bars(f, [i / teile for i in range(1, teile)], (kaempfer,) if kaempfer else (), w))
        m.plate('lack', gitter, -0.04, 0.03, rahmen, sides=m.full)
        if not m.full:
            return
        r = np.random.default_rng(saat + 77)
        if tuer is not None:
            for t in np.atleast_1d(tuer):
                a = x0 + (x1 - x0) * t / teile
                b = x0 + (x1 - x0) * (t + 1) / teile
                for s in (0.12,):
                    m.tube('metall', [(b - s, y0 + 0.75, 0.03), (b - s, y0 + 0.75, 0.075), (b - s, y0 + 1.45, 0.075), (b - s, y0 + 1.45, 0.03)], 0.014, '#c8cccc', 6)
                m.box('lack', (a, y0, -0.02), (b, y0 + 0.14, 0.035), rahmen)
                flaeche(m, 'stoff', a + 0.2, y0 + 1.25, a + 0.42, y0 + 1.55, 0.004, '#f1efe8')     # Öffnungszeiten
                for q in range(6):
                    flaeche(m, 'stoff', a + 0.23, y0 + 1.5 - q * 0.04, a + 0.23 + r.uniform(0.09, 0.16), y0 + 1.512 - q * 0.04, 0.009, '#55534e')
        for _ in range(plakate):
            t = r.integers(teile)
            if tuer is not None and t in np.atleast_1d(tuer):
                continue
            a = x0 + (x1 - x0) * t / teile + 0.12
            b = min(0.6, (x1 - x0) / teile - 0.24)
            plakat(m, a + r.uniform(0, max(0.0, (x1 - x0) / teile - 0.24 - b)), y0 + r.uniform(0.25, 0.9), b, b * 1.41, r, farben)

    return build


def plakat(m: Model, x, y, b, h, r, farben=('#d9382c', '#f2c417'), z=0.004):
    """Angebotszettel hinter der Scheibe: Farbfläche, Bild, großer Preis"""
    if not m.full:
        return
    c = farben[r.integers(len(farben))]
    flaeche(m, 'stoff', x, y, x + b, y + h, z, '#efece2')
    flaeche(m, 'stoff', x, y + h * 0.8, x + b, y + h, z + 0.006, c)
    flaeche(m, 'stoff', x + b * 0.12, y + h * 0.36, x + b * 0.88, y + h * 0.74, z + 0.006, farbe(WARE[r.integers(len(WARE))], 0.9))
    with m.at((0, 0, z + 0.006)):
        lettering(m, f'{r.integers(0, 9)}.{r.choice(("99", "49", "79", "29"))}', x + b * 0.5, y + h * 0.1, h * 0.17, '#c22a20' if c != '#d9382c' else '#1d1d1b', 0.002, width=b * 0.66)


def schild(m: Model, x0, y0, x1, y1, grund, text, schrift, hoehe=0.5, tief=0.12, kante='#8e9190', familie='DejaVu Sans', breite=None, kursiv=False, y=None):
    """Leuchtkasten mit schlichter Schrift, bei Nacht leuchtet er wie ein Schaufenster"""
    if not m.visible:
        return
    m.box('lack', (x0, y0, 0), (x1, y1, tief), kante, skip='z-z+')
    m.quad('schaufenster', (x0, y0, tief), (x1, y0, tief), (x1, y1, tief), (x0, y1, tief), grund)
    h = (y1 - y0) * hoehe
    zeilen = text.split('\n')
    for i, zeile in enumerate(zeilen):
        yy = (y0 + (y1 - y0 - h) / 2 if y is None else y) if len(zeilen) == 1 else y1 - (y1 - y0) * (i + 0.72) / len(zeilen)
        with m.at((0, 0, tief + 0.002)):
            lettering(m, zeile, (x0 + x1) / 2, yy, h if len(zeilen) == 1 else h / len(zeilen), schrift, 0.012, familie,
                      style='italic' if kursiv else 'normal', mat='schaufenster', width=breite)


def einkaufswagen(m: Model, x, z, yaw, n=1, griff='#c5231d'):
    """Wagen, n ineinandergeschoben entlang der Blickrichtung (nach +z)"""
    if not m.visible:
        with m.at((x, 0, z), yaw):
            m.box('metall', (-0.26, 0, -0.45), (0.26, 1.0, 0.45 + (n - 1) * 0.3), '#ffffff')
        return
    c = '#b4b8ba'
    with m.at((x, 0, z), yaw):
        for i in range(n):
            o = i * 0.3
            hinten, vorn = -0.42 + o, 0.45 + o
            P = lambda s, y, t: (s * (0.27 - 0.06 * t), y + 0.06 * (1 - t), hinten + (vorn - hinten) * t)
            if not m.full:
                m.box('metall', (-0.24, 0.5, hinten), (0.24, 0.95, vorn), c, skip='y-')
                continue
            for s in (-1, 1):
                m.tube('metall', [P(s, 0.95, 0), P(s, 0.88, 1), P(s, 0.52, 0.93)], 0.008, c, 5)
                m.tube('metall', [P(s, 0.95, 0), (s * 0.27, 0.2, hinten + 0.1), (s * 0.23, 0.17, vorn - 0.02)], 0.012, c, 5)
                for k in range(1, 7):
                    t = k / 7
                    m.tube('metall', [P(s, 0.94 - 0.07 * t, t), (s * 0.2, 0.52, hinten + (vorn - hinten) * t * 0.93)], 0.003, c, 3, caps=False)
                for y in (0.62, 0.74):
                    m.tube('metall', [P(s, y, 0.02), P(s, y - 0.02, 0.97)], 0.003, c, 3, caps=False)
                for zz in (hinten + 0.12, vorn - 0.05):
                    m.tube('stoff', [(s * 0.24 - 0.015, 0.065, zz), (s * 0.24 + 0.015, 0.065, zz)], 0.062, '#2a2a2a', 8)
                    m.tube('metall', [(s * 0.24, 0.07, zz), (s * 0.24, 0.19, zz)], 0.01, c, 4, caps=False)
            for k in range(9):
                q = -0.2 + 0.05 * k
                m.tube('metall', [(q, 0.52, hinten + 0.08), (q, 0.52, vorn - 0.06), (q * 1.02, 0.88, vorn)], 0.003, c, 3, caps=False)
            m.tube('metall', [P(-1, 0.88, 1), P(1, 0.88, 1)], 0.008, c, 5)
            m.tube('lack', [(-0.27, 1.02, hinten - 0.03), (0.27, 1.02, hinten - 0.03)], 0.017, griff, 7)
            for s in (-1, 1):
                m.tube('metall', [(s * 0.27, 1.02, hinten - 0.03), P(s, 0.95, 0)], 0.01, c, 5)


def fahnentuch(m: Model, ort, farbe, n, k, streifen):
    """Einlagiges Tuch im Material `fahne`: ort(u, v) liefert Punkte und den Abstand vom Halt in m, der in u der UV-Lage steht.

    streifen: Grenzen in v, an denen farbe(i) wechselt"""
    for i, (v0, v1) in enumerate(zip(streifen, streifen[1:])):
        U, V = np.meshgrid(np.linspace(0, 1, n + 1), np.linspace(v0, v1, max(1, round(k * (v1 - v0))) + 1))
        P, halt = ort(U, V)
        N = np.cross(np.gradient(P, axis=1), np.gradient(P, axis=0))
        N /= np.linalg.norm(N, axis=-1, keepdims=True)
        m.grid('fahne', P, N, farbe(i), U[0], V[:, 0], uv=np.stack([halt, V], -1))


def fahnenmast(m: Model, x, z, farben, saat, hoch=7.5, b=1.15, h=3.4, neigung=0.0, text=None, schrift='#ffffff'):
    """Mast mit Ausleger und hängender Fahne: farben von oben nach unten, text läuft senkrecht"""
    kopf = np.array((x + neigung * hoch, hoch, z))
    m.tube('metall', [(x, -0.4, z), tuple(kopf)], 0.045, '#d9dcda', 10, solid=True)
    if not m.visible or not farben:
        return
    r = np.random.default_rng(saat)
    ph = r.uniform(0, 6, 3)
    n, k = (10, 24) if m.full else (3, 5)

    def ort(u, v):
        y = hoch - 0.15 - v * h
        P = np.stack([x + neigung * y + 0.06 + u * b * (1 - 0.12 * v), y, z + (0.05 + 0.1 * v) * np.sin(u * 5 + v * 3.5 + ph[0])], -1)
        return P, b * np.sqrt(u * v)

    fahnentuch(m, ort, lambda i: farben[i], n, k, np.linspace(0, 1, len(farben) + 1))
    m.tube('metall', [tuple(kopf - (0, 0.145, 0)), tuple(kopf + (b + 0.1, -0.145, 0))], 0.014, '#cfd2cf', 5)


def aufsteller(m: Model, x, z, yaw, farben=('#2f3a35', '#e9e4d6'), saat=1):
    """Klapptafel auf dem Gehweg"""
    if not m.visible:
        with m.at((x, 0, z), yaw):
            m.box('putz', (-0.3, 0, -0.25), (0.3, 1.0, 0.25), '#ffffff')
        return
    r = np.random.default_rng(saat)
    for s in (0, 180):
        with m.at((x, 0, z), yaw + s):
            neig = np.array((0, 0.97, -0.24))
            neig /= np.linalg.norm(neig)
            with m.at((0, 0.02, 0.26), axes=((1, 0, 0), tuple(neig), tuple(np.cross((1, 0, 0), neig)))):
                m.box('holz', (-0.32, 0, -0.02), (0.32, 1.05, 0.012), '#7a5533')
                flaeche(m, 'stoff', -0.27, 0.12, 0.27, 1.0, 0.018, farben[0])
                if m.full:
                    for q in range(6):
                        b = r.uniform(0.15, 0.4)
                        flaeche(m, 'stoff', -b / 2, 0.88 - q * 0.12, b / 2, 0.88 - q * 0.12 + r.uniform(0.02, 0.05), 0.024, farben[1])


def abfalleimer(m: Model, x, z, c='#5c6264'):
    m.lathe('metall', [(0.17, 0.12), (0.2, 0.16), (0.21, 0.85), (0.23, 0.87), (0.16, 0.9), (0.0, 0.84)], (x, 0, z), c, 16)
    m.tube('metall', [(x, 0, z), (x, 0.14, z)], 0.05, c, 8)


def fahrradstaender(m: Model, x, z, yaw, n=5):
    if not m.visible:
        return
    with m.at((x, 0, z), yaw):
        for i in range(n):
            q = (i - (n - 1) / 2) * 0.55
            m.tube('metall', [(q, 0.02, 0.25), (q, 0.45, 0.25), (q, 0.45, -0.2), (q, 0.02, -0.2)], 0.014, '#aeb3b5', 6)
        m.tube('metall', [(-n * 0.28, 0.03, -0.2), (n * 0.28, 0.03, -0.2)], 0.02, '#9ba0a2', 6)


def klimageraet(m: Model, x, y):
    """Außengerät an der aktuellen Wand"""
    if not m.visible:
        return
    m.box('lack', (x - 0.45, y, 0.08), (x + 0.45, y + 0.62, 0.42), '#dfe0dc', bevel=0.02)
    if m.full:
        t = np.linspace(0, 2 * np.pi, 21)
        for k in np.linspace(0.05, 0.25, 6):
            m.tube('metall', [(x - 0.12 + k * np.cos(a), y + 0.31 + k * np.sin(a), 0.43) for a in t], 0.005, '#4c5052', 3, caps=False)
        for s in (-0.3, 0.3):
            m.box('metall', (x + s - 0.02, y - 0.05, 0), (x + s + 0.02, y, 0.42), '#b9bcbc')


def vordach(m: Model, x0, x1, y, tief, dick=0.22, c='#b9b6ae', kante=None):
    """Kragplatte an der aktuellen Wand"""
    m.box('putzglatt', (x0, y, -0.05), (x1, y + dick, tief), c, bevel=0.01, skip='z-')
    if m.visible:
        m.box('metall', (x0 - 0.02, y + dick - 0.04, 0), (x1 + 0.02, y + dick + 0.02, tief + 0.02), kante or '#7b7d7a')


def glasbausteine(m: Model, f):
    """Band aus Glasbausteinen"""
    x0, y0, x1, y1 = f.bounds
    flaeche(m, 'schaufenster', x0, y0, x1, y1, 0, '#8b9490')
    if m.full:
        a = 0.2
        spalten, zeilen = max(1, round((x1 - x0) / a)), max(1, round((y1 - y0) / a))
        m.plate('putzglatt', bars(f, [i / spalten for i in range(spalten + 1)], [i / zeilen for i in range(zeilen + 1)], 0.02), 0, 0.012, '#c9c8c1')


def rollo(c='#e9e8e3', stand=0.5, fenster=None):
    """Fenster mit halb heruntergelassenem Rollladen"""

    def build(m: Model, f):
        x0, y0, x1, y1 = f.bounds
        if fenster:
            fenster(m, f)
        if m.full:
            for y in np.arange(y1 - (y1 - y0) * stand, y1, 0.05):
                m.box('lack', (x0, y, 0.035), (x1, min(y + 0.046, y1), 0.05), c, skip='z-x-x+')
        elif stand > 0:
            flaeche(m, 'lack', x0, y1 - (y1 - y0) * stand, x1, y1, 0.03, c)

    return build


def tuer(c='#6a6f70', glas=True):
    """einfache Nebentür mit Glasausschnitt"""

    def build(m: Model, f):
        x0, y0, x1, y1 = f.bounds
        m.plate('lack', f, -0.02, 0, c, sides=False)
        if m.full:
            m.plate('lack', ring(f.buffer(-0.06, join_style='mitre'), 0.06), 0, 0.03, farbe(c, 1.2))
            if glas:
                m.plate('glas', rect(x0 + 0.2, y0 + 1.0, x1 - 0.2, y1 - 0.2), 0.006, 0.006, '#ffffff', sides=False)
            m.tube('metall', [(x1 - 0.14, y0 + 1.03, 0), (x1 - 0.14, y0 + 1.03, 0.05), (x1 - 0.27, y0 + 1.03, 0.05)], 0.011, '#c3c6c6', 6)

    return build


def pflanzenstand(m: Model, x, z, yaw, laenge=1.8, saat=1, art='blumen'):
    """zweistufiger Stand vor der Tür: Blumentöpfe oder Obstkisten"""
    if not m.visible:
        with m.at((x, 0, z), yaw):
            m.box('putz', (-laenge / 2, 0, -0.4), (laenge / 2, 0.85, 0.4), '#ffffff')
        return
    r = np.random.default_rng(saat)
    with m.at((x, 0, z), yaw):
        for y, zz in ((0.42, 0.18), (0.78, -0.2)):
            m.box('holz', (-laenge / 2, y - 0.04, zz - 0.2), (laenge / 2, y, zz + 0.2), '#9a7447')
        for s in (-1, 1):
            m.box('holz', (s * (laenge / 2 - 0.05) - 0.03, 0, -0.38), (s * (laenge / 2 - 0.05) + 0.03, 0.76, -0.32), '#80603b')
            m.box('holz', (s * (laenge / 2 - 0.05) - 0.03, 0, 0.3), (s * (laenge / 2 - 0.05) + 0.03, 0.4, 0.36), '#80603b')
        if not m.full:
            m.box('stoff', (-laenge / 2, 0.42, 0), (laenge / 2, 0.66, 0.36), '#6f7a45')
            return
        for y, zz in ((0.42, 0.18), (0.78, -0.2)):
            q = -laenge / 2 + 0.13
            while q < laenge / 2 - 0.1:
                if art == 'obst':
                    c = ['#b8372a', '#d99a2b', '#6f8f3a', '#d8c04a', '#a84b2a'][r.integers(5)]
                    m.box('holz', (q - 0.12, y, zz - 0.17), (q + 0.24, y + 0.1, zz + 0.17), '#c09a62', skip='y+')
                    for _ in range(16):
                        m.ball('stoff', (q + r.uniform(-0.08, 0.2), y + 0.1 + r.uniform(-0.01, 0.035), zz + r.uniform(-0.12, 0.13)), 0.038, farbe(c, r.uniform(0.75, 1.15)), 7)
                    q += 0.4
                else:
                    m.lathe('putzglatt', [(0.045, 0), (0.065, 0.11), (0.055, 0.11)], (q, y, zz), ['#9c5a3c', '#3d3f3c', '#b7a88c'][r.integers(3)], 9)
                    bl = ['#d8425a', '#e8c53a', '#e9e4ee', '#9a5cb0', '#e0762f'][r.integers(5)]
                    for k in range(22):
                        w, d = r.uniform(0, 6.28), 0.11 * r.uniform(0, 1) ** 0.5
                        o = np.array((q + d * np.cos(w), y + 0.12 + r.uniform(0.02, 0.14) * (1.3 - d * 5), zz + d * np.sin(w)))
                        a = r.uniform(0, 6.28)
                        u, v = np.array((np.cos(a), 0.2, np.sin(a))) * 0.028, np.array((-np.sin(a) * 0.6, 0.75, np.cos(a) * 0.6)) * 0.028
                        c = bl if k % 2 else ['#4d6b34', '#3c5a2c'][r.integers(2)]
                        m.quad('stoff', o - u - v, o + u - v, o + u + v, o - u + v, c)
                        m.quad('stoff', o - u + v, o + u + v, o + u - v, o - u - v, c)
                    q += r.uniform(0.19, 0.27)


def scheibe(m: Model, mat, x, y, r, z, c, seg=16):
    """Kreisscheibe an der aktuellen Wand"""
    w = np.linspace(0, 2 * np.pi, seg + 1)
    P = np.column_stack((x + r * np.cos(w), y + r * np.sin(w), np.full(seg + 1, z)))
    for i in range(0, seg, 2):
        m.quad(mat, (x, y, z), P[i], P[i + 1], P[(i + 2) % (seg + 1)], c)


def speisetafel(m: Model, x0, y0, x1, y1, z, saat, grund='#f3ead8'):
    """Tafel mit Bildern der Gerichte: Teller, Pizza, Fladenbrot"""
    r = np.random.default_rng(saat)
    flaeche(m, 'schaufenster', x0, y0, x1, y1, z, grund)
    if not m.full:
        return
    b, h = x1 - x0, y1 - y0
    d = min(b, h) if max(b, h) < 1.6 * min(b, h) else min(b, h)
    n = max(1, int(round(max(b, h) / d)))
    for i in range(n):
        u = (i + 0.5) / n
        x, y = (x0 + b * u, (y0 + y1) / 2) if b >= h else ((x0 + x1) / 2, y0 + h * u)
        R = d * 0.42
        scheibe(m, 'schaufenster', x, y, R, z + 0.004, '#c98b4a' if r.random() < 0.6 else '#e9e7e0')
        scheibe(m, 'schaufenster', x, y, R * 0.84, z + 0.008, ('#d9a441', '#b5452c', '#c4813c')[r.integers(3)])
        for k in range(11):
            w, q = r.uniform(0, 6.28), R * 0.66 * r.random() ** 0.5
            scheibe(m, 'schaufenster', x + q * np.cos(w), y + q * np.sin(w), R * r.uniform(0.08, 0.17), z + 0.012 + 0.0045 * (k % 3),
                    ('#a8321f', '#5f8a35', '#f0e3c0', '#7a3a1e', '#d8c04a')[r.integers(5)], 8)


def stuhl(m: Model, x, z, yaw, c='#7a5a3a'):
    with m.at((x, 0, z), yaw):
        if not m.full:
            m.box('holz', (-0.2, 0.38, -0.2), (0.2, 0.46, 0.2), c)
            m.box('holz', (-0.2, 0.46, -0.22), (0.2, 0.86, -0.18), c)
            return
        for a in (-0.18, 0.18):
            m.tube('metall', [(a, 0, 0.2), (a, 0.44, 0.17), (a, 0.44, -0.17), (a, 0.88, -0.25)], 0.012, '#55595b', 6)
            m.tube('metall', [(a, 0, -0.24), (a, 0.44, -0.15)], 0.012, '#55595b', 6)
        for k in range(5):
            q = -0.17 + 0.085 * k
            m.box('holz', (-0.2, 0.445, q - 0.035), (0.2, 0.462, q + 0.035), c)
        for k in range(3):
            m.box('holz', (-0.2, 0.58 + 0.1 * k, -0.225 - 0.012 * k), (0.2, 0.65 + 0.1 * k, -0.21 - 0.012 * k), c)


def tischgruppe(m: Model, x, z, yaw=0, n=4, schirm=None, saat=1, c='#7a5a3a'):
    """Tisch mit Stühlen im Freien, `schirm` = Farbe des aufgespannten Schirms"""
    r = np.random.default_rng(saat)
    with m.at((x, 0, z), yaw):
        if not m.visible:
            m.box('holz', (-0.4, 0, -0.4), (0.4, 0.74, 0.4), '#ffffff')
            return
        m.box('holz', (-0.4, 0.71, -0.4), (0.4, 0.74, 0.4), c, bevel=0.008)
        m.tube('metall', [(0, 0.02, 0), (0, 0.71, 0)], 0.03, '#4c5052', 8)
        m.tube('metall', [(0, 0, 0), (0, 0.03, 0)], 0.24, '#4c5052', 14)
        for i in range(n):
            w = 360 / n * i
            a = np.radians(w)
            stuhl(m, 0.68 * np.sin(a) + r.uniform(-0.05, 0.05), 0.68 * np.cos(a), w + 180 + r.uniform(-14, 14), c)
        if m.full:
            m.lathe('putzglatt', [(0.0, 0.0), (0.05, 0.0), (0.045, 0.06), (0.036, 0.06)], (0.12, 0.74, 0.1), '#d9d5ca', 10)
            m.box('stoff', (-0.22, 0.741, -0.05), (-0.06, 0.755, 0.17), '#a5372a')
        if schirm:
            m.tube('metall', [(0, 0.7, 0), (0, 2.45, 0)], 0.02, '#b9bdbe', 8)
            k = 8
            for i in range(k):
                a0, a1 = 2 * np.pi * i / k, 2 * np.pi * (i + 1) / k
                P0, P1 = (1.35 * np.cos(a0), 2.12, 1.35 * np.sin(a0)), (1.35 * np.cos(a1), 2.12, 1.35 * np.sin(a1))
                T = (0, 2.5, 0)
                f = schirm if i % 2 or m.lod else farbe(schirm, 0.93)
                m.quad('stoff', P1, P0, T, T, f)
                m.quad('stoff', P0, P1, T, T, farbe(schirm, 0.8))
                U0, U1 = (P0[0], 1.97, P0[2]), (P1[0], 1.97, P1[2])
                m.quad('stoff', U1, U0, P0, P1, f)
                m.quad('stoff', U0, U1, P1, P0, f)


def lattenzaun(m: Model, a, b, h=0.95, c='#a58a62', pfosten='#e9e7e0'):
    """Holzlattenzaun zwischen zwei hellen Pfosten"""
    with m.facing(a, b) as l:
        for q in (0.0, l):
            m.box('putzglatt', (q - 0.16, -0.4, -0.16), (q + 0.16, h + 0.12, 0.16), pfosten, bevel=0.015)
        if not m.visible:
            m.box('holz', (0, 0, -0.04), (l, h, 0.04), '#ffffff')
            return
        for y in (0.22, h - 0.25):
            m.box('holz', (0.16, y, -0.05), (l - 0.16, y + 0.08, -0.012), farbe(c, 0.85))
        r = np.random.default_rng(int(l * 100))
        q = 0.22
        while q < l - 0.28:
            d = r.uniform(-0.02, 0.02)
            m.box('holz', (q, 0.06, -0.012), (q + 0.085, h + d, 0.012), farbe(c, r.uniform(0.85, 1.1)))
            q += 0.125 if m.full else 0.25


def mastschild(m: Model, x, z, yaw, b, y0, y1, grund, zeilen, schrift='#f4f2ea', pfosten='#e4e2da', familie='DejaVu Sans'):
    """Tafel zwischen zwei Pfosten, beidseitig beschriftet. zeilen = (Text, Höhe als Anteil)"""
    with m.at((x, 0, z), yaw):
        for q in (-b / 2 - 0.06, b / 2 + 0.06):
            m.box('lack', (q - 0.06, -0.5, -0.06), (q + 0.06, y1 + 0.06, 0.06), pfosten)
        m.box('lack', (-b / 2, y0, -0.05), (b / 2, y1, 0.05), pfosten)
        if not m.visible:
            return
        for s in (0, 180):
            with m.at((0, 0, 0), s):
                flaeche(m, 'schaufenster', -b / 2 + 0.03, y0 + 0.03, b / 2 - 0.03, y1 - 0.03, 0.055, grund)
                if m.full:
                    y = y1 - 0.06
                    for t, an in zeilen:
                        hh = an * (y1 - y0)
                        y -= hh * 1.25 + 0.05 * (y1 - y0)
                        with m.at((0, 0, 0.06)):
                            lettering(m, t, 0, y, hh, schrift, 0.002, familie, mat='schaufenster', width=min(b * 0.86, hh * 0.86 * len(t)))
