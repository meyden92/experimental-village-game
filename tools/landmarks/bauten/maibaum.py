"""Maibaum im Ortskern, 2025 aufgestellt, knapp 35 m hoch.

Aufbau nach Fotos der Freiwilligen Feuerwehr Karlshuld (nur angesehen), Standort nach seinem Schatten im Luftbild.
Abstände am Stamm sind aus der Perspektive geschätzt. Auf den Tafeln stehen freie Sinnbilder statt der Vereinswappen.
"""
import numpy as np
from shapely import affinity
from shapely.geometry import LineString, Point, Polygon, box as rect
from shapely.ops import unary_union

from bau import Model, srgb
from ort import Ort

IDS = {}
ORT = Ort((-72.4, -131.0), (-70.4, -129.0), 0.85, mitte=(-71.4, -130.0))
WEISS, BLAU, EISEN = '#f1f0ea', '#1f489c', '#17181a'
FUSS, HOEHE = 0.95, 35.0
R0, R1 = 0.27, 0.055


def radius(y):
    return R0 + (R1 - R0) * np.clip((np.asarray(y, float) - FUSS) / (HOEHE - FUSS), 0, 1) ** 0.9


def mantel(m: Model, a, y, farbe):
    """Gitter auf dem Stamm, a = Winkel, y = Höhe, beide [i, j]"""
    r = radius(y)
    P = np.stack([np.sin(a) * r, y, np.cos(a) * r], -1)
    N = np.stack([np.sin(a), np.zeros_like(a) + 0.007, np.cos(a)], -1)
    m.grid('putzglatt', P, N, farbe, a[0] * R0, y[:, 0])


def ring_band(m, y0, y1, farbe, seg):
    a, y = np.meshgrid(np.linspace(0, 2 * np.pi, seg + 1), [y0, y1])
    mantel(m, a, y, farbe)


def stamm(m: Model):
    seg = 28 if m.full else 10
    y = FUSS
    for h, f in ((0.62, BLAU), (0.22, WEISS), (0.16, BLAU), (0.12, WEISS)):
        ring_band(m, y, y + h, f, seg)
        y += h
    # Rauten: Gitter aus zwei schrägen Richtungen
    um, hoch, reihen = 6, 0.52, 5
    y0, y1 = y, y + hoch * reihen
    k = 4 if m.full else 1
    t = np.linspace(0, 1, k + 1)
    S, T = np.meshgrid(t, t)
    for i in range(um):
        for j in range(-1, 2 * reihen + 1):
            for farbe, versatz in ((BLAU, 0.0), (WEISS, 0.5)):
                if j % 2:
                    continue
                # Raute um (i + versatz, j / 2 + versatz), halbe Breite und Höhe 0,5
                u = i + versatz + (S - T) * 0.5
                v = j / 2 + versatz - 0.5 + (S + T) * 0.5
                yy = np.clip(y0 + v * hoch, y0, y1)
                if np.ptp(yy) > 1e-6:
                    mantel(m, u / um * 2 * np.pi, yy, farbe)
    y = y1
    for h, f in ((0.12, WEISS), (0.16, BLAU), (0.22, WEISS)):
        ring_band(m, y, y + h, f, seg)
        y += h
    # Schraubenband, nach oben etwas enger wie am Vorbild
    a = np.linspace(0, 2 * np.pi, seg + 1)
    grenzen = [y - 1.5]
    while grenzen[-1] < HOEHE:
        grenzen.append(grenzen[-1] + 0.56 - 0.22 * (grenzen[-1] - y) / (HOEHE - y))
    lauf = lambda i, s: grenzen[i] + (grenzen[min(i + 2, len(grenzen) - 1)] - grenzen[i]) * s
    for i in range(len(grenzen) - 3):
        unten, oben = lauf(i, a / (2 * np.pi)), lauf(i + 1, a / (2 * np.pi))
        Y = np.clip(np.stack([unten, oben]), y, HOEHE)
        if np.ptp(Y, axis=0).max() > 1e-6:
            mantel(m, np.stack([a, a]), Y, BLAU if i % 2 else WEISS)
    if m.full:
        # Trockenrisse
        rng = np.random.default_rng(4)
        for _ in range(26):
            w, u, l = rng.uniform(0, 2 * np.pi), rng.uniform(FUSS + 0.1, 9), rng.uniform(0.5, 1.8)
            q = np.linspace(0, 1, 6)
            w = w + np.cumsum(rng.normal(0, 0.012, 6))
            b = 0.004 * np.sin(q * np.pi) / R0 + 1e-4
            yy = u + q * l
            A, Y = np.stack([w - b, w + b], 1), np.stack([yy, yy], 1)
            r = radius(Y) + 0.0015
            m.grid('holz', np.stack([np.sin(A) * r, Y, np.cos(A) * r], -1), np.stack([np.sin(A), A * 0, np.cos(A)], -1), '#3a2f28', [0, 0.01], yy)
    m.ball('gold', (0, HOEHE + 0.1, 0), 0.13, '#d8a93a', 14)


