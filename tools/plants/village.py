"""Lässt die Bäume und Sträucher des ganzen Dorfs wachsen (Blender als Python-Paket, nur wegen reduce.py).

python tools/plants/village.py [linden maple …]

Maße und Zahl der Karten kommen aus src/ground/plants/shape.ts. Heraus kommen je Wuchsform Äste als
Linienzüge mit Dicke und Zweigkarten mit Lage, Richtung und Licht. Die Netze baut shape.ts daraus.
Eibe, Thuja, Polster und Hecken stehen dicht und geschlossen, die baut shape.ts ohne diese Datei.
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.interpolate import interp1d

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools/yard/plants"))
from grow import canes, colonize, radii, unit  # noqa: E402
from reduce import shade_crown  # noqa: E402

OUT = ROOT / "public/ground"
# Kronenradius je Höhe in der Krone (0 unten, 1 oben)
PROFILE = {
    "round": [(0, 0.35), (0.2, 0.86), (0.42, 1), (0.7, 0.9), (0.9, 0.6), (1, 0.2)],
    "oval": [(0, 0.3), (0.18, 0.82), (0.36, 1), (0.62, 0.92), (0.85, 0.66), (1, 0.2)],
    "umbrella": [(0, 0.25), (0.3, 0.75), (0.6, 1), (0.85, 0.75), (1, 0.3)],
}
# lobes Beulen und ihre Größe, points Ziele der Äste, gaps Anteil der Karten, der Lücken weicht, hang Hängen der Zweige
GROWTH = {
    "linden": {"lobes": 46, "size": (0.2, 0.34), "points": 5200, "gaps": 0.3, "hang": 0.15},
    "maple": {"lobes": 34, "size": (0.24, 0.38), "points": 4600, "gaps": 0.3, "hang": 0.05},
    "ash": {"lobes": 34, "size": (0.2, 0.33), "points": 4400, "gaps": 0.36, "hang": 0.0},
    "birch": {"lobes": 36, "size": (0.2, 0.34), "points": 4600, "gaps": 0.36, "hang": 0.9},
    "round": {"lobes": 26, "size": (0.24, 0.38), "points": 3800, "gaps": 0.26, "hang": 0.05},
    "apple": {"lobes": 20, "size": (0.26, 0.42), "points": 3200, "gaps": 0.34, "hang": 0.1},
    "cherry": {"lobes": 24, "size": (0.24, 0.38), "points": 3400, "gaps": 0.32, "hang": 0.0},
    "pine": {"lobes": 15, "size": (0.26, 0.4), "points": 2600, "gaps": 0.25, "hang": -0.35},
}
SHRUB = {"privet": 26, "hazel": 24, "laurel": 22, "redleaf": 24}
CONIFER = ("spruce", "youngSpruce")


def forms():
    code = "import('./src/ground/plants/shape.ts').then(({FORMS, FAR_FORMS}) => console.log(JSON.stringify(FORMS.slice(0, FAR_FORMS))))"
    return json.loads(subprocess.run(["node", "--no-warnings", "-e", code], cwd=ROOT, capture_output=True, text=True, check=True).stdout)


def crown(shape, own, rng):
    """Zufallspunkte in Beulen, die auf der Kronenform sitzen."""
    low, h, r = shape["base"] * shape["height"], shape["height"] - shape["card"] * 0.5, shape["radius"] - shape["card"] * 0.35
    wide = interp1d(*zip(*PROFILE[shape["crown"]]))
    count = own["lobes"]
    t = np.clip((np.arange(count) + rng.uniform(0, 1, count)) / count, 0.04, 0.94)
    a = np.arange(count) * 2.4 + rng.uniform(-0.5, 0.5, count)
    size = r * rng.uniform(*own["size"], count) * np.interp(t, [0, 0.4, 1], [0.85, 1.1, 0.75])
    away = np.maximum(r * wide(t) * rng.uniform(0.72, 1.12, count) - size * 0.8, 0)
    centre = np.stack([np.cos(a) * away, np.sin(a) * away, low + t * (h - low)], 1)
    inner = np.linspace(0.15, 0.85, 5)
    centre = np.r_[centre, np.stack([inner * 0, inner * 0, low + inner * (h - low)], 1)]
    size = np.r_[size, r * wide(inner) * 0.4]
    flat = 1.7 if shape["leaf"] == "pine" else 1.25
    p = np.empty((0, 3))
    while len(p) < own["points"]:
        q = rng.uniform([-r * 1.3, -r * 1.3, low], [r * 1.3, r * 1.3, h], (30000, 3))
        depth = (np.linalg.norm((q[:, None] - centre[None]) * [1, 1, flat], axis=2) / size[None]).min(1)
        p = np.r_[p, q[(depth < 1) & (rng.random(len(q)) < 0.25 + 0.75 * depth ** 2)]]
    return p[: own["points"]]


def gaps(base, shape, share, rng):
    """Flache Lücken zwischen den Astpartien, bis etwa der Anteil share der Karten entfallen ist."""
    r, low = shape["radius"], shape["base"] * shape["height"]
    half = (shape["height"] - low) / 2
    keep = np.ones(len(base), bool)
    for _ in range(400):
        if keep.mean() < 1 - share:
            break
        d = unit(rng.normal(size=3))
        centre = np.array([0, 0, low + half]) + d * [r, r, half] * rng.uniform(0.5, 1.05)
        keep &= np.linalg.norm((base - centre) * [1, 1, 1.8], axis=1) > r * rng.uniform(0.1, 0.24) * rng.uniform(0.8, 1.1, len(base))
    return keep


def chains(nodes, parent, radius, smallest, limit):
    """Linienzüge für das Holz; an jeder Gabel führt der dickste Ast weiter. Höchstens limit Abschnitte."""
    kids = [[] for _ in nodes]
    for i, p in enumerate(parent):
        if p >= 0:
            kids[p].append(i)
    found, stack = [], [(i, None) for i, p in enumerate(parent) if p < 0]
    while stack:
        i, before = stack.pop()
        chain = [] if before is None else [before]
        # Kurze Stummel sähen wie Dornen aus: Ein Ast läuft immer einige Punkte weit dünn aus
        while radius[i] > smallest or chain and len(chain) < 7 and radius[chain[-1]] <= radius[chain[0]]:
            chain.append(i)
            if not kids[i]:
                break
            order = sorted(kids[i], key=lambda k: -radius[k])
            stack.extend((k, i) for k in order[1:])
            i = order[0]
        if len(chain) > 3 or not kids[i] and len(chain) > 1:
            # An der Gabel ist der Ast so dünn wie er selbst, nicht wie der Ast, an dem er sitzt
            thick = radius[chain].copy()
            thick[0] = thick[0] if before is None else min(thick[0], thick[1] * 1.15)
            line = np.c_[nodes[chain], thick]
            # Jeder zweite Punkt genügt, Anfang und Ende bleiben
            found.append(np.r_[line[:-1:2], line[-1:]] if len(line) > 3 else line)
    found.sort(key=lambda line: -line[1, 3])
    total, out = 0, []
    for line in found:
        total += len(line) - 1
        if total > limit:
            break
        out.append(line)
    return out


def place(base, way, shape, rng, up=0.7, sizes=(0.72, 1.2)):
    """Zweigkarten: Fläche nach außen und oben, etwas verdreht."""
    low, h = shape["base"] * shape["height"], shape["height"]
    out = unit((base - [0, 0, low + (h - low) * 0.4]) * [1, 1, 0.6])
    wish = unit(out + [0, 0, up] + rng.uniform(-0.6, 0.6, base.shape))
    face = unit(wish - way * (wish * way).sum(1, keepdims=True))
    return base, way, face, shape["card"] * rng.uniform(*sizes, len(base))


def spread(kept, count, rng):
    return kept[rng.permutation(len(kept))[:count]] if len(kept) >= count else kept[rng.integers(len(kept), size=count)]


def broad(name, shape, rng):
    own = GROWTH[name]
    form = {"h": shape["height"], "r": shape["radius"], "low": shape["base"] * shape["height"], "stems": 1, "spread": 0.0, "wander": 0.028}
    nodes, parent, step = colonize(form, rng, crown(shape, own, rng))
    radius, _ = radii(parent, 0.01)
    radius *= shape["trunk"] / radius[0]
    # Wurzelanlauf
    radius *= 1 + 0.45 * np.clip(1 - nodes[:, 2] / (shape["trunk"] * 3), 0, 1) ** 2
    thin = np.flatnonzero((radius < np.quantile(radius, 0.72)) & (parent >= 0) & (nodes[:, 2] > form["low"] * 0.9))
    way = unit(nodes[thin] - nodes[parent[thin]])
    axis = np.c_[np.zeros((len(thin), 2)), np.full(len(thin), form["low"] + (form["h"] - form["low"]) * 0.3)]
    out = unit(nodes[thin] - axis)
    base, ways = [], []
    for _ in range(5):
        base.append(nodes[thin] - way * step * rng.random((len(thin), 1)))
        ways.append(unit(way * 0.6 + out * 0.45 + rng.normal(size=way.shape) * 0.5 - np.array([0, 0, 1]) * own["hang"] * rng.uniform(0.4, 1.3, (len(thin), 1))))
    base, ways = np.concatenate(base), np.concatenate(ways)
    keep = np.flatnonzero(gaps(base, shape, own["gaps"], rng))
    keep = spread(keep, shape["cards"], rng)
    return nodes, parent, radius, place(base[keep], ways[keep], shape, rng), 1000


def shrub(name, shape, rng):
    form = {"h": shape["height"] * 0.98, "r": shape["radius"] * 0.8, "low": 0.13 * shape["height"], "canes": SHRUB[name], "spread": shape["radius"] * 0.2}
    nodes, parent, step = canes(form, rng)
    radius, _ = radii(parent, 0.0022)
    radius *= shape["trunk"] * 0.85 / radius[parent < 0].mean()
    thin = np.flatnonzero((radius < np.quantile(radius, 0.8)) & (parent >= 0) & (nodes[:, 2] > form["low"] * rng.uniform(0.7, 2, len(nodes))))
    way = unit(nodes[thin] - nodes[parent[thin]])
    out = unit(nodes[thin] - [0, 0, form["h"] * 0.3])
    pick = spread(np.arange(len(thin)), int(shape["cards"] * 1.25), rng)
    ways = unit(way[pick] * 0.6 + out[pick] * 0.4 + rng.normal(size=(len(pick), 3)) * 0.4)
    base, ways, face, size = place(nodes[thin][pick] - way[pick] * step * rng.random((len(pick), 1)), ways, shape, rng, sizes=(0.6, 0.95))
    # Wie weit die Zweige oben überstehen, hängt vom Zufall ab; die Höhe der Art soll trotzdem stimmen.
    up = shape["height"] / (base + ways * size[:, None])[:, 2].max()
    nodes, base = nodes * [1, 1, up], base * [1, 1, up]
    return nodes, parent, radius, (base, ways, face, size), 330


def conifer(name, shape, rng):
    """Astquirle am Stamm; an jedem Ast Seitenzweige, die nach unten hängen."""
    h, r, low, card = shape["height"], shape["radius"], shape["base"] * shape["height"], shape["card"]
    gap = h / 72
    sparse = 1.42 if name == "youngSpruce" else 0.85
    trunk = np.arange(-0.1, h * 0.985, gap)
    nodes = [np.array([np.sin(z * 0.5) * 0.03, np.cos(z * 0.4) * 0.03, z]) for z in trunk]
    parent = [-1, *range(len(trunk) - 1)]
    radius = [shape["trunk"] * (1 - max(z, 0) / h) ** 0.9 + 0.006 for z in trunk]
    base, ways, faces, size = [], [], [], []
    steep = np.radians(shape["rise"])
    z = low
    while z < h - card * 0.35:
        t = (z - low) / (h - low)
        count = rng.integers(5, 8)
        turn = rng.random() * 6.28
        for k in range(count):
            # Ausgefallene Äste geben den Blick auf Stamm und Schatten frei
            if t < 0.85 and rng.random() < 0.12:
                continue
            a = turn + 2 * np.pi * (k + rng.uniform(-0.25, 0.25)) / count
            reach = max(r * (1 - t) ** 0.92 * min(1, 0.75 + t * 2.5) * rng.uniform(0.85, 1.35) - card * 0.4 * (1 - t), card * 0.1)
            at = np.array([0, 0, z + rng.uniform(-0.3, 0.3) * gap])
            rise = np.interp(t, [0, 0.55, 1], [np.sin(steep[0]), 0.05, np.sin(steep[1]) + 0.3])
            last = int(np.clip(round((at[2] + 0.1) / gap), 0, len(trunk) - 1))
            parts = max(2, round(reach / (card * 0.36)))
            out, across = np.array([np.cos(a), np.sin(a), 0]), np.array([-np.sin(a), np.cos(a), 0])
            for j in range(parts):
                s = (j + 1) / parts
                # Äste hängen durch und heben sich an der Spitze
                d = unit(out + [0, 0, rise - 0.32 * np.sin(np.pi * s) + 0.35 * s * s] + rng.normal(size=3) * 0.05)
                at = at + d * reach / parts
                nodes.append(at)
                parent.append(last)
                last = len(nodes) - 1
                radius.append((0.007 + 0.0085 * reach) * (1 - s * 0.8))
                small = np.interp(t, [0, 0.55, 1], [1, 0.85, 0.32]) * (1 - 0.3 * s)
                for sign in (-1, 1):
                    base.append(at - d * reach / parts * rng.random())
                    ways.append(unit(d * 0.8 + across * sign * rng.uniform(0.7, 1.15) - [0, 0, rng.uniform(0, 0.55) * (0.5 + shape["droop"])]))
                    faces.append(unit(np.array([0, 0, 1.0]) + out * 0.35 + rng.normal(size=3) * 0.25))
                    size.append(card * small * rng.uniform(0.75, 1.1))
                if rng.random() < 0.55:
                    base.append(at)
                    ways.append(unit(d * 0.7 + rng.normal(size=3) * 0.25 - [0, 0, rng.choice([0.8, -0.3])]))
                    faces.append(unit(out + rng.normal(size=3) * 0.4))
                    size.append(card * small * rng.uniform(0.6, 0.9))
            base.append(at - d * card * 0.2)
            ways.append(d)
            faces.append(unit(np.array([0, 0, 1.0]) + out * 0.3))
            size.append(card * np.interp(t, [0, 0.55, 1], [0.8, 0.7, 0.3]))
        z += h * sparse * np.interp(t, [0, 1], [0.023, 0.014]) * rng.uniform(0.75, 1.25)
    for k in range(9):
        base.append(np.array([0, 0, h - card * (0.75 - k * 0.05)]))
        ways.append(unit(rng.normal(size=3) * 0.15 + [0, 0, 1]))
        faces.append(unit(np.array([np.cos(k * 2.4), np.sin(k * 2.4), 0.1])))
        size.append(card * 0.36)
    ways, faces = np.array(ways), np.array(faces)
    faces = unit(faces - ways * (faces * ways).sum(1, keepdims=True))
    return np.array(nodes), np.array(parent), np.array(radius), (np.array(base), ways, faces, np.array(size)), 800


def pack(shape, grown, rng):
    nodes, parent, radius, (base, way, face, size), limit = grown
    order = rng.permutation(len(base))
    base, way, face, size = base[order], way[order], face[order], size[order]
    tip = base + way * size[:, None]
    dense = np.concatenate([base, (base + tip) / 2, tip])
    high = dense[:, 2].max()
    foot, _ = shade_crown(base, high, dense)
    head, light = shade_crown(tip, high, dense)
    wood = chains(nodes, parent, radius, radius.max() * 0.04, limit)
    points = np.concatenate(wood)
    dim, _ = shade_crown(points[:, :3], high, dense)
    scale = shape["height"] * 1.3
    turn = lambda v: np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1)
    whole = lambda v: np.clip(np.round(v * 32767), -32767, 32767).astype("<i2")
    lines = np.c_[whole(turn(points[:, :3]) / scale), whole(points[:, 3] / shape["trunk"] / 2), whole(dim)]
    cards = np.c_[whole(turn(base) / scale), whole(turn(way)), whole(turn(face)), whole(turn(light)), whole(size / scale), whole(foot), whole(head)]
    reach = np.quantile(np.linalg.norm(dense[:, :2], axis=1), 0.97)
    print(f"    Höhe {high:.2f} statt {shape['height']}, Radius {reach:.2f} statt {shape['radius']}, {len(cards)} Karten, {len(points) - len(wood)} Astabschnitte")
    return {"scale": scale, "limbs": [len(c) for c in wood], "cards": len(cards)}, lines.tobytes() + cards.tobytes()


if __name__ == "__main__":
    head, body, only = [], b"", sys.argv[1:]
    seen = {}
    for form in forms():
        name, shape = form["species"], form["shape"]
        seen[name] = seen.get(name, -1) + 1
        make = conifer if name in CONIFER else shrub if name in SHRUB else broad if name in GROWTH else None
        if make is None or only and name not in only:
            head.append(None)
            continue
        print(f"  {name} {seen[name]}")
        rng = np.random.default_rng(form["seed"])
        entry, data = pack(shape, make(name, shape, rng), rng)
        head.append({"name": name, **entry})
        body += data
    # Länge des Verzeichnisses, Verzeichnis, Zahlen
    text = json.dumps(head, separators=(",", ":")).encode()
    text += b" " * (-(len(text) + 4) % 4)
    (OUT / "plants.bin").write_bytes(len(text).to_bytes(4, "little") + text + body)
    print(f"plants.bin {(len(text) + len(body)) / 1e6:.2f} MB")
