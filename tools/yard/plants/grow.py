"""Lässt Bäume und Sträucher wachsen, für die es keinen passenden Scan gibt (Blender als Python-Paket, nur für reduce.py).

python grow.py [lime spruce bush]

Laubgehölze: Äste wachsen Schritt für Schritt auf zufällige Punkte in der Kronenform zu
(Space Colonization, Runions 2007). An den dünnen Enden sitzen Zweige als leicht gebogene Karten.
Fichten: Astquirle am Stamm, an jedem Ast hängende Seitenzweige.
Die Zweige bestehen aus fotografierten Blättern (shrub_01, shrub_03), Nadeln aus dem Scan. Die Rinde liegt in
public/ground/bark, mit EZ_TREE=<Ordner von @dgreenheck/ez-tree> in voller Auflösung.
Netze, Stufen und Farben je Ecke wie in reduce.py.
"""
import json
import math
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, label, uniform_filter
from scipy.spatial import cKDTree

from reduce import CACHE, OUT, load, shade_crown, write_glb

sys.path.append(str(Path(__file__).parents[2] / "plants"))
import leaves as foliage

# Je Stufe: Anteil der Zweige, kleinster Astradius (m), Ecken am Umfang als Faktor
LEVELS = [(1.0, 0.0022, 1.0), (0.36, 0.008, 0.7), (0.11, 0.03, 0.5)]
FACES = np.array([[0, 1, 2], [2, 1, 3], [2, 3, 4], [4, 3, 5]])

# h Höhe, r Kronenradius, low Unterkante der Krone, lobes Beulen, points Ziele, stems Stämme, spread Weite am Fuß
BROAD = {
    "lime": {"leaf": 0.34, "forms": [
        {"h": 8.0, "r": 3.1, "low": 1.7, "lobes": 20, "points": 5200, "stems": 1, "spread": 0.0},
        {"h": 7.3, "r": 2.7, "low": 0.35, "lobes": 18, "points": 5000, "stems": 4, "spread": 0.35},
        # junger Straßenbaum: kleine dichte Kugel auf dünnem Stamm
        {"h": 3.7, "r": 0.95, "low": 1.55, "lobes": 11, "points": 1700, "stems": 1, "spread": 0.0, "leaf": 0.24, "wander": 0.03},
    ]},
    "bush": {"leaf": 0.23, "forms": [
        {"h": 3.8, "r": 2.1, "low": 0.4, "canes": 40, "spread": 0.4},
        {"h": 2.2, "r": 1.05, "low": 0.26, "canes": 27, "spread": 0.22},
        {"h": 1.7, "r": 1.0, "low": 0.18, "canes": 26, "spread": 0.26},
    ]},
}
# Höhe, Radius und Astansatz in Metern; bend: 1 gerader Kegel, darunter bauchig, darüber schlank auslaufend; hang: wie tief die Äste hängen;
# uneven: wie verschieden lang die Astkränze sind; side: wie weit eine Seite zurückbleibt; two: zweiter Gipfel
SPRUCE = [
    {"h": 14.0, "r": 3.1, "low": 0.5, "bend": 0.98, "hang": 0.1, "uneven": 0.18, "side": 0.2, "two": False},
    {"h": 9.0, "r": 2.4, "low": 0.15, "bend": 1.12, "hang": 0, "uneven": 0.1, "side": 0.1, "two": False},
    {"h": 12.5, "r": 2.6, "low": 0.9, "bend": 0.86, "hang": 0.26, "uneven": 0.26, "side": 0.32, "two": True},
]
# Die vier Zweige im Bogen aus sprig_atlas
QUARTERS = [(0, 0, 0.5, 0.5), (0.5, 0, 1, 0.5), (0, 0.5, 0.5, 1), (0.5, 0.5, 1, 1)]
# Gerade Triebe der fotografierten Tanne: der kleine Trieb und die Spitzen der großen Zweige
SHOOTS = [(0.535, 0.09, 0.59, 0.23), (0.27, 0.04, 0.31, 0.16), (0.805, 0.035, 0.85, 0.2)]
# Blätter in echter Größe und locker verteilt: Dichte Zweige sehen aus 10 m aus wie je ein großes Blatt.
# Scan, Blattausschnitte, Seitentriebe, Blätter je Trieb, Blattlänge in Pixeln von 1024, Winkel, Stielfarbe, Breite
SPRIGS = {
    "lime": ("shrub_03", foliage.LINDEN, 4, 7, 205, 58, (92, 78, 50), (0.65, 1.0)),
    "bush": ("shrub_01", foliage.SERRATED, 4, 5, 250, 50, (84, 66, 42), (0.7, 1.0)),
}
# Mittlere Laubfarbe, linear
HUE = {"lime": [0.0971, 0.1642, 0.0485], "bush": [0.0979, 0.1649, 0.0487], "spruce": [0.0815, 0.1135, 0.0299]}


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def crown_points(form, rng):
    """Zufallspunkte in einer Krone aus überlappenden Beulen, außen dichter als innen."""
    h, r, low = form["h"], form["r"], form["low"]
    mid, half = (h + low) / 2, (h - low) / 2
    d = unit(rng.normal(size=(form["lobes"], 3)))
    belly = 1 - 0.22 * np.maximum(d[:, 2], 0)
    centre = np.stack([d[:, 0] * r * 0.68 * belly, d[:, 1] * r * 0.68 * belly, mid + d[:, 2] * half * 0.72], 1)
    size = r * rng.uniform(0.24, 0.44, len(centre))
    if form["stems"] > 1:
        # Mehrstämmige Sträucher sind bis zum Boden belaubt
        a = 2 * np.pi * (np.arange(9) + rng.uniform(0, 0.7, 9)) / 9
        foot = rng.uniform(0.5, 0.68, 9) * r
        centre = np.r_[centre, np.stack([np.cos(a) * foot, np.sin(a) * foot, low + r * rng.uniform(0.2, 0.42, 9)], 1)]
        size = np.r_[size, r * rng.uniform(0.28, 0.42, 9)]
    centre = np.r_[centre, [[0, 0, mid]]]
    size = np.r_[size, r * 0.56]
    p = np.empty((0, 3))
    while len(p) < form["points"]:
        q = rng.uniform([-r * 1.2, -r * 1.2, low], [r * 1.2, r * 1.2, h], (20000, 3))
        depth = ((np.linalg.norm(q[:, None] - centre[None], axis=2)) / size[None]).min(1)
        p = np.r_[p, q[(depth < 1) & (rng.random(len(q)) < 0.25 + 0.75 * depth ** 2)]]
    return p[:form["points"]]


