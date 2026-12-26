"""Straßenraum: Laternen, Masten, Schilder, Kästen, Haltestelle, Bänke."""
import math
import numpy as np
from kit import Mesh

ZINC = '#9da2a3'
# Schilder in der Ebene 'signs': Name -> (u0, v0, u1, v1), gezeichnet in textures.py
SIGN_SLOTS = ['zone30', 'vorfahrt-achten', 'stop', 'vorfahrtstrasse', 'halt', 'parken', 'sackgasse', 'spielstrasse',
              'kinder', 'verbot', 'fussweg', 'radweg', 'landwirtschaft', 'tempo50', 'hydrant', 'fahrplan']


def sign_uv(name):
    i = SIGN_SLOTS.index(name)
    x, y = i % 4, i // 4
    e = 0.004
    return [x / 4 + e, y / 4 + e, (x + 1) / 4 - e, (y + 1) / 4 - e]


def zinc(m, color=ZINC):
    return m.mat('metal', color, 0.5, 0.85)


def lamp(m):
    """Laterne mit LED-Kopf, 6 m."""
    zinc(m)
    m.cyl(0.075, 0.9, seg=16, bevel=0.004)
    m.lathe([(0.075, 0.9), (0.052, 0.96), (0.036, 6.0)], 14)
    m.tube([[0, 5.95, 0], [0, 6.08, 0.06], [0, 6.13, 0.25], [0, 6.15, 0.5]], 0.028, 10)
    m.mat('plain', '#4a4f52', 0.4, 0.4)
    m.box((0.2, 0.055, 0.56), (0, 6.17, 0.72), bevel=0.02)
    m.box((0.1, 0.03, 0.3), (0, 6.21, 0.66), bevel=0.01)
    m.mat('plain', '#e9e7dc', 0.2).box((0.15, 0.008, 0.36), (0, 6.139, 0.78))
    m.mat('plain', '#565b5d', 0.6, 0.6).box((0.09, 0.32, 0.012), (0, 0.55, 0.073), bevel=0.004)
    m.solid((0, 3, 0), (0.12, 6, 0.12))


def lamp_old(m):
    """Ältere Peitschenleuchte mit Kofferkopf, 7 m."""
    zinc(m, '#8e9291')
    m.lathe([(0.08, 0), (0.078, 1.2), (0.06, 1.25), (0.045, 6.4)], 14)
    m.tube([[0, 6.38 + 0.62 * math.sin(a), 0.62 * (1 - math.cos(a)) + max(0, a - 1.35) * 2.6] for a in np.linspace(0, 1.57, 9)], 0.03, 10)
    m.push((0, 7.03, 1.5), (-6, 0, 0))
    m.mat('plain', '#a7aaa5', 0.5, 0.3).box((0.24, 0.11, 0.72), (0, 0.03, 0), bevel=0.04)
    m.mat('plain', '#dcdacb', 0.15).box((0.2, 0.06, 0.5), (0, -0.045, 0.06), bevel=0.025)
    m.pop()
    m.solid((0, 3.2, 0), (0.14, 6.4, 0.14))


def lamp_mushroom(m):
    """Pilzleuchte der Wohnstraßen: dunkelgrüner Mast, Glaszylinder unter flachem Hut, 4,2 m."""
    m.mat('plain', '#3a4640', 0.5, 0.3).cyl(0.065, 0.75, seg=16, bevel=0.004)
    m.lathe([(0.065, 0.75), (0.044, 0.8), (0.034, 3.68), (0.075, 3.72), (0.085, 3.76), (0.0, 3.77)], 14)
    m.mat('plain', '#edeade', 0.2).lathe([(0.09, 3.76), (0.12, 3.8), (0.15, 4.02), (0.0, 4.02)], 18)
    m.mat('plain', '#3a4640', 0.45, 0.3).lathe([(0.14, 4.0), (0.3, 4.015), (0.305, 4.03), (0.22, 4.11), (0.1, 4.16), (0.03, 4.17), (0.0, 4.2)], 24)
    if m.q < 2:
        for i in range(3):
            a = i * math.tau / 3
            m.rod([0.1 * math.sin(a), 3.76, 0.1 * math.cos(a)], [0.165 * math.sin(a), 4.02, 0.165 * math.cos(a)], 0.006, 5)
    m.mat('plain', '#4a564f', 0.6, 0.3).box((0.07, 0.3, 0.012), (0, 0.45, 0.062), bevel=0.004)
    m.solid((0, 2.1, 0), (0.12, 4.2, 0.12))


