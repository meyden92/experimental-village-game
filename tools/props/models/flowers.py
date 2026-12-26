"""Blühende Topfpflanzen aus einzelnen Blättern und Blüten. Nur Zutaten für COMPOSED in polyhaven.py."""
import math
import random

import numpy as np

from kit import Mesh, srgb

GOLDEN = math.pi * (3 - math.sqrt(5))


def patch(m, points, normals, colors, idx):
    """Fläche mit eigener Farbe je Ecke, im Teil `cut`: beidseitig und lichtdurchlässig."""
    k = len(points)
    m.mat('plain', '#ffffff', 0.62).add(points, normals, np.zeros((k, 2)), idx, 'cut')
    p, n, uv, _, mat, i = m.parts['cut'][-1]
    m.parts['cut'][-1] = (p, n, uv, np.asarray(colors, float), mat, i)


def frame(out, turn):
    """Achsen eines Blatts, dessen Oberseite nach `out` zeigt."""
    out = np.asarray(out, float) / np.linalg.norm(out)
    side = np.cross([0.13, 1, 0.07], out)
    side /= max(np.linalg.norm(side), 1e-6)
    other = np.cross(out, side)
    return side * math.cos(turn) + other * math.sin(turn), other * math.cos(turn) - side * math.sin(turn), out


def round_leaf(m, at, out, turn, r, green, rng):
    """Geranienblatt: rund, am Stiel eingeschnitten, gewellter Rand, dunkler Ring."""
    u, v, w = frame(out, turn)
    n = (15, 7, 5)[m.q]
    angles = np.linspace(0.22, math.tau - 0.22, n)
    rows = ((0.55, -0.1, 0.62), (1.0, 0.1, 1.12)) if m.q == 0 else ((1.0, 0.06, 1.0),)
    points, colors = [np.asarray(at, float)], [green * 1.25]
    for reach, lift, light in rows:
        for i, a in enumerate(angles):
            wave = 1 + (0.045 * (-1) ** i if reach == 1 and m.q == 0 else 0)
            points.append(at + (u * math.cos(a) + v * math.sin(a)) * r * reach * wave + w * r * (lift + 0.09 * math.sin(3 * a) * reach))
            colors.append(green * light)
    idx = [t for i in range(n - 1) for t in (0, 1 + i, 2 + i)]
    if len(rows) == 2:
        idx += [t for i in range(n - 1) for t in (1 + i, 1 + n + i, 2 + n + i, 1 + i, 2 + n + i, 2 + i)]
    soft = [w + 0.35 * (p - at) / r for p in points]
    patch(m, points, soft, colors, idx)


def long_leaf(m, at, out, along, length, green):
    """Hortensienblatt: eiförmig, spitz, an der Mittelrippe gefaltet, Spitze hängt."""
    out = np.asarray(out, float) / np.linalg.norm(out)
    along = np.asarray(along, float) - out * (np.asarray(along, float) @ out)
    along /= max(np.linalg.norm(along), 1e-6)
    side = np.cross(out, along)
    steps = ((0, 0), (0.18, 0.2), (0.42, 0.31), (0.7, 0.22), (1, 0)) if m.q == 0 else ((0, 0), (0.42, 0.3), (1, 0))
    points, colors, normals, idx = [], [], [], []
    for t, wide in steps:
        middle = at + along * length * t + out * length * (0.12 * math.sin(2.4 * t) - 0.2 * t * t)
        for s in (-1, 0, 1):
            points.append(middle + side * s * wide * length + out * (0.07 * length * abs(s) * (wide > 0)))
            colors.append(green * (1.35 if s == 0 else 0.9 + 0.2 * t))
            normals.append(out - side * s * 0.45 + along * 0.4 * (t - 0.4))
    for i in range(len(steps) - 1):
        for s in (0, 1):
            a = i * 3 + s
            idx += [a, a + 1, a + 4, a, a + 4, a + 3]
    patch(m, points, normals, colors, idx)


