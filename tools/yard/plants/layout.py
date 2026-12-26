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
    "lime": [(8.38, 3.11), (7.1, 2.71), (3.67, 1.0)],
    "spruce": [(14.11, 2.33), (9.11, 1.82), (12.61, 1.83)],
    "bush": [(3.21, 2.18), (2.44, 1.24), (1.67, 1.18)],
    "shrub": [(2.3, 0.9), (2.0, 0.74), (1.7, 0.7), (1.0, 0.41)],
}
# Art je Eintrag, sonst nach Größe
SPECIES = {"21-fichte": "spruce", "21-esche": "lime", "17-baum": "lime", "wiese-baum": "lime", "22-eckbaum": "lime", "wiese-strauch": "bush"} | {f"17-fichte-{k}": "spruce" for k in range(1, 5)}
# Einzelne Einträge brauchen eine bestimmte Fassung
VARIANT = {"22-eckbaum": 1, "21-esche": 0, "17-baum": 0, "wiese-baum": 0}
SPACING = 2.8
rng = random.Random(19)
out = []


def put(species, x, z, h, d=None, variant=None):
    forms = FORMS[species]
    variant = rng.randrange(min(3, len(forms))) if variant is None else variant
    height, radius = forms[variant]
    wide = 1.25 if d is None else min(1.9, max(0.5, d / 2 / (radius * h / height)))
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
    """Kleine Sträucher kommen aus dem Scan, größere sind gewachsen, damit ihre Blätter klein bleiben."""
    if h < 1:
        # Das Luftbild nennt alle gleich hoch, in Wirklichkeit wächst keiner wie der andere
        h *= 0.65 + 0.95 * ((x * 7.31 + z * 3.17) % 1)
        put("shrub", x, z, h, d, 3)
        put("shrub", x + d * 0.08, z - d * 0.06, h * 0.9, d, 3)
        return
    put("bush", x, z, h, d, 0 if h > 2.9 else 1 if h > d else 2)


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
        for x, z in fill(item["ring"], 1.5, 0.5):
            middle = min(1, edge(item["ring"], x, z) / 2)
            put("bush", x, z, item["h"] * (0.68 + 0.25 * middle) * rng.uniform(0.9, 1.05), 2.2, rng.choice([1, 2]))
        for x, z in fill(item["ring"], 3.4, 1.6):
            put("bush", x, z, item["h"] * rng.uniform(1.15, 1.4), 3.2, 0)
    if kind == "trees":
        for x, z in fill(item["ring"], SPACING, 1.1):
            # Am Rand stehen auch niedrigere Bäume, dicht bis zum Boden beastet
            rim = edge(item["ring"], x, z) < 2.4
            put("spruce", x, z, item["h"] * (rng.uniform(0.68, 0.95) if rim else rng.uniform(0.88, 1)), None, 1 if rim else rng.randrange(2))
    elif kind == "tree":
        x, z = item["at"]
        species = SPECIES.get(item["id"]) or ("lime" if item["h"] > 2 else "shrub")
        put(species, x, z, item["h"], item["d"], VARIANT.get(item["id"], 1 if species == "spruce" else 2 if species in ("bush", "lime") else None))
    elif kind == "shrub":
        bush(*item["at"], item["h"], item["d"])
        if item["id"].startswith("sandbeet"):
            # Die flachen Polster baut src/ground/plants/ (Art cushion). Gewürfelt wird trotzdem, damit alle anderen stehen bleiben.
            del out[-2:]
# Im Fichtenhain steht nie dieselbe Fassung direkt nebeneinander
grove = [p for p in out if p["species"] == "spruce" and p["wide"] == 1.25]
for i, p in enumerate(grove):
    near = sorted(grove[:i], key=lambda q: math.hypot(p["x"] - q["x"], p["z"] - q["z"]))[:3]
    used = [q["variant"] for q in near]
    p["variant"] = min((0, 1, 2), key=lambda v: (used.count(v), used.index(v) * -1 if v in used else 0, (v + i) % 3))
    p["wide"] = round(1.02 + 0.4 * ((p["x"] * 5.13 + p["z"] * 2.71) % 1), 2)
(HERE / "layout.json").write_text("[\n" + ",\n".join("  " + json.dumps(p) for p in out) + "\n]\n")
print({s: sum(p["species"] == s for p in out) for s in FORMS})
