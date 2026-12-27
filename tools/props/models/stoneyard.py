"""Baustoffhof, Steinmetz und Fuhrpark in Block 9: Mustersteine, Winkelsteine, Betonringe, Schüttbox, Stapler, Reisebus."""
import math
import random
import numpy as np
from vehicles import tyre
from sport import semitrailer
from yardfleet import DARK, TINT, Hull, cab, frame, side, wheel


# Stein und Beton ----------------------------------------------------------------
def slab(m, outline, d, y, tilt=0):
    """Polierte Platte mit rauem Rand, einfärbbar"""
    m.push((0, y, 0), (tilt, 0, 0)).mat('plain', TINT, 0.16, 0, 1).extrude(outline, d)
    m.pop()


def arch(w, h, rise, n=8):
    """Rechteck mit flachem Bogen oben"""
    top = [(w / 2 - w * i / n, h - rise + rise * math.sin(math.pi * i / n)) for i in range(n + 1)]
    return [(-w / 2, 0), (w / 2, 0), *top]


def stele(m):
    """Musterstein auf Sockel: Platte mit flachem Bogen, ohne Schrift"""
    m.mat('concrete', '#a7a397', 0.95).box((0.95, 0.12, 0.5), (0, 0.06, 0), bevel=0.01)
    m.mat('plain', TINT, 0.4, 0, 1).box((0.82, 0.16, 0.34), (0, 0.2, 0), bevel=0.012)
    slab(m, arch(0.66, 0.92, 0.13), 0.15, 0.28)
    m.solid((0, 0.14, 0), (0.95, 0.28, 0.5), climb=True).solid((0, 0.72, 0), (0.66, 0.9, 0.16))


def stele_wide(m):
    """Breiter Musterstein: zwei schmale Platten neben einer liegenden, auf langem Sockel"""
    m.mat('concrete', '#a7a397', 0.95).box((1.9, 0.12, 0.5), (0, 0.06, 0), bevel=0.01)
    m.mat('plain', TINT, 0.4, 0, 1).box((1.76, 0.18, 0.34), (0, 0.21, 0), bevel=0.012)
    for x, w, h, r in ((-0.66, 0.36, 0.95, 0.05), (0.08, 0.96, 0.62, 0.07), (0.72, 0.24, 0.78, 0.03)):
        m.push((x, 0, 0))
        slab(m, arch(w, h, r), 0.15, 0.3)
        m.pop()
    m.solid((0, 0.15, 0), (1.9, 0.3, 0.5), climb=True).solid((0, 0.65, 0), (1.72, 0.7, 0.16))


def stele_low(m):
    """Liegende Einfassung mit schräger Platte und Kiesfeld"""
    m.mat('plain', TINT, 0.4, 0, 1)
    for s in (-1, 1):
        m.box((0.1, 0.16, 1.5), (s * 0.42, 0.08, 0), bevel=0.01).box((0.74, 0.16, 0.1), (0, 0.08, s * 0.7), bevel=0.01)
    m.mat('soil', '#d2ccbd', 0.95).box((0.74, 0.02, 1.3), (0, 0.1, 0), bevel=0)
    m.mat('plain', TINT, 0.4, 0, 1).box((0.78, 0.22, 0.24), (0, 0.27, -0.62), bevel=0.012)
    m.push((0, 0, -0.62))
    slab(m, arch(0.62, 0.7, 0.16), 0.13, 0.38)
    m.pop()
    m.solid((0, 0.1, 0), (0.94, 0.2, 1.5), climb=True).solid((0, 0.7, -0.62), (0.62, 0.76, 0.14))


def angle_stones(m, n=5, w=1.0, h=1.05, foot=0.62):
    """Winkelstützsteine aus Beton, hintereinander abgestellt auf Kanthölzern"""
    r = random.Random(5)
    step = 0.36
    for s in (-1, 1):
        m.mat('wood', '#7d6d58', 0.95).box((0.1, 0.09, n * step + foot), (s * 0.32, 0.045, 0.1), bevel=0.006)
    for i in range(n):
        z = (i - (n - 1) / 2) * step
        m.push((r.uniform(-0.03, 0.03), 0.09, z), (-9, r.uniform(-1.5, 1.5), 0))
        m.mat('concrete', r.choice(('#b9b5aa', '#aca89d', '#c2beb3')), 0.95)
        side(m, [(-0.05, 0), (0.06, 0), (0.05, h), (-0.05, h)], w)
        side(m, [(0.05, 0), (foot * 0.5, 0), (foot * 0.5, 0.07), (0.05, 0.1)], w - 0.02)
        m.pop()
    m.solid((0, 0.55, 0), (w, 1.1, n * step + 0.2))