def fuss(m: Model):
    if not m.visible:
        m.lathe('stein', [(0.5, -0.5), (0.5, 0.66), (0.63, 0.67), (0.63, 0.86), (0.0, 0.87)], (0, 0, 0), WEISS, 20)
        # An diesem Material klettert die Katze hinauf, bis unter die goldene Kugel.
        m.lathe('kletterbar', [*[(float(radius(y)), y) for y in np.linspace(FUSS - 0.1, HOEHE, 18)], (0.0, HOEHE + 0.01)], (0, 0, 0), WEISS, 24)
        return
    m.lathe('stein', [(0.5, -0.5), (0.5, 0.02), (0.5, 0.66)], (0, 0, 0), '#a9a49a', 32)
    m.lathe('stein', [(0.5, 0.66), (0.62, 0.66), (0.635, 0.68), (0.635, 0.84), (0.62, 0.86), (0.32, 0.87), (0.27, 0.95)], (0, 0, 0), '#b8b3a8', 32)


def ranke(m, ursprung, ex, ey, groesse, r=0.011, windungen=1.35, farbe=EISEN):
    """Eisenschnecke in der Ebene ex, ey"""
    if not m.full:
        return
    t = np.linspace(0, windungen * 2 * np.pi, 15)
    s = groesse * (1 - 0.8 * t / t[-1])
    ex, ey, o = (np.asarray(v, float) for v in (ex, ey, ursprung))
    p = [o + ex * (groesse - si * np.cos(ti)) + ey * si * np.sin(ti) for si, ti in zip(s, t)]
    m.tube('metall', p, r, farbe, 5)


def kranz(m: Model, y, R, h, aufhang, ketten=4):
    seg = 48 if m.full else 20
    a = np.linspace(0, 2 * np.pi, seg + 1)
    for yy in (y - h / 2, y + h / 2):
        prof = [(R - 0.02, yy - 0.03), (R + 0.02, yy - 0.03), (R + 0.02, yy + 0.03), (R - 0.02, yy + 0.03), (R - 0.02, yy - 0.03)]
        for p, q in zip(prof, prof[1:]):
            n = np.array((q[1] - p[1], -(q[0] - p[0])))
            n = n / np.linalg.norm(n)
            P = np.stack([np.stack([np.sin(a) * r, np.full(seg + 1, hh), np.cos(a) * r], -1) for r, hh in (p, q)])
            N = np.stack([np.stack([np.sin(a) * n[0], np.full(seg + 1, n[1]), np.cos(a) * n[0]], -1)] * 2)
            m.grid('metall', P, N, EISEN, a * R, [0, 0.05])
    n = max(8, round(2 * np.pi * R / 1.1))
    for i in range(n):
        w = 2 * np.pi * i / n
        c = np.array((np.sin(w) * R, y, np.cos(w) * R))
        m.tube('metall', [c - (0, h / 2, 0), c + (0, h / 2, 0)], 0.013, EISEN, 5)
        mitte = w + np.pi / n
        c = np.array((np.sin(mitte) * R, y, np.cos(mitte) * R))
        t = np.array((np.cos(mitte), 0, -np.sin(mitte)))
        up = np.array((0, 1.0, 0))
        g = h * 0.25
        for s in (-1, 1):
            ranke(m, c, t * s, up, g * 1.15)
            ranke(m, c, t * s, -up, g * 1.15)
            ranke(m, c + t * s * h * 0.5 + up * h * 0.1, t * s, up, g * 0.7)
            ranke(m, c + t * s * h * 0.5 - up * h * 0.1, t * s, -up, g * 0.7)
    # Ketten vom Stamm
    for i in range(ketten):
        w = 2 * np.pi * (i + 0.5) / ketten
        d = np.array((np.sin(w), 0, np.cos(w)))
        A, B = d * float(radius(aufhang)) + (0, aufhang, 0), d * R + (0, y + h / 2, 0)
        if not m.full:
            continue
        glieder = int(np.linalg.norm(B - A) / 0.1)
        for g in range(glieder):
            p, q = A + (B - A) * g / glieder, A + (B - A) * (g + 1.25) / glieder
            quer = np.cross(B - A, (0, 1, 0) if g % 2 else np.cross(B - A, (0, 1, 0)))
            quer = quer / np.linalg.norm(quer) * 0.017
            m.tube('metall', [p, p + (q - p) * 0.2 + quer, p + (q - p) * 0.8 + quer, q, p + (q - p) * 0.8 - quer, p + (q - p) * 0.2 - quer, p], 0.0055, '#a9adb0', 4, caps=False)