def airy(base, form, rng):
    """Lücken zwischen den Astpartien: Ohne sie schließt das Laub zu einer glatten Haut."""
    r, mid = form["r"], np.array([0, 0, (form["h"] + form["low"]) / 2])
    count = form["lobes"] * 5
    d = unit(rng.normal(size=(count, 3)))
    centre = mid + d * [r, r, (form["h"] - form["low"]) / 2] * rng.uniform(0.5, 1.08, (count, 1))
    size = r * rng.uniform(0.1, 0.24, count)
    # Lücken sind flach, Laubpartien liegen wie Schichten übereinander
    gap = np.linalg.norm((base[:, None] - centre[None]) * [1, 1, 1.9], axis=2) / size[None]
    return gap.min(1) > rng.uniform(0.8, 1.1, len(base))


def colonize(form, rng, targets=None):
    targets = crown_points(form, rng) if targets is None else targets
    step = 0.055 * form["h"] ** 0.55
    nodes, parent = [], []
    for k in range(form["stems"]):
        a = 2 * np.pi * (k + rng.uniform(0, 0.6)) / form["stems"]
        lean = np.array([np.cos(a), np.sin(a), 0]) * form["spread"]
        at = lean * rng.uniform(0.1, 0.45) + [0, 0, -0.1]
        way = unit(np.array([lean[0] * 1.1, lean[1] * 1.1, 1.0]))
        last = -1
        reach = form["low"] + (0.12 if form["stems"] > 1 else 0.28) * (form["h"] - form["low"])
        while at[2] < reach:
            nodes.append(at)
            parent.append(last)
            last = len(nodes) - 1
            way = unit(way + rng.normal(size=3) * np.array([1, 1, 0.2]) * form.get("wander", 0.09))
            at = at + way * step
    # Viele kurze, verschieden lange Triebe ragen über die Krone hinaus und brechen den Umriss auf
    mid = np.array([0, 0, (form["h"] + form["low"]) / 2])
    outer = targets[(targets[:, 2] > mid[2] - form["h"] * 0.25) & (np.linalg.norm((targets - mid) / [form["r"], form["r"], form["h"] / 2], axis=1) > 0.75)]
    outer = outer[rng.permutation(len(outer))[:90]]
    reach = np.arange(1.0, 1.13, 0.03)[None, :, None]
    reach = 1 + (reach - 1) * rng.uniform(0.4, 1.5, (len(outer), 1, 1))
    targets = np.r_[targets, (mid + (outer - mid)[:, None] * reach).reshape(-1, 3)]
    nodes, parent = [np.array(n) for n in nodes], list(parent)
    for _ in range(400):
        if not len(targets):
            break
        tree = cKDTree(np.array(nodes))
        gap, near = tree.query(targets)
        keep = gap > step * 1.7
        targets, near = targets[keep], near[keep]
        if not len(targets):
            break
        array = np.array(nodes)
        pull = np.zeros_like(array)
        np.add.at(pull, near, unit(targets - array[near]))
        grown = np.flatnonzero(np.linalg.norm(pull, axis=1) > 1e-3)
        fresh = array[grown] + unit(unit(pull[grown]) + rng.normal(size=(len(grown), 3)) * 0.18 + [0, 0, 0.06]) * step
        far = (tree.query(fresh)[0] > step * 0.45) & (fresh[:, 2] > form["low"] * 0.7)
        if not far.any():
            break
        nodes.extend(fresh[far])
        parent.extend(grown[far].tolist())
    return np.array(nodes), np.array(parent), step