def ring(m, r=0.6, h=0.75, t=0.09):
    """Offener Schachtring mit Falz und Transportankern"""
    m.mat('concrete', '#c3bfb3', 0.95).lathe([(r, 0), (r, h - 0.07), (r - t * 0.45, h - 0.065), (r - t * 0.5, h), (r - t, h), (r - t, 0.02)], 36, crease=30)
    m.mat('soil', '#8f887a', 1).lathe([(r - t, 0.03), (0, 0.03)], 20)
    if m.q == 0:
        m.mat('metal', '#6a5a4a', 0.8, 0.5)
        for a in (0, 180):
            m.push(rot=(0, a, 0)).tube([[-0.05, h - 0.03, r - t * 0.75], [-0.04, h + 0.05, r - t * 0.75], [0.04, h + 0.05, r - t * 0.75], [0.05, h - 0.03, r - t * 0.75]], 0.007, 5).pop()
    for a in (0, 90, 45, 135):
        m.push(rot=(0, a, 0))
        for s in (-1, 1):
            m.solid((0, h / 2, s * (r - t * 0.7)), (r * 0.7, h, t * 1.3))
        m.pop()


def bay(m, w=5.6, d=2.3, h=1.15):
    """Schüttgutwand aus Bohlen zwischen Stahlträgern, vorn offen"""
    m.mat('metal', '#6b5a4c', 0.75, 0.5)
    n = 4
    for i in range(n):
        x = -w / 2 + 0.06 + i * (w - 0.12) / (n - 1)
        m.box((0.12, h + 0.12, 0.02), (x, h / 2 + 0.06, -d / 2 + 0.01), bevel=0).box((0.12, h + 0.12, 0.02), (x, h / 2 + 0.06, -d / 2 + 0.15), bevel=0).box((0.02, h + 0.12, 0.13), (x, h / 2 + 0.06, -d / 2 + 0.08), bevel=0)
    r = random.Random(4)
    for j in range(5):
        y = h * (j + 0.5) / 5
        m.mat('wood', r.choice(('#8a7257', '#7b654d', '#947d62')), 0.95).box((w - 0.1, h / 5 - 0.012, 0.07), (0, y, -d / 2 + 0.08), bevel=0.008)
        for s in (-1, 1):
            m.box((0.07, h / 5 - 0.012, d - 0.2), (s * (w / 2 - 0.05), y, 0.08), bevel=0.008)
    m.mat('wood', '#75604a', 0.95).box((0.07, h * 0.8, d - 0.2), (w * 0.1, h * 0.4, 0.08), bevel=0.008)
    heaps = ((-w * 0.2, w * 0.27, '#b7a583'), (w * 0.3, w * 0.18, '#9c988e'))
    for x, hw, c in heaps:
        m.mat('soil', c, 1)
        k = 0.82
        m.push((x, 0, -0.05), (0, 90, 0)).extrude([(-d / 2 - 0.15, 0), (d / 2 - 0.15, 0), (d / 2 - 0.15, h * k), (0.1, h * k * 0.8), (-d / 2 + 0.3, 0.28)], hw * 2 - 0.1).pop()
    m.solid((0, h / 2, -d / 2 + 0.08), (w, h, 0.16)).solid((0, h * 0.35, 0.05), (w - 0.1, h * 0.7, d - 0.3), climb=True)


def wrapped(m, w=1.16, d=0.8, h=1.25):
    """Palette mit Ware in farbiger Schrumpffolie"""
    m.mat('wood', '#a58a66', 0.95)
    for x in (-0.5, 0, 0.5):
        m.box((0.1, 0.1, d), (x, 0.05, 0), bevel=0.004)
    for i in range(5):
        m.box((1.2, 0.022, 0.12), (0, 0.111, (i - 2) * 0.17), bevel=0)
    r = random.Random(7)
    m.mat('plain', TINT, 0.28, 0, 1)
    n = 4
    for i in range(n):
        e = r.uniform(-0.015, 0.02)
        m.box((w + e, (h - 0.12) / n + 0.01, d + e), (r.uniform(-0.01, 0.01), 0.125 + (h - 0.12) * (i + 0.5) / n, r.uniform(-0.01, 0.01)), (0, r.uniform(-0.8, 0.8), 0), bevel=0.035)
    m.box((w - 0.16, 0.03, d - 0.14), (0, h + 0.015, 0), bevel=0.012)
    m.mat('plain', '#e9e9e4', 0.4)
    for x in (-0.33, 0.33):
        m.box((0.014, h - 0.1, d + 0.03), (x, h / 2 + 0.07, 0), bevel=0)
    m.box((0.2, 0.26, 0.004), (0.1, h * 0.62, d / 2 + 0.014), bevel=0)
    m.solid((0, h / 2, 0), (1.2, h, d), climb=True)