def wood_pole(m):
    """Holzmast der Telefonleitung, 7,5 m."""
    m.mat('wood', '#6b5a48', 0.95).lathe([(0.125, 0), (0.09, 7.3), (0.0, 7.42)], 14)
    m.mat('plain', '#55585a', 0.5, 0.8)
    for s in (1, -1):
        m.box((0.05, 0.05, 0.36), (0, 7.0, 0.1 * s), bevel=0.003)
        m.mat('plain', '#e8e6de', 0.25).lathe([(0.0, 0), (0.035, 0.0), (0.045, 0.03), (0.025, 0.05), (0.04, 0.075), (0.02, 0.1), (0, 0.105)], 10, (0, 7.03, 0.24 * s))
        m.mat('plain', '#55585a', 0.5, 0.8)
    m.mat('plain', '#c9c6ba', 0.5).box((0.09, 0.05, 0.004), (0, 1.7, 0.118))
    m.solid((0, 3.7, 0), (0.2, 7.4, 0.2), climb=True)


def wire(m):
    """Zwei Leitungen von Mast zu Mast, im Spiel auf den Abstand gezogen. Sie hängen in der Mitte 0,9 m durch."""
    m.mat('plain', '#2b2c2c', 0.6)
    n, k, r = (24, 14, 8)[m.q], (5, 4, 3)[m.q], 0.02
    for z in (-0.24, 0.24):
        # Die Ringe stehen senkrecht, denn gezogen wird nur entlang x.
        P, N, UV, I = [], [], [], []
        for i in range(n + 1):
            t = i / n
            for j in range(k + 1):
                a = j * math.tau / k
                P.append([2.5 * t, 7.12 - 3.6 * t * (1 - t) + r * math.sin(a), z + r * math.cos(a)])
                N.append([0, math.sin(a), math.cos(a)])
                UV.append([2.5 * t, a * r])
        for i in range(n):
            for j in range(k):
                c = i * (k + 1) + j
                I += [c, c + 1, c + k + 2, c, c + k + 2, c + k + 1]
        m.add(P, N, UV, I)


def post(m, h):
    zinc(m).cyl(0.03, h, seg=12)
    m.mat('plain', '#3c4042', 0.6).cyl(0.032, 0.02, (0, h, 0), seg=12)
    m.solid((0, h / 2, 0), (0.06, h, 0.06))


def plate(m, name, at, w, h=None, shape='rect'):
    """Schildtafel mit Rückseite; die Vorderseite zeigt nach +z."""
    h = h or w
    u0, v0, u1, v1 = sign_uv(name)
    if shape == 'round':
        o = [(math.cos(a) / 2, math.sin(a) / 2) for a in np.linspace(0, 2 * math.pi, 29)[:-1]]
    elif shape == 'octagon':
        o = [(math.cos(a) * 0.5412, math.sin(a) * 0.5412) for a in np.radians(np.arange(8) * 45 + 22.5)]
    elif shape == 'down':
        o = [(0.035, -0.433), (0.5, 0.373), (0.465, 0.433), (-0.465, 0.433), (-0.5, 0.373), (-0.035, -0.433)]
    elif shape == 'up':
        o = [(-0.465, -0.433), (0.465, -0.433), (0.5, -0.373), (0.035, 0.433), (-0.035, 0.433), (-0.5, -0.373)]
    elif shape == 'diamond':
        o = [(0, -0.5), (0.5, 0), (0, 0.5), (-0.5, 0)]
    else:
        o = [(-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)]
    m.push((at[0], at[1], at[2] + 0.045))
    m.mat('metal', '#a5a9aa', 0.45, 0.8).extrude([(x * w, y * h) for x, y in o], 0.003, (0, 0, -0.002))
    m.mat('signs', '#bcbcbc', 0.35)
    P = [[x * w, y * h, 0.0005] for x, y in o]
    UV = [[u0 + (x + 0.5) * (u1 - u0), v1 - (y + 0.5) * (v1 - v0)] for x, y in o]
    m.add(P, [[0, 0, 1]] * len(o), UV, [i for k in range(1, len(o) - 1) for i in (0, k, k + 1)], raw_uv=True)
    zinc(m)
    for dy in (-0.25, 0.25):
        m.box((0.09, 0.03, 0.02), (0, dy * h, -0.012), bevel=0.003)
    m.pop()


