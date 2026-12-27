"""Schreibt die amtlichen Flächen einzelner Gebäude aus den Kacheln nach daten/<name>.json:

python tools/landmarks/auszug.py edeka-lederer 3962005 3962548
"""
import json
import sys
from pathlib import Path

REPO = Path(__file__).parents[2]


def main():
    name, *nummern = sys.argv[1:]
    ids = {f'DEBY_LOD2_{n}' for n in nummern}
    aus = {}
    for datei in (REPO / 'public/world/tiles').glob('*/tile.json'):
        for b in json.loads(datei.read_text())['buildings']:
            if b['id'] in ids:
                aus[b['id']] = [[{'roof': 'R', 'wall': 'W', 'ground': 'G'}[s['t']], [s['ring'], *s.get('holes', [])]] for s in b['surfaces']]
    if fehlt := ids - aus.keys():
        sys.exit(f'nicht in den Kacheln: {fehlt}')
    (Path(__file__).parent / 'daten' / f'{name}.json').write_text(json.dumps({k: aus[k] for k in sorted(aus)}, separators=(',', ':')))


if __name__ == '__main__':
    main()