# Fahrzeuge -----------------------------------------------------------------------
def forklift(m):
    """Gegengewichtsstapler ohne Marke, Gabel am Boden"""
    m.mat('plain', TINT, 0.45, 0, 1)
    side(m, [(-1.15, 0.35), (0.35, 0.28), (0.35, 0.62), (-0.1, 0.62), (-0.2, 0.95), (-1.05, 1.0), (-1.2, 0.8)], 1.02)
    m.mat('plain', DARK, 0.7)
    side(m, [(-1.22, 0.3), (-0.75, 0.3), (-0.75, 0.86), (-1.24, 0.78)], 1.08)
    m.box((0.5, 0.12, 0.46), (0, 1.0, -0.42), bevel=0.04).box((0.48, 0.5, 0.12), (0, 1.27, -0.68), (-8, 0, 0), bevel=0.04)
    m.rod([0, 0.62, 0.3], [0, 1.12, 0.1], 0.025, 8).push((0, 1.13, 0.09), (25, 0, 0)).lathe([(0.17, 0), (0.185, 0.012), (0.17, 0.024), (0.155, 0.012), (0.17, 0)], 16).pop()
    for s in (-1, 1):
        m.rod([s * 0.46, 0.6, 0.32], [s * 0.44, 2.05, 0.12], 0.028, 6).rod([s * 0.46, 0.95, -0.95], [s * 0.44, 2.05, -0.72], 0.028, 6)
        m.box((0.04, 0.05, 0.9), (s * 0.44, 2.07, -0.3), bevel=0.008)
    for i in range(7):
        m.box((0.88, 0.035, 0.035), (0, 2.07, -0.72 + i * 0.14), bevel=0.004)
    m.mat('metal', '#3a3d3e', 0.5, 0.6)
    for s in (-1, 1):
        m.box((0.1, 2.0, 0.14), (s * 0.3, 1.12, 0.62), bevel=0.006)
        m.box((0.1, 0.04, 1.05), (s * 0.26, 0.05, 1.26), bevel=0.006).box((0.1, 0.52, 0.04), (s * 0.26, 0.28, 0.74), bevel=0.006)
    for y in (0.3, 0.62):
        m.box((0.92, 0.09, 0.05), (0, y, 0.7), bevel=0.006)
    m.box((0.7, 0.08, 0.1), (0, 2.1, 0.62), bevel=0.006)
    for x, z, r, w in ((0.42, 0.42, 0.32, 0.22), (0.42, -0.85, 0.25, 0.18)):
        for s in (-1, 1):
            tyre(m, r, w, (s * x, r, z), rim='#d8d3c4')
    m.mat('plain', '#d07a1e', 0.2).cyl(0.05, 0.09, (0.3, 2.1, -0.6), seg=12)
    m.solid((0, 0.6, -0.35), (1.04, 0.9, 1.7)).solid((0, 1.15, 0.64), (0.8, 2.1, 0.18)).solid((0, 2.07, -0.3), (0.9, 0.08, 0.95)).solid((0, 0.05, 1.26), (0.62, 0.08, 1.05), climb=True)