# ------------------------------------------------------------ Tafeln

SCHILD = Polygon([(-0.5, 0.42), (-0.42, 0.5), (0.42, 0.5), (0.5, 0.42), *[(0.5 * np.cos(t), -0.05 + 0.5 * np.sin(t)) for t in np.linspace(0, -np.pi, 21)]])
kreis = lambda x, y, r: Point(x, y).buffer(r, 12)
linie = lambda *p, b=0.03: LineString(p).buffer(b, 4)


def aehre(x, y, h, neig=0.0):
    g = [linie((0, 0), (0, h * 0.95), b=0.012)]
    for i in range(6):
        for s in (-1, 1):
            g.append(affinity.translate(affinity.rotate(affinity.scale(kreis(0, 0, 1), 0.022, 0.05), -s * 28), s * 0.034, h * (0.45 + 0.1 * i)))
    return affinity.translate(affinity.rotate(unary_union(g), neig, origin=(0, 0)), x, y)


def sinnbild(name):
    """[(Fläche, Farbe)] im Einheitsschild"""
    if name == 'aehren':
        return [(unary_union([aehre(0, -0.3, 0.62), aehre(0, -0.3, 0.58, 24), aehre(0, -0.3, 0.58, -24)]), '#d9a42c')]
    if name == 'kartoffel':
        g = [affinity.rotate(affinity.scale(kreis(0, 0, 1), 0.15, 0.1), w).buffer(0) for w in (20, -30, 5)]
        return [(unary_union([affinity.translate(q, x, y) for q, (x, y) in zip(g, ((-0.16, -0.15), (0.16, -0.13), (0, -0.28)))]), '#b08245'),
                (unary_union([linie((0, -0.05), (0, 0.32), b=0.014)] + [affinity.rotate(affinity.scale(kreis(s * 0.12, y, 1), 0.11, 0.05), s * 25) for s in (-1, 1) for y in (0.06, 0.2)] + [affinity.scale(kreis(0, 0.34, 1), 0.05, 0.08)]), '#3f7a34')]
    if name == 'birke':
        return [(kreis(-0.07, 0.17, 0.14).union(kreis(0.09, 0.2, 0.13)).union(kreis(0, 0.3, 0.12)).union(kreis(0.02, 0.06, 0.13)), '#4e8a3a'), (Polygon([(-0.03, -0.32), (0.04, -0.32), (0.02, 0.1), (-0.01, 0.1)]), '#efece2'),
                (rect(-0.34, -0.36, 0.34, -0.3), '#2b241d')]
    if name == 'kirche':
        return [(unary_union([rect(-0.06, -0.3, 0.3, 0.0), Polygon([(-0.06, 0), (0.12, 0.17), (0.3, 0)]), rect(-0.26, -0.3, -0.06, 0.18), Polygon([(-0.28, 0.18), (-0.16, 0.44), (-0.04, 0.18)])]), '#8fa9c4'),
                (rect(-0.19, -0.02, -0.13, 0.1).union(rect(0.02, -0.18, 0.07, -0.06)).union(rect(0.15, -0.18, 0.2, -0.06)), '#39424d')]
    if name == 'ball':
        c = [kreis(0, 0.02, 0.075)] + [kreis(0.22 * np.sin(w), 0.02 + 0.22 * np.cos(w), 0.055) for w in np.arange(5) * 2 * np.pi / 5]
        return [(kreis(0, 0.02, 0.29), '#f4f3ee'), (unary_union(c + [linie((0, 0.02), (0.22 * np.sin(w), 0.02 + 0.22 * np.cos(w)), b=0.01) for w in np.arange(5) * 2 * np.pi / 5]), '#17181a')]
    if name == 'horn':
        return [(kreis(0, 0, 0.24).difference(kreis(0, 0, 0.17)).union(Polygon([(0.1, -0.2), (0.34, -0.34), (0.4, -0.12), (0.2, -0.1)])).union(linie((-0.2, 0.1), (-0.33, 0.28), b=0.025)), '#d9a42c')]
    if name == 'scheibe':
        return [(kreis(0, 0, 0.32), '#f4f3ee'), (kreis(0, 0, 0.26).difference(kreis(0, 0, 0.2)), '#17181a'), (kreis(0, 0, 0.13), '#17181a'), (kreis(0, 0, 0.05), '#f4f3ee')]
    if name == 'fisch':
        return [(affinity.scale(kreis(-0.04, 0, 1), 0.27, 0.12).union(Polygon([(0.18, 0), (0.36, 0.15), (0.32, 0), (0.36, -0.15)])), '#cfd8dd'), (kreis(-0.2, 0.03, 0.022), '#17181a'),
                (unary_union([linie(*[(x, y + 0.02 * np.sin(x * 24)) for x in np.linspace(-0.32, 0.32, 24)], b=0.012) for y in (-0.24, -0.31)]), '#e9f0f4')]
    if name == 'helm':
        d = affinity.scale(kreis(0, 0, 1), 0.27, 0.27).intersection(rect(-1, 0, 1, 1))
        return [(d.union(Polygon([(-0.36, -0.07), (0.36, -0.07), (0.27, 0.02), (-0.27, 0.02)])), '#d9a42c'), (linie((0, 0.02), (0, 0.3), b=0.025), '#b5391f'), (linie((-0.3, -0.34), (0.3, -0.14), b=0.018).union(linie((0.3, -0.34), (-0.3, -0.14), b=0.018)), '#7a4b2a')]
    if name == 'pflug':
        return [(unary_union([linie((-0.34, 0.24), (-0.05, -0.06), (0.32, -0.06), b=0.026), Polygon([(-0.1, -0.08), (0.12, -0.08), (-0.02, -0.3), (-0.26, -0.3)]), kreis(0.26, -0.18, 0.11).difference(kreis(0.26, -0.18, 0.08)), linie((0.26, -0.18), (0.26, -0.06), b=0.02)]), '#d8d4c8')]
    raise KeyError(name)


