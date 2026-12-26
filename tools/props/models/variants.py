"""Weitere Bauarten häufiger Gartensachen. Jede passt auf die Grundfläche der ersten (VARIANTS in variety.ts)."""
import math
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


MODELS = {
    'trampolin-klein': lambda m: trampoline(m, 1.2, 1.5), 'trampolin-offen': trampoline_open, 'trampolin-boden': trampoline_ground,
    'schaukel-metall': frame_swing, 'schaukel-nest': lambda m: frame_swing(m, True), 'spielturm': play_tower,
    'sandkasten-stamm': sandbox_boards, 'planschbecken': paddling_pool, 'rutsche-welle': wave_slide,
    'grill-gas': gas_grill, 'grill-stein': stone_grill, 'hochbeet-metall': metal_bed, 'liege-kunststoff': plastic_lounger,
    'regentonne-blau': barrel_blue, 'regentonne-holz': barrel_oak, 'komposter-thermo': thermo_composter,
    'briefkasten-weiss': letterbox_post, 'briefkasten-stahl': letterbox_steel,
    'stuhl-holz': folding_chair, 'tisch-holz': wooden_table, 'tisch-kunststoff': plastic_table, 'gartenbank-guss': swing_bench,
}
