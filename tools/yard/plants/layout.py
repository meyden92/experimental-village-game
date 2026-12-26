"""Standorte der Gehölze in Block 1 aus dem Bestandsplan (data/survey/block-1.json) nach layout.json.

Aufruf: python3 tools/yard/plants/layout.py
"""
import json
import math
import random
from pathlib import Path

HERE = Path(__file__).parent
ITEMS = json.loads((HERE.parents[2] / "data/survey/block-1.json").read_text())["items"]
# Höhe (m) und Kronenradius der Fassungen, wie reduce.py sie ausgibt
FORMS = {
    "ash": [(4.5, 2.0)],
    "lime": [(19.3, 10.4)],
    "spruce": [(14.5, 2.9), (9.6, 2.7)],
    "shrub": [(2.3, 0.9), (2.0, 0.74), (1.7, 0.7), (1.0, 0.41)],
}
# Art je Eintrag, sonst nach Größe
SPECIES = {"21-fichte": "spruce", "21-esche": "lime", "17-baum": "lime", "wiese-baum": "lime", "22-eckbaum": "lime"}
SPACING = 2.8
rng = random.Random(19)
out = []


def put(species, x, z, h, d=None, variant=None):
    forms = FORMS[species]
    variant = rng.randrange(min(3, len(forms))) if variant is None else variant
    height, radius = forms[variant]
    wide = 1.25 if d is None else min(1.7, max(0.5, d / 2 / (radius * h / height)))
    out.append({"species": species, "variant": variant, "x": round(x, 2), "z": round(z, 2), "h": round(h, 2),
                "wide": round(wide, 2), "yaw": round(rng.random() * math.tau, 2)})


def inside(ring, x, z):
    hit = False
    for (ax, az), (bx, bz) in zip(ring, ring[1:] + ring[:1]):
        if (az > z) != (bz > z) and x < (bx - ax) * (z - az) / (bz - az) + ax:
            hit = not hit
    return hit


def edge(ring, x, z):
    best = 1e9
    for (ax, az), (bx, bz) in zip(ring, ring[1:] + ring[:1]):
        t = max(0, min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)))
        best = min(best, math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)))
    return best


def bush(x, z, h, d):
    """Ein breiter Busch besteht aus mehreren Pflanzen, ein kleiner aus einer."""
    if h > 2.6:
        # Hohe Sträucher: ein kleinblättriger Baum bildet die Krone, Büsche füllen den Fuß.
        # Die Scans der Sträucher so weit zu vergrößern, gäbe handgroße Blätter.
        put("lime", x, z, h, d)
        for k in range(5):
            a = math.tau * (k + rng.random() * 0.6) / 5
            put("shrub", x + math.cos(a) * d * 0.24, z + math.sin(a) * d * 0.24, rng.uniform(1.5, 2.1), 1.9)
        return
    single = h * 1.05
    if d <= single * 1.7:
        put("shrub", x, z, h, d, 3 if h < 0.8 else None)
        # Zwei verdrehte Pflanzen ineinander geben eine geschlossene Krone.
        put("shrub", x + d * 0.08, z - d * 0.06, h * 0.9, d, 3 if h < 0.8 else None)
        return
    around = max(3, min(7, round(math.pi * (d - single) / single / 1.1)))
    turn = rng.random() * math.tau
    put("shrub", x, z, h, single * 1.6, 3 if h < 0.8 else None)
    for k in range(around):
        a = turn + math.tau * k / around
        r = (d - single) / 2 * rng.uniform(0.85, 1.05)
        put("shrub", x + math.cos(a) * r, z + math.sin(a) * r, h * rng.uniform(0.75, 0.92), single * 1.5, 3 if h < 0.8 else None)


def fill(ring, distance, rim):
    """Verteilt Punkte mit Mindestabstand in einer Fläche."""
    xs, zs, done = [p[0] for p in ring], [p[1] for p in ring], []
    for _ in range(4000):
        x, z = rng.uniform(min(xs), max(xs)), rng.uniform(min(zs), max(zs))
        if inside(ring, x, z) and edge(ring, x, z) > rim and all(math.hypot(x - a, z - b) > distance for a, b in done):
            done.append((x, z))
    return done


for item in ITEMS:
    kind = item["kind"]
    if kind == "shrubs":
        # Dickicht: hohe Büsche in der Mitte, niedrigere am Rand
        for x, z in fill(item["ring"], 1.25, 0.5):
            middle = min(1, edge(item["ring"], x, z) / 2)
            put("shrub", x, z, item["h"] * (0.68 + 0.25 * middle) * rng.uniform(0.9, 1.05), 2.3)
        for x, z in fill(item["ring"], 3.4, 1.6):
            put("lime", x, z, item["h"] * rng.uniform(1.15, 1.4), 3.2)
    if kind == "trees":
        for x, z in fill(item["ring"], SPACING, 1.1):
            # Am Rand stehen auch niedrigere Bäume, dicht bis zum Boden beastet
            rim = edge(item["ring"], x, z) < 2.4
            put("spruce", x, z, item["h"] * (rng.uniform(0.68, 0.95) if rim else rng.uniform(0.88, 1)), None, 1 if rim else rng.randrange(2))
    elif kind == "tree":
        x, z = item["at"]
        species = SPECIES.get(item["id"]) or ("ash" if item["h"] > 2 else "shrub")
        put(species, x, z, item["h"], item["d"], 1 if species == "spruce" else None)
        if species == "lime":
            # Der Scan ist licht. Zwei verdrehte Kronen ineinander sind so geschlossen wie im Luftbild.
            put(species, x + 0.12, z - 0.1, item["h"] * 0.93, item["d"] * 0.96)
            put(species, x - 0.1, z + 0.12, item["h"] * 0.84, item["d"] * 0.9)
    elif kind == "shrub":
        bush(*item["at"], item["h"], item["d"])
(HERE / "layout.json").write_text("[\n" + ",\n".join("  " + json.dumps(p) for p in out) + "\n]\n")
print({s: sum(p["species"] == s for p in out) for s in FORMS})
