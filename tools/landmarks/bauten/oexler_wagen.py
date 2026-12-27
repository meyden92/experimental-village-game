"""Alte Wagen und Geräte in der offenen Hütte neben dem Öxler Hof.

Nach einem Foto von Xocolatl (CC BY-SA 4.0, nur angesehen): langer Kastenwagen, Karren mit roten Felgen, dunkler Wagen
mit Leitern, dazu Schemel, Brennholz, Zinkwanne und Waschkessel. Maße geschätzt, abgewandte Seiten ergänzt.
Achsen der Hütte: x entlang der offenen Seite nach Westen, -z nach hinten.
"""
import numpy as np
from shapely.geometry import Polygon

from bau import Model, srgb, unit
from bauten.oexler_hof import ORT as HOF, rahmen
from bauten.oexler_stadel import ALT, EISEN, GRAU, balken, halme, rad

IDS = []
NUR_NAH = True
ORT = HOF
B = 0.0
BLEICH, HOLZ, DUNKEL = '#9b9994', '#857e74', '#5c5852'


def tafel(m: Model, unten, oben, z0, z1, d0, d1, farbe, saat, mat='holz', dicke=0.028):
    """Schräges Brett einer Wagenwand: Unterkante bei unten (x, y), Oberkante bei oben, längs von z0 bis z1; d0 und d1 schrägen die Enden ab"""
    u, o = np.array((*unten, 0.0)), np.array((*oben, 0.0))
    n = unit(o - u)
    h = float(np.linalg.norm(o - u))
    # Länge nach y, damit die Maserung am Brett entlangläuft
    with m.at(tuple(u), axes=(tuple(n), (0, 0, 1), tuple(np.cross(n, (0, 0, 1))))):
        g = np.random.default_rng(saat)
        zahl = 12 if m.full else 1
        ts = np.linspace(0, 1, zahl + 1)
        # Oberkante leicht ausgefranst, die Enden laufen schräg nach außen
        kante = [(z1 + d1 - (z1 + d1 - z0 + d0) * t, h - (g.uniform(0, 0.012) if m.full else 0)) for t in ts]
        m.plate(mat, Polygon([(b, a) for a, b in ((z0, 0), (z1, 0), *kante)]), -dicke / 2, dicke / 2, srgb(farbe) * g.uniform(0.86, 1.1), back=True)