def sign(*plates, h=2.6):
    def build(m):
        post(m, h)
        for name, y, w, ph, shape in plates:
            plate(m, name, (0, y, 0), w, ph, shape)
    return build


def town_sign(m):
    """Ortstafel. Die Schrift liegt in einer eigenen Textur der Straßennamen."""
    for x in (-0.4, 0.4):
        m.push((x, 0, 0))
        post(m, 2.2)
        m.pop()
    m.mat('metal', '#a5a9aa', 0.45, 0.8).box((1.0, 0.65, 0.004), (0, 1.83, 0.04))


def name_sign(m):
    post(m, 2.7)


def delineator(m):
    """Leitpfosten."""
    m.mat('plain', '#e8e8e4', 0.5)
    m.extrude([(-0.06, 0), (0.06, 0), (0.06, 0.92), (-0.06, 1.0)], 0.1)
    m.mat('plain', '#1b1c1d', 0.5).extrude([(-0.061, 0.72), (0.061, 0.68), (0.061, 0.88), (-0.061, 0.92)], 0.102)
    m.mat('plain', '#e6e4da', 0.12, 0.3)
    for s in (1, -1):
        m.box((0.04, 0.17, 0.004), (0, 0.8, 0.052 * s), bevel=0.001)
    m.solid((0, 0.5, 0), (0.12, 1.0, 0.1))


def cabinet(w, h):
    """Verteilerkasten aus hellgrauem Kunststoff."""
    def build(m):
        m.mat('plain', '#b9bab2', 0.65)
        m.box((w, h - 0.1, 0.32), (0, h / 2, 0), bevel=0.012)
        m.mat('plain', '#a9aaa2', 0.65).box((w + 0.04, 0.06, 0.38), (0, h - 0.03, 0), bevel=0.015)
        m.mat('concrete', '#8f8c85', 0.95).box((w + 0.02, 0.14, 0.34), (0, 0.03, 0), bevel=0.01)
        m.mat('plain', '#a3a49c', 0.65)
        n = max(1, round(w / 0.6))
        for i in range(n):
            cx = -w / 2 + (i + 0.5) * w / n
            m.box((w / n - 0.05, h - 0.26, 0.012), (cx, h / 2, 0.162), bevel=0.004)
            for j in range(5):
                m.box((w / n - 0.16, 0.008, 0.006), (cx, h - 0.24 - j * 0.02, 0.17), bevel=0.001)
            m.mat('plain', '#4b4e50', 0.4, 0.5).cyl(0.018, 0.02, (cx + w / n * 0.36, h * 0.55, 0.166), (90, 0, 0), 10)
            m.mat('plain', '#a3a49c', 0.65)
        m.solid((0, h / 2, 0), (w, h, 0.36))
    return build


def slat_bench(m):
    """Parkbank."""
    for x in (-0.68, 0.68):
        m.mat('concrete', '#96928a', 0.95).box((0.09, 0.42, 0.42), (x, 0.21, 0), bevel=0.015)
        m.mat('plain', '#3d4245', 0.5, 0.5).box((0.05, 0.46, 0.012), (x, 0.62, -0.23), (-14, 0, 0))
    m.mat('wood', '#96724c', 0.75)
    for i in range(5):
        m.box((1.8, 0.035, 0.072), (0, 0.438, -0.17 + i * 0.085), bevel=0.006)
    for i in range(3):
        m.box((1.8, 0.075, 0.03), (0, 0.6 + i * 0.1, -0.205 - i * 0.025), (-14, 0, 0), bevel=0.006)
    m.solid((0, 0.23, 0), (1.8, 0.45, 0.44)).solid((0, 0.65, -0.24), (1.8, 0.42, 0.06))


