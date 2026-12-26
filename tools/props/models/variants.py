"""Weitere Bauarten häufiger Gartensachen. Jede passt auf die Grundfläche der ersten (VARIANTS in variety.ts)."""
import math
import random
import numpy as np
from garden import FRAME, STEEL, leaf_tuft, trampoline
from kit import WATER, srgb

WHITE = '#e6e6df'


def ring(r, y, n=30):
    return [[r * math.cos(a), y, r * math.sin(a)] for a in np.linspace(0, math.tau, n + 1)[:-1]]


def trampoline_open(m, r=1.5, y=0.62):
    """Älteres Trampolin ohne Netz, Tuch durchgehangen, Randpolster fehlt zur Hälfte."""
    m.mat('metal', '#9a9a92', 0.6, 0.6).tube(ring(r, y), 0.02, 8, closed=True)
    m.mat('fabric', '#26282a', 0.9).lathe([(0, y - 0.08), (r * 0.5, y - 0.045), (r - 0.22, y - 0.012), (r - 0.22, y - 0.006), (r * 0.5, y - 0.039), (0, y - 0.074)], 30, crease=60)
    m.mat('plain', '#bcbcbc', 0.6, tint=1)
    m.lathe([(r - 0.26, y + 0.02), (r - 0.24, y + 0.032), (r + 0.02, y + 0.034), (r + 0.035, y - 0.02)], 30, crease=30, arc=205)
    if m.q == 0:
        m.mat('metal', STEEL, 0.4, 0.8)
        for a in np.linspace(0, math.tau, 49)[:-1]:
            m.rod([(r - 0.23) * math.cos(a), y - 0.008, (r - 0.23) * math.sin(a)], [(r - 0.01) * math.cos(a), y, (r - 0.01) * math.sin(a)], 0.006, 4)
    m.mat('metal', '#9a9a92', 0.6, 0.6)
    for i in range(4):
        a = math.tau * i / 4 + 0.3
        p = [[r * math.cos(a + d), h, r * math.sin(a + d)] for d, h in ((-0.25, y), (-0.25, 0.03), (0.25, 0.03), (0.25, y))]
        m.tube(p, 0.018, 6)
        for d in (-0.25, 0.25):
            m.solid((r * math.cos(a + d), y / 2, r * math.sin(a + d)), (0.06, y, 0.06))
    m.solid((0, y - 0.04, 0), (2.25, 0.05, 2.25)).solid((0, y - 0.04, 0), (2.25, 0.05, 2.25), 45)


def trampoline_ground(m, r=1.45):
    """Bodentrampolin: Tuch dicht über der Grube, breites Randpolster."""
    m.mat('plain', '#bcbcbc', 0.55, tint=1).lathe([(r + 0.06, -0.05), (r + 0.05, 0.08), (r, 0.115), (r - 0.27, 0.115), (r - 0.3, 0.08)], 34, crease=35)
    m.mat('fabric', '#1c1e20', 0.85).lathe([(r - 0.29, 0.082), (r * 0.5, 0.07), (0, 0.06)], 30, crease=70)
    m.solid((0, 0.04, 0), (2.7, 0.08, 1.2)).solid((0, 0.04, 0), (1.2, 0.08, 2.7)).solid((0, 0.04, 0), (2.7, 0.08, 1.2), 45).solid((0, 0.04, 0), (1.2, 0.08, 2.7), 45)


def frame_swing(m, nest=False):
    """Schaukelgestell aus lackiertem Stahlrohr, mit zwei Sitzen oder einer Nestschaukel."""
    h, w = 1.95, 2.7
    m.mat('plain', '#bcbcbc', 0.45, tint=1).tube([[-w / 2, h, 0], [w / 2, h, 0]], 0.032, 10)
    for s in (-1, 1):
        for d in (-1, 1):
            m.tube([[s * (w / 2 + 0.1), 0, d * 0.8], [s * (w / 2 - 0.02), h, 0]], 0.026, 8)
            m.solid((s * (w / 2 + 0.08), 0.45, d * 0.6), (0.1, 0.9, 0.12))
        m.tube([[s * (w / 2 + 0.06), 0.8, -0.47], [s * (w / 2 + 0.06), 0.8, 0.47]], 0.018, 6)
        m.solid((s * w / 2, 1.3, 0), (0.1, 1.3, 0.3))
    m.solid((0, h, 0), (w, 0.08, 0.08))
    if nest:
        y, r = 0.5, 0.52
        m.mat('fabric', '#31539a', 0.9).tube(ring(r, y, 24), 0.035, 8, closed=True)
        m.mat('fabric', '#23262a', 0.95)
        for i in range(-3, 4):
            e = math.sqrt(r * r - (i * 0.14) ** 2)
            m.rod([i * 0.14, y - 0.02, -e], [i * 0.14, y - 0.02, e], 0.009, 4).rod([-e, y - 0.02, i * 0.14], [e, y - 0.02, i * 0.14], 0.009, 4)
        for sx in (-1, 1):
            for sz in (-1, 1):
                m.rod([sx * 0.4, y, sz * 0.33], [sx * 0.55, h, 0], 0.008, 5)
        m.solid((0, y, 0), (0.8, 0.06, 0.8))
        return
    for x, sw in ((-0.55, -0.12), (0.55, 0.07)):
        # Gebogener Gurtsitz
        m.mat('plain', '#22262a', 0.7).tube([[x - 0.21, 0.56, sw], [x - 0.12, 0.46, sw], [x + 0.12, 0.46, sw], [x + 0.21, 0.56, sw]], 0.03, 6)
        m.mat('metal', STEEL, 0.4, 0.8)
        for e in (-0.21, 0.21):
            m.rod([x + e, 0.56, sw], [x + e, h - 0.03, 0], 0.006, 4)
        m.solid((x, 0.46, sw), (0.4, 0.05, 0.1))


def play_tower(m):
    """Spielturm aus Holz mit Satteldach, Rutsche und Leiter, auf der Fläche der großen Schaukel."""
    m.push((-0.75, 0, 0))
    m.mat('wood', '#a07d55', 0.85)
    for x in (-0.5, 0.5):
        for z in (-0.5, 0.5):
            m.box((0.09, 2.05, 0.09), (x, 1.025, z), bevel=0.006).solid((x, 1.0, z), (0.09, 2.0, 0.09), climb=True)
    for i in range(8):
        m.box((0.13, 0.03, 1.1), (-0.49 + i * 0.14, 1.1, 0), bevel=0.003)
    for z in (-0.52, 0.52):
        for y in (1.4, 1.62):
            m.box((1.08, 0.09, 0.022), (0, y, z), bevel=0.003)
    m.solid((0, 1.1, 0), (1.1, 0.05, 1.1)).solid((0, 1.4, -0.52), (1.08, 0.6, 0.05)).solid((0, 1.4, 0.52), (1.08, 0.6, 0.05))
    for z in (-0.22, 0.22):
        m.box((0.045, 1.22, 0.07), (-0.72, 0.56, z), (0, 0, -18), bevel=0.004)
    for i in range(4):
        m.box((0.09, 0.03, 0.42), (-0.86 + i * 0.077, 0.22 + i * 0.24, 0), bevel=0.003)
    m.mat('fabric', '#bcbcbc', 0.9, tint=1)
    for s in (-1, 1):
        m.box((1.25, 0.02, 0.82), (0, 2.2, s * 0.33), (s * 32, 0, 0), bevel=0.004)
    m.pop()
    m.mat('plain', '#3f7f3a', 0.4)
    line = [(-0.2, 1.14), (0.05, 1.08), (1.0, 0.36), (1.3, 0.22), (1.6, 0.18)]
    for (x0, y0), (x1, y1) in zip(line, line[1:]):
        a, l = math.degrees(math.atan2(y1 - y0, x1 - x0)), math.hypot(x1 - x0, y1 - y0) + 0.01
        c = ((x0 + x1) / 2, (y0 + y1) / 2, 0)
        m.box((l, 0.02, 0.42), c, (0, 0, a), bevel=0)
        for s in (-1, 1):
            m.box((l, 0.12, 0.025), (c[0], c[1] + 0.05, s * 0.21), (0, 0, a), bevel=0)
        m.solid(c, (l, 0.1, 0.42))


