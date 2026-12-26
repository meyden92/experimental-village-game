"""Aussegnungshalle mit Kruzifix davor. Maße: LoD2 und Laserpunkte, Aussehen nach einem Foto."""
import numpy as np
from shapely.geometry import Polygon, box as rect

from bau import Model, lettering, opening, panel_door, roof, sill, steps, unit, window
from ort import Ort
from plastik import ellipsoid, figur, kapsel, weich
from teile import dach, leuchte, rechteck, waende

IDS = {'DEBY_LOD2_3996305': 'Aussegnungshalle'}
ORT = Ort((400.03, 266.22), (393.29, 273.12), 0.3)

B, T, WAND = 4.82, 6.43, 3.84
WEISS, ZIEGEL, HOLZ = '#f7f5ef', '#a9502f', '#5a3a26'


def halle(m: Model):
    ecken = rechteck(-B, B, 0, -T)
    nx0, nx1, nt = -0.15, 4.35, 1.35            # Eingangsnische
    nische = rect(nx0, 0.0, nx1, 3.25)
    glas = window('#33443a', (0.5,), (0.25, 0.5, 0.75), fw=0.06, thin_cols=(0.25, 0.75))

    def gitter(m, f):
        x0, y0, x1, y1 = f.bounds
        if not m.full:
            return
        for x in np.linspace(x0 - 0.08, x1 + 0.08, 6):
            m.tube('metall', [(x, y0 - 0.12, 0.02), (x, y0 - 0.12, 0.12), (x, y1 + 0.12, 0.12), (x, y1 + 0.12, 0.02)], 0.009, '#262626', 5)
        for y in np.linspace(y0, y1, 4):
            m.tube('metall', [(x0 - 0.12, y, 0.125), (x1 + 0.12, y, 0.125)], 0.007, '#262626', 4)
        for y in (y0 + 0.3, y0 + 0.9):
            for s in (-1, 1):
                t = np.linspace(0, 4.5, 14)
                r = 0.13 - 0.024 * t
                m.tube('metall', np.c_[(x0 + x1) / 2 + s * (0.15 - r * np.cos(t)), y + r * np.sin(t), np.full(14, 0.13)], 0.007, '#262626', 4)

    with m.facing(ecken[0], ecken[1]), m.at((B, 0, 0)):
        f = opening('rect', -2.75, 1.45, 0.85, 1.35)
        umriss = rect(-B, -1.2, B, WAND)
        if m.lod == 2:
            m.plate('putz', umriss.difference(rect(nx0, -1.2, nx1, 3.25)), 0, 0, WEISS, sides=False)
        else:
            # die Nische ist tiefer als die innere Wandfläche, deshalb ohne diese gebaut
            m.plate('putz', umriss.difference(nische).difference(f), 0, 0, WEISS, sides=False)
            m.rim('putz', f, -0.2, 0, WEISS, inward=True)
            with m.at((0, 0, -0.2)):
                glas(m, f)
            sill(m, f, '#bdb8ab')
            gitter(m, f)
            for x in (nx0 - 0.3, nx1 + 0.22):
                leuchte(m, x, 2.55)
        m.rim('putz', nische, -nt, 0, WEISS, inward=True, skip_bottom=0.0)
        m.box('stein', (nx0, -0.5, -nt), (nx1, 0.03, 0.02), '#a5a095')
        with m.at((0, 0, -nt)):
            # dunkle Glaswand mit Doppeltür
            m.plate('glas', nische, 0, 0, '#ffffff', sides=False)
            if m.visible:
                xs = np.linspace(nx0, nx1, 5)
                r = '#2a211c'
                rahmen = [rect(x - 0.05, 0, x + 0.05, 3.25) for x in xs] + [rect(nx0, y, nx1, y + 0.1) for y in (0, 2.3, 3.15)]
                for q in rahmen:
                    m.plate('holz', q.intersection(nische), 0, 0.06, r)
                for x0, x1 in zip(xs, xs[1:]):
                    m.plate('holz', rect(x0, 0.1, x1, 0.55), 0, 0.03, r)
                    if m.full:
                        for k in (0.33, 0.66):
                            m.plate('holz', rect(x0 + (x1 - x0) * k - 0.015, 0.55, x0 + (x1 - x0) * k + 0.015, 2.3), 0, 0.025, r)
                for s in (-1, 1):
                    m.tube('metall', [(xs[2] + s * 0.12, 0.95, 0.06), (xs[2] + s * 0.12, 0.95, 0.13), (xs[2] + s * 0.12, 1.35, 0.13), (xs[2] + s * 0.12, 1.35, 0.06)], 0.014, '#b9a56a', 6)
    if m.visible:
        with m.facing((B, -T + 0.7), (-B, -T + 0.7)) as l:      # innere Wandfläche für den Schatten
            m.plate('putz', rect(0, 0, l, WAND), 0, 0, '#777777', sides=False)
    fen = lambda l: [(opening('rect', l * 0.56, 1.45, 0.95, 1.35), glas, 0.2)]
    for i in (1, 2, 3):
        with m.facing(ecken[i], ecken[(i + 1) % 4]) as l:
            lo = fen(l) if i != 2 else [(opening('rect', x, 1.45, 0.95, 1.35), glas, 0.2) for x in (2.4, 7.2)]
            m.wall((0, l, -1.2, WAND), lo, WEISS)
            for f, *_ in lo:
                sill(m, f, '#bdb8ab')
                gitter(m, f)
    ue, n = 0.72, (6.18 - 3.95) / (T / 2)
    ye = 3.95 - n * ue
    m.sweep('holz', ecken, [(ue - 0.02, ye - 0.12), (0, ye - 0.12)], '#e9e4d8', closed=True)
    dach(m, -B - ue, B + ue, -T - ue, ue, ye, 6.18, ZIEGEL, 'biber', walm=(1.8 + ue, 1.8 + ue), t=0.1, rinne='#565c58',
         fallrohr=(('v', -B + 0.1), ('h', B - 0.1)), wand=ue)
    # Dachreiter
    with m.at((0.1, 0, -T / 2)):
        m.box('blech', (-0.5, 5.6, -0.5), (0.5, 6.32, 0.5), '#6a5a4c')
        for x in (-0.36, 0.36):
            for z in (-0.36, 0.36):
                m.box('holz', (x - 0.06, 6.3, z - 0.06), (x + 0.06, 6.95, z + 0.06), HOLZ)
        m.box('holz', (-0.46, 6.92, -0.46), (0.46, 7.02, 0.46), HOLZ)
        if m.visible:
            m.lathe('metall', [(0.24, 6.42), (0.2, 6.48), (0.15, 6.62), (0.1, 6.76), (0.0, 6.8)], (0, 0, 0), '#7d6a3e', 16)
            for yaw in (0, 90, 180, 270):
                with m.at((0, 0, 0), yaw):
                    prof = [(0.62, 6.98), (0.42, 7.25), (0.27, 7.75), (0.12, 8.45), (0.02, 9.0)]
                    for (a, y0), (b, y1) in zip(prof, prof[1:]):
                        m.quad('biber', (-a, y0, a), (a, y0, a), (b, y1, b), (-b, y1, b), '#8b8f90')
            m.tube('metall', [(0, 8.95, 0), (0, 9.4, 0)], 0.018, '#c9a94a', 6)
            m.tube('metall', [(-0.12, 9.25, 0), (0.12, 9.25, 0)], 0.016, '#c9a94a', 6)