def shelter(m):
    """Buswartehäuschen aus Holz mit Satteldach, wie an Dorfstraßen üblich."""
    w, d, h = 3.2, 1.6, 2.15
    m.mat('concrete', '#97938b', 0.95).box((w + 0.3, 0.16, d + 0.4), (0, 0.0, 0.05), bevel=0.01)
    m.mat('wood', '#7b5b3b', 0.85)
    for x in (-w / 2, 0, w / 2):
        for z in (-d / 2, d / 2):
            if x or z < 0:
                m.box((0.12, h, 0.12), (x, h / 2 + 0.08, z), bevel=0.008)
    m.mat('wood', '#8d6b47', 0.85)
    n = 27
    for i in range(n):
        m.box((w / n - 0.004, 1.95, 0.02), (-w / 2 + (i + 0.5) * w / n, 1.08, -d / 2 - 0.05), bevel=0.003)
    n = 13
    for s in (-1, 1):
        for i in range(n):
            m.box((0.02, 1.95, d / n - 0.004), (s * (w / 2 + 0.05), 1.08, -d / 2 + (i + 0.5) * d / n), bevel=0.003)
    m.mat('wood', '#7b5b3b', 0.85)
    for z in (-d / 2, d / 2):
        m.box((w + 0.5, 0.14, 0.1), (0, h + 0.13, z), bevel=0.006)
    pitch, run = 24, d / 2 + 0.32
    for s in (-1, 1):
        m.push((0, h + 0.2 + run * math.tan(math.radians(pitch)) * 0.5, s * run / 2), (s * pitch, 0, 0))
        m.mat('wood', '#83633f', 0.85).box((w + 0.6, 0.025, run / math.cos(math.radians(pitch))), bevel=0.002, grain=2)
        m.mat('brick', '#a86a50', 0.9).box((w + 0.68, 0.05, run / math.cos(math.radians(pitch)) + 0.06), (0, 0.04, 0), bevel=0.01)
        m.pop()
    m.mat('concrete', '#8f8b83', 0.9).box((w + 0.7, 0.06, 0.16), (0, h + 0.2 + run * math.tan(math.radians(pitch)) + 0.07, 0), bevel=0.02)
    for s in (-1, 1):
        k = math.tan(math.radians(pitch)) * run
        m.mat('wood', '#8d6b47', 0.85).extrude([(-run, 0), (run, 0), (0, k)], 0.025, (s * (w / 2 + 0.05), h + 0.18, 0), (0, 90, 0))
    m.mat('wood', '#94724d', 0.8)
    for i in range(4):
        m.box((w - 0.3, 0.035, 0.085), (0, 0.52, -d / 2 + 0.12 + i * 0.1), bevel=0.006)
    for x in (-1.2, 0, 1.2):
        m.box((0.08, 0.42, 0.34), (x, 0.29, -d / 2 + 0.24), bevel=0.006)
    m.solid((0, 1.1, -d / 2 - 0.05), (w + 0.1, 2.1, 0.08), climb=True)
    for s in (-1, 1):
        m.solid((s * (w / 2 + 0.05), 1.1, 0), (0.08, 2.1, d), climb=True)
    m.solid((0, 0.28, -d / 2 + 0.27), (w - 0.3, 0.52, 0.4))
    m.solid((0, h + 0.42, 0), (w + 0.6, 0.3, 1.1)).solid((0, h + 0.22, 0), (w + 0.6, 0.12, 2.1))
    m.solid((0, 0.0, 0.05), (w + 0.3, 0.16, d + 0.4))


def bus_stop(m):
    """Haltestellenmast mit Zeichen 224 und Fahrplankasten."""
    post(m, 2.9)
    plate(m, 'halt', (0, 2.55, 0), 0.45, 0.45, 'round')
    plate(m, 'fahrplan', (0, 1.45, 0), 0.42, 0.42)
    m.mat('plain', '#5b6063', 0.4, 0.6)
    for x in (-0.22, 0.22):
        m.box((0.02, 0.46, 0.035), (x, 1.45, 0.04))
    for y in (-0.22, 0.22):
        m.box((0.46, 0.02, 0.035), (0, 1.45 + y, 0.04))