def coach(m, l=11.6, w=2.5):
    """Reisebus ohne Marke: runde Stirn, durchgehendes dunkles Fensterband, Gepäckklappen, Dachklima"""
    f, b, top, W = l / 2, -l / 2, 3.3, w / 2
    ys = [0.32, 0.5, 1.2, 2.75, 3.0, 3.16, 3.26, top]
    hull = Hull(m, f, b, w, ys, [-0.1, 0, 0, -0.36, -0.45, -0.58, -0.78, -1.0], [0.05, 0, 0, 0.0, 0.015, 0.06, 0.15, 0.3], 0.75, 5.0)
    paint = lambda: m.mat('plain', TINT, 0.25, 0, 1)
    paint()
    levels = [0.32, 0.5, 1.2, 1.7, 2.2, 2.75, 2.9, 3.0, 3.09, 3.16, 3.22, 3.26, top] if m.q == 0 else ys
    hull.shell(np.linspace(-1, 1, (29, 15, 7)[m.q]), levels, 2.9)
    patch, at, cross = hull.patch, hull.at, hull.cross
    # Scheibe bis tief herunter, oben ein Feld für das Fahrtziel
    m.mat('plain', '#0b0d0e', 0.25)
    patch(-0.97, 0.97, 1.22, 2.98, 0.005, 16, 6)
    m.mat('plain', '#17232a', 0.04)
    patch(-0.945, 0.945, 1.3, 2.62, 0.01, 16, 6)
    m.mat('plain', '#15181a', 0.4)
    patch(-0.5, 0.5, 2.68, 2.9, 0.012, 8, 1)
    m.mat('plain', DARK, 0.6)
    patch(-0.55, 0.55, 0.62, 0.9, 0.006, 8, 1)
    if m.q < 2:
        m.mat('metal', '#a9afb1', 0.35, 0.8)
        for y in (0.69, 0.76, 0.83):
            patch(-0.53, 0.53, y - 0.012, y + 0.012, 0.016, 8, 1)
        m.mat('plain', '#17191a', 0.8)
        for x in (-0.8, 0.02):
            m.rod(at(cross(x), 1.24, 0.03), at(cross(x + 0.62), 1.62, 0.022), 0.011, 5).rod(at(cross(x + 0.36), 1.36, 0.02), at(cross(x + 0.74), 2.0, 0.02), 0.008, 4)
    m.mat('plain', '#dcdcd6', 0.5).box((0.52, 0.115, 0.008), (0, 0.5, f + 0.01), bevel=0)
    for s in (-1, 1):
        for x0, x1, lo, hi, c, r, o in ((0.62, 0.95, 0.6, 0.94, '#15181a', 0.25, 0.006), (0.65, 0.76, 0.65, 0.89, '#dfe6e8', 0.05, 0.012), (0.78, 0.87, 0.65, 0.89, '#c9d2d5', 0.05, 0.012), (0.89, 0.935, 0.65, 0.89, '#cf6f14', 0.15, 0.012)):
            m.mat('plain', c, r)
            patch(s * x0 if s > 0 else -x1, s * x1 if s > 0 else -x0, lo, hi, o, 4, 1)
        x = s * W
        flat = lambda z0, z1, lo, hi, off: m.quad([[x + s * off, lo, z1 if s > 0 else z0], [x + s * off, lo, z0 if s > 0 else z1], [x + s * off, hi, z0 if s > 0 else z1], [x + s * off, hi, z1 if s > 0 else z0]])
        # Fensterband mit Teilungen, Zierlinie
        m.mat('plain', '#0b0d0e', 0.25)
        flat(b + 0.25, f - 1.08, 1.5, 2.76, 0.004)
        panes = [(b + 0.32 + i * 1.52, b + 0.32 + i * 1.52 + 1.46) for i in range(6)] + [(b + 9.44, f - 1.14)]
        m.mat('plain', '#1a262c', 0.04)
        for z0, z1 in panes if m.q < 2 else [(b + 0.32, f - 1.14)]:
            flat(z0, z1, 1.56, 2.7, 0.008)
        if m.q < 2:
            m.mat('metal', '#b9bfc0', 0.3, 0.8)
            flat(b + 0.05, f - 0.8, 1.38, 1.42, 0.006)
            # Gepäckklappen mit Griffmulden, Tür rechts vorn
            m.mat('plain', '#1b1d1e', 0.8)
            for z in (-1.95, -0.7, 0.55, 1.8, 2.75):
                flat(z - 0.007, z + 0.007, 0.42, 1.3, 0.002)
            flat(-1.95, 2.75, 1.293, 1.307, 0.002)
            for z in (-1.32, -0.07, 1.18, 2.28):
                flat(z - 0.09, z + 0.09, 0.5, 0.55, 0.003)
            if s < 0:
                for z in (4.13, 5.0):
                    flat(z - 0.008, z + 0.008, 0.4, 2.76, 0.01)
                m.mat('plain', '#1a262c', 0.04)
                flat(4.2, 4.93, 0.62, 1.46, 0.006)
            m.mat('plain', '#d07a1e', 0.2)
            for z in (-5.2, -2.1, 0.55, 2.9):
                flat(z - 0.06, z + 0.06, 0.46, 0.5, 0.004)
        # Radhäuser als dunkle Bögen, darin die Räder
        for z in (3.55, -2.75, -4.05):
            n = (22, 12, 7)[m.q]
            arc = [[x + s * 0.004, 0.42 + 0.62 * math.sin(a), z + s * -0.6 * math.cos(a)] for a in np.linspace(-0.16, math.pi + 0.16, n)]
            m.mat('plain', '#0d0e0f', 0.95).add(arc, [[s, 0, 0]] * n, np.array(arc)[:, [2, 1]], [v for i in range(1, n - 1) for v in (0, i, i + 1)])
            m.mat('plain', '#26292b', 0.6).tube([[x, 0.42 + 0.635 * math.sin(a), z - 0.615 * math.cos(a)] for a in np.linspace(-0.1, math.pi + 0.1, 17)], 0.018, 5)
            wheel(m, s * (W - 0.125), z, 0.48, 0.29)
        # Spiegel wie Fühler vor der Scheibe
        m.mat('plain', '#16191a', 0.4)
        m.tube([[s * (W - 0.16), 2.92, f - 0.62], [s * (W + 0.05), 3.02, f - 0.22], [s * (W + 0.13), 2.95, f + 0.1], [s * (W + 0.13), 2.72, f + 0.17]], 0.032, 8)
        m.push((s * (W + 0.12), 2.5, f + 0.17), (0, s * -12, 0)).box((0.22, 0.5, 0.13), (0, 0, 0), bevel=0.05)
        m.mat('metal', '#cfd8dc', 0.04, 1).box((0.18, 0.42, 0.006), (0, 0, -0.065), bevel=0).pop()
        # Heckleuchten übereinander
        for y, c in ((0.78, '#cf6f14'), (0.96, '#8f1512'), (1.14, '#8f1512'), (1.32, '#d8d8d2')):
            m.mat('plain', c, 0.15).box((0.14, 0.15, 0.03), (s * (W - 0.14), y, b - 0.006), bevel=0.02)
    m.mat('plain', '#0b0d0e', 0.25).box((w - 0.4, 1.0, 0.02), (0, 2.2, b - 0.004), bevel=0.008)
    m.mat('plain', '#1a262c', 0.04).box((w - 0.52, 0.88, 0.02), (0, 2.2, b - 0.008), bevel=0.008)
    m.mat('plain', '#2b2e30', 0.6).box((w - 0.1, 0.22, 0.1), (0, 0.45, b - 0.02), bevel=0.03)
    if m.q < 2:
        for i in range(7):
            m.box((1.5, 0.03, 0.02), (0, 0.78 + i * 0.075, b - 0.004), bevel=0)
    paint().box((1.75, 0.2, 2.3), (0, top + 0.08, -1.2), bevel=0.08).box((0.85, 0.05, 0.85), (0, top + 0.02, 2.4), bevel=0.02)
    m.mat('plain', '#2b2e30', 0.7)
    for i in range(6 if m.q == 0 else 0):
        m.box((1.3, 0.012, 0.05), (0, top + 0.185, -2.0 + i * 0.32), bevel=0)
    m.solid((0, 1.8, -0.2), (w, 2.95, l - 0.5)).solid((0, 0.95, f - 0.3), (w, 1.1, 0.6)).solid((0, top + 0.08, -1.2), (1.75, 0.22, 2.3))


def artic(m):
    """Sattelzug mit Planenauflieger: Plane einfärbbar, weiße Zugmaschine"""
    m.push((0, 0, -1.35))
    semitrailer(m)
    m.pop()
    cab(m, 7.0, 1.9, color='#dcdcd8', tint=0, h=2.35)
    frame(m, 1.6, 5.3)
    for s in (-1, 1):
        wheel(m, s * 1.02, 6.0, 0.5, 0.3)
        wheel(m, s * 0.95, 2.6, 0.5, 0.52)
        m.mat('metal', '#8b9092', 0.4, 0.6).push((s * 0.95, 0.72, 4.3), (90, 0, 0)).cyl(0.28, 0.95, (0, -0.48, 0), seg=18).pop()


MODELS = {
    'stele': stele, 'stele-breit': stele_wide, 'stele-liegend': stele_low, 'winkelsteine': angle_stones, 'betonring': ring, 'schuettbox': bay, 'palette-folie': wrapped,
    'gabelstapler': forklift, 'reisebus': coach, 'sattelzug-plane': artic,
}