def canes(form, rng):
    """Strauch aus Ruten: Sie steigen aus dem Fuß auf, neigen sich nach außen und tragen Seitentriebe.

    Die Ruten sind verschieden lang, darum ist der Umriss offen und zwischen ihnen sieht man Holz und Schatten.
    """
    h, r, step = form["h"], form["r"], 0.07 * form["h"] ** 0.4
    nodes, parent = [], []

    def shoot(at, way, last, length, sag, wild):
        made = []
        for k in range(max(2, round(length / step))):
            t = k * step / length
            way = unit(way + rng.normal(size=3) * wild - np.array([0, 0, 1.0]) * sag * t)
            at = at + way * step
            nodes.append(at)
            parent.append(last)
            last = len(nodes) - 1
            made.append((last, at, way, t))
        return made

    for k in range(form["canes"]):
        a = 2 * np.pi * (k * 0.618 + rng.uniform(-0.05, 0.05))
        # Innen stehen die langen, steilen Ruten, außen die kurzen, flachen
        rim = np.sqrt((k + 0.5) / form["canes"])
        out = np.array([np.cos(a), np.sin(a), 0])
        length = h * (1.02 - 0.42 * rim ** 2) * rng.uniform(0.68, 1.06)
        lean = rim * (r / h) * rng.uniform(0.9, 1.4)
        nodes.append(out * form["spread"] * rim * rng.uniform(0.5, 1) - [0, 0, 0.1])
        parent.append(-1)
        cane = shoot(nodes[-1], unit(out * lean + [0, 0, 1]), len(nodes) - 1, length, 0.1 + 0.1 * rim, 0.07)
        side = rng.random() * 6.28
        for last, at, way, t in cane[2:-1]:
            if t < 0.16 or rng.random() > 0.8:
                continue
            # Seitentriebe drehen sich um die Rute, zur Spitze hin kürzer
            side += 2.4
            across = unit(np.cross(way, [np.cos(side), np.sin(side), 0.3]))
            reach = r * rng.uniform(0.2, 0.5) * (1 - 0.8 * t)
            branch = shoot(at, unit(way * 0.55 + across), last, reach, 0.12, 0.12)
            for fork, spot, course, u in branch[1:]:
                if rng.random() < 0.3:
                    turn = unit(np.cross(course, rng.normal(size=3)))
                    shoot(spot, unit(course * 0.7 + turn), fork, reach * 0.45, 0.1, 0.12)
    return np.array(nodes), np.array(parent), step


def radii(parent, tip, power=2.25):
    load_ = np.zeros(len(parent))
    children = np.bincount(parent[parent >= 0], minlength=len(parent))
    for i in range(len(parent) - 1, -1, -1):
        if children[i] == 0:
            load_[i] = tip ** power
        if parent[i] >= 0:
            load_[parent[i]] += load_[i]
    return load_ ** (1 / power), children


