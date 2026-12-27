"""Baut die Wahrzeichen: python tools/landmarks/bauen.py [name …]

Schreibt public/landmarks/<name>.glb (ungepackt nach --roh), src/landmarks/orte.json und data/landmarks.json.
"""
import argparse
import importlib
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from bau import Model, write_glb  # noqa: E402

REPO = Path(__file__).parents[2]
NAMEN = json.loads((Path(__file__).parent / 'liste.json').read_text())


def main():
    p = argparse.ArgumentParser()
    p.add_argument('namen', nargs='*')
    p.add_argument('--roh', default=str(REPO / 'data/raw/landmarks'))
    a = p.parse_args()
    roh = Path(a.roh)
    roh.mkdir(parents=True, exist_ok=True)
    orte = []
    ids = {}
    for name, titel in NAMEN.items():
        mod = importlib.import_module('bauten.' + name.replace('-', '_'))
        ort = mod.ORT
        orte.append({'id': name, 'name': titel, 'position': [round(float(ort.o[0]), 3), ort.y0, round(float(ort.o[1]), 3)],
                     'rotationY': round(ort.yaw, 5), 'level': [list(e) for e in getattr(mod, 'EBEN', [])],
                     **({'rooms': [list(e) for e in mod.INNEN]} if hasattr(mod, 'INNEN') else {}),
                     **({'local': True} if getattr(mod, 'NUR_NAH', False) else {})})
        ids.update(mod.IDS if isinstance(mod.IDS, dict) else {i: titel for i in mod.IDS})
        if a.namen and name not in a.namen:
            continue
        models = []
        for lod in range(3):
            m = Model(lod)
            mod.bauen(m)
            models.append(m)
        stats = write_glb(roh / f'{name}.glb', models)
        print(f'{name:24}', *(f'{k} {v:7,}' for k, v in stats.items()), sorted(models[0].parts))
    (REPO / 'src/landmarks').mkdir(exist_ok=True)
    (REPO / 'src/landmarks/orte.json').write_text('[\n' + ',\n'.join('  ' + json.dumps(o, ensure_ascii=False) for o in orte) + '\n]\n')
    (REPO / 'data/landmarks.json').write_text(json.dumps(ids, ensure_ascii=False, indent=2) + '\n')


if __name__ == '__main__':
    main()