def kastenwagen(m: Model, x, z, yaw):
    """Langer Wagen mit schrägen Bretterwänden, Streben und Rungen. Die Deichsel zeigt nach +z"""
    with m.at((x, B, z), yaw):
        if m.lod == 2:
            m.box('holz', (-0.72, 0, -1.7), (0.72, 0.78, 1.6), ALT, skip='y-')
            for q in (-1, 1):
                m.box('holz', (q * 0.52, 0.78, -1.75), (q * 0.76, 1.33, 1.7), ALT, skip='y-')
                m.box('holz', (-0.52, 0.78, q * 1.6 - 0.03), (0.52, 1.3, q * 1.6 + 0.03), ALT, skip='y-')
            return
        hinten, vorn = (-1.25, 0.54), (1.22, 0.44)
        for zz, R in (hinten, vorn):
            for s in (-1, 1):
                rad(m, (s * 0.72, R, zz), 0, R, 12, '#878074', 0.06)
            m.tube('metall', [(-0.95, R, zz), (0.95, R, zz)], 0.032, EISEN, 10)
            balken(m, (-0.6, R + 0.05, zz), (0.6, R + 0.05, zz), 0.14, 0.17, HOLZ)
            balken(m, (-0.66, 0.68, zz), (0.66, 0.68, zz), 0.12, 0.12, HOLZ)
        # Langbaum, Deichselarme, Deichsel mit Eisenschuh, Bremsbalken
        balken(m, (0, 0.52, -1.75), (0, 0.5, 1.45), 0.11, 0.12, HOLZ)
        for s in (-1, 1):
            balken(m, (s * 0.38, 0.56, -1.5), (s * 0.38, 0.54, 1.0), 0.07, 0.08, HOLZ, 0.012)
            balken(m, (s * 0.3, 0.42, 0.75), (s * 0.12, 0.42, 1.9), 0.07, 0.09, '#94897a', 0.012)
            balken(m, (s * 0.62, 0.3, 0.72), (s * 0.62, 0.52, 0.72), 0.09, 0.14, '#94897a', 0.012)
        balken(m, (0, 0.42, 1.55), (0, 0.44, 2.65), 0.1, 0.11, '#7d7263', 0.018)
        balken(m, (-0.66, 0.38, 0.72), (0.66, 0.38, 0.72), 0.08, 0.08, HOLZ, 0.012)
        if m.full:
            for zz in (1.75, 2.35, 2.58):
                m.box('metall', (-0.062, 0.37, zz), (0.062, 0.5, zz + 0.05), EISEN, bevel=0.004)
            t = np.linspace(0, 2 * np.pi, 13)
            m.tube('metall', [(0.05 * np.cos(q), 0.44, 2.7 + 0.05 * np.sin(q)) for q in t], 0.011, EISEN, 6, caps=False)
        # Kasten: Boden, je drei Bretter, oben das dunklere
        g = np.random.default_rng(301)
        for i in range(5):
            m.box('holz', (-0.48 + i * 0.193, 0.745, -1.6), (-0.48 + i * 0.193 + 0.186, 0.775, 1.5), srgb('#8f8778') * g.uniform(0.85, 1.08), bevel=0.005)
        fuss, kopf = np.array((0.5, 0.76)), np.array((0.76, 1.34))
        q = lambda t: fuss + (kopf - fuss) * t
        for s in (-1, 1):
            for i, (a, b, f) in enumerate(((0.0, 0.332, BLEICH), (0.336, 0.684, '#a19f9a'), (0.688, 1.0, '#837a6e'))):
                za, zb = -1.6 - 0.2 * a, 1.5 + 0.28 * a
                tafel(m, (s * q(a)[0], q(a)[1]), (s * q(b)[0], q(b)[1]), za, zb, 0.2 * (b - a), 0.28 * (b - a), f, 310 + i + 3 * (s > 0))
            aus = lambda t, zz, d=0.032: (s * (q(t)[0] + d * 0.91), q(t)[1] - d * 0.41, zz)
            # Streben wie ein stumpfes A, senkrechte Leisten
            for a, b in ((aus(0.03, -1.05), aus(0.66, -0.08)), (aus(0.03, 1.12), aus(0.66, 0.12)), (aus(0.02, 0.0), aus(0.66, 0.02)), (aus(0.02, -1.42), aus(0.68, -1.42))):
                brett(m, a, b, 0.095, 0.022, '#a8a6a0', (s * 0.91, -0.41, 0))
            for zz in (-0.98, 0.95):                               # Eisenbänder am obersten Brett
                brett(m, aus(0.56, zz), aus(0.99, zz), 0.035, 0.014, '#6e5343', (s * 0.91, -0.41, 0))
            for zz, schief in ((-1.25, -0.05), (1.22, 0.1)):       # Rungen, oben über den Rand
                balken(m, aus(-0.1, zz, 0.075), aus(1.3, zz + schief, 0.075), 0.055, 0.075, '#85796a', 0.012)
                if zz < 0:
                    balken(m, aus(0.1, zz + 0.09, 0.07), aus(1.2, zz - 0.02, 0.07), 0.045, 0.05, '#6c5f52', 0.01)
            if m.full:
                for zz in (-1.4, -0.6, 0.4, 1.35):
                    for t in (0.12, 0.45, 0.8):
                        p = aus(t, zz, 0.02)
                        m.box('metall', (p[0] - 0.008, p[1] - 0.008, zz - 0.008), (p[0] + 0.008, p[1] + 0.008, zz + 0.008), '#4b3d34')
        for zz, d in ((-1.62, -1), (1.55, 1)):                     # Stirnbretter
            for a, b in ((0.0, 0.33), (0.345, 0.68), (0.695, 0.95)):
                form = Polygon([(-q(a)[0], q(a)[1]), (q(a)[0], q(a)[1]), (q(b)[0], q(b)[1]), (-q(b)[0], q(b)[1])])
                m.plate('holz', form, zz - 0.014, zz + 0.014, srgb(BLEICH) * g.uniform(0.85, 1.05), back=True)
        halme(m, (0, 0.79, 0), (0.2, 0.004, 0.8), 260, 302, 0.05)


def brett(m: Model, a, b, breit, dick, farbe, normale):
    """Flache Leiste von a nach b auf einer schrägen Wand"""
    if not m.visible:
        return
    a, b = np.array(a, float), np.array(b, float)
    y = unit(b - a)
    z = unit(np.array(normale, float) - y * float(np.dot(normale, y)))
    x = np.cross(y, z)
    with m.at(tuple(a), axes=(tuple(x), tuple(y), tuple(z))):
        m.box('holz', (-breit / 2, 0, -dick / 2), (breit / 2, float(np.linalg.norm(b - a)), dick / 2), srgb(farbe), bevel=0.004)