#: (Grund, Rand, Sinnbild), von unten nach oben, links und rechts
TAFELN = [
    (('#cfe3cf', '#3c6b46', 'birke'), ('#b3271f', '#f1f0ea', 'helm')),
    (('#2f7a35', '#e3b43a', 'aehren'), ('#f1f0ea', '#1f489c', 'kirche')),
    (('#e3c52f', '#1c1c1c', 'ball'), ('#1f4a3a', '#cfd3cf', 'pflug')),
    (('#f1f0ea', '#1c1c1c', 'kartoffel'), ('#3f6fb0', '#f1f0ea', 'fisch')),
    (('#f1f0ea', '#b3271f', 'scheibe'), ('#1f489c', '#e3b43a', 'horn')),
    (('#f1f0ea', '#3c6b46', 'birke'), ('#e9e3cf', '#7a4b2a', 'aehren')),
    (('#f1f0ea', '#1f489c', 'ball'), ('#b3271f', '#e3b43a', 'horn')),
    (('#f1f0ea', '#b3271f', 'kartoffel'), ('#f1f0ea', '#1c1c1c', 'scheibe')),
    (('#5d93c9', '#f1f0ea', 'fisch'), ('#f1f0ea', '#3c6b46', 'pflug')),
]


def tafel(m: Model, x, y, breite, grund, rand, bild):
    """hängt mit zwei Kettchen an der Stange bei y, beidseitig bemalt"""
    b = breite
    for dreh in (0, 180):
        with m.at((x, y - 0.12 - b / 2, 0), dreh):
            s = affinity.scale(SCHILD, b, b, origin=(0, 0))
            m.plate('lack', s, 0, 0.011, rand)
            m.plate('lack', affinity.scale(SCHILD, b * 0.9, b * 0.9, origin=(0, 0)), 0.012, 0.012, grund, sides=False)
            if m.full:
                for i, (f, farbe) in enumerate(sinnbild(bild)):
                    m.plate('lack', affinity.scale(f, b, b, origin=(0, 0)), 0.013, 0.013 + 0.001 * i, farbe, sides=False)
    for s in (-1, 1):
        m.tube('metall', [(x + s * b * 0.36, y, 0), (x + s * b * 0.36, y - 0.14, 0)], 0.006, '#50555a', 5)