def sandbox_boards(m):
    """Sandkasten aus vier Stämmen mit Plane, die halb zurückgeschlagen ist."""
    m.mat('bark', '#8d7a63', 0.95)
    for s in (-1, 1):
        m.cyl(0.09, 1.55, (-0.775, 0.09, s * 0.68), (0, 0, -90), 12).cyl(0.09, 1.55, (s * 0.68, 0.1, -0.775), (90, 0, 0), 12)
    m.mat('soil', '#c6a976', 1.0).box((1.28, 0.06, 1.28), (0, 0.1, 0), bevel=0)
    m.mat('fabric', '#bcbcbc', 0.7, tint=1).box((0.66, 0.012, 1.5), (-0.4, 0.195, 0), (0, 0, 1.5), bevel=0)
    m.tube([[-0.08, 0.2, -0.75], [-0.03, 0.215, -0.3], [-0.09, 0.22, 0.25], [-0.05, 0.2, 0.75]], 0.035, 7)
    m.mat('plain', '#d9b11e', 0.5).lathe([(0, 0), (0.06, 0), (0.08, 0.13), (0.07, 0.13), (0, 0.02)], 12, (0.35, 0.13, 0.3))
    m.mat('plain', '#c2372c', 0.5).box((0.2, 0.09, 0.1), (0.3, 0.19, -0.2), (0, 25, 0), bevel=0.02)
    m.solid((0, 0.08, 0), (1.5, 0.15, 1.5))


def paddling_pool(m, r=0.76):
    """Aufblasbares Planschbecken aus drei Ringen."""
    for i, k in enumerate((0, 1, 0)):
        c, w = 0.075 + i * 0.125, 0.075
        m.mat('plain', '#bcbcbc' if k == 0 else '#e8e6dc', 0.35, tint=1 - k)
        m.lathe([(r - w + w * math.cos(t), c + w * math.sin(t)) for t in np.linspace(-math.pi / 2, 1.5 * math.pi, 11)], 30, crease=70)
    m.mat('plain', '#7fc3d2', WATER).lathe([(r - 0.12, 0.2), (0, 0.2)], 24)
    m.solid((0, 0.03, 0), (1.35, 0.06, 1.35))
    for i in range(8):
        a = i * math.tau / 8
        m.solid(((r - 0.075) * math.sin(a), 0.19, (r - 0.075) * math.cos(a)), (0.6, 0.38, 0.14), math.degrees(a))


def gas_grill(m):
    """Gasgrill mit Haube und Seitenablagen."""
    m.mat('plain', '#26292b', 0.4, 0.2).box((0.4, 0.42, 0.4), (0, 0.38, 0), bevel=0.01)
    m.loft([(0.6, 0.2, 0.2, 0.03), (0.76, 0.21, 0.21, 0.04)], crease=40)
    m.mat('plain', '#bcbcbc', 0.3, 0.2, 1).loft([(0.765, 0.21, 0.21, 0.04), (0.88, 0.205, 0.19, 0.06), (0.95, 0.19, 0.12, 0.06)], crease=50)
    m.mat('metal', '#b8bcbc', 0.35, 0.85).tube([[-0.14, 0.83, 0.21], [-0.14, 0.83, 0.25], [0.14, 0.83, 0.25], [0.14, 0.83, 0.21]], 0.01, 6)
    for s in (-1, 1):
        m.box((0.14, 0.02, 0.36), (s * 0.28, 0.74, 0), bevel=0.004)
        m.mat('plain', '#1b1c1d', 0.8).cyl(0.07, 0.04, (s * 0.2 - 0.02, 0.07, -0.16), (0, 0, -90), 14).box((0.04, 0.16, 0.04), (s * 0.17, 0.08, 0.16)).mat('metal', '#b8bcbc', 0.35, 0.85)
    m.mat('plain', '#d8d8d2', 0.4)
    for x in (-0.1, 0, 0.1):
        m.cyl(0.018, 0.02, (x, 0.68, 0.2), (90, 0, 0), 10)
    m.solid((0, 0.5, 0), (0.68, 0.95, 0.42))


def stone_grill(m):
    """Gemauerter Grill aus hellen Betonsteinen."""
    m.mat('stone', '#b7aa95', 0.95)
    for s in (-1, 1):
        for i in range(4):
            m.box((0.11, 0.185, 0.56), (s * 0.29, 0.095 + i * 0.19, 0), bevel=0.008)
    m.box((0.5, 0.74, 0.1), (0, 0.38, -0.24), bevel=0.008)
    m.mat('concrete', '#8d877c', 0.95).box((0.5, 0.05, 0.46), (0, 0.5, 0.03), bevel=0.006)
    m.mat('soil', '#2b2826', 1.0).lathe([(0.17, 0.525), (0.1, 0.55), (0, 0.56)], 10, crease=80)
    m.mat('rust', '#6a5a50', 0.8, 0.5)
    for i in range(9):
        m.rod([-0.24, 0.73, -0.17 + i * 0.05], [0.24, 0.73, -0.17 + i * 0.05], 0.005, 4)
    m.solid((0, 0.38, 0), (0.7, 0.76, 0.58), climb=True)


def metal_bed(m, w=1.9, d=0.94, h=0.62):
    """Hochbeet aus Wellblech mit runden Ecken."""
    def wall(y0, y1, off):
        return [(y0, w / 2 + off, d / 2 + off, 0.3), (y1, w / 2 + off, d / 2 + off, 0.3)]
    m.mat('metal', '#bcbcbc', 0.6, 0.35, 1)
    n = 9 if m.q == 0 else 3
    sections = []
    for i in range(n * 2 + 1):
        sections.append((h * i / (n * 2), w / 2 - (0.012 if i % 2 else 0), d / 2 - (0.012 if i % 2 else 0), 0.3))
    m.loft(sections, crease=70, caps=(False, False))
    m.mat('plain', '#2e3133', 0.8).loft([(h - 0.01, w / 2 + 0.008, d / 2 + 0.008, 0.3), (h + 0.012, w / 2 + 0.008, d / 2 + 0.008, 0.3), (h + 0.012, w / 2 - 0.02, d / 2 - 0.02, 0.28), (h - 0.1, w / 2 - 0.02, d / 2 - 0.02, 0.28)], crease=40, caps=(False, False))
    m.mat('soil', '#38291f', 1.0).loft([(h - 0.09, w / 2 - 0.03, d / 2 - 0.03, 0.27), (h - 0.06, w / 2 - 0.05, d / 2 - 0.05, 0.25)], crease=60, caps=(False, True))
    for i in range(10):
        x, z = -w / 2 + 0.28 + (i % 5) * (w - 0.56) / 4, 0.17 if i < 5 else -0.17
        leaf_tuft(m, (x, h - 0.06, z), 0.13, 0.16 + 0.11 * ((i * 5) % 3), ('#6f8f3c', '#577a35', '#8aa050', '#4f7a3c', '#9aa85a')[i % 5], 8, i + 40, (i * 3) % 4)
    m.solid((0, h / 2, 0), (w, h, d), climb=True)