def tubes(nodes, parent, radius, smallest, factor, flare):
    """Ein Rohr je Astkette; an jeder Gabel führt der dickste Ast die Kette fort."""
    kids = [[] for _ in nodes]
    for i, p in enumerate(parent):
        if p >= 0:
            kids[p].append(i)
    chains, stack = [], [(i, None) for i, p in enumerate(parent) if p < 0]
    while stack:
        i, before = stack.pop()
        chain = [before] if before is not None else []
        while True:
            chain.append(i)
            if not kids[i]:
                break
            order = sorted(kids[i], key=lambda k: -radius[k])
            stack.extend((k, i) for k in order[1:])
            i = order[0]
        chains.append(chain)
    smallest = min(smallest, radius.max() * 0.45)
    P, N, T, I, total = [], [], [], [], 0
    for chain in chains:
        lead = 1 if parent[chain[0]] >= 0 or len(chain) > 1 and parent[chain[1]] == chain[0] and chain[0] is not None else 0
        thick = radius[chain].copy()
        if lead and len(chain) > 1:
            thick[0] = min(thick[0], thick[1] * 1.15)
        big = thick > smallest
        if big.sum() < 2:
            continue
        end = len(big) - np.argmax(big[::-1])
        c, thick = nodes[chain][:end], thick[:end]
        if len(c) < 2:
            continue
        ways = unit(np.gradient(c, axis=0))
        sides = int(max(3, round(np.interp(thick.max(), [0.004, 0.02, 0.12], [3, 5, 11]) * factor)))
        side = unit(np.cross(ways[0], [0.31, 0.95, 0.05]))
        rings, normals = [], []
        for way, at, r in zip(ways, c, thick):
            side = unit(side - way * (side @ way))
            other = np.cross(way, side)
            a = np.linspace(0, 2 * np.pi, sides + 1)[:, None]
            n = np.cos(a) * side + np.sin(a) * other
            r = r * (1 + flare * max(0, 1 - max(at[2], 0) / 0.35) ** 2)
            rings.append(at + n * r)
            normals.append(n)
        length = np.r_[0, np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))]
        around = max(1, round(2 * np.pi * thick.max() / 0.35))
        P.append(np.concatenate(rings))
        N.append(np.concatenate(normals))
        T.append(np.stack([np.tile(np.linspace(0, around, sides + 1), len(c)), np.repeat(length / 0.45, sides + 1)], 1))
        j, k = np.meshgrid(np.arange(len(c) - 1), np.arange(sides), indexing="ij")
        a = (j * (sides + 1) + k).reshape(-1) + total
        b = a + sides + 1
        I.append(np.stack([np.r_[a, a + 1], np.r_[a + 1, b + 1], np.r_[b, b]], 1))
        total += len(P[-1])
    return np.concatenate(P), np.concatenate(N), np.concatenate(T), np.concatenate(I)


def twigs(base, way, length, rects, aspect, rng, droop):
    """Karten für Zweige: 6 Ecken, der Länge nach gebogen."""
    n = len(base)
    side = unit(np.cross(way, unit(rng.normal(size=(n, 3)) + [0, 0, 1.6])))
    up = np.cross(side, way)
    rect = np.array(rects)[rng.integers(len(rects), size=n)]
    width = length * (rect[:, 2] - rect[:, 0]) / (rect[:, 3] - rect[:, 1]) * aspect
    points, coords = [], []
    for t in (0.0, 0.5, 1.0):
        for s in (-0.5, 0.5):
            points.append(base + way * (length * t)[:, None] + side * (width * s)[:, None]
                          + up * (length * 0.09 * (1 - 4 * (t - 0.5) ** 2))[:, None] - np.array([0, 0, 1.0]) * (droop * length * t * t)[:, None])
            u = rect[:, 0] + (rect[:, 2] - rect[:, 0]) * (s + 0.5)
            coords.append(np.stack([u, 1 - (rect[:, 3] + (rect[:, 1] - rect[:, 3]) * t)], 1))
    return np.stack(points, 1), np.stack(coords, 1), rng.random(n)