def bin_post(m):
    """Abfallkorb am Pfosten."""
    zinc(m).cyl(0.024, 1.05, (0, 0, -0.18), seg=10)
    m.mat('plain', '#4d6b4c', 0.6, 0.2).lathe([(0, 0.38), (0.13, 0.38), (0.165, 0.86), (0.17, 0.87), (0.155, 0.87), (0.12, 0.42), (0, 0.42)], 18)
    m.mat('plain', '#1d1e1f', 0.6).lathe([(0.150, 0.80), (0.0, 0.79)][::-1], 14)
    m.solid((0, 0.62, 0), (0.28, 0.5, 0.28)).solid((0, 0.5, -0.18), (0.05, 1.0, 0.05))


def notice_board(m):
    """Schaukasten mit Aushängen."""
    m.mat('wood', '#6e5236', 0.85)
    for x in (-0.72, 0.72):
        m.box((0.1, 2.1, 0.1), (x, 1.05, 0), bevel=0.008)
    m.box((1.34, 0.95, 0.03), (0, 1.35, -0.04))
    for y in (0.87, 1.83):
        m.box((1.34, 0.06, 0.1), (0, y, 0), bevel=0.006)
    m.mat('brick', '#8f5a44', 0.9)
    for s in (-1, 1):
        m.box((1.9, 0.03, 0.3), (0, 2.14, s * 0.12), (s * 28, 0, 0), bevel=0.006)
    papers = [('#efece2', -0.46, 1.5, 0.21, 0.3), ('#d9e3c6', -0.18, 1.42, 0.21, 0.3), ('#f0d9a8', 0.12, 1.53, 0.3, 0.21),
              ('#e9e6de', 0.45, 1.45, 0.21, 0.3), ('#cfdcea', -0.4, 1.08, 0.3, 0.21), ('#efece2', 0.02, 1.13, 0.21, 0.3), ('#eec9b8', 0.4, 1.08, 0.3, 0.21)]
    for c, x, y, w, h in papers:
        m.mat('plain', c, 0.9).box((w, h, 0.002), (x, y, -0.023), (0, 0, (x * 37) % 3 - 1.5), bevel=0)
        m.mat('plain', '#55575a', 0.9)
        for i in range(5):
            m.box((w * (0.7 if i else 0.5), h * 0.035, 0.0006), (x, y + h * (0.32 - i * 0.14), -0.0215), bevel=0)
    for x in (-0.72, 0.72):
        m.solid((x, 1.05, 0), (0.1, 2.1, 0.1), climb=True)
    m.solid((0, 1.35, -0.02), (1.4, 1.0, 0.1))


def post_box(m):
    """Gelber Briefkasten, ohne Schriftzug."""
    zinc(m, '#7f8486').box((0.08, 1.0, 0.06), (0, 0.5, -0.05))
    m.mat('plain', '#e8b400', 0.4)
    m.box((0.42, 0.62, 0.3), (0, 1.2, 0), bevel=0.03)
    m.mat('plain', '#1f1f1f', 0.6).box((0.32, 0.03, 0.02), (0, 1.4, 0.145), bevel=0.004)
    m.mat('plain', '#d6a600', 0.4).box((0.36, 0.05, 0.05), (0, 1.43, 0.15), (25, 0, 0), bevel=0.01)
    m.mat('plain', '#f0ede2', 0.6).box((0.14, 0.18, 0.004), (0, 1.12, 0.151), bevel=0)
    m.solid((0, 1.2, 0), (0.42, 0.64, 0.3)).solid((0, 0.45, -0.05), (0.08, 0.9, 0.06))


def bike_rack(m):
    zinc(m)
    for i in range(5):
        x = -1.2 + i * 0.6
        m.tube([[x, 0, -0.35], [x, 0.7, -0.35], [x, 0.78, -0.27], [x, 0.78, 0.27], [x, 0.7, 0.35], [x, 0, 0.35]], 0.021, 10)
        m.solid((x, 0.4, 0), (0.05, 0.8, 0.75))


def bollard(m):
    m.mat('plain', '#e3e1d9', 0.5).cyl(0.038, 0.9, seg=14)
    m.mat('plain', '#b3241c', 0.4)
    for y in (0.5, 0.74):
        m.cyl(0.039, 0.12, (0, y, 0), seg=14, bevel=0)
    m.solid((0, 0.45, 0), (0.08, 0.9, 0.08))