def plastic_lounger(m):
    """Weiße Kunststoffliege mit Lamellen."""
    m.mat('plain', WHITE, 0.45)
    for x in (-0.3, 0.3):
        m.box((0.045, 0.06, 1.3), (x, 0.3, 0.3), bevel=0.012).box((0.045, 0.06, 0.75), (x, 0.49, -0.6), (32, 0, 0), bevel=0.012)
        for z in (0.8, -0.28):
            m.tube([[x, 0.3, z], [x * 1.04, 0.0, z + 0.06]], 0.02, 6)
    for i in range(12):
        m.box((0.58, 0.016, 0.085), (0, 0.325, 0.9 - i * 0.104), bevel=0)
    for i in range(7):
        d = 0.05 + i * 0.1
        m.box((0.58, 0.016, 0.08), (0, 0.33 + d * 0.53, -0.32 - d * 0.848), (32, 0, 0), bevel=0)
    m.solid((0, 0.18, 0.3), (0.64, 0.34, 1.3)).solid((0, 0.42, -0.62), (0.64, 0.45, 0.55))


def barrel_blue(m):
    """Blaues Kunststofffass als Regentonne, oben offen."""
    m.mat('concrete', '#97938b', 0.95)
    for x in (-0.15, 0.15):
        m.box((0.19, 0.19, 0.4), (x, 0.095, 0), bevel=0.006)
    wall = [(0.27, 0.19), (0.29, 0.22), (0.29, 0.45), (0.305, 0.47), (0.305, 0.5), (0.29, 0.52), (0.29, 0.8), (0.305, 0.82), (0.305, 0.85), (0.29, 0.87), (0.285, 1.1), (0.262, 1.1), (0.262, 1.02)]
    m.mat('plain', '#2c5a94', 0.55).lathe(wall, 28, crease=35)
    m.mat('plain', '#26332c', WATER).lathe([(0.262, 1.03), (0, 1.03)], 20)
    m.solid((0, 0.55, 0), (0.55, 1.1, 0.55))


def barrel_oak(m):
    """Altes Holzfass mit rostigen Reifen als Regentonne."""
    prof = [(0.255, 0.0), (0.3, 0.25), (0.315, 0.48), (0.3, 0.7), (0.26, 0.94), (0.232, 0.94), (0.24, 0.85)]
    m.mat('wood', '#7b6248', 0.9).lathe(prof, 26, crease=40)
    m.mat('rust', '#6b5546', 0.85, 0.3)
    for y, r in ((0.08, 0.274), (0.28, 0.307), (0.66, 0.307), (0.87, 0.277)):
        m.lathe([(r, y - 0.022), (r + 0.004, y - 0.02), (r + 0.004, y + 0.02), (r, y + 0.022)], 26, crease=30)
    m.mat('plain', '#23302a', WATER).lathe([(0.24, 0.87), (0, 0.87)], 20)
    m.solid((0, 0.47, 0), (0.56, 0.94, 0.56))


def thermo_composter(m):
    """Schwarzgrüner Thermokomposter mit Klappdeckel."""
    m.mat('plain', '#2f3a32', 0.75).loft([(0, 0.4, 0.4, 0.06), (0.72, 0.33, 0.33, 0.06)], crease=30)
    if m.q < 2:
        for i in range(5):
            y = 0.12 + i * 0.13
            w = 0.4 - 0.07 * y / 0.72
            for s in (-1, 1):
                m.box((w * 1.7, 0.02, 0.012), (0, y, s * (w + 0.003)), bevel=0).box((0.012, 0.02, w * 1.7), (s * (w + 0.003), y, 0), bevel=0)
    m.mat('plain', '#26302a', 0.7).loft([(0.72, 0.36, 0.36, 0.06), (0.76, 0.36, 0.36, 0.06), (0.86, 0.2, 0.2, 0.06)], crease=35)
    m.solid((0, 0.4, 0), (0.76, 0.8, 0.76), climb=True)


def letterbox_post(m):
    """Weißer Briefkasten auf einem Vierkantpfosten."""
    m.mat('wood', '#8f8068', 0.9).box((0.08, 1.12, 0.08), (0, 0.56, -0.02), bevel=0.006)
    m.mat('plain', '#bcbcbc', 0.4, 0.1, 1).loft([(0.8, 0.18, 0.055, 0.01), (1.12, 0.18, 0.055, 0.01), (1.19, 0.18, 0.02, 0.01)], at=(0, 0, 0.03), crease=25)
    m.mat('plain', '#1f2122', 0.7).box((0.26, 0.022, 0.006), (0, 1.09, 0.086), bevel=0)
    m.mat('metal', '#b9bdbd', 0.4, 0.8).cyl(0.011, 0.008, (0.12, 0.9, 0.085), (90, 0, 0), 10)
    m.solid((0, 0.95, 0.02), (0.36, 0.42, 0.12)).solid((0, 0.4, -0.02), (0.08, 0.8, 0.08))


def letterbox_steel(m):
    """Säule aus Edelstahl mit Briefkasten und Zeitungsfach."""
    m.mat('metal', '#a9adad', 0.42, 0.8).box((0.35, 1.18, 0.1), (0, 0.59, 0), bevel=0.004)
    m.mat('plain', '#3a3e40', 0.5, 0.3).box((0.31, 0.3, 0.008), (0, 0.95, 0.052), bevel=0.002).box((0.31, 0.12, 0.008), (0, 0.7, 0.052), bevel=0.002)
    m.mat('plain', '#17191a', 0.8).box((0.27, 0.08, 0.006), (0, 0.7, 0.057), bevel=0)
    m.mat('metal', '#c8cccc', 0.35, 0.85).box((0.28, 0.035, 0.008), (0, 1.05, 0.06), bevel=0.002)
    m.solid((0, 0.59, 0), (0.35, 1.18, 0.12))


def folding_chair(m):
    """Klappstuhl aus geölten Holzleisten."""
    m.mat('wood', '#9b7145', 0.75)
    for s in (-1, 1):
        m.box((0.026, 0.98, 0.045), (s * 0.22, 0.47, -0.06), (-17, 0, 0), bevel=0.004).box((0.026, 0.56, 0.04), (s * 0.19, 0.23, 0.02), (38, 0, 0), bevel=0.004)
    for i in range(6):
        m.box((0.4, 0.016, 0.052), (0, 0.44, 0.22 - i * 0.064), bevel=0.003)
    for i in range(4):
        m.box((0.42, 0.055, 0.014), (0, 0.6 + i * 0.09, -0.1 - i * 0.0275), (-17, 0, 0), bevel=0.003)
    m.mat('fabric', '#bcbcbc', 0.95, tint=1).loft([(0.45, 0.185, 0.175, 0.04), (0.47, 0.195, 0.185, 0.04), (0.486, 0.16, 0.15, 0.04)], at=(0, 0, 0.06), crease=60)
    m.solid((0, 0.43, 0.06), (0.44, 0.04, 0.42)).solid((0, 0.72, -0.14), (0.44, 0.46, 0.1))
    for s in (-1, 1):
        m.solid((s * 0.21, 0.2, 0.14), (0.04, 0.4, 0.04)).solid((s * 0.21, 0.2, -0.16), (0.04, 0.4, 0.04))