def finish(name, variant, sprigs, wood, meshes, rng):
    points, coords, seeds = sprigs
    height = points[..., 2].max()
    order = rng.permutation(len(points))
    dense = points.reshape(-1, 3)
    for level, (share, smallest, factor) in enumerate(LEVELS):
        pick = order[: int(len(order) * share)]
        p = points[pick]
        middle = p.mean(1, keepdims=True)
        p = (middle + (p - middle) * min(1 / np.sqrt(share), 2.6)).reshape(-1, 3)
        index = (FACES[None] + np.arange(len(pick))[:, None, None] * 6).reshape(-1, 3)
        ao, bent = shade_crown(p, height, dense)
        face = np.cross(p[index[:, 1]] - p[index[:, 0]], p[index[:, 2]] - p[index[:, 0]])
        own = np.zeros_like(p)
        for corner in range(3):
            np.add.at(own, index[:, corner], face)
        own = unit(own)
        own *= np.where((own * bent).sum(1) < 0, -1, 1)[:, None]
        # Die Lichtrichtung kommt fast nur aus der Krone. Mit eigener Richtung je Karte sähe ein ganzer Zweig wie ein großes Blatt aus.
        normal = unit(own * (0.4 if name == "spruce" else 0.15) + bent * (0.6 if name == "spruce" else 0.85))
        color = np.stack([ao, np.repeat(seeds[pick], 6), np.clip(p[:, 2] / height, 0, 1), np.ones(len(p))], 1)
        meshes.append((f"v{variant}_l{level}_leaf", p, normal, coords[pick].reshape(-1, 2), color, index))
        wp, wn, wt, wi = wood(smallest, factor)
        wao, _ = shade_crown(wp, height, dense)
        wc = np.stack([wao, np.full(len(wp), 0.5), np.clip(wp[:, 2] / height, 0, 1), np.ones(len(wp))], 1)
        meshes.append((f"v{variant}_l{level}_wood0", wp, wn, wt, wc, wi))
    radius = np.quantile(np.linalg.norm(dense[:, :2], axis=1), 0.97)
    print(f"  {name} {variant}: Höhe {height:.2f}, Radius {radius:.2f}, {len(points)} Zweige, Dreiecke {[len(m[5]) for m in meshes[-6:]]}")


def broad(name):
    spec, meshes = BROAD[name], []
    for variant, form in enumerate(spec["forms"]):
        rng = np.random.default_rng(40 + variant)
        shrub = "canes" in form
        nodes, parent, step = canes(form, rng) if shrub else colonize(form, rng)
        radius, children = radii(parent, 0.0028 if name == "lime" else 0.0022)
        thin = np.flatnonzero((radius < (0.0085 if name == "lime" else 0.0062)) & (parent >= 0) & (nodes[:, 2] > form["low"] * 0.8))
        way = unit(nodes[thin] - nodes[parent[thin]])
        axis = np.stack([np.zeros(len(thin)), np.zeros(len(thin)), np.full(len(thin), form["low"] + (form["h"] - form["low"]) * 0.3)], 1)
        out = unit(nodes[thin] - axis)
        # Abstand zur Triebspitze in Schritten: Die jüngsten Blätter sind klein, der Trieb läuft spitz zu.
        tip = np.zeros(len(parent))
        for i in range(len(parent) - 1, -1, -1):
            if parent[i] >= 0:
                tip[parent[i]] = max(tip[parent[i]], tip[i] + 1)
        young = np.clip(0.5 + 0.16 * tip[thin], 0, 1) if shrub else np.ones(len(thin))
        young = np.tile(young, 4)
        base, ways = [], []
        for _ in range(4):
            base.append(nodes[thin] - way * step * rng.random((len(thin), 1)))
            ways.append(unit(way * 0.55 + out * 0.45 + rng.normal(size=(len(thin), 3)) * 0.55))
        base, ways = np.concatenate(base), np.concatenate(ways)
        keep = base[:, 2] > form["low"] * rng.uniform(0.5, 1.9, len(base)) if shrub else airy(base, form, rng)
        base, ways, young = base[keep], ways[keep], young[keep]
        length = form.get("leaf", spec["leaf"]) * rng.uniform(0.75, 1.25, len(base)) * young
        sprigs = twigs(base, ways, length, QUARTERS, 1.0, rng, np.full(len(base), 0.12))
        least = 0.0034 if shrub else 0
        finish(name, variant, sprigs, lambda smallest, factor: tubes(nodes, parent, radius, max(smallest, least), factor, 0.5), meshes, rng)
    return meshes