def reifen(m: Model, x, y, z, R):
    """Gummirad mit roter Speichenfelge, Achse nach x"""
    if not m.visible:
        return
    with m.at((x, y, z), axes=((0, 1, 0), (1, 0, 0), (0, 0, -1))):
        seg, b = (40 if m.full else 12), 0.075
        w = np.linspace(-0.5 * np.pi, 0.5 * np.pi, 9)
        flanke = [(R - 0.13, -b * 0.8)] + [(R - 0.07 + 0.07 * np.cos(q), b * np.sin(q)) for q in w] + [(R - 0.13, b * 0.8), (R - 0.13, -b * 0.8)]
        m.lathe('stoff', flanke, (0, 0, 0), '#34322f', seg)
        m.lathe('lack', [(R - 0.16, -b * 0.8), (R - 0.125, -b * 0.85), (R - 0.125, b * 0.85), (R - 0.16, b * 0.8), (R - 0.16, -b * 0.8)], (0, 0, 0), '#86343a', seg)
        for q in np.linspace(0, 2 * np.pi, 11)[:-1]:
            p = np.array((np.cos(q), 0, np.sin(q)))
            m.tube('lack', [tuple(p * 0.04), tuple(p * (R - 0.15))], 0.019 if m.full else 0.032, '#8e383d', 6, caps=False)
        m.lathe('metall', [(0, -0.1), (0.05, -0.1), (0.062, -0.04), (0.062, 0.05), (0.045, 0.11), (0, 0.11)], (0, 0, 0), '#4c3b36', 14)


def karren(m: Model, x, z, yaw):
    """Zweirädriger Karren mit trichterförmigem Kasten, Deichsel nach +z"""
    with m.at((x, B, z), yaw):
        if m.lod == 2:
            m.box('holz', (-0.7, 0, -0.9), (0.7, 1.25, 0.8), ALT, skip='y-')
            return
        for s in (-1, 1):
            reifen(m, s * 0.68, 0.36, -0.1, 0.36)
            balken(m, (s * 0.3, 0.5, -0.85), (s * 0.26, 0.5, 0.9), 0.08, 0.1, DUNKEL)
        m.tube('metall', [(-0.72, 0.36, -0.1), (0.72, 0.36, -0.1)], 0.028, EISEN, 9)
        balken(m, (-0.5, 0.42, -0.1), (0.5, 0.42, -0.1), 0.11, 0.1, DUNKEL)
        unten, oben, y0, y1 = (0.3, 0.42), (0.62, 0.78), 0.58, 1.2
        g = np.random.default_rng(320)
        n = 4
        for k in range(n):
            a, b = k / n + (0.012 if k else 0), (k + 1) / n
            e = lambda t: (unten[0] + (oben[0] - unten[0]) * t, unten[1] + (oben[1] - unten[1]) * t, y0 + (y1 - y0) * t)
            (xa, za, ya), (xb, zb, yb) = e(a), e(b)
            for d in (-1, 1):
                for P in (((-xa * d, ya, za * d), (xa * d, ya, za * d), (xb * d, yb, zb * d), (-xb * d, yb, zb * d)),
                          ((xa * d, ya, za * d), (xa * d, ya, -za * d), (xb * d, yb, -zb * d), (xb * d, yb, zb * d))):
                    f = srgb('#a7a58c') * g.uniform(0.84, 1.08)
                    m.quad('holz', *P, f)
                    # innen, um die Brettstärke versetzt
                    I = [tuple(np.array(p) * (0.95, 1, 0.96)) for p in P]
                    m.quad('holz', I[1], I[0], I[3], I[2], srgb('#8a8571') * 0.8)
        m.box('holz', (-0.31, 0.55, -0.43), (0.31, 0.585, 0.43), '#7d7866')
        for d in (-1, 1):                                          # Rand und Leisten
            brett(m, (-0.7, 1.12, d * 0.79), (0.7, 1.12, d * 0.79), 0.1, 0.03, '#b4b19b', (0, -0.5, d))
            brett(m, (d * 0.635, 1.19, -0.8), (d * 0.635, 1.19, 0.8), 0.07, 0.035, '#a09c86', (d, 0, 0))
            for u in (-0.42, 0.42):
                brett(m, (u * 0.6, 0.56, d * 0.44), (u, 1.22, d * 0.81), 0.08, 0.024, '#aeab94', (0, -0.5, d))
        balken(m, (0, 0.5, 0.6), (0, 0.42, 2.15), 0.09, 0.11, '#81756a')
        for s in (-1, 1):
            balken(m, (s * 0.26, 0.5, 0.75), (0, 0.46, 1.5), 0.06, 0.07, '#7b6f60', 0.01)
        balken(m, (0.02, 0.0, 1.95), (0, 0.42, 1.9), 0.05, 0.05, '#7b6f60', 0.008)
        if m.full:
            t = np.linspace(-1.9, 1.9, 13)
            m.tube('metall', [(0.06 * np.sin(q), 0.42, 2.18 + 0.06 * np.cos(q)) for q in t], 0.013, EISEN, 6)
        # Lehmziegel und Lattenbündel obenauf
        m.box('stein', (-0.3, 1.2, -0.62), (0.32, 1.42, -0.42), '#a5916a', bevel=0.02)
        balken(m, (-0.62, 1.25, 0.3), (0.72, 1.24, 0.36), 0.08, 0.07, '#6b5b4b', 0.02)


