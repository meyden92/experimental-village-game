"""Holt die in OpenStreetMap erfasste Ausstattung aus Overture: osm.py ROHDATEN → data/props/osm.json

ROHDATEN ist der Ordner von tools/geo/fetch.py (Satz overture). Braucht pyarrow und shapely.
"""
import json
import math
import sys
from pathlib import Path
import pyarrow.parquet as pq
from shapely import wkb

ROOT = Path(__file__).resolve().parents[2]
ORIGIN = (668700.0, 5394300.0)
KINDS = {
    'fire_hydrant', 'power_pole', 'power_tower', 'minor_line', 'power_line', 'bus_stop', 'street_lamp', 'bench',
    'post_box', 'waste_basket', 'recycling', 'give_way', 'stop', 'gate', 'lift_gate', 'fence', 'wall', 'guard_rail',
    'information', 'bicycle_parking', 'bollard', 'transformer', 'substation', 'playground', 'pitch', 'cemetery',
}


def utm32(lon, lat):
    """ETRS89 nach UTM Zone 32, Reihe nach Krüger, auf Millimeter genau."""
    f, a = 1 / 298.257222101, 6378137.0
    n = f / (2 - f)
    big = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64)
    al = [n / 2 - 2 * n * n / 3 + 5 * n ** 3 / 16, 13 * n * n / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240]
    phi, lam = math.radians(lat), math.radians(lon - 9)
    k = 2 * math.sqrt(n) / (1 + n)
    t = math.sinh(math.atanh(math.sin(phi)) - k * math.atanh(k * math.sin(phi)))
    xi, eta = math.atan2(t, math.cos(lam)), math.atanh(math.sin(lam) / math.hypot(1, t))
    e = eta + sum(c * math.cos(2 * j * xi) * math.sinh(2 * j * eta) for j, c in enumerate(al, 1))
    m = xi + sum(c * math.sin(2 * j * xi) * math.cosh(2 * j * eta) for j, c in enumerate(al, 1))
    return 500000 + 0.9996 * big * e, 0.9996 * big * m


def game(point):
    e, n = utm32(*point[:2])
    return [round(e - ORIGIN[0], 2), round(ORIGIN[1] - n, 2)]


def main(raw):
    tiles = {(t['ix'], t['iz']) for t in json.loads((ROOT / 'public/world/index.json').read_text())['tiles']}
    inside = lambda p: (math.floor(p[0] / 250), math.floor(p[1] / 250)) in tiles
    out = []
    for name in ('infrastructure', 'land_use'):
        for row in pq.read_table(Path(raw) / 'overture' / f'{name}.parquet').to_pylist():
            if row['class'] not in KINDS:
                continue
            shape = wkb.loads(row['geometry'])
            if shape.geom_type == 'Point':
                line = [game(shape.coords[0])]
            elif shape.geom_type == 'LineString':
                line = [game(p) for p in shape.coords]
            elif shape.geom_type == 'Polygon':
                line = [game(p) for p in shape.exterior.coords]
            else:
                continue
            if not any(inside(p) for p in line):
                continue
            tags = dict(row.get('source_tags') or [])
            entry = {'kind': row['class'], 'points': line}
            if row.get('names'):
                entry['name'] = row['names']['primary']
            keep = {k: tags[k] for k in ('fence_type', 'shelter', 'bench', 'sport', 'fire_hydrant:type', 'information', 'height', 'voltage') if k in tags}
            if keep:
                entry['tags'] = keep
            out.append(entry)
    out.sort(key=lambda e: (e['kind'], e['points']))
    (ROOT / 'data/props/osm.json').write_text('[\n' + ',\n'.join(json.dumps(e, ensure_ascii=False) for e in out) + '\n]\n')
    print(len(out), 'Objekte')


if __name__ == '__main__':
    main(sys.argv[1])