def spruce():
    meshes = []
    for variant, form in enumerate(SPRUCE):
        rng = np.random.default_rng(70 + variant)
        h, low = form["h"], form["low"]
        trunk = np.arange(-0.2, h, 0.25)
        nodes = [np.array([np.sin(z * 0.5) * 0.03, np.cos(z * 0.4) * 0.03, z]) for z in trunk]
        parent = [-1] + list(range(len(trunk) - 1))
        radius = [0.0098 * h * (1 - max(z, 0) / h) ** 0.9 + 0.006 for z in trunk]
        base, ways, length = [], [], []
        lee = rng.random() * 6.28
        z = low
        while z < h - 0.25:
            t = (z - low) / (h - low)
            count = rng.integers(6, 9)
            # Zur Spitze werden die Zweige kürzer, sonst endet der Baum stumpf
            small = 1 - 0.68 * t ** 2.5
            turn = rng.random() * 6.28
            whorl = rng.uniform(1 - form["uneven"], 1 + form["uneven"])
            for k in range(count):
                # Ausgefallene Äste geben den Blick auf Stamm und Schatten frei
                if t < 0.85 and rng.random() < 0.08:
                    continue
                a = turn + 2 * np.pi * (k + rng.uniform(-0.25, 0.25)) / count
                # Kegel mit bauchigem Fuß, jeder Ast etwas anders lang
                reach = form["r"] * (1 - t) ** form["bend"] * min(1, 0.75 + t * 2.5) * rng.uniform(0.6, 1.2) * whorl * (1 - form["side"] * (0.5 + 0.5 * np.cos(a - lee - t * 1.6))) + 0.08
                at = np.array([0, 0, z + rng.uniform(-0.1, 0.1)])
                rise = np.interp(t, [0, 0.5, 1], [-0.32, 0.02, 0.75]) - form["hang"] * (1 - t)
                last = int(np.clip(round((at[2] + 0.2) / 0.25), 0, len(trunk) - 1))
                parts = max(3, int(reach / 0.135))
                out = np.array([np.cos(a), np.sin(a), 0])
                across = np.array([-np.sin(a), np.cos(a), 0])
                for j in range(parts):
                    s = j / parts
                    # Äste hängen durch und heben sich an der Spitze
                    d = unit(out + [0, 0, rise - 0.3 * np.sin(np.pi * s) + 0.35 * s * s] + rng.normal(size=3) * 0.05)
                    at = at + d * reach / parts
                    nodes.append(at)
                    parent.append(last)
                    last = len(nodes) - 1
                    radius.append(0.004 + 0.009 * reach * (1 - s))
                    if s < 0.06 and t < 0.75:
                        continue
                    # Seitenzweige, zur Spitze kürzer, dazu hängende Zweige unter dem Ast
                    wing = min(0.72, 0.24 + reach * 0.27) * (1 - s * 0.7)
                    for sign in (-1, 1):
                        w = unit(d * 0.75 + across * sign * rng.uniform(0.75, 1.1) + [0, 0, rng.uniform(-0.3, 0.05)])
                        pieces = max(1, round(wing / 0.26))
                        for q in range(pieces):
                            base.append(at + w * wing * q / pieces)
                            ways.append(unit(w + rng.normal(size=3) * 0.2))
                            length.append(rng.uniform(0.36, 0.54) * small)
                    if rng.random() < 0.95:
                        base.append(at)
                        ways.append(unit(d * 0.6 + rng.normal(size=3) * 0.35 + [0, 0, rng.choice([-0.7, 0.45])]))
                        length.append(rng.uniform(0.34, 0.52) * small)
                base.append(at)
                ways.append(d)
                length.append(0.36 * small)
            # Kurze Zweige dicht am Stamm, sonst zieht er als dunkler Strich durch den ganzen Baum
            for a in rng.random(4 if t > 0.12 else 0) * 6.28:
                out = np.array([np.cos(a), np.sin(a), rng.uniform(-0.2, 0.5)])
                base.append(np.array([0, 0, z + rng.uniform(-0.18, 0.18)]) + out * 0.05)
                ways.append(unit(out))
                length.append(rng.uniform(0.4, 0.6) * small)
            z += np.interp(t, [0, 1], [0.4, 0.17]) * rng.uniform(0.75, 1.25)
        for k in range(10):
            # Schlanker Leittrieb
            base.append(np.array([0, 0, h - 0.5 + k * 0.055]))
            ways.append(unit(rng.normal(size=3) * 0.2 * (1 - k / 12) + [0, 0, 1]))
            length.append(0.2 - k * 0.006)
        if form["two"]:
            # Nach Wipfelbruch wächst ein Seitentrieb als zweiter Gipfel hoch
            last = int((h - 2.2 + 0.2) / 0.25)
            at = nodes[last].copy()
            for k in range(10):
                at = at + np.array([0.085 * (1 - k / 10), 0.05 * (1 - k / 10), 0.17])
                nodes.append(at)
                parent.append(last)
                last = len(nodes) - 1
                radius.append(0.022 * (1 - k / 10) + 0.004)
                for a in rng.random(5) * 6.28:
                    base.append(at)
                    ways.append(unit(np.array([np.cos(a), np.sin(a), 0.35 + k * 0.09])))
                    length.append(0.42 - k * 0.02)
        base, ways, length = np.array(base), np.array(ways), np.array(length)
        sprigs = twigs(base, ways, length, QUARTERS, 1.0, rng, np.full(len(base), 0.22))
        n, p, r = np.array(nodes), np.array(parent), np.array(radius)
        finish("spruce", variant, sprigs, lambda smallest, factor: tubes(n, p, r, max(smallest, 0.005), factor, 0.6), meshes, rng)
    return meshes