def leiterkarren(m: Model, x, z, yaw):
    """Dunkler Wagen mit breiten Seitenbrettern, darauf Latten und Leitern"""
    with m.at((x, B, z), yaw):
        if m.lod == 2:
            m.box('holz', (-0.7, 0, -1.4), (0.7, 1.15, 1.4), ALT, skip='y-')
            return
        for zz, R in ((-0.85, 0.46), (0.9, 0.42)):
            for s in (-1, 1):
                rad(m, (s * 0.62, R, zz), 0, R, 12, '#6b6052')
            m.tube('metall', [(-0.8, R, zz), (0.8, R, zz)], 0.026, EISEN, 8)
            balken(m, (-0.52, R + 0.06, zz), (0.52, R + 0.06, zz), 0.13, 0.17, DUNKEL)
        balken(m, (0, 0.52, -1.3), (0, 0.5, 1.3), 0.1, 0.11, DUNKEL)
        balken(m, (0.05, 0.42, 1.1), (0.1, 0.46, 2.3), 0.09, 0.1, '#6d6052')
        m.box('holz', (-0.42, 0.66, -1.35), (0.42, 0.69, 1.35), '#5c564c')
        g = np.random.default_rng(330)
        for s in (-1, 1):
            for i in range(2):
                tafel(m, (s * (0.44 + 0.11 * i), 0.68 + 0.23 * i), (s * (0.545 + 0.11 * i), 0.9 + 0.23 * i), -1.4, 1.4, 0.1, 0.1, '#625f57', 331 + i + 2 * (s > 0))
            for zz in (-1.0, 0.0, 1.0):
                brett(m, (s * 0.46, 0.66, zz), (s * 0.72, 1.2, zz + 0.04), 0.06, 0.03, '#77756e', (s, -0.45, 0))
        for i in range(7):                                         # Latten quer obenauf
            zz = -0.9 + i * 0.27 + g.uniform(-0.05, 0.05)
            balken(m, (-0.78, 1.17 + g.uniform(0, 0.03), zz), (0.8, 1.17 + g.uniform(0, 0.05), zz + g.uniform(-0.25, 0.25)), 0.09, 0.028, g.choice(['#a08a6c', '#7d7263', '#8c8579']), 0.004, i)
        for s in (-1, 1):                                          # kleine Leiter an der Seite
            balken(m, (0.86, 0.02, 0.25 + s * 0.17), (0.72, 1.35, 0.25 + s * 0.14), 0.04, 0.06, '#8b8d88', 0.006)
        for t in np.arange(0.15, 0.95, 0.2) if m.full else ():
            p = np.array((0.86, 0.02, 0.25)) * (1 - t) + np.array((0.72, 1.35, 0.25)) * t
            balken(m, tuple(p - (0, 0, 0.16)), tuple(p + (0, 0, 0.16)), 0.028, 0.04, '#8b8d88', 0.004)