def wooden_table(m):
    """Gartentisch aus geölten Holzleisten."""
    w, d, h = 1.5, 0.9, 0.73
    m.mat('wood', '#9b7145', 0.75)
    for i in range(9):
        m.box((w, 0.022, 0.093), (0, h, -d / 2 + 0.05 + i * 0.1), bevel=0.004)
    for sx in (-1, 1):
        m.box((0.05, 0.07, d - 0.1), (sx * (w / 2 - 0.12), h - 0.05, 0), bevel=0.004)
        for sz in (-1, 1):
            m.box((0.065, h - 0.02, 0.065), (sx * (w / 2 - 0.12), h / 2 - 0.01, sz * (d / 2 - 0.09)), bevel=0.005)
            m.solid((sx * (w / 2 - 0.12), h / 2, sz * (d / 2 - 0.09)), (0.07, h, 0.07))
    m.solid((0, h, 0), (w, 0.05, d))


def plastic_table(m):
    """Weißer ovaler Kunststofftisch."""
    n = (28, 16, 10)[m.q]
    m.mat('plain', WHITE, 0.45).extrude([(0.74 * math.cos(a), 0.44 * math.sin(a)) for a in np.linspace(0, math.tau, n + 1)[:-1]], 0.03, (0, 0.72, 0), (-90, 0, 0))
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.tube([[sx * 0.42, 0.71, sz * 0.24], [sx * 0.5, 0, sz * 0.3]], 0.026, 7)
            m.solid((sx * 0.47, 0.36, sz * 0.27), (0.06, 0.72, 0.06))
    m.solid((0, 0.72, 0), (1.3, 0.05, 0.75))


def swing_bench(m):
    """Schlichte Gartenbank mit Gusseisenwangen."""
    for s in (-1, 1):
        m.mat('metal', FRAME, 0.55, 0.3).tube([[s * 0.6, 0, 0.24], [s * 0.6, 0.2, 0.2], [s * 0.6, 0.42, 0.22], [s * 0.6, 0.41, -0.16], [s * 0.6, 0.62, -0.2], [s * 0.6, 0.86, -0.28]], 0.018, 8)
        m.tube([[s * 0.6, 0.41, -0.16], [s * 0.6, 0.2, -0.17], [s * 0.6, 0, -0.26]], 0.018, 8).tube([[s * 0.6, 0.42, 0.22], [s * 0.6, 0.64, 0.23], [s * 0.6, 0.66, 0.1], [s * 0.6, 0.63, -0.2]], 0.014, 8)
    m.mat('wood', '#bcbcbc', 0.75, tint=1)
    for i in range(6):
        m.box((1.38, 0.022, 0.052), (0, 0.445, 0.2 - i * 0.068), bevel=0.004)
    for i in range(5):
        m.box((1.38, 0.05, 0.02), (0, 0.53 + i * 0.075, -0.185 - i * 0.022), (-15, 0, 0), bevel=0.004)
    m.solid((0, 0.22, 0.02), (1.38, 0.45, 0.46)).solid((0, 0.66, -0.23), (1.38, 0.42, 0.08))


def wave_slide(m):
    """Wellenrutsche mit Stahlrohrleiter und hohem Haltebügel."""
    m.mat('plain', '#bcbcbc', 0.4, tint=1)
    pts = [(0, 1.18), (0.2, 1.16), (0.5, 0.88), (0.78, 0.78), (1.12, 0.5), (1.5, 0.24), (1.82, 0.2)]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        l, a = math.hypot(x1 - x0, y1 - y0), math.degrees(math.atan2(y0 - y1, x1 - x0))
        c = (0, (y0 + y1) / 2, (x0 + x1) / 2 - 0.6)
        m.box((0.4, 0.02, l + 0.01), c, (a, 0, 0), bevel=0)
        for s in (-1, 1):
            m.box((0.03, 0.14, l + 0.02), (s * 0.2, c[1] + 0.06, c[2]), (a, 0, 0), bevel=0)
        m.solid(c, (0.42, 0.1, l))
    m.mat('metal', STEEL, 0.4, 0.8)
    for s in (-1, 1):
        m.tube([[s * 0.19, 0, -1.05], [s * 0.19, 1.2, -0.62], [s * 0.19, 1.62, -0.5], [s * 0.12, 1.7, -0.48], [0, 1.72, -0.48]], 0.016, 7).tube([[s * 0.19, 0, -0.3], [s * 0.19, 1.12, -0.52]], 0.014, 6)
    for i in range(5):
        m.box((0.38, 0.015, 0.08), (0, 0.2 + i * 0.21, -0.98 + 0.075 * i), bevel=0)
    m.solid((0, 0.55, -0.83), (0.42, 1.1, 0.25))


def cloth(m, color, a, b, h, seed=0.0):
    """Wäschestück, das zwischen zwei Punkten an der Leine hängt."""
    a, b = np.array(a, float), np.array(b, float)
    w = np.linalg.norm(b - a)
    out = np.cross(b - a, [0, 1, 0]) / w
    n = 8
    P, N, UV, I = [], [], [], []
    for j in range(4):
        for i in range(n + 1):
            u = i / n
            wave = 0.024 * math.sin(u * 12 + seed) * (0.3 + j / 3) + 0.04 * j / 3
            P.append(a + (b - a) * u + out * wave - np.array([0, 0.01 + h * j / 3 + 0.018 * math.sin(u * math.pi) * (j == 0), 0]))
            N.append(out + (a - b) / w * 0.3 * math.cos(u * 12 + seed))
            UV.append([u * w, h * j / 3])
    for j in range(3):
        for i in range(n):
            k = j * (n + 1) + i
            I += [k, k + n + 1, k + n + 2, k, k + n + 2, k + 1]
    m.mat('fabric', color, 0.95).add(P, N, UV, I, 'cut')


def dryer(m, load):
    """Wäschespinne: leer, voll behängt oder zusammengeklappt in der Schutzhülle."""
    m.mat('metal', '#b9bebf', 0.35, 0.9).cyl(0.025, 1.95, seg=12)
    m.solid((0, 0.95, 0), (0.05, 1.9, 0.05))
    if load == 'zu':
        m.mat('fabric', '#bcbcbc', 0.8, tint=1).lathe([(0.06, 0.52), (0.085, 0.6), (0.1, 1.1), (0.085, 1.7), (0.05, 1.93), (0.0, 1.97)], 12, crease=70)
        m.mat('plain', '#e9e9e4', 0.7).tube([[0.09, 0.78, 0], [0, 0.77, 0.1], [-0.09, 0.78, 0], [0, 0.79, -0.1]], 0.007, 4, closed=True)
        return
    top, r = 1.88, 1.25
    corner = [np.array([math.cos(a), 0, math.sin(a)]) for a in (math.pi / 4 + i * math.pi / 2 for i in range(4))]
    for c in corner:
        m.tube([[0, 1.35, 0], [r * c[0], top, r * c[2]]], 0.011, 6)
        m.tube([[0, top - 0.02, 0], [0.55 * c[0], 1.58, 0.55 * c[2]]], 0.008, 6)
    m.mat('plain', '#4d8f58' if load == 'leer' else '#e9e9e4', 0.7)
    for k in (0.4, 0.55, 0.7, 0.85, 1.0):
        m.tube([[r * k * c[0], 1.35 + (top - 1.35) * k, r * k * c[2]] for c in corner], 0.002, 3, closed=True)
    if load == 'leer':
        return
    rng = random.Random(5)
    colors = ['#e4e2da', '#c9d3de', '#55688c', '#9c4a46', '#d8c79f', '#6f8a72', '#3d4148', '#e0b9b0']
    for side in range(4):
        for k in (1.0, 0.7):
            a, b = corner[side] * r * k, corner[(side + 1) % 4] * r * k
            y, at = 1.35 + (top - 1.35) * k, 0.08
            while at < 0.8:
                w = rng.uniform(0.17, 0.34) / k
                if at + w > 0.95:
                    break
                p, q = a + (b - a) * at, a + (b - a) * (at + w)
                p[1] = q[1] = y
                if rng.random() < 0.85:
                    cloth(m, rng.choice(colors), p, q, rng.uniform(0.35, 0.8), rng.uniform(0, 6))
                at += w + 0.03