def needles(seed, shoots):
    """Ein Fichtenzweig von etwa einem halben Meter: Mitteltrieb mit dichten Seitentrieben aus fotografierten Trieben."""
    twig = foliage.Twig(seed)
    r = twig.random
    size, rows, piece = foliage.SIZE, 14, 235
    # Von außen nach innen gelegt, damit der Mitteltrieb oben liegt
    lay = []
    lean = r.uniform(-4, 4)
    for row in range(rows):
        t = row / (rows - 1)
        for sign in (-1, 1):
            if r.random() < 0.06:
                continue
            y = size * (0.97 - 0.8 * t) - (18 if sign > 0 else 0)
            x = size * 0.5 + math.sin(math.radians(lean)) * size * 0.8 * t
            reach = size * float(np.interp(t, [0, 0.18, 1], [0.34, 0.45, 0.11])) * r.uniform(0.75, 1.1)
            angle = sign * (float(np.interp(t, [0, 1], [66, 40])) + r.uniform(-7, 7))
            done = 0
            while done < reach:
                part = max(110, min(piece, reach - done))
                lay.append((x, y, part, angle, 0.72 + 0.28 * min(1, done / reach + 0.3 * t)))
                # Halb überlappend, sonst zeigt jeder Ansatz eine Lücke
                x += math.sin(math.radians(angle)) * part * 0.62
                y -= math.cos(math.radians(angle)) * part * 0.62
                angle -= sign * r.uniform(1, 6)
                done += part * 0.62
    for x, y, part, angle, shade in lay:
        twig.paste(r.choice(shoots), x, y, part, angle, shade)
    for k in range(7):
        y = size * (0.985 - 0.128 * k)
        twig.paste(r.choice(shoots), size * 0.5 + math.sin(math.radians(lean)) * (size * 0.985 - y), y, piece * (1 - 0.04 * k), lean, 0.95)
    return twig


