"""Storchennest auf einem Holzmast am Rand der Museumswiese, mit einem Storchenpaar.

Mast und Nest nach Fotos von Calistemon (CC BY-SA 4.0, nur angesehen). Der Standort stimmt auf etwa 10 m, der stehende Storch ist dazuerfunden.
"""
import numpy as np

from bau import Model, srgb, unit
from ort import Ort
from plastik import ellipsoid, figur, kapsel, weich

IDS = []
NUR_NAH = True
# Blick von der Wiese im Westen
ORT = Ort((3727.5, 923.0), (3727.5, 925.0), -2.6, mitte=(3727.5, 924.0))
MAST = 8.0
WEISS, SCHWARZ, ROT = '#e9e4d6', '#191a1d', '#c23a1f'


def bauen(m: Model):
    m.lathe('holz', [(0.15, -1.0), (0.145, 2.0), (0.125, MAST - 0.6)], (0, 0, 0), '#6d6459', 18 if m.full else 8)
    if not m.visible:
        return
    # verzinkter Schuh und Tragring
    m.box('metall', (-0.15, MAST - 0.85, -0.15), (0.15, MAST, 0.15), '#6f777a', bevel=0.01)
    m.lathe('metall', [(0.0, MAST), (0.72, MAST), (0.72, MAST + 0.04), (0.0, MAST + 0.04)], (0, 0, 0), '#838b8d', 28 if m.full else 10)
    nest(m, MAST + 0.04)
    sitzend(m, MAST + 0.6)
    with m.at((0.42, MAST + 0.58, -0.35), -38):
        stehend(m)


def spitz(m: Model, mat, punkte, radien, farbe, seg=8):
    """Rohr, das mit jedem Punkt seinen Radius ändert"""
    P = np.array(punkte, float)
    t = unit(P[-1] - P[0])
    a = unit(np.cross(t, (0, 0, 1) if abs(t[2]) < 0.8 else (0, 1, 0)))
    b = np.cross(t, a)
    w = np.linspace(0, 2 * np.pi, seg + 1)
    N = np.outer(np.cos(w), a) + np.outer(np.sin(w), b)
    ringe = np.stack([p + N * r for p, r in zip(P, radien)])
    m.grid(mat, ringe, np.stack([N] * len(P)), farbe, w * radien[0], np.arange(len(P)) * 0.1)


def nest(m: Model, y):
    """Reisig: Zweige liegen in Lagen im Kreis, außen stehen die Enden ab"""
    kern = [(0.62, 0.0), (0.8, 0.16), (0.86, 0.36), (0.74, 0.5), (0.4, 0.46), (0.0, 0.42)]
    m.lathe('holz', kern, (0, y, 0), '#2e2822', 26 if m.full else 12)
    if not m.full:
        m.lathe('holz', [(0.66, 0.02), (0.88, 0.2), (0.93, 0.4), (0.76, 0.54)], (0, y, 0), '#6a5f53', 14)
        return
    rng = np.random.default_rng(12)
    pal = np.array([srgb(c) for c in ('#8d8177', '#6f6257', '#a0968b', '#574a40', '#7b6a5b', '#93836f')])
    for i in range(780):
        h = rng.uniform(-0.02, 0.55)
        # Umriss der Schale in dieser Höhe
        rand = np.interp(h, [0, 0.16, 0.36, 0.55], [0.64, 0.83, 0.9, 0.76])
        w = rng.uniform(0, 2 * np.pi)
        lang = rng.uniform(0.35, 1.0)
        r = rand + rng.normal(0, 0.035)
        mitte = np.array((r * np.cos(w), y + h, r * np.sin(w)))
        aussen = np.array((np.cos(w), 0, np.sin(w)))
        quer = np.array((-np.sin(w), 0, np.cos(w)))
        d = unit(quer + aussen * rng.normal(0, 0.28) + np.array((0, rng.normal(0, 0.24), 0)))
        s = np.linspace(-0.5, 0.5, 4) * lang
        # folgt der Rundung, nur die Enden stehen über
        p = mitte + s[:, None] * d - aussen * (s ** 2 * 0.52)[:, None] + rng.normal(0, 0.012, (4, 3))
        dick = rng.uniform(0.004, 0.011) * (1.4 if lang > 0.85 else 1)
        m.tube('holz', p, dick, pal[rng.integers(0, 6)] * rng.uniform(0.7, 1.25), 3 if dick < 0.009 else 4, caps=False)
    # Mulde mit Halmen
    for i in range(160):
        w, r = rng.uniform(0, 2 * np.pi), 0.62 * np.sqrt(rng.random())
        a = rng.uniform(0, np.pi)
        c = np.array((r * np.cos(w), y + 0.47 + 0.08 * r, r * np.sin(w)))
        e = np.array((np.cos(a), rng.normal(0, 0.06), np.sin(a))) * rng.uniform(0.12, 0.3)
        m.tube('holz', [c - e, c + e], 0.004, srgb('#a08f6c') * rng.uniform(0.7, 1.15), 3, caps=False)