def split_logs(m, length, h, d, seed):
    """Aufgesetztes Scheitholz ohne Dach."""
    m.mat('logs', '#bcbcbc', 0.95)
    for s in (-1, 1):
        z = s * (d / 2 - 0.02)
        m.quad([[-s * length / 2, 0.09, z], [s * length / 2, 0.09, z], [s * length / 2, h, z], [-s * length / 2, h, z]], [0, 0, length, h])
    m.mat('bark', '#8a7a68', 1.0).box((length, h - 0.09, d - 0.05), (0, h / 2 + 0.045, 0), bevel=0)
    rng = random.Random(seed)
    for i in range(int(length * h * 13)):
        r, a, s = rng.uniform(0.045, 0.075), rng.randint(3, 5), rng.choice((-1, 1))
        o = [(r * math.cos(k * math.tau / a + i), r * math.sin(k * math.tau / a + i)) for k in range(a)]
        m.mat('veneer', rng.choice(['#c9a272', '#b98f60', '#a9977f', '#a98359']), 0.95)
        m.extrude(o, 0.1, (rng.uniform(-length / 2 + 0.08, length / 2 - 0.08), rng.uniform(0.16, h - 0.03), s * (d / 2 - 0.03)))
    return rng


def stack_tarp(m):
    """Brennholz zwischen Pfosten unter einer beschwerten Plane."""
    l, h, d = 2.3, 1.2, 0.45
    split_logs(m, l, h, d, 4)
    m.mat('wood', '#6d5844', 0.9)
    for x in (-l / 2 - 0.05, l / 2 + 0.05):
        for z in (-0.17, 0.17):
            m.box((0.08, h + 0.16, 0.08), (x, (h + 0.16) / 2, z), bevel=0.005)
    for z in (-0.13, 0.13):
        m.box((l, 0.08, 0.09), (0, 0.05, z))
    n = 18 if m.q == 0 else 6
    P, N, UV, I = [], [], [], []
    row = [(-d / 2 - 0.05, h - 0.3, -1, 0.1), (-d / 2 - 0.03, h + 0.02, -1, 0.5), (-0.1, h + 0.09, 0, 1), (0.1, h + 0.09, 0, 1), (d / 2 + 0.03, h + 0.02, 1, 0.5), (d / 2 + 0.05, h - 0.26, 1, 0.1)]
    for i in range(n + 1):
        x = (i / n - 0.5) * (l - 0.02)
        for j, (z, y, nz, ny) in enumerate(row):
            hem = j in (0, 5)
            P.append([x, y + (0.05 if hem else 0.014) * math.sin(x * 7 + j), z + (0.018 * math.sin(x * 19 + j) if hem else 0)])
            N.append([0.12 * math.cos(x * 19), ny, nz])
            UV.append([x, j * 0.2])
    for i in range(n):
        for j in range(5):
            a = i * 6 + j
            I += [a, a + 1, a + 7, a, a + 7, a + 6]
    m.mat('fabric', '#bcbcbc', 0.55, tint=1).add(P, N, UV, I, 'cut')
    m.mat('stone', '#8f8a80', 0.95)
    for x, z in ((-0.8, 0.05), (-0.1, -0.06), (0.75, 0.04)):
        m.box((0.2, 0.07, 0.12), (x, h + 0.13, z), (0, x * 40, 3), bevel=0.018)
    m.solid((0, h / 2, 0), (l + 0.16, h + 0.1, d), climb=True)


def stack_round(m):
    """Lange Rundhölzer, quer aufgeschichtet, noch nicht gespalten."""
    rng = random.Random(12)
    r, l = 0.085, 2.5
    for i, y in enumerate((0.09, 0.25, 0.41, 0.57, 0.73)):
        k = 5 - (i % 2) - i // 3
        for j in range(k):
            z, rr, length = (j - (k - 1) / 2) * 0.16, r * rng.uniform(0.85, 1.12), l * rng.uniform(0.9, 1)
            tilt = rng.uniform(-0.8, 0.8)
            m.mat('bark', rng.choice(['#8a7a68', '#77695a', '#9a8c78']), 1.0).cyl(rr, length, (-length / 2, y, z), (0, tilt, -90), 11)
            for s in (-1, 1):
                m.mat('veneer', rng.choice(['#c9a272', '#b98f60', '#d0ae82']), 0.95).cyl(rr * 0.9, 0.006, (s * length / 2 - (0.006 if s < 0 else 0), y, z - s * length / 2 * math.sin(math.radians(tilt))), (0, tilt, -90), 11)
    m.mat('wood', '#6d5844', 0.9)
    for x in (-0.85, 0.85):
        for s in (-1, 1):
            m.box((0.07, 1.0, 0.07), (x, 0.5, s * 0.445), bevel=0.005)
    m.solid((0, 0.4, 0), (l, 0.8, 0.8), climb=True)