def salt_box(m):
    """Streugutkiste."""
    m.mat('plain', '#8d8f8a', 0.7).box((1.1, 0.6, 0.65), (0, 0.32, 0), bevel=0.03)
    m.mat('plain', '#c75b1c', 0.55).box((1.18, 0.1, 0.74), (0, 0.67, 0.01), (6, 0, 0), bevel=0.03)
    m.solid((0, 0.35, 0), (1.14, 0.72, 0.7))


def glass_igloo(m):
    """Altglascontainer."""
    m.mat('plain', '#48604a', 0.55).lathe([(0, 0.06), (0.62, 0.06), (0.78, 0.2), (0.8, 0.95), (0.7, 1.35), (0.42, 1.62), (0.12, 1.7), (0, 1.7)], 28, crease=40)
    m.mat('plain', '#1d1f1e', 0.7)
    for a in (0, 120, 240):
        m.push(rot=(0, a, 0))
        m.cyl(0.1, 0.03, (0, 1.3, 0.705), (75, 0, 0), 18)
        m.mat('plain', '#e4e2d8', 0.6).box((0.3, 0.22, 0.01), (0, 0.85, 0.797))
        m.mat('plain', '#1d1f1e', 0.7).pop()
    m.mat('metal', '#8a8f90', 0.5, 0.8).tube([[-0.06, 1.68, 0], [-0.06, 1.8, 0], [0.06, 1.8, 0], [0.06, 1.68, 0]], 0.012, 8)
    m.solid((0, 0.7, 0), (1.1, 1.4, 1.1)).solid((0, 0.7, 0), (1.1, 1.4, 1.1), 45)


def railing(m):
    """Geländer an kleinen Brücken, 2,5 m Feld ab x = 0."""
    zinc(m)
    for x in (0.02, 1.25, 2.48):
        m.cyl(0.024, 1.0, (x, 0, 0), seg=10)
    for y in (0.5, 1.0):
        m.tube([[0, y, 0], [2.5, y, 0]], 0.022, 10)
    m.solid((1.25, 0.98, 0), (2.5, 0.07, 0.05)).solid((1.25, 0.5, 0), (2.5, 0.05, 0.05))


MODELS = {
    'laterne': lamp, 'laterne-alt': lamp_old, 'laterne-pilz': lamp_mushroom, 'holzmast': wood_pole, 'leitung': wire,
    'schild-zone30': sign(('zone30', 2.2, 0.6, 0.6, 'rect')),
    'schild-vorfahrt-achten': sign(('vorfahrt-achten', 2.2, 0.7, 0.7, 'down')),
    'schild-stop': sign(('stop', 2.25, 0.65, 0.65, 'octagon')),
    'schild-vorfahrtstrasse': sign(('vorfahrtstrasse', 2.2, 0.7, 0.7, 'diamond')),
    'schild-parken': sign(('parken', 2.25, 0.5, 0.5, 'rect')),
    'schild-sackgasse': sign(('sackgasse', 2.25, 0.5, 0.5, 'rect')),
    'schild-spielstrasse': sign(('spielstrasse', 2.1, 0.75, 0.75, 'rect')),
    'schild-kinder': sign(('kinder', 2.2, 0.7, 0.7, 'up')),
    'schild-landwirtschaft': sign(('verbot', 2.25, 0.55, 0.55, 'round'), ('landwirtschaft', 1.72, 0.45, 0.45, 'rect')),
    'schild-radweg': sign(('radweg', 2.2, 0.5, 0.5, 'round')),
    'schild-hydrant': sign(('hydrant', 0.95, 0.22, 0.22, 'rect'), h=1.15),
    'ortstafel': town_sign, 'strassenname': name_sign, 'leitpfosten': delineator,
    'kasten-klein': cabinet(0.6, 1.0), 'kasten-gross': cabinet(1.3, 1.35),
    'parkbank': slat_bench, 'wartehaus': shelter, 'haltestelle': bus_stop, 'abfallkorb': bin_post,
    'schaukasten': notice_board, 'briefkasten-gelb': post_box, 'radstaender': bike_rack, 'poller': bollard,
    'streukiste': salt_box, 'glascontainer': glass_igloo, 'gelaender': railing,
}