def kopf(m: Model, hals, nick):
    """Hals als Punktfolge, Kopf an ihrem Ende, Schnabel um nick Grad gesenkt"""
    P = [np.array(p, float) for p in hals]
    k = P[-1]
    a = np.radians(nick)
    d = np.array((-np.cos(a), -np.sin(a), 0))
    radien = np.linspace(0.062, 0.033, len(P))
    feld = lambda Q: weich([*[kapsel(Q, p, q, r0, r1) for p, q, r0, r1 in zip(P, P[1:], radien, radien[1:])],
                            kapsel(Q, k + d * 0.05, k - d * 0.01, 0.036, 0.043)], 0.03)
    lo = np.min(P, 0) - 0.13
    hi = np.max(P, 0) + 0.13
    figur(m, feld, lo, hi, 0.011, WEISS, 'putzglatt', 0.6, schmutz=0.25)
    s = k + d * 0.065
    spitz(m, 'lack', [s, s + d * 0.1, s + d * 0.2], [0.019, 0.012, 0.003], ROT, 8 if m.full else 4)
    if m.full:
        hoch = np.array((-d[1], d[0], 0)) * (1 if d[0] > 0 else -1)
        for z in (-1, 1):
            c = k + d * 0.036 + hoch * 0.008 + np.array((0, 0, z * 0.031))
            figur(m, lambda Q: ellipsoid(Q, c, (0.019, 0.012, 0.007)), c - 0.03, c + 0.03, 0.006, SCHWARZ, 'lack')


def rumpf(m: Model, c, neigung):
    """Körper waagrecht, Brust bei -x; neigung hebt die Brust"""
    a = np.radians(neigung)
    ax = np.array((-np.cos(a), np.sin(a), 0))
    c = np.array(c, float)
    quer = np.array((0, 0, 1.0))
    auf = np.cross(quer, ax)
    auf = auf * np.sign(auf[1])
    lok = lambda Q: np.stack([(Q - c) @ ax, (Q - c) @ auf, (Q - c) @ quer], -1)
    koerper = lambda Q: weich([ellipsoid(lok(Q), (0.04, 0, 0), (0.24, 0.125, 0.118)), kapsel(lok(Q), (0.1, 0.02, 0), (0.24, 0.07, 0), 0.1, 0.06), kapsel(lok(Q), (-0.1, 0, 0), (-0.31, -0.02, 0), 0.08, 0.025)], 0.05)
    figur(m, koerper, c - 0.42, c + 0.42, 0.018, WEISS, 'putzglatt', 0.6, schmutz=0.25)
    # Schulterdecken weiß, Schwungfedern schwarz bis hinter den Schwanz
    for z in (-1, 1):
        fluegel = lambda Q: ellipsoid(lok(Q), (-0.02, 0.045, z * 0.098), (0.2, 0.085, 0.036))
        figur(m, fluegel, c - 0.42, c + 0.42, 0.018, '#dcd6c6', 'putzglatt', 0.6, schmutz=0.3)
        def schwinge(Q):
            q = lok(Q)
            return weich([ellipsoid(q, (-0.13, -0.01, z * 0.104), (0.2, 0.062, 0.03)), kapsel(q, (-0.2, 0.0, z * 0.08), (-0.4, -0.02, z * 0.02), 0.045, 0.014)], 0.03)
        figur(m, schwinge, c - 0.46, c + 0.46, 0.016, SCHWARZ, 'putzglatt', 0.6)


def sitzend(m: Model, y):
    c = np.array((-0.12, y + 0.02, 0.1))
    with m.at((0, 0, 0.1)):
        c = np.array((-0.12, y + 0.02, 0.0))
        rumpf(m, c, 4)
        kopf(m, [c + (-0.2, 0.05, 0), c + (-0.31, 0.12, 0), c + (-0.31, 0.22, 0), c + (-0.27, 0.32, 0), c + (-0.29, 0.39, 0)], 48)


def stehend(m: Model):
    h = 0.52
    c = np.array((0, h + 0.1, 0))
    rumpf(m, c, 24)
    kopf(m, [c + (-0.2, 0.12, 0), c + (-0.29, 0.2, 0), c + (-0.285, 0.31, 0), c + (-0.25, 0.41, 0), c + (-0.27, 0.48, 0)], 14)
    n = 7 if m.full else 4
    for z, x in ((-0.045, 0.0), (0.05, -0.05)):
        knie = np.array((0.045 + x, 0.27, z))
        spitz(m, 'lack', [(0.0 + x, h + 0.02, z), knie], [0.02, 0.009], ROT, n)
        spitz(m, 'lack', [knie, (0.0 + x, 0.01, z)], [0.0105, 0.008], ROT, n)
        if m.full:
            for w in (-0.5, 0.0, 0.5, np.pi):
                l = 0.075 if abs(w) < 1 else 0.03
                spitz(m, 'lack', [(x, 0.012, z), (x - l * np.cos(w), 0.004, z + l * np.sin(w))], [0.007, 0.004], ROT, 5)