def cycle(m, kind='stadt'):
    """Fahrräder: Stadtrad, Tiefeinsteiger mit Korb, Geländerad und Kinderrad."""
    k = 0.7 if kind == 'kind' else 1
    fat, low = {'berg': 0.027, 'kind': 0.024}.get(kind, 0.017), kind == 'tief'
    m.push((0, 0, 0), (0, 0, 7))
    rw, zf, zr = 0.345 * (0.78 if k < 1 else 1), 0.54 * k, -0.52 * k
    c = lambda x, y, z: [x, y * k, z * k]
    for z in (zf, zr):
        m.mat('plain', '#2b2b2a', 0.9).tube([[0, rw + (rw - fat + 0.017) * math.sin(a), z + (rw - fat + 0.017) * math.cos(a)] for a in np.linspace(0, math.tau, 33)[:-1]], fat, 7, closed=True)
        m.mat('metal', '#c5c9c9' if kind != 'berg' else '#3a3d3f', 0.45, 0.4).tube([[0, rw + (rw - 0.03) * math.sin(a), z + (rw - 0.03) * math.cos(a)] for a in np.linspace(0, math.tau, 29)[:-1]], 0.01, 5, closed=True)
        if m.q == 0:
            for i in range(20):
                a, s = i * math.tau / 20, 0.02 if i % 2 else -0.02
                m.rod([s, rw + 0.02 * math.sin(a + 1), z + 0.02 * math.cos(a + 1)], [0, rw + (rw - 0.03) * math.sin(a), z + (rw - 0.03) * math.cos(a)], 0.0011, 3)
        m.cyl(0.02, 0.09, (0.045, rw, z), (0, 0, 90), 10)
        if kind != 'berg':
            m.mat('plain', '#2c2f31' if low else '#bcbcbc', 0.45, tint=0 if low else 1).tube([[0, rw + (rw + 0.04) * math.sin(a), z + (rw + 0.04) * math.cos(a)] for a in np.linspace(0.5, 2.7, 14)], 0.02 + fat * 0.3, 6)
    m.mat('plain', '#bcbcbc', 0.4, 0.1, tint=1)
    bb, seat, head, fork = c(0, 0.29, -0.08), c(0, 0.8, -0.24), c(0, 0.88, 0.32), c(0, 0.72, 0.37)
    thick = 1.35 if kind == 'berg' else 1
    if low:
        m.tube([bb, c(0, 0.33, 0.06), c(0, 0.5, 0.25), fork], 0.024, 9).tube([c(0, 0.5, -0.145), c(0, 0.46, 0.0), c(0, 0.58, 0.2), c(0, 0.8, 0.345)], 0.014, 8)
    else:
        m.rod(seat, c(0, 0.8, 0.345) if kind == 'berg' else head, 0.016 * thick, 9).rod(bb, fork, 0.019 * thick, 9)
    m.rod(bb, seat, 0.016, 9).rod(head, fork, 0.02, 9)
    for s in (-1, 1):
        m.rod([s * 0.045, rw, zr], [s * 0.02, 0.29 * k, -0.1 * k], 0.009, 6).rod([s * 0.045, rw, zr], [s * 0.015, 0.77 * k, -0.23 * k], 0.008, 6)
        m.tube([[s * 0.02, 0.7 * k, 0.375 * k], [s * 0.05, 0.6 * k + (rw - 0.345 * k), 0.42 * k], [s * 0.05, rw, zf]], 0.011 * thick, 7)
    m.mat('metal', '#c5c9c9', 0.45, 0.4).rod(seat, c(0, 0.95, -0.285), 0.012, 8)
    if kind == 'berg':
        m.tube([head, c(0, 0.95, 0.33)], 0.014, 8).mat('plain', '#232527', 0.5).tube([[-0.33, 0.955, 0.29], [-0.12, 0.96, 0.34], [0.12, 0.96, 0.34], [0.33, 0.955, 0.29]], 0.012, 8)
        grips = [([s * 0.23, 0.957, 0.315], [s * 0.345, 0.954, 0.288]) for s in (-1, 1)]
    else:
        m.tube([head, c(0, 1.02, 0.28), c(0, 1.05, 0.3)], 0.013, 8)
        m.tube([c(-0.29 * k, 1.03, 0.08), c(-0.22 * k, 1.07, 0.24), c(0, 1.05, 0.31), c(0.22 * k, 1.07, 0.24), c(0.29 * k, 1.03, 0.08)], 0.011, 8)
        grips = [(c(s * 0.29 * k, 1.03, 0.08), c(s * 0.305 * k, 1.01, -0.02)) for s in (-1, 1)]
    m.lathe([(0, -0.005), (0.085 * k, -0.005), (0.085 * k, 0.005), (0, 0.005)], 20, (0.055, 0.29 * k, -0.08 * k), (0, 0, 90))
    for s, grip in zip((-1, 1), grips):
        y, z = 0.29 * k - s * 0.14 * k, -0.08 * k + s * 0.1 * k
        m.mat('metal', '#c5c9c9', 0.45, 0.4).rod([s * 0.07, 0.29 * k, -0.08 * k], [s * 0.08, y, z], 0.009, 6)
        m.mat('plain', '#1d1e1f', 0.7).box((0.09, 0.02, 0.07), (s * 0.12, y, z), bevel=0.004).tube(list(grip), 0.016, 8)
    m.mat('plain', '#2a2522', 0.6).box((0.17, 0.06, 0.26), c(0, 0.97, -0.3), bevel=0.026)
    if kind in ('stadt', 'tief'):
        m.mat('metal', '#c5c9c9' if kind == 'stadt' else '#2c2f31', 0.45, 0.4).box((0.12, 0.012, 0.36), (0, 0.78, -0.5), bevel=0.004)
        for s in (-1, 1):
            m.rod([s * 0.055, 0.78, -0.62], [s * 0.05, rw, zr], 0.006, 5)
        m.mat('plain', '#f1ede0', 0.15).cyl(0.035, 0.05, (0, 0.9, 0.4), (90, 0, 0), 12)
        m.mat('plain', '#a81c18', 0.2).box((0.05, 0.03, 0.02), (0, 0.72, -0.9), bevel=0.004)
    if low:
        # Drahtkorb auf dem Gepäckträger
        m.mat('metal', '#33373a', 0.5, 0.5)
        for y, e in ((0.8, 0.0), (0.92, 0.012), (1.03, 0.025)):
            m.tube([[-0.15 - e, y, -0.68 - e], [0.15 + e, y, -0.68 - e], [0.15 + e, y, -0.4 + e], [-0.15 - e, y, -0.4 + e]], 0.004 if e < 0.02 else 0.007, 5, closed=True)
        if m.q < 2:
            for i in range(7):
                x = -0.15 + i * 0.05
                for z in (-0.68, -0.4):
                    m.rod([x, 0.8, z], [x * 1.12, 1.03, z + (0.02 if z > -0.5 else -0.02)], 0.0025, 3)
                m.rod([x, 0.8, -0.68], [x, 0.8, -0.4], 0.0025, 3)
            for i in range(5):
                z = -0.65 + i * 0.055
                for s in (-1, 1):
                    m.rod([s * 0.15, 0.8, z], [s * 0.175, 1.03, z], 0.0025, 3)
    if kind == 'kind':
        m.mat('plain', '#e8b73c', 0.5).box((0.15, 0.1, 0.08), (0, 0.65, 0.34), bevel=0.02)
        m.mat('plain', '#d9d9d2', 0.5).rod([0.03, 0.2, zr - 0.05], [0.03, 1.15, zr - 0.16], 0.005, 4).mat('fabric', '#e2622b', 0.8)
        m.box((0.004, 0.14, 0.2), (0.03, 1.07, zr - 0.25), bevel=0)
    m.pop()
    m.mat('metal', '#a5aaaa', 0.4, 0.8).rod([-0.03, 0.27 * k, -0.15 * k], [-0.2 * k, 0.0, -0.2 * k], 0.009, 6)
    m.solid((0, 0.4 * k, 0), (0.1, 0.8 * k, 1.6 * k)).solid((0, 0.98 * k, -0.3 * k), (0.17, 0.08, 0.26))


def leafy_ball(m, at, r, color, n=60, seed=1, cell=0):
    """Dicht belaubte Kugel: dunkler Kern, außen Blattkarten."""
    rng = random.Random(seed)
    m.mat('plain', '#1e2a14', 1.0).ball(r * 0.82, at, 12)
    rgb = np.array(srgb(color))
    luma = rgb @ [0.2126, 0.7152, 0.0722]
    m.mat('leaves', list(0.5 * (0.6 + 0.4 * rgb / luma) * min(1.4, max(0.6, luma / 0.2))), 0.8)
    n = max(10, int(n / (1, 2, 4)[m.q]))
    s, cx, cy = r * (0.8, 1.1, 1.6)[m.q], cell % 2 / 2, cell // 2 / 2
    for i in range(n):
        y = 1 - 2 * (i + 0.5) / n
        a, e = i * 2.39996, math.degrees(math.asin(y))
        m.push(at, (0, math.degrees(a), 0)).push((0, y * r * 0.8, math.sqrt(1 - y * y) * r * 0.8), (-e + rng.uniform(-38, 38), rng.uniform(-38, 38), rng.uniform(-180, 180)))
        m.quad([[-s / 2, -s / 2, 0], [s / 2, -s / 2, 0], [s / 2, s / 2, 0], [-s / 2, s / 2, 0]], [cx + 0.004, cy + 0.004, cx + 0.496, cy + 0.496], 'cut', normal=[0, 0.35, 0.93])
        m.pop().pop()