def kruzifix(m: Model):
    x, z = ORT.lokal(380.4, 277.2)
    # Blick nach Westen zum Kirchplatz
    v = np.array((-0.98, 0.18))
    r = np.array((-v[1], v[0])) * -1
    rx, rz = float(r @ ORT.r), float(r @ ORT.v)
    vx, vz = float(v @ ORT.r), float(v @ ORT.v)
    with m.at((x, 0, z), axes=((rx, 0, rz), (0, 1, 0), (vx, 0, vz))):
        braun = '#8a5228'
        m.box('holz', (-0.085, -0.5, -0.13), (0.085, 4.5, 0.0), braun, bevel=0.008)
        if not m.visible:
            return
        m.box('holz', (-0.9, 3.61, -0.12), (0.88, 3.79, 0.02), braun, bevel=0.008)
        m.box('metall', (-0.13, 0, -0.17), (0.13, 0.75, -0.13), '#2b2d2e')
        # gebogenes Blechdach
        pts = np.array([(-0.92, 3.48), (-0.93, 3.62), (-0.86, 3.86), (-0.74, 4.08), (-0.62, 4.2), (-0.5, 4.36), (-0.3, 4.52), (0, 4.6), (0.3, 4.53),
                        (0.5, 4.38), (0.63, 4.22), (0.75, 4.1), (0.87, 3.86), (0.94, 3.62), (0.93, 3.5)])
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            a, b, d = np.array((x0, y0)), np.array((x1, y1)), 0.035
            n = unit((-(y1 - y0), x1 - x0)) * d
            for za, zb, flip in ((-0.2, 0.2, False),):
                o = [(x0 + n[0], y0 + n[1], zb), (x1 + n[0], y1 + n[1], zb), (x1 + n[0], y1 + n[1], za), (x0 + n[0], y0 + n[1], za)]
                i = [(x0, y0, za), (x1, y1, za), (x1, y1, zb), (x0, y0, zb)]
                m.quad('blech', *o, '#4a3830')
                m.quad('blech', *i, '#4a3830')
                m.quad('blech', (x0, y0, zb), (x1, y1, zb), (x1 + n[0], y1 + n[1], zb), (x0 + n[0], y0 + n[1], zb), '#3a2c26')
                m.quad('blech', (x1, y1, za), (x0, y0, za), (x0 + n[0], y0 + n[1], za), (x1 + n[0], y1 + n[1], za), '#3a2c26')
        with m.at((0, 0, 0.02), axes=((1, 0.02, 0), (0, 1, 0), (0, 0, 1))):
            m.box('gold', (-0.2, 4.02, -0.02), (0.2, 4.19, 0.03), '#e0b13c', bevel=0.01)
            lettering(m, 'I N R I', 0, 4.07, 0.08, '#7a5512', 0.034)
        # Körper
        haut = lambda P: weich([
            ellipsoid(P, (-0.035, 3.53, 0.14), (0.062, 0.085, 0.07)), kapsel(P, (-0.03, 3.45, 0.1), (-0.02, 3.4, 0.07), 0.035),
            kapsel(P, (-0.1, 3.37, 0.07), (0.08, 3.37, 0.07), 0.062), kapsel(P, (-0.01, 3.32, 0.08), (0, 3.08, 0.075), 0.1, 0.075),
            kapsel(P, (-0.14, 3.39, 0.06), (-0.34, 3.56, 0.05), 0.042, 0.033), kapsel(P, (-0.34, 3.56, 0.05), (-0.53, 3.69, 0.045), 0.032, 0.02),
            kapsel(P, (0.12, 3.39, 0.06), (0.32, 3.57, 0.05), 0.042, 0.033), kapsel(P, (0.32, 3.57, 0.05), (0.52, 3.71, 0.045), 0.032, 0.02),
            ellipsoid(P, (-0.56, 3.71, 0.045), (0.045, 0.028, 0.02)), ellipsoid(P, (0.55, 3.73, 0.045), (0.045, 0.028, 0.02)),
            kapsel(P, (-0.045, 3.0, 0.08), (-0.065, 2.74, 0.12), 0.062, 0.045), kapsel(P, (-0.065, 2.74, 0.12), (-0.03, 2.45, 0.07), 0.044, 0.028),
            kapsel(P, (0.05, 3.0, 0.08), (0.045, 2.74, 0.13), 0.062, 0.045), kapsel(P, (0.045, 2.74, 0.13), (0.04, 2.45, 0.08), 0.044, 0.028),
            kapsel(P, (-0.03, 2.44, 0.08), (-0.035, 2.35, 0.13), 0.027, 0.022), kapsel(P, (0.04, 2.44, 0.09), (0.045, 2.35, 0.14), 0.027, 0.022),
        ], 0.022)
        figur(m, haut, (-0.64, 2.28, -0.02), (0.64, 3.8, 0.28), 0.013, '#ddb49b', 'lack', 0.3, schmutz=0.3)
        haar = lambda P: weich([ellipsoid(P, (-0.035, 3.58, 0.115), (0.075, 0.06, 0.075)), kapsel(P, (-0.1, 3.55, 0.1), (-0.11, 3.42, 0.09), 0.025, 0.015),
                                kapsel(P, (0.035, 3.55, 0.1), (0.05, 3.42, 0.09), 0.028, 0.015), kapsel(P, (-0.035, 3.47, 0.19), (-0.035, 3.44, 0.18), 0.022, 0.014)], 0.02)
        figur(m, haar, (-0.16, 3.38, 0.0), (0.1, 3.68, 0.24), 0.012, '#3f2a1c', 'lack', 0.35)
        tuch = lambda P: weich([kapsel(P, (-0.05, 3.06, 0.08), (0.05, 3.08, 0.08), 0.092), kapsel(P, (-0.05, 2.98, 0.085), (0.05, 2.96, 0.09), 0.088),
                                kapsel(P, (0.12, 3.07, 0.11), (0.16, 2.86, 0.1), 0.035, 0.025)], 0.02) + 0.006 * np.sin(P[..., 1] * 90 + P[..., 0] * 40)
        figur(m, tuch, (-0.2, 2.8, -0.03), (0.24, 3.2, 0.24), 0.012, '#dda92f', 'gold', 0.35, schmutz=0.3)
    # Steinstele daneben
    x, z = ORT.lokal(380.4, 279.9)
    with m.at((x, 0, z), axes=((rx, 0, rz), (0, 1, 0), (vx, 0, vz))):
        m.box('stein', (-0.35, -0.4, -0.3), (0.35, 0.05, 0.3), '#c9c5ba', bevel=0.01)
        m.box('stein', (-0.19, 0.05, -0.17), (0.19, 1.35, 0.17), '#d8d4ca', bevel=0.012)
        m.box('metall', (-0.1, 0.95, 0.17), (0.1, 1.22, 0.182), '#6b4a34', skip='z-')


def bauen(m: Model):
    halle(m)
    kruzifix(m)
