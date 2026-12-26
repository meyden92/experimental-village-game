import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { catalog, expandWire, groundLine, type TileProps } from '../src/props/format.ts';
import { openYards } from '../tools/props/access.ts';
import { CELL, FLAG, PER_TILE, type Land, type Vec } from '../tools/props/land.ts';
import { overlap, overlapping } from '../tools/props/overlaps.ts';
import { Plan, type Item } from '../tools/props/plan.ts';
import { PALETTES, VARIANTS } from '../tools/props/variety.ts';
import { spanWires } from '../tools/props/wires.ts';

/** Eine Kachel mit einem Hof von 10 bis 30 m im Quadrat */
function fakeLand(): Land {
  const flags = new Uint8Array(PER_TILE ** 2);
  const owners = new Uint16Array(PER_TILE ** 2);
  const cell = (x: number, z: number): number => Math.floor(z / CELL) * PER_TILE + Math.floor(x / CELL);
  for (let z = 10; z < 30; z += CELL) owners.fill(1, cell(10, z), cell(30, z));
  const footprint: Vec[] = [[15, 15], [25, 15], [25, 25], [15, 25]];
  return {
    yards: [{ index: 1, use: 'residential', id: 'hof', rings: [], area: 400, buildings: [{ kind: 'building', footprint }] }],
    grids: () => [['0_0', { flags, owners, x: 0, z: 0 }]],
    yardAt: (x: number, z: number) => owners[cell(x, z)]!,
    flag: (x: number, z: number) => flags[cell(x, z)]!,
    mark: (x: number, z: number, bit: number) => void (flags[cell(x, z)]! |= bit),
    unmark: (x: number, z: number, bit: number) => void (flags[cell(x, z)]! &= ~bit),
  } as unknown as Land;
}

function ringFence(plan: Plan, open: boolean): void {
  const corners: Vec[] = [[10.1, 10.1], [29.9, 10.1], [29.9, 29.9], [10.1, 29.9]];
  corners.forEach((a, i) => {
    if (open && i === 0) return;
    plan.addFence({ style: 'chain', a, b: corners[(i + 1) % 4]!, endPost: true });
  });
}

describe('Zugang zu den Höfen', () => {
  it('macht genau ein Loch in einen rundum geschlossenen Zaun', () => {
    const plan = new Plan(fakeLand());
    ringFence(plan, false);
    expect(openYards(plan)).toEqual({ yards: 1, opened: 1, closed: [] });
    expect(openYards(plan).opened).toBe(0);
  });

  it('lässt einen offenen Hof, wie er ist', () => {
    const plan = new Plan(fakeLand());
    ringFence(plan, true);
    expect(openYards(plan)).toEqual({ yards: 1, opened: 0, closed: [] });
    expect(plan.fences).toHaveLength(3);
  });

  it('meldet einen Hof, den eine Hecke ganz umschließt', () => {
    const land = fakeLand();
    for (let t = 10; t < 30; t += CELL) for (const [x, z] of [[t, 10], [t, 29.9], [10, t], [29.9, t]] as const) land.mark(x, z, FLAG.hedge);
    const { closed } = openYards(new Plan(land));
    expect(closed).toHaveLength(1);
    expect(closed[0]!.yard).toBe('hof');
  });
});

describe('Leitungen zwischen Masten', () => {
  const plan = (...at: Vec[]): Plan => {
    const plan = new Plan(fakeLand());
    for (const [x, z] of at) plan.items.push({ model: 'holzmast', x, z, yaw: 0 });
    return plan;
  };

  it('folgt der Linie und stellt die Masten quer', () => {
    const row = plan([2, 5], [14, 5], [26, 5], [26, 17]);
    expect(spanWires(row, [{ kind: 'minor_line', points: [[2, 5], [14, 5.5], [26, 5]] }])).toBe(2);
    expect(row.items.slice(0, 3).map((item) => Math.abs(item.yaw) % 180)).toEqual([0, 0, 0]);
  });

  it('hängt nichts auf, wo ein Mast fehlt', () => {
    expect(spanWires(plan([2, 5], [26, 5]), [{ kind: 'minor_line', points: [[2, 5], [14, 5], [26, 5]] }])).toBe(0);
  });

  it('hängt an beiden Enden auf gleicher Höhe über dem Boden', () => {
    const { y, slope } = groundLine(expandWire([0, 0, 80, 0]), (x) => (x > 30 && x < 50 ? -5 : x / 40));
    expect([y, y + slope * 80]).toEqual([0, 2]);
  });
});

describe('Dateien unter public/props', () => {
  const read = (name: string): unknown => JSON.parse(readFileSync(`public/props/${name}`, 'utf8'));
  const index = read('index.json') as { tiles: string[] };

  it('nennt im Verzeichnis genau die vorhandenen Kacheln', () => {
    const files = readdirSync('public/props').filter((f) => f !== 'index.json').map((f) => f.replace('.json', ''));
    expect([...index.tiles].sort()).toEqual(files.sort());
  });

  it('verwendet nur Modelle aus dem Katalog', () => {
    const used = new Set(index.tiles.flatMap((id) => (read(`${id}.json`) as TileProps).models));
    expect([...used].filter((name) => !(name in catalog))).toEqual([]);
  });
});

describe('Sachen, die ineinander stecken', () => {
  it('erkennt ein gedrehtes Auto über einer Tonne, aber nicht daneben', () => {
    const car: Item = { model: 'auto-kombi', x: 0, z: 0, yaw: 45 };
    expect(overlap(car, { model: 'tonne', x: 0.3, z: 0.3, yaw: 0 })).toBeGreaterThan(0.3);
    expect(overlap(car, { model: 'tonne', x: 3, z: 3, yaw: 0 })).toBe(0);
  });

  it('gibt es im ganzen Ort nicht', () => {
    const items = readdirSync('public/props')
      .filter((name) => name !== 'index.json')
      .flatMap((name) => {
        const { models, items } = JSON.parse(readFileSync(`public/props/${name}`, 'utf8')) as TileProps;
        return items.map(([model, x, z, yaw, , scale]): Item => ({ model: models[model]!, x, z, yaw, scale }));
      });
    // Lage und Drehung sind in den Dateien gerundet.
    const deep = overlapping(items).filter(([a, b]) => overlap(a, b) > 0.13);
    expect(deep.map(([a, b]) => `${a.model} in ${b.model} bei ${a.x}, ${a.z}`)).toEqual([]);
  });
});

describe('Bauarten der Gartensachen', () => {
  it.each(Object.entries(VARIANTS))('%s: jede Bauart passt auf die Grundfläche', (base, { models }) => {
    const [w, , d] = catalog[base]!.size;
    for (const model of Object.keys(models)) {
      expect(catalog[model]!.size[0], model).toBeLessThanOrEqual(w + 0.1);
      expect(catalog[model]!.size[2], model).toBeLessThanOrEqual(d + 0.1);
    }
  });

  it('kennt zu jeder Palette ein Modell', () => {
    for (const model of Object.keys(PALETTES)) expect(catalog[model], model).toBeDefined();
  });
});