def tub_square(m):
    """Eckiger Kübel mit Buchskugel."""
    m.mat('concrete', '#6b6e6e', 0.85).loft([(0, 0.17, 0.17, 0.01), (0.4, 0.21, 0.21, 0.012), (0.4, 0.185, 0.185, 0.01), (0.35, 0.183, 0.183, 0.01)], crease=30, caps=(True, False))
    m.mat('soil', '#33271e', 1.0).box((0.37, 0.02, 0.37), (0, 0.355, 0), bevel=0)
    leafy_ball(m, (0, 0.6, 0), 0.25, '#4d6b2c', 90, 4)
    m.solid((0, 0.2, 0), (0.42, 0.4, 0.42)).solid((0, 0.6, 0), (0.36, 0.36, 0.36))


def tub_barrel(m):
    """Halbes Weinfass mit Lavendel."""
    r, h = 0.3, 0.33
    m.mat('wood', '#7a5a3c', 0.85).lathe([(0, 0), (r * 0.86, 0), (r * 0.95, h * 0.5), (r, h), (r * 0.93, h), (r * 0.91, h * 0.84), (0, h * 0.84)], 22)
    m.mat('metal', '#4a4642', 0.6, 0.6)
    for y, k in ((0.06, 0.885), (0.24, 0.98)):
        m.lathe([(r * k, y - 0.016), (r * k + 0.006, y - 0.016), (r * (k + 0.012) + 0.006, y + 0.016), (r * (k + 0.012), y + 0.016)], 22)
    m.mat('soil', '#33271e', 1.0).lathe([(r * 0.92, h * 0.85), (0, h * 0.88)], 12)
    leaf_tuft(m, (0, h * 0.86, 0), r * 0.85, 0.22, '#7c8c6a', 18, 8, 0)
    rng = random.Random(3)
    for i in range((80, 26, 9)[m.q]):
        a, d = rng.random() * math.tau, r * 0.8 * math.sqrt(rng.random())
        x, z, l = d * math.cos(a), d * math.sin(a), rng.uniform(0.2, 0.3)
        lean = 0.55 * d / r
        tip = [x * (1 + lean), h * 0.86 + l, z * (1 + lean)]
        if m.q == 0:
            m.mat('plain', '#76835c', 0.9).rod([x, h * 0.86, z], tip, 0.0022, 3)
        m.mat('plain', rng.choice(['#6d5a9c', '#7d69ad', '#5d4c8a']), 0.95).lathe([(0, 0), (0.0065 * (1 + m.q), 0.01), (0.0055 * (1 + m.q), 0.045), (0, 0.065)], 5, tip, crease=80)
    m.solid((0, h / 2, 0), (0.5, h, 0.5))


def tub_standard(m):
    """Kübel mit Hochstämmchen."""
    r, h = 0.21, 0.36
    m.mat('plain', '#bcbcbc', 0.75, tint=1).lathe([(0, 0), (r * 0.72, 0), (r * 0.95, h * 0.86), (r, h * 0.87), (r, h), (r * 0.88, h), (r * 0.86, h * 0.86), (0, h * 0.86)], 20)
    m.mat('soil', '#33271e', 1.0).lathe([(r * 0.87, h * 0.88), (0, h * 0.9)], 12)
    m.mat('bark', '#7b6a55', 0.95).tube([[0, h * 0.8, 0], [0.012, 0.6, 0.006], [-0.006, 0.95, 0]], 0.014, 7)
    leafy_ball(m, (0, 1.05, 0), 0.23, '#5b7a38', 72, 9)
    leafy_ball(m, (0, 1.06, 0), 0.25, '#7b8a45', 18, 10, 1)
    m.solid((0, h / 2, 0), (0.36, h, 0.36)).solid((0, 0.7, 0), (0.05, 0.7, 0.05))


def tomatoes(m, at, seed, size=0.42):
    rng = random.Random(seed)
    m.push(at)
    m.mat('metal', '#9aa19c', 0.45, 0.7).tube([[0.012 * math.sin(i * 1.9), 1.5 * i / 12, 0.012 * math.cos(i * 1.9)] for i in range(13)], 0.004, 4)
    for i in range(4):
        leaf_tuft(m, (0, 0.05 + i * 0.32, 0), 0.3 * size, size, '#5f8238', 5, seed + i, 0)
    for i in range((9, 5, 0)[m.q]):
        a = rng.random() * math.tau
        m.mat('plain', rng.choice(['#c23a22', '#c23a22', '#c9762c', '#7f9a3a']), 0.3).ball(0.028, (0.13 * math.cos(a), rng.uniform(0.25, 1.15), 0.13 * math.sin(a)), 8)
    m.pop()


def poly_tunnel(m):
    """Folientunnel über drei Reihen Gemüse, vorn aufgeschlagen."""
    w, d, h = 1.95, 2.6, 1.9
    arc = lambda e, n: [[(w / 2 + e) * math.cos(a), max(0.0, (h + e) * math.sin(a) ** 0.72), 0] for a in np.linspace(0, math.pi, n)]
    m.mat('metal', '#b4b9b8', 0.4, 0.8)
    for i in range(5):
        z = -d / 2 + i * d / 4
        m.tube([[x, y, z] for x, y, _ in arc(-0.012, 15)], 0.013, 5)
    m.rod([0, h - 0.02, -d / 2], [0, h - 0.02, d / 2], 0.012, 5)
    m.mat('plain', '#d5ddd6', 0.3, 0, 0.42)
    n = (19, 11, 9)[m.q]
    ring_ = arc(0.004, n)
    P, N, UV, I = [], [], [], []
    for z in np.linspace(-d / 2, d / 2, 5):
        sag = 0.012 if abs(abs(z) - d / 4) < 0.01 or abs(z) < 0.01 else 0
        for x, y, _ in ring_:
            P.append([x * (1 - sag), y * (1 - sag), z])
            N.append([x, y * 0.6 + 0.1, 0])
            UV.append([z, x + y])
    for i in range(4):
        for j in range(n - 1):
            a = i * n + j
            I += [a, a + 1, a + n + 1, a, a + n + 1, a + n]
    m.add(P, N, UV, I, 'veil')
    # Rückwand und die zur Seite geschlagene Folie vorn
    m.add([[0, 0.02, -d / 2]] + [[x, y, -d / 2] for x, y, _ in ring_], [[0, 0, -1]] * (n + 1), [[0, 0]] + [[x, y] for x, y, _ in ring_], [v for j in range(n - 1) for v in (0, j + 2, j + 1)], 'veil')
    m.mat('plain', '#d9e0da', 0.35).tube([[x * 0.99, y, d / 2 + 0.01] for x, y, _ in arc(-0.02, 15)[1:7]], 0.03, 7)
    for s in (-1, 1):
        m.push((s * 0.52, 0, 0))
        m.mat('soil', '#4a3a2b', 1.0).loft([(-0.05, 0.27, 1.2, 0.05), (0.09, 0.2, 1.14, 0.05)])
        for i in range(5):
            if s < 0:
                tomatoes(m, (0, 0.05, -0.95 + i * 0.47), i * 7 + 3, 0.27)
            else:
                leaf_tuft(m, (0, 0.08, -0.95 + i * 0.47), 0.16, 0.3, '#6f8f3c', 9, i + 20, 2)
        m.pop()
    for s in (-1, 1):
        m.solid((s * w / 2, 0.55, 0), (0.06, 1.1, d))
        m.solid((s * 0.62, h - 0.42, 0), (0.55, 0.06, d))
    m.solid((0, h, 0), (0.8, 0.05, d)).solid((0, 0.85, -d / 2), (w, 1.7, 0.05))


