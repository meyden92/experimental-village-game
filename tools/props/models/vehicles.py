"""Anhänger, Wohnwagen, Traktor und Kipper."""
import math
import numpy as np
from kit import Mesh


def tyre(m, r, w, at, lugs=False, rim='#c9cbc6'):
    """Rad auf der x-Achse."""
    m.push(at, (0, 0, -90))
    h, i = w / 2, r * 0.58
    m.mat('plain', '#1b1c1d', 0.9)
    m.lathe([(i, -h * .9), (r * .9, -h), (r, -h * .75), (r, h * .75), (r * .9, h), (i, h * .9)], 32, crease=40)
    if lugs and m.q < 2:
        n = 20
        for k in range(n):
            for s in (-1, 1):
                a = (k + (.5 if s > 0 else 0)) * 360 / n
                m.push(rot=(0, a, 0)).box((.055, h * 1.02, .045), (0, s * h * .5, r + .012), (0, 0, s * 38), bevel=.006, grain=1).pop()
    m.mat('plain', rim, 0.5, 0.3)
    m.lathe([(0, -h * .35), (i * .55, -h * .3), (i * .8, -h * .6), (i, -h * .8), (i, h * .8), (i * .8, h * .55), (i * .5, h * .25), (i * .3, h * .5), (0, h * .52)], 26, crease=30)
    m.pop()


def trailer(m):
    """Offener Pkw-Anhänger, abgestellt auf dem Stützrad."""
    w, l, y = 1.28, 2.1, .52
    m.mat('metal', '#a9adad', 0.5, 0.8)
    m.box((w, .05, l), (0, y, 0), bevel=.004)
    for s in (-1, 1):
        m.box((.025, .36, l), (s * w / 2, y + .2, 0), bevel=.004)
        m.box((w, .36, .025), (0, y + .2, s * l / 2), bevel=.004)
        m.box((.045, .05, l + .02), (s * w / 2, y + .39, 0), bevel=.01).box((w, .05, .045), (0, y + .39, s * l / 2), bevel=.01)
        for z in (-.7, 0, .7):
            m.box((.03, .34, .05), (s * (w / 2 + .012), y + .2, z), bevel=.004)
        m.rod([s * .4, y - .05, l / 2 - .2], [0, y - .06, l / 2 + 1.05], .03, 8)
        m.box((.06, .08, l * .9), (s * .45, y - .06, 0), bevel=.004)
    m.mat('plain', '#2c2f31', 0.6, 0.3).box((.07, .07, .3), (0, y - .05, l / 2 + 1.15), bevel=.012)
    m.cyl(.022, .62, (.09, .1, l / 2 + .8), seg=8)
    tyre(m, .1, .06, (.09, .1, l / 2 + .8))
    for s in (-1, 1):
        x = s * (w / 2 + .12)
        tyre(m, .29, .16, (x, .29, -.12))
        m.mat('plain', '#202224', 0.6)
        a = np.linspace(.15, math.pi - .15, 9)
        for a0, a1 in zip(a, a[1:]):
            p, q = np.array([math.sin(a0), math.cos(a0)]) * .35, np.array([math.sin(a1), math.cos(a1)]) * .35
            c = (p + q) / 2
            m.box((.2, .012, np.hypot(*(q - p)) + .01), (x, .29 + c[0], -.12 + c[1]), (90 - math.degrees((a0 + a1) / 2), 0, 0), bevel=0)
        m.mat('plain', '#8f1512', 0.2).box((.2, .1, .04), (s * .5, y - .03, -l / 2 - .03), bevel=.008)
    m.mat('fabric', '#4d5a63', 0.8, tint=1)
    m.box((w + .06, .03, l + .06), (0, y + .43, 0), bevel=.012)
    m.solid((0, y + .2, 0), (w, .46, l))
    for s in (-1, 1):
        m.solid((s * (w / 2 + .12), .32, -.12), (.18, .64, .64))


def tipper(m):
    """Zweiachsiger landwirtschaftlicher Kipper."""
    w, l, y = 2.1, 4.4, 1.02
    m.mat('wood', '#7a6348', 0.9)
    for s in (-1, 1):
        for i in range(3):
            m.box((.035, .17, l), (s * w / 2, y + .13 + i * .18, 0)).box((w, .17, .035), (0, y + .13 + i * .18, s * l / 2))
    m.mat('plain', '#6e2f22', 0.65, 0.2)
    for s in (-1, 1):
        for z in (-l / 2, -.7, .7, l / 2):
            m.box((.07, .62, .07), (s * (w / 2 + .02), y + .28, z), bevel=.006)
        m.box((.12, .14, l), (s * .45, y - .1, 0), bevel=.008)
        m.rod([s * .4, .62, l / 2 - .5], [0, .5, l / 2 + 1.5], .04, 8)
    m.box((w, .06, l), (0, y, 0), bevel=.006)
    for z in (-1.35, 1.35):
        m.box((1.6, .12, .12), (0, .45, z)).box((.9, .42, .3), (0, .72, z), bevel=.02)
        for s in (-1, 1):
            tyre(m, .45, .24, (s * .86, .45, z), False, '#8c3a2a')
            m.mat('plain', '#6e2f22', 0.65, 0.2)
    m.solid((0, y - .02, 0), (w + .06, .12, l + .06))
    for s in (-1, 1):
        m.solid((s * w / 2, y + .3, 0), (.08, .56, l + .06)).solid((0, y + .3, s * l / 2), (w, .56, .08))
    for z in (-1.35, 1.35):
        for s in (-1, 1):
            m.solid((s * .86, .45, z), (.26, .88, .75))


def covered_trailer(m):
    """Pkw-Anhänger mit hoher weißer Plane über Spriegeln."""
    trailer(m)
    w, l, y = 1.36, 2.2, .9
    m.mat('fabric', '#d9d8d0', 0.75)
    m.loft([(y, w / 2, l / 2, .05), (y + .4, w / 2 - .012, l / 2 - .012, .06), (y + .85, w / 2, l / 2, .06), (y + .98, w / 2 - .05, l / 2 - .05, .08), (y + 1.02, w / 2 - .16, l / 2 - .16, .1)], crease=50)
    m.mat('plain', '#8d8c86', 0.8)
    if m.q < 2:
        for s in (-1, 1):
            m.tube([[s * (w / 2 + .004), y + .05 + .05 * (i % 2), -l / 2 + .06 + i * (l - .12) / 14] for i in range(15)], .005, 4)
    m.solid((0, y + .5, 0), (w, 1.0, l))


MODELS = {'anhaenger-plane': covered_trailer, 'kipper': tipper}