def floret(m, at, out, turn, r, petals, color):
    """Einzelne Blüte mit runden Blütenblättern."""
    u, v, w = frame(out, turn)
    n = petals * 3 if m.q == 0 else petals
    points, colors = [np.asarray(at, float) - w * r * 0.15], [color * 0.6]
    for i in range(n):
        # Je Blütenblatt zwei Ecken außen und die Kerbe daneben
        a = math.tau * (i // 3 + (0.22, 0.78, 1.0)[i % 3]) / petals if m.q == 0 else math.tau * i / n
        reach = r * (0.6 if i % 3 == 2 and m.q == 0 else 1)
        points.append(at + (u * math.cos(a) + v * math.sin(a)) * reach + w * r * 0.12)
        colors.append(color)
    patch(m, points, [w + 0.3 * (p - at) / r for p in points], colors, [t for i in range(n) for t in (0, 1 + i, 1 + (i + 1) % n)])


def dome(i, n, low):
    """Gleichmäßig verteilte Richtung auf einer Kuppel, low: tiefster Wert von y"""
    y = 1 - (1 - low) * (i + 0.5) / n
    r = math.sqrt(max(0, 1 - y * y))
    return np.array([r * math.cos(i * GOLDEN), y, r * math.sin(i * GOLDEN)])


def head(m, center, r, n, size, petals, colors, rng, low=-0.5):
    """Blütenball aus Einzelblüten"""
    n = max(5, int(n / (1, 2.4, 6)[m.q]))
    for i in range(n):
        d = dome(i, n, low)
        jitter = r * rng.uniform(0.86, 1.08)
        color = np.array(srgb(rng.choice(colors))) * rng.uniform(0.8, 1.15) * (0.75 + 0.25 * d[1])
        floret(m, center + d * jitter, d + [rng.uniform(-.3, .3) for _ in range(3)], rng.random() * 6, size * (1, 1.5, 2.3)[m.q], petals, color)


def geranium(m):
    """Stehende Geranie, dicht belaubt, rote Dolden über dem Laub"""
    rng = random.Random(11)
    middle, reach = np.array([0, 0.06, 0]), np.array([0.2, 0.2, 0.2])
    stem = np.array(srgb('#6c7a44'))
    if m.q < 2:
        for i in range((9, 5)[m.q]):
            d = dome(i, 9, 0.25)
            m.mat('plain', '#66753f', 0.8).tube([[0.02 * d[0], -0.02, 0.02 * d[2]], list(d * reach * 0.5 + middle * [1, 0.6, 1]), list(middle + d * reach * 0.86)], 0.0045, 5)
    count = (104, 52, 20)[m.q]
    for i in range(count):
        d = dome(i, count, -0.22)
        inside = 0.62 if i % 4 == 0 else rng.uniform(0.84, 1.06)
        green = np.array(srgb(rng.choice(['#5f8038', '#6d8f42', '#547534', '#7c9a4c']))) * (0.62 if inside < 0.7 else 1) * rng.uniform(0.85, 1.12)
        out = d * 0.7 + [rng.uniform(-.35, .35), 0.55, rng.uniform(-.35, .35)]
        round_leaf(m, middle + d * reach * inside, out, rng.random() * 6, rng.uniform(0.032, 0.05) * (1, 1.45, 2.1)[m.q], green, rng)
    for i in range((11, 11, 7)[m.q]):
        d = dome(i, 11, 0.35)
        at = middle + d * [0.2, 0.265, 0.2] * rng.uniform(0.95, 1.12)
        if m.q == 0:
            m.mat('plain', '#7a8a4c', 0.8).tube([list(middle + d * reach * 0.7), list(at)], 0.0028, 4)
        head(m, at, 0.031, 26, 0.0135, 5, ['#c4202c', '#d02f34', '#b5182a', '#d8483f'], rng, -0.35)


def hydrangea(m):
    """Hortensie mit großen Blättern und blauvioletten Bällen"""
    rng = random.Random(4)
    middle = np.array([0, 0.07, 0])
    if m.q < 2:
        for i in range((7, 4)[m.q]):
            d = dome(i, 7, 0.3)
            m.mat('plain', '#6f6a45', 0.85).tube([[0.03 * d[0], -0.02, 0.03 * d[2]], list(middle + d * 0.12), list(middle + d * [0.2, 0.26, 0.2])], 0.005, 5)
    count = (84, 44, 18)[m.q]
    for i in range(count):
        d = dome(i, count, -0.3)
        inside = 0.5 if i % 4 == 0 else rng.uniform(0.75, 0.95)
        green = np.array(srgb(rng.choice(['#4f7434', '#5d8440', '#46692f', '#6b8f48']))) * (0.6 if inside < 0.6 else 1) * rng.uniform(0.85, 1.1)
        flat = np.array([d[0], 0.05, d[2]]) + [rng.uniform(-.3, .3), 0, rng.uniform(-.3, .3)]
        at = middle + d * [0.17, 0.24, 0.17] * inside
        long_leaf(m, at, d * 0.55 + [0, 0.8, 0], flat, rng.uniform(0.095, 0.135) * (1, 1.25, 1.7)[m.q], green)
    shades = [['#8a8fd0', '#9c9adb', '#7d86c6', '#b0a6dd'], ['#a487cc', '#b79ad6', '#9579c2', '#8d8fd2'], ['#c78fc0', '#b78bcb', '#d3a3c8', '#a98ccf']]
    for i in range(8):
        d = dome(i, 8, 0.12)
        head(m, middle + d * [0.19, 0.29, 0.19], rng.uniform(0.058, 0.072), 62, 0.0175, 4, shades[i % 3], rng, -0.55)


PLANTS = {'geranie': geranium, 'hortensie': hydrangea}


def build():
    models = {}
    for name, make in PLANTS.items():
        models[name] = []
        for q in range(3):
            m = Mesh(q)
            make(m)
            models[name].append({part: m.merged(part) for part in m.parts if m.parts[part]})
    return models
