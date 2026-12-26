"""Liest die amtlichen Hausnummern aus den LoD2-Dateien: house_numbers.py ORDNER_MIT_GML → data/house-numbers.json

ORDNER_MIT_GML ist lod2 im Rohdatenordner von tools/geo/fetch.py. Übernommen wird nur die Nummer, nicht die
Straße; bei mehreren Nummern an einem Haus die erste.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BUILDING = re.compile(r'<bldg:Building(?:Part)? gml:id="([^"]+)"')
STREET = re.compile(r'<xAL:ThoroughfareName>[^<]*?(\d+)\s*([a-zA-Z]?)\s*(?:,[^<]*)?</xAL:ThoroughfareName>')


def main(raw):
    known = {b['id'] for t in json.loads((ROOT / 'public/world/index.json').read_text())['tiles']
             for b in json.loads((ROOT / f"public/world/tiles/{t['id']}/tile.json").read_text())['buildings']}
    numbers, building = {}, None
    for path in sorted(Path(raw).glob('*.gml')):
        with path.open(encoding='utf-8') as lines:
            for line in lines:
                if found := BUILDING.search(line):
                    building = found[1]
                elif (found := STREET.search(line)) and building in known:
                    numbers.setdefault(building, found[1] + found[2].lower())
    order = sorted(numbers.items(), key=lambda item: int(re.sub(r'\D', '', item[0])))
    (ROOT / 'data/house-numbers.json').write_text('{\n' + ',\n'.join(f'"{k}": "{v}"' for k, v in order) + '\n}\n')
    print(f'{len(numbers)} Hausnummern für {len(known)} Gebäude')


main(sys.argv[1])
