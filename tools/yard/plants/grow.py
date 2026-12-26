"""Lässt Bäume und Sträucher wachsen, für die es keinen passenden Scan gibt (Blender als Python-Paket, nur für reduce.py).

python grow.py [lime spruce bush]

Laubgehölze: Äste wachsen Schritt für Schritt auf zufällige Punkte in der Kronenform zu
(Space Colonization, Runions 2007). An den dünnen Enden sitzen Zweige als leicht gebogene Karten.
Fichten: Astquirle am Stamm, an jedem Ast hängende Seitenzweige.
Die Zweige bestehen aus fotografierten Blättern (tree_small_02), Nadeln und Rinde aus den Scans.
Netze, Stufen und Farben je Ecke wie in reduce.py.
"""
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import label, uniform_filter
from scipy.spatial import cKDTree

from reduce import CACHE, OUT, load, shade_crown, write_glb

# Je Stufe: Anteil der Zweige, kleinster Astradius (m), Ecken am Umfang als Faktor
LEVELS = [(1.0, 0.0022, 1.0), (0.36, 0.008, 0.7), (0.11, 0.03, 0.5)]
FACES = np.array([[0, 1, 2], [2, 1, 3], [2, 3, 4], [4, 3, 5]])

# h Höhe, r Kronenradius, low Unterkante der Krone, lobes Beulen, points Ziele, stems Stämme, spread Weite am Fuß
BROAD = {
    "lime": {"leaf": 0.45, "forms": [
        {"h": 8.0, "r": 3.1, "low": 1.7, "lobes": 20, "points": 5200, "stems": 1, "spread": 0.0},
        {"h": 7.3, "r": 2.7, "low": 0.35, "lobes": 18, "points": 5000, "stems": 4, "spread": 0.35},
        # junger Straßenbaum: kleine dichte Kugel auf dünnem Stamm
        {"h": 3.7, "r": 0.95, "low": 1.55, "lobes": 11, "points": 1700, "stems": 1, "spread": 0.0, "leaf": 0.3, "wander": 0.03},
    ]},
    "bush": {"leaf": 0.32, "forms": [
        {"h": 3.8, "r": 2.1, "low": 0.4, "canes": 40, "spread": 0.4},
        {"h": 2.2, "r": 1.05, "low": 0.26, "canes": 27, "spread": 0.22},
        {"h": 1.7, "r": 1.0, "low": 0.18, "canes": 26, "spread": 0.26},
    ]},
}
SPRUCE = [{"h": 14.0, "r": 2.7, "low": 0.5}, {"h": 9.0, "r": 2.2, "low": 0.15}]
SPRAYS = [[0.30, 0.40, 0.66, 0.78], [0.64, 0.45, 0.97, 0.83], [0.65, 0.03, 0.95, 0.37], [0.19, 0.04, 0.42, 0.31]]
# Ausschnitte einzelner Blätter in leaves_diff.jpg (u0, v0, u1, v1), Stiel rechts
SINGLE = [(0.24, 0.405, 0.42, 0.51), (0.255, 0.525, 0.425, 0.64), (0.07, 0.72, 0.235, 0.83), (0.07, 0.86, 0.19, 0.955)]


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
            reach = r * rng.uniform(0.2, 0.5) * (1 - 0.6 * t)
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
        base, ways = [], []
        for _ in range(2 if shrub else 3):
            base.append(nodes[thin] - way * step * rng.random((len(thin), 1)))
            ways.append(unit(way * 0.55 + out * 0.45 + rng.normal(size=(len(thin), 3)) * 0.55))
        base, ways = np.concatenate(base), np.concatenate(ways)
        keep = base[:, 2] > form["low"] * rng.uniform(0.5, 1.9, len(base)) if shrub else airy(base, form, rng)
        base, ways = base[keep], ways[keep]
        length = form.get("leaf", spec["leaf"]) * rng.uniform(0.75, 1.25, len(base))
        rects = [(0, 0, 0.5, 0.5), (0.5, 0, 1, 0.5), (0, 0.5, 0.5, 1), (0.5, 0.5, 1, 1)]
        sprigs = twigs(base, ways, length, rects, 1.0, rng, np.full(len(base), 0.12))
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
        radius = [0.0165 * h * (1 - max(z, 0) / h) ** 0.9 + 0.006 for z in trunk]
        base, ways, length = [], [], []
        z = low
        while z < h - 0.25:
            t = (z - low) / (h - low)
            count = rng.integers(5, 8)
            # Zur Spitze werden die Zweige kürzer, sonst endet der Baum stumpf
            small = 1 - 0.5 * t ** 2
            turn = rng.random() * 6.28
            for k in range(count):
                # Ausgefallene Äste geben den Blick auf Stamm und Schatten frei
                if t < 0.85 and rng.random() < 0.14:
                    continue
                a = turn + 2 * np.pi * (k + rng.uniform(-0.25, 0.25)) / count
                # Kegel mit bauchigem Fuß, jeder Ast etwas anders lang
                reach = form["r"] * (1 - t) ** 0.95 * min(1, 0.75 + t * 2.5) * rng.uniform(0.6, 1.2) + 0.08
                at = np.array([0, 0, z + rng.uniform(-0.1, 0.1)])
                rise = np.interp(t, [0, 0.5, 1], [-0.32, 0.02, 0.75])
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
            z += np.interp(t, [0, 1], [0.46, 0.24]) * rng.uniform(0.75, 1.25)
        for k in range(10):
            base.append(np.array([0, 0, h - 0.5 + k * 0.06]))
            ways.append(unit(rng.normal(size=3) * 0.22 + [0, 0, 1]))
            length.append(0.3 - k * 0.012)
        base, ways, length = np.array(base), np.array(ways), np.array(length)
        sprigs = twigs(base, ways, length, SPRAYS, 1.1, rng, np.full(len(base), 0.22))
        n, p, r = np.array(nodes), np.array(parent), np.array(radius)
        finish("spruce", variant, sprigs, lambda smallest, factor: tubes(n, p, r, max(smallest, 0.005), factor, 0.6), meshes, rng)
    return meshes