def arm(m: Model, y, weite, breite, links, rechts):
    m.box('metall', (-weite, y - 0.018, -0.018), (weite, y + 0.018, 0.018), EISEN)
    if m.full:
        for s in (-1, 1):
            e = np.array((s, 0, 0.0))
            up = np.array((0, 1.0, 0))
            r = float(radius(y))
            for d, g in ((r + 0.02, 0.15), (r + 0.36, 0.11), (r + 0.62, 0.08)):
                ranke(m, (s * d, y + 0.02, 0), e, up, g, 0.009)
            ranke(m, (s * (r + 0.02), y - 0.02, 0), e, -up, 0.11, 0.009)
            ranke(m, (s * (weite - 0.02), y + 0.02, 0), -e, up, 0.06, 0.008)
            m.tube('metall', [(s * r, y + 0.3, 0), (s * (r + 0.35), y + 0.2, 0), (s * (weite - 0.12), y + 0.02, 0)], 0.009, EISEN, 5)
        m.lathe('metall', [(float(radius(y)) + 0.012, y - 0.05), (float(radius(y)) + 0.012, y + 0.05)], (0, 0, 0), EISEN, 20)
    m_ = weite - breite * 0.56
    tafel(m, -m_, y, breite, *links)
    tafel(m, m_, y, breite, *rechts)


def fahne(m: Model, y, laenge, hoch, seite):
    r = float(radius(y))
    a = np.array((seite * r, y, 0))
    b = a + np.array((seite * np.cos(0.5), np.sin(0.5), 0)) * laenge
    m.tube('holz', [a, b], 0.03 if m.full else 0.031, WEISS, 7)
    # Tuch hängt am oberen Teil der Stange, leicht gefaltet
    n, k = (14, 5) if m.full else (3, 3)
    u = np.linspace(0.42, 0.98, n)
    v = np.linspace(0, 1, k)
    U, V = np.meshgrid(u, v)
    P = a + (b - a) * U[..., None]
    P[..., 1] -= V * hoch
    P[..., 0] -= seite * V * 0.12 * (1 - U)
    P[..., 2] += 0.07 * np.sin(U * 23 + V * 1.5) * V
    dx, dv = np.gradient(P, axis=1), np.gradient(P, axis=0)
    N = np.cross(dx, dv)
    N /= np.linalg.norm(N, axis=-1, keepdims=True)
    # Das Material `fahne` schwingt im Wind und liest in u den Abstand vom Halt in m.
    T = np.stack([V * hoch, U], -1)
    c = n // 2
    m.grid('fahne', P[:, :c + 1], N[:, :c + 1], WEISS if seite > 0 else BLAU, u[:c + 1], v, uv=T[:, :c + 1])
    m.grid('fahne', P[:, c:], N[:, c:], BLAU if seite > 0 else WEISS, u[c:], v, uv=T[:, c:])


def bauen(m: Model):
    fuss(m)
    if not m.visible:
        return
    stamm(m)
    kranz(m, 6.6, 2.35, 0.62, 9.0)
    kranz(m, 20.6, 1.35, 0.3, 21.9, 3)
    for i, y in enumerate((11.6, 13.35, 15.1, 16.85, 18.6, 22.6, 24.1, 25.6, 27.0)):
        arm(m, y, 1.75 - 0.07 * i, 0.98 - 0.035 * i, *TAFELN[i])
    for s in (-1, 1):
        fahne(m, 9.3, 1.7, 0.95, s)
        fahne(m, 28.2, 1.2, 0.6, s)
    # Stiftertafel am Fuß, ohne Namen
    if m.full:
        with m.at((0, 0, float(radius(1.7)) + 0.03)):
            f = affinity.translate(affinity.scale(SCHILD, 0.52, 0.56, origin=(0, 0)), 0, 1.72)
            m.plate('lack', f, -0.015, 0, '#e7e6e0', back=True)
            for i, (b, c) in enumerate(((0.26, '#2a2a2a'), (0.3, '#2a2a2a'), (0.12, '#2a2a2a'), (0.34, '#1f489c'), (0.24, '#2a2a2a'))):
                m.plate('lack', rect(-b / 2, 1.88 - i * 0.075, b / 2, 1.9 - i * 0.075), 0.001, 0.001, c, sides=False)