def sprig_atlas(target, hue):
    """Vier Zweige aus einzelnen fotografierten Blättern, so gebaut wie das Laub im Dorf (tools/plants/leaves.py)."""
    if target == "spruce":
        color, alpha = (foliage.model_texture("fir_sapling_medium", f"twigs_{kind}", "2k") for kind in ("diff", "alpha"))
        shoots = [foliage.cut(color, alpha, box) for box in SHOOTS]
        build = lambda quarter: needles(40 + quarter, shoots)
    else:
        asset, boxes, sides, count, length, angle, stem, squeeze = SPRIGS[target]
        leaves = foliage.sheet(asset, boxes)
        build = lambda quarter: foliage.leafy(20 + quarter, leaves, sides + quarter % 2, 0.85, 0.44, count, length * (1.08 - 0.05 * quarter), angle, stem, squeeze, 0.42)
    cell = foliage.SIZE
    sheet = Image.new("RGBA", (cell * 2, cell * 2), (0, 0, 0, 0))
    bumps = Image.new("RGB", (cell * 2, cell * 2), (128, 128, 255))
    plan = {"leaves": [], "pictures": []}
    for quarter in range(4):
        twig = build(quarter)
        if target != "spruce":
            # Wo die Blätter liegen: Daraus macht src/yard/leaves.ts nahe der Kamera einzelne Blätter
            place = lambda leaf: [round((v + (quarter % 2 if k in (0, 2) else quarter // 2 if k in (1, 3) else 0) * cell) / cell / 2, 4) for k, v in enumerate(leaf)]
            plan["leaves"].append([place(leaf) for leaf in twig.leaves])
            plan["pictures"] += [place(leaf) for leaf, seen in zip(twig.leaves, twig.visible()) if seen > 0.93 and min(leaf[:4]) > 12 and max(leaf[:4]) < cell - 12]
        at = (quarter % 2 * cell, quarter // 2 * cell)
        # Rand frei lassen, sonst bluten die Viertel ineinander
        edge = np.array(twig.color)
        edge[:6], edge[:, :6], edge[:, -6:] = 0, 0, 0
        sheet.paste(Image.fromarray(edge), at)
        bumps.paste(twig.normal, at)
    rgba = np.array(sheet).astype(np.float32)
    solid = (rgba[..., 3] > 140).astype(np.float32)
    rgb, known = foliage.to_linear(rgba[..., :3] / 255), solid > 0
    # Helligkeit und Zeichnung kommen aus dem Foto, der Farbton von hue; ein Teil der Farbunterschiede bleibt
    rgb = rgb / rgb[known].mean(0)
    light = rgb.mean(2, keepdims=True)
    rgb = light * (1 + 0.4 * np.clip(rgb / np.maximum(light, 1e-3) - 1, -0.6, 0.6)) * np.array(hue)
    rgb = foliage.to_srgb(rgb) * 255 * solid[..., None]
    result = rgb.copy()
    for r in (2, 4, 8, 16, 32, 64, 128):
        blur, w = uniform_filter(rgb, (r * 2 + 1, r * 2 + 1, 1)), uniform_filter(solid, r * 2 + 1)
        fresh = ~known & (w > 1e-3)
        result[fresh] = blur[fresh] / w[fresh, None]
        known |= fresh
    result[~known] = rgb[solid > 0].mean(0)
    result = np.clip(result, 0, 255).astype(np.uint8)
    Image.fromarray(np.dstack([result, rgba[..., 3].astype(np.uint8)])).save(OUT / f"{target}_leaf_c.webp", quality=88, exact=True)
    n = np.array(bumps)
    n[rgba[..., 3] < 100] = (128, 128, 255)
    Image.fromarray(n).resize((1024, 1024)).save(OUT / f"{target}_leaf_n.webp", quality=88)
    print(f"  {target}: Deckung {solid.mean():.2f}")
    if target != "spruce":
        file = Path(__file__).parent / "sprigs.json"
        plans = json.loads(file.read_text()) if file.exists() else {}
        plans[target] = plan
        file.write_text(json.dumps(plans, separators=(",", ":"), sort_keys=True) + "\n")


def bark(target, name, tone):
    """Kachelbare Rinde aus tools/plants/barks.py. Die Bilder der Scans sind Abwicklungen eines einzelnen Stamms und zeigen am Rohr Nähte."""
    source = Path(__file__).parents[3] / "public/ground/bark"
    assets = Path(os.environ["EZ_TREE"]) / "src/lib/assets/bark" if "EZ_TREE" in os.environ else None
    color = Image.open(assets / f"{name}_color_1k.jpg" if assets else source / f"{name}_c.webp").convert("RGB")
    linear = foliage.to_linear(np.asarray(color).astype(float) / 255)
    light = linear.mean(axis=2, keepdims=True)
    # Moosgrüne und rostrote Bahnen und breite helle Streifen wiederholten sich am Stamm sichtbar.
    linear = (light + (linear - light) * 0.4) / light.mean() * np.array(tone)
    broad = gaussian_filter(light, (light.shape[0] / 9, light.shape[1] / 9, 0), mode="wrap")
    linear *= (light.mean() / broad) ** 0.8
    picture = Image.fromarray((np.clip(foliage.to_srgb(linear), 0, 1) * 255).astype(np.uint8))
    normal = Image.open(assets / f"{name}_normal_1k.jpg" if assets else source / f"{name}_n.webp").convert("RGB")
    for image, kind in ((picture, "c"), (normal, "n")):
        image.resize((1024, 1024), Image.LANCZOS).save(OUT / f"{target}_wood0_{kind}.webp", quality=88)


if __name__ == "__main__":
    for name in sys.argv[1:] or ["lime", "bush", "spruce"]:
        print(name)
        if name == "spruce":
            meshes = spruce()
        else:
            meshes = broad(name)
        sprig_atlas(name, HUE[name])
        if name == "lime":
            bark(name, "oak", (0.118, 0.106, 0.09))
        elif name == "bush":
            bark(name, "willow", (0.15, 0.135, 0.115))
        else:
            bark(name, "pine", (0.105, 0.088, 0.072))
        (CACHE / "glb").mkdir(exist_ok=True)
        write_glb(CACHE / "glb" / f"{name}.glb", meshes)