def waschkessel(m: Model, x, z):
    """Weiß emaillierter Kessel mit schwarzem Deckel und Ofenloch"""
    with m.at((x, B, z), 20):
        if m.lod == 2:
            m.box('lack', (-0.27, 0, -0.27), (0.27, 0.85, 0.27), '#ddddd8', skip='y-')
            return
        seg = 40 if m.full else 12
        m.lathe('lack', [(0.255, 0.07), (0.262, 0.09), (0.262, 0.66), (0.27, 0.67), (0.27, 0.69)], (0, 0, 0), '#d9dad5', seg)
        m.lathe('lack', [(0.27, 0.69), (0.275, 0.7), (0.275, 0.78), (0.285, 0.79), (0.285, 0.81), (0.24, 0.83), (0.1, 0.86), (0, 0.865)], (0, 0, 0), '#26262a', seg)
        for q in np.radians((45, 135, 225, 315)):
            m.box('metall', (0.2 * np.cos(q) - 0.03, 0, 0.2 * np.sin(q) - 0.03), (0.2 * np.cos(q) + 0.03, 0.08, 0.2 * np.sin(q) + 0.03), '#3a3836')
        if m.full:
            m.tube('lack', [(-0.05, 0.86, 0), (-0.05, 0.91, 0), (0.05, 0.91, 0), (0.05, 0.86, 0)], 0.011, '#26262a', 8)
            m.box('lack', (-0.09, 0.1, 0.245), (0.09, 0.27, 0.272), '#c9cac4', bevel=0.012)
            m.tube('metall', [(0, 0.34, 0.255), (0, 0.34, 0.272)], 0.026, '#33312f', 14)
            for s in (-1, 1):
                m.tube('lack', [(s * 0.262, 0.58, -0.06), (s * 0.3, 0.56, -0.06), (s * 0.3, 0.56, 0.06), (s * 0.262, 0.58, 0.06)], 0.01, '#26262a', 7)


def schemel(m: Model, x, z, yaw, h=0.42):
    if not m.visible:
        return
    with m.at((x, B, z), yaw):
        m.box('holz', (-0.24, h, -0.13), (0.24, h + 0.035, 0.13), '#85705a', bevel=0.008)
        for a in (-1, 1):
            for b in (-1, 1):
                m.tube('holz', [(a * 0.17, h + 0.01, b * 0.08), (a * 0.23, -0.02, b * 0.13)], 0.017 if m.full else 0.031, '#76634f', 7)


def scheite(m: Model, x, z, zahl, saat):
    """Loser Haufen gespaltenes Holz"""
    if not m.visible:
        return
    g = np.random.default_rng(saat)
    for k in range(zahl if m.full else zahl // 4):
        w, r = g.uniform(0, 2 * np.pi), abs(g.normal(0, 0.28))
        y = max(0.05, 0.36 - r * 0.6) * g.uniform(0.2, 1)
        yaw = g.uniform(0, np.pi)
        d = np.array((np.cos(yaw), g.uniform(-0.15, 0.15), np.sin(yaw))) * 0.18
        c = np.array((x + r * np.cos(w), B + y, z + r * np.sin(w)))
        balken(m, tuple(c - d), tuple(c + d), g.uniform(0.06, 0.1), g.uniform(0.05, 0.09), g.choice(['#8f7a5f', '#6f5d4b', '#a48d6d']), 0.012, k)


def bauen(m: Model):
    ort, h = rahmen(m, (3577.638, 756.053), (3565.802, 759.752), 5.5)
    with ort:
        kastenwagen(m, -3.55, -0.75, 90)
        karren(m, 0.15, -2.0, 38)
        leiterkarren(m, 3.7, -2.05, 52)
        waschkessel(m, h - 0.45, -0.75)
        schemel(m, 1.75, -0.95, 20)
        schemel(m, 2.35, -1.25, 75, 0.36)
        scheite(m, 1.75, -2.2, 34, 340)
        if m.visible:
            # Fallrohr im Gras, Wanne an der Stütze
            m.tube('metall', [(3.9, 0.035, 0.35), (5.1, 0.035, 0.55), (6.0, 0.035, 0.62)], 0.045, '#85898b', 12)
            with m.at((2.75, 1.5, -0.1)):
                m.lathe('metall', [(0, 0), (0.19, 0), (0.2, 0.01), (0.245, 0.24), (0.255, 0.25), (0.24, 0.25), (0.19, 0.02), (0, 0.02)], (0, 0, 0), '#9aa0a1', 28 if m.full else 10)
        halme(m, (-1.5, 0.02, -1.5), (2.6, 0.003, 0.9), 500, 341, 0.05)