def sprig_atlas(target, wide, tint, leaf=1.0):
    """Vier Zweige aus einzelnen fotografierten Blättern. wide macht die Blätter runder."""
    maps = CACHE / "tree_small_02" / "maps"
    size, cell = 2048, 1024
    # Die Deckung in ash_leaf_c.webp ist schon auf die Blattflächen beschränkt (reduce.py)
    cleaned = np.array(Image.open(OUT / "ash_leaf_c.webp").convert("RGBA").resize((size, size)))
    color, alpha = cleaned[..., :3], cleaned[..., 3]
    relief = np.array(load(maps / "leaves_nor_gl.jpg").convert("RGB").resize((size, size)))
    leaves = []
    for u0, v0, u1, v1 in SINGLE:
        box = np.s_[int(v0 * size):int(v1 * size), int(u0 * size):int(u1 * size)]
        a = alpha[box].copy()
        # Nur das größte Stück behalten, vom Nachbarblatt ragen Reste herein
        parts, _ = label(a > 100)
        a[parts != np.argmax(np.r_[0, np.bincount(parts.reshape(-1))[1:]])] = 0
        ys, xs = np.nonzero(a > 100)
        cut = np.s_[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        leaves.append((np.dstack([color[box][cut], a[cut]]), np.dstack([relief[box][cut], a[cut]])))
    rng = np.random.default_rng(5)
    sheet = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    bumps = Image.new("RGBA", (size, size), (128, 128, 255, 0))
    for quarter in range(4):
        ox, oy = quarter % 2 * cell, quarter // 2 * cell
        card, bump = Image.new("RGBA", (cell, cell), (0, 0, 0, 0)), Image.new("RGBA", (cell, cell), (128, 128, 255, 0))
        bend = rng.uniform(-0.12, 0.12)
        stem = lambda t: (cell * (0.5 + bend * np.sin(t * 3)), cell * (0.985 - 0.66 * t))
        arr = np.array(card)
        for t in np.linspace(0, 1, 1400):
            x, y = stem(t)
            w = int(5 - 3 * t)
            arr[int(y) - w:int(y) + w, int(x) - w:int(x) + w] = (92, 78, 44, 255)
        rows = round(4 / leaf)
        sites = [(t, s) for t in np.linspace(0.16, 0.92, rows) for s in (-1, 1)] + [(1.0, 0), (1.0, -1), (1.0, 1)]
        # Seitentriebe machen den Zweig breit genug, ohne dass einzelne Blätter groß werden
        shoots = [(t, s, rng.uniform(0.24, 0.36) * (1.2 - 0.55 * t)) for t, s in ((0.18, -1), (0.36, 1), (0.56, -1))]
        sites = [(t, s, None, 0) for t, s in sites] + [(t, s, k, q) for k, (t, s, _) in enumerate(shoots) for q, s in ((0.35, 1), (0.55, -1), (0.75, 1), (0.88, -1), (1.0, 0))]
        for t, way, reach in shoots:
            x, y = stem(t)
            lean = np.radians(90 - way * 52)
            for q in np.linspace(0, 1, 500):
                a, b = int(x + np.cos(lean) * reach * cell * q), int(y - np.sin(lean) * reach * cell * q)
                arr[b - 2:b + 2, a - 2:a + 2] = (98, 92, 48, 255)
        card = Image.fromarray(arr)
        rng.shuffle(sites)
        for t, s, shoot, q in sites:
            picture, normal = leaves[rng.integers(len(leaves))]
            long = cell * leaf * rng.uniform(0.17, 0.25)
            shape = (int(long), int(long * picture.shape[0] / picture.shape[1] * wide))
            # Winkel vom Stiel weg, 90 Grad zeigt nach oben
            angle = 90 - s * rng.uniform(38, 72) * (1.1 - 0.35 * t) + rng.uniform(-12, 12)
            light = rng.uniform(0.5, 1.45)
            # Jedes Blatt liegt anders im Licht, seine Neigung steht in der Normalenkarte
            tilt = rng.normal(size=2) * 0.38
            x, y = stem(t)
            if shoot is not None:
                t, way, reach = shoots[shoot]
                lean = np.radians(90 - way * 52)
                x, y = stem(t)
                x, y = x + np.cos(lean) * reach * cell * q, y - np.sin(lean) * reach * cell * q
                angle = 90 - way * 52 - s * rng.uniform(20, 60)
            made = []
            for source, turnable in ((picture, False), (normal, True)):
                tile = Image.fromarray(source).resize(shape, Image.LANCZOS)
                # Stiel liegt im Foto rechts: das Blatt zeigt nach links, also 180 Grad drehen
                pad = Image.new("RGBA", (shape[0] * 2, shape[0] * 2), (0, 0, 0, 0) if not turnable else (128, 128, 255, 0))
                pad.paste(tile, (0, shape[0] - shape[1] // 2))
                pad = pad.rotate(angle - 180, Image.BICUBIC)
                if turnable:
                    v = np.array(pad).astype(np.float32)
                    c, d = np.cos(np.radians(angle - 180)), np.sin(np.radians(angle - 180))
                    nx, ny = v[..., 0] - 128, v[..., 1] - 128
                    v[..., 0], v[..., 1] = 128 + nx * c - ny * d + tilt[0] * 127, 128 + nx * d + ny * c + tilt[1] * 127
                    pad = Image.fromarray(np.clip(v, 0, 255).astype(np.uint8))
                else:
                    v = np.array(pad).astype(np.float32)
                    v[..., :3] = np.clip(v[..., :3] * light, 0, 255)
                    pad = Image.fromarray(v.astype(np.uint8))
                made.append(pad)
            at = (int(x - shape[0]), int(y - shape[0]))
            # Leichter Schatten unter jedem Blatt trennt die Blätter voneinander
            under = np.array(card).astype(np.float32)
            stamp = Image.new("L", (cell, cell), 0)
            stamp.paste(made[0].getchannel("A"), (at[0] + 4, at[1] + 9))
            soft = uniform_filter(np.array(stamp).astype(np.float32) / 255, 17)
            under[..., :3] *= (1 - 0.6 * soft)[..., None]
            card = Image.fromarray(under.astype(np.uint8))
            for layer, piece in ((card, made[0]), (bump, made[1])):
                full = Image.new("RGBA", (cell, cell), (0, 0, 0, 0))
                full.paste(piece, at)
                layer.alpha_composite(full)
        for layer, piece in ((sheet, card), (bumps, bump)):
            # Rand frei lassen, sonst bluten die Viertel ineinander
            edge = np.array(piece)
            edge[:6], edge[:, :6], edge[:, -6:] = 0, 0, 0
            layer.paste(Image.fromarray(edge), (ox, oy))
    rgba = np.array(sheet).astype(np.float32)
    solid = (rgba[..., 3] > 140).astype(np.float32)
    rgb, known = rgba[..., :3] * solid[..., None], solid > 0
    result = rgb.copy()
    for r in (2, 4, 8, 16, 32, 64, 128):
        blur, w = uniform_filter(rgb, (r * 2 + 1, r * 2 + 1, 1)), uniform_filter(solid, r * 2 + 1)
        fresh = ~known & (w > 1e-3)
        result[fresh] = blur[fresh] / w[fresh, None]
        known |= fresh
    result[~known] = rgb[solid > 0].mean(0)
    result = np.clip(result * np.array(tint), 0, 255).astype(np.uint8)
    Image.fromarray(np.dstack([result, rgba[..., 3].astype(np.uint8)])).save(OUT / f"{target}_leaf_c.webp", quality=88, exact=True)
    n = np.array(bumps)
    n[n[..., 3] < 100] = (128, 128, 255, 0)
    Image.fromarray(n[..., :3]).resize((1024, 1024)).save(OUT / f"{target}_leaf_n.webp", quality=88)


def bark(target, asset, color, normal):
    for source, kind in ((color, "c"), (normal, "n")):
        load(CACHE / asset / "maps" / source).convert("RGB").resize((1024, 1024)).save(OUT / f"{target}_wood0_{kind}.webp", quality=85)


if __name__ == "__main__":
    for name in sys.argv[1:] or ["lime", "bush", "spruce"]:
        print(name)
        if name == "spruce":
            meshes = spruce()
        else:
            meshes = broad(name)
            sprig_atlas(name, 1.35 if name == "lime" else 1.1, [1, 1, 1], 0.72 if name == "lime" else 0.62)
        if name == "lime":
            bark(name, "jacaranda_tree", "trunk_diff.jpg", "trunk_nor_gl.jpg")
        elif name == "bush":
            bark(name, "tree_small_02", "branch_diff.jpg", "branch_nor_gl.jpg")
        (CACHE / "glb").mkdir(exist_ok=True)
        write_glb(CACHE / "glb" / f"{name}.glb", meshes)