def tomato_roof(m):
    """Tomatendach aus Kanthölzern mit Wellplatten."""
    w, d = 2.3, 1.7
    m.mat('wood', '#8a6a48', 0.85)
    for x in (-w / 2, w / 2):
        for z, h in ((-d / 2, 1.75), (d / 2, 2.0)):
            m.box((0.08, h, 0.08), (x, h / 2, z), bevel=0.006).solid((x, h / 2, z), (0.08, h, 0.08), climb=True)
    slope = math.degrees(math.atan2(0.25, d))
    for x in (-w / 2, 0, w / 2):
        m.box((0.06, 0.09, d + 0.4), (x, 1.9, 0), (-slope, 0, 0), bevel=0.005)
    for z, y in ((-d / 2, 1.8), (d / 2, 2.05)):
        m.box((w + 0.08, 0.09, 0.05), (0, y - 0.09, z), bevel=0.005)
    m.box((w, 0.16, 0.03), (0, 0.08, -d / 2 + 0.2), bevel=0.004).box((w, 0.16, 0.03), (0, 0.08, d / 2 - 0.2), bevel=0.004)
    m.mat('soil', '#4a3a2b', 1.0).box((w - 0.05, 0.12, d - 0.44), (0, 0.06, 0), bevel=0)
    n = 40 if m.q == 0 else 1
    P, N, UV, I = [], [], [], []
    for i in range(n + 1):
        x = (i / n - 0.5) * (w + 0.4)
        wave = 0.015 * (1 if i % 2 else -1) if n > 1 else 0
        for z in (-d / 2 - 0.25, d / 2 + 0.25):
            P.append([x, 1.965 + z * math.tan(math.radians(slope)) + wave, z])
            N.append([0, 1, -0.14])
            UV.append([x, z])
    for i in range(n):
        a = i * 2
        I += [a, a + 1, a + 3, a, a + 3, a + 2]
    m.mat('plain', '#cfd6cf', 0.25, 0, 0.5).add(P, N, UV, I, 'veil')
    for i in range(5):
        for z in (-0.36, 0.36):
            tomatoes(m, (-0.92 + i * 0.46, 0.1, z), i * 5 + int(z * 10))
    m.solid((0, 1.97, 0), (w + 0.4, 0.06, d + 0.5)).solid((0, 0.08, 0), (w, 0.16, d - 0.4))


def beer_table(m):
    """Bierzeltgarnitur."""
    l = 2.2
    m.mat('wood', '#bcbcbc', 0.55, tint=1)
    for x in (-0.167, 0.167) if m.q == 0 else (0,):
        m.box((0.325 if m.q == 0 else 0.66, 0.028, l), (x, 0.756, 0), bevel=0.006)
    for s in (-1, 1):
        m.box((0.25, 0.028, l), (s * 0.62, 0.466, 0), bevel=0.006)
        m.solid((s * 0.62, 0.46, 0), (0.25, 0.05, l), climb=True)
    m.solid((0, 0.75, 0), (0.66, 0.05, l), climb=True)
    m.mat('plain', '#3f5a48', 0.5)
    for e in (-1, 1):
        for x, w, h in ((0, 0.27, 0.74), (-0.62, 0.1, 0.45), (0.62, 0.1, 0.45)):
            z = e * (l / 2 - 0.3)
            m.tube([[x - w, 0.015, z], [x - w * 0.9, h, z]], 0.012, 6).tube([[x + w, 0.015, z], [x + w * 0.9, h, z]], 0.012, 6)
            m.rod([x - w, 0.02, z], [x + w, 0.02, z], 0.012, 6).rod([x - w * 0.95, h * 0.5, z], [x + w * 0.95, h * 0.5, z], 0.008, 5)
            m.rod([x, h * 0.5, z], [x, h - 0.01, z - e * 0.28], 0.007, 5)


def stone_table(m):
    """Schwerer Tisch aus halben Stämmen mit passenden Bänken."""
    l = 2.0
    m.mat('wood', '#8b6d4b', 0.8)
    for i in range(4):
        m.box((0.18, 0.07, l), (-0.285 + i * 0.19, 0.73, 0.012 * (i % 2)), (0, 0.4 * (i % 2), 0), bevel=0.014)
    for s in (-1, 1):
        m.box((0.32, 0.09, l), (s * 0.72, 0.42, 0), bevel=0.03)
        m.solid((s * 0.72, 0.42, 0), (0.32, 0.09, l), climb=True)
    m.mat('bark', '#7d6c58', 0.95)
    for z in (-0.65, 0.65):
        m.cyl(0.19, 0.7, (0, 0, z), seg=16, bevel=0.01)
        for s in (-1, 1):
            m.cyl(0.13, 0.38, (s * 0.72, 0, z), seg=14, bevel=0.01)
        m.solid((0, 0.35, z), (0.34, 0.7, 0.34))
    m.solid((0, 0.73, 0), (0.76, 0.07, l), climb=True)


MODELS = {
    'trampolin-klein': lambda m: trampoline(m, 1.2, 1.5), 'trampolin-offen': trampoline_open, 'trampolin-boden': trampoline_ground,
    'schaukel-metall': frame_swing, 'schaukel-nest': lambda m: frame_swing(m, True), 'spielturm': play_tower,
    'sandkasten-stamm': sandbox_boards, 'planschbecken': paddling_pool, 'rutsche-welle': wave_slide,
    'grill-gas': gas_grill, 'grill-stein': stone_grill, 'hochbeet-metall': metal_bed, 'liege-kunststoff': plastic_lounger,
    'regentonne-blau': barrel_blue, 'regentonne-holz': barrel_oak, 'komposter-thermo': thermo_composter,
    'briefkasten-weiss': letterbox_post, 'briefkasten-stahl': letterbox_steel,
    'stuhl-holz': folding_chair, 'tisch-holz': wooden_table, 'tisch-kunststoff': plastic_table, 'gartenbank-guss': swing_bench,
    'waeschespinne-leer': lambda m: dryer(m, 'leer'), 'waeschespinne-voll': lambda m: dryer(m, 'voll'), 'waeschespinne-zu': lambda m: dryer(m, 'zu'),
    'holzstapel-plane': stack_tarp, 'holzstapel-rund': stack_round,
    'fahrrad-stadt': cycle, 'fahrrad-tief': lambda m: cycle(m, 'tief'), 'fahrrad-berg': lambda m: cycle(m, 'berg'), 'fahrrad-kind': lambda m: cycle(m, 'kind'),
    'kuebel-eckig': tub_square, 'kuebel-fass': tub_barrel, 'kuebel-stamm': tub_standard,
    'folientunnel': poly_tunnel, 'tomatendach': tomato_roof, 'biertisch': beer_table, 'stammtisch': stone_table,
}
